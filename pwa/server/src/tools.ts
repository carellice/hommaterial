import { randomUUID } from 'node:crypto'
import {
  ACTION_MACRO, ACTION_POWER, ACTION_REMOTE, COLOR_CHOICES, LG_KEYS, LG_MEDIA, WHITE_CHOICES,
  commandLabel, conditionText, describe, lgLabel, nextTime, standardCommands,
} from '../../shared/model.js'
import * as data from './db.ts'
import * as devices from './devices.ts'
import * as engine from './engine.ts'
import * as assistant from './assistant.ts'
import * as calendar from './calendar.ts'
import * as notion from './notion.ts'
import * as lgtv from './lgtv.ts'
import { HttpError } from './errors.ts'
import type { Device, DeviceState } from './devices.ts'

// What Claude (or any MCP client) may do with the home, through mcp.ts: the same things the app
// does, on the data of the account that connected it. The ids are those of the app: a device by its
// applianceId, the rest as the assistant's notes name them ("group:…", "macro:…", "remote:…").

type Action = { type: string; target: string; value: string; custom?: boolean }
type Schedule = { id: string; action: Action; label: string; at: number; hour: number; minute: number; days: number[]; enabled: boolean }
type Automation = { id: string; device: string; trigger: string; threshold: number; action: Action; title: string; label: string; enabled: boolean }
type Remote = { id: string; name: string; type: string }

export type Tool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  run: (args: any) => Promise<unknown> | unknown
}

// --- helpers -------------------------------------------------------------------------------------

const fail = (message: string): never => {
  throw new HttpError(400, message)
}

/** The home as the app keeps it, with the LG TVs among the remotes as the app shows them. */
function home() {
  const s = data.all() as any
  const tvs = lgtv.all()
  s.remotes = [...s.remotes, ...tvs.map((tv) => ({ id: tv.id, name: tv.name, type: lgtv.LG_TYPE }))]
  return s
}

const shownDevices = (s: any): Device[] => s.devices.filter((d: Device) => !s.hidden.includes(d.applianceId))
const shownRemotes = (s: any): Remote[] => s.remotes.filter((r: Remote) => !s.hiddenRemotes.includes(r.id))
const roomOf = (s: any, key: string, fallback: string | null = null) => (key in s.rooms ? s.rooms[key] || null : fallback)

function needDevice(s: any, id: unknown): Device {
  const found = s.devices.find((d: Device) => d.applianceId === String(id ?? ''))
  return found ?? fail(`No device with id "${id}": call get_home for the ids.`)
}

function needRemote(s: any, id: unknown): Remote {
  const raw = String(id ?? '').replace(/^remote:/, '')
  return s.remotes.find((r: Remote) => r.id === raw) ?? fail(`No remote with id "${id}": call get_home for the ids.`)
}

/** What switching [key] on or off means, as in actionsOf of the app: a group is each of its devices. */
function actionsOf(s: any, key: string, on: boolean): Action[] {
  const value = on ? 'on' : 'off'
  if (key.startsWith('group:')) {
    const group = s.groups.find((g: any) => `group:${g.id}` === key) ?? fail(`No group with id "${key}".`)
    return shownDevices(s).filter((d) => d.hasPower && group.devices.includes(d.applianceId))
      .map((d) => ({ type: ACTION_POWER, target: d.applianceId, value }))
  }
  if (key.startsWith('macro:')) {
    const macro = s.macros.find((m: any) => `macro:${m.id}` === key) ?? fail(`No custom device with id "${key}".`)
    return [{ type: ACTION_MACRO, target: macro.id, value: '' }]
  }
  if (key.startsWith('remote:')) return [{ type: ACTION_REMOTE, target: needRemote(s, key).id, value: on ? 'turnOn' : 'turnOff' }]
  const device = needDevice(s, key)
  if (!device.hasPower) fail(`"${device.name}" cannot be switched on or off.`)
  return [{ type: ACTION_POWER, target: device.applianceId, value }]
}

/** The keys of [remote] as they are sent, with their names: what the app shows as its buttons. */
function remoteKeys(s: any, remote: Remote) {
  const tv = lgtv.find(remote.id)
  const added: string[] = s.remoteButtons[remote.id] ?? []
  if (tv) {
    const commands = [
      ...standardCommands(remote), 'setMute', ...LG_MEDIA, ...LG_KEYS.map((it: any[]) => `key:${it[0]}`),
      ...Object.keys(tv.apps ?? {}).map((it) => `app:${it}`), ...Object.keys(tv.inputs ?? {}).map((it) => `input:${it}`), ...added,
    ]
    return [...new Set(commands)].map((key) => ({ key, label: lgLabel(key, tv) }))
  }
  return [
    ...standardCommands(remote).map((key: string) => ({ key, label: commandLabel(key) })),
    ...added.map((key) => ({ key, label: key, custom: true })),
  ]
}

/** [date] as the home's clock says it, with its offset: "2026-12-01T20:30:00+01:00". */
export function localIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00`
    + `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
}

/** A moment given by Claude: with its offset as it is, without one in the home's time zone. */
function moment(value: unknown, what: string): Date {
  const text = String(value ?? '').trim()
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00` : text)
  return Number.isNaN(date.getTime()) ? fail(`${what}: "${text}" is not a date and time like 2026-12-01T20:30.`) : date
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
/** Days of the week by their English short names, as numbers of java.util.Calendar (Sunday 1), as the app keeps them. */
const dayNumbers = (days: unknown) => [...new Set((Array.isArray(days) ? days : []).map((d) => {
  const i = DAYS.indexOf(String(d).slice(0, 3).toLowerCase())
  return i < 0 ? fail(`Unknown day "${d}": use mon, tue, wed, thu, fri, sat, sun.`) : i + 1
}))]

const outcomeText = (results: engine.Outcome[]) => results.map((r) => `${r.ok ? 'OK' : 'FAILED'}: ${r.message}`).join('\n')

function addSchedule(s: any, action: Action, at: number, days: number[]): Schedule {
  const time = new Date(at)
  const schedule = { id: randomUUID(), action, label: describe(action, s), at, hour: time.getHours(), minute: time.getMinutes(), days, enabled: true }
  engine.saveSchedules([...data.get<Schedule[]>('schedules'), schedule])
  return schedule
}

const scheduleView = (it: Schedule) => ({
  id: it.id, does: it.label, next: localIso(new Date(it.at)), repeats_on: it.days.map((d) => DAYS[d - 1]), enabled: it.enabled,
})

/** The Notion source behind a list or a note id of get_lists / list_notes ("database:…" or "page:…"). */
function source(id: unknown) {
  const text = String(id ?? '')
  const kind = text.startsWith('database:') ? 'database' : text.startsWith('page:') ? 'page' : fail(`Unknown list "${text}": call get_lists for the ids.`)
  if (!notion.linked()) fail('Notion is not linked: link it in the app, Settings → Notion.')
  return { kind, id: text.slice(kind.length + 1) }
}

async function writableCalendar(id: unknown): Promise<string> {
  if (!calendar.linked()) fail('Google Calendar is not linked: link it in the app, Settings → Calendar.')
  const writable = (await calendar.calendars()).filter((c) => c.writable)
  if (id) return writable.find((c) => c.id === String(id))?.id ?? fail(`No calendar "${id}" that can be written: call list_calendars.`)
  return (writable.find((c) => c.primary) ?? writable[0])?.id ?? fail('No calendar can be written.')
}

/** The fields of an event for Google, from what Claude gave. */
function eventInput(a: any) {
  const allDay = a.all_day === true
  if (allDay) {
    const start = String(a.start ?? '').slice(0, 10)
    const end = a.end ? String(a.end).slice(0, 10) : localIso(new Date(moment(start, 'start').getTime() + 86_400_000)).slice(0, 10)
    return { title: String(a.title ?? ''), location: String(a.location ?? ''), notes: String(a.notes ?? ''), allDay, start, end }
  }
  const start = moment(a.start, 'start')
  const end = a.end ? moment(a.end, 'end') : new Date(start.getTime() + 60 * 60_000)
  return { title: String(a.title ?? ''), location: String(a.location ?? ''), notes: String(a.notes ?? ''), allDay, start: localIso(start), end: localIso(end) }
}

// --- the tools -----------------------------------------------------------------------------------

const str = { type: 'string' }
const bool = { type: 'boolean' }
const num = { type: 'number' }
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required })

export const TOOLS: Tool[] = [
  {
    name: 'get_home',
    description: 'Everything in the home with its current state: rooms, devices (lights, plugs, sensors), groups, custom devices (scenes), '
      + 'remotes with their keys, timers, schedules, automations, temperature alerts and what the owner wrote about the home. '
      + 'Call it first: the other tools take the ids it gives. "notes" are what the owner said about a thing: follow them.',
    inputSchema: object({ refresh: { ...bool, description: 'Read the states from the devices now (default true).' } }),
    async run({ refresh }) {
      if (refresh !== false) await Promise.race([engine.poll().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
      const s = home()
      const notes = (key: string) => s.assistantNotes.filter((n: any) => n.target === key)
        .map((n: any) => (n.question?.trim() ? `${n.question} ${n.answer}` : n.answer)).join(' ') || undefined
      const state = (st: DeviceState | undefined) => st && {
        on: st.power ?? undefined, brightness: st.power ? st.brightness ?? undefined : undefined, color: st.colorName ?? undefined,
        temperature: typeof st.temperature === 'number' && !Number.isNaN(st.temperature) ? st.temperature : undefined,
        humidity: st.humidity ?? undefined, reachable: st.reachable === false ? false : undefined,
      }
      const timers = s.timers as Record<string, number>
      return {
        now: localIso(new Date()),
        owner_says: s.assistantHouse?.trim() || undefined,
        devices: shownDevices(s).map((d) => ({
          id: d.applianceId, name: d.name, room: roomOf(s, d.applianceId, d.room), type: d.category,
          can: [d.hasPower && 'on/off', d.hasBrightness && 'brightness', d.hasColor && 'color', d.hasColorTemperature && 'white shades', d.isSensor && 'sensor']
            .filter(Boolean),
          state: state(s.states[d.applianceId]), off_timer: timers[d.applianceId] ? localIso(new Date(timers[d.applianceId])) : undefined,
          alert: s.alerts[d.applianceId], notes: notes(d.applianceId),
        })),
        groups: s.groups.map((g: any) => ({ id: `group:${g.id}`, name: g.name, devices: g.devices, notes: notes(`group:${g.id}`) })),
        custom_devices: s.macros.map((m: any) => ({
          id: `macro:${m.id}`, name: m.name, room: roomOf(s, `macro:${m.id}`), phrases: m.phrases?.length ? m.phrases : undefined,
          does: m.steps.map((a: Action) => describe(a, s)),
          otherwise: m.condition ? { while_off: s.devices.find((d: Device) => d.applianceId === m.condition)?.name, does: m.otherwise.map((a: Action) => describe(a, s)) } : undefined,
          notes: notes(`macro:${m.id}`),
        })),
        remotes: shownRemotes(s).map((r) => ({
          id: `remote:${r.id}`, name: r.name, room: roomOf(s, `remote:${r.id}`), type: r.type, keys: remoteKeys(s, r),
          air_conditioner: /air conditioner/i.test(r.type) ? (s.acSettings[r.id] ?? DEFAULT_AC) : undefined, notes: notes(`remote:${r.id}`),
        })),
        schedules: s.schedules.map(scheduleView),
        automations: s.automations.map((a: Automation) => ({ id: a.id, when: a.title, does: a.label, enabled: a.enabled })),
        services: { notion: notion.linked(), calendar: calendar.linked() },
      }
    },
  },
  {
    name: 'switch',
    description: 'Switch on or off devices, groups and remotes (their on/off key), or run custom devices (any "on" runs them). '
      + 'Several targets at once, e.g. every light of a room.',
    inputSchema: object({ targets: { type: 'array', items: str, description: 'Ids from get_home.' }, on: bool }, ['targets', 'on']),
    async run({ targets, on }) {
      const s = home()
      const actions = (Array.isArray(targets) ? targets : [targets]).flatMap((t: unknown) => actionsOf(s, String(t), on !== false))
      return outcomeText(await Promise.all(actions.map((a) => engine.runAction(a))))
    },
  },
  {
    name: 'set_light',
    description: 'Set the brightness, the color or the shade of white of a lamp. '
      + `Colors: ${COLOR_CHOICES.map((c: any) => c.alexaName).join(', ')}. Whites: ${WHITE_CHOICES.map((c: any) => c.alexaName).join(', ')}.`,
    inputSchema: object({ device: str, brightness: { ...num, description: '0 to 100' }, color: str }, ['device']),
    async run({ device: id, brightness, color }) {
      const device = needDevice(home(), id)
      const done: string[] = []
      if (brightness != null) {
        if (!device.hasBrightness) fail(`"${device.name}" has no brightness.`)
        const value = Math.round(Math.min(100, Math.max(0, Number(brightness) || 0)))
        await devices.control(device, { action: 'brightness', brightness: value })
        engine.noteState(device.applianceId, { brightness: value })
        done.push(`brightness ${value}%`)
      }
      if (color) {
        const white = WHITE_CHOICES.find((c: any) => c.alexaName === color)
        const known = white ?? COLOR_CHOICES.find((c: any) => c.alexaName === color) ?? fail(`Unknown color "${color}".`)
        if (white ? !device.hasColorTemperature : !device.hasColor) fail(`"${device.name}" cannot take ${color}.`)
        await devices.control(device, { action: 'color', color: known.alexaName, white: white != null })
        engine.noteState(device.applianceId, { colorName: known.alexaName, power: true })
        done.push(String(color))
      }
      return done.length ? `${device.name}: ${done.join(', ')}` : 'Nothing to change: give brightness or color.'
    },
  },
  {
    name: 'press_remote_key',
    description: 'Press a key of a remote (TV, air conditioner, fan, LG TV…): a "key" from its keys in get_home. '
      + 'For an LG TV, value is the volume for "setVolume" (0-100) or the channel number for "SetChannel".',
    inputSchema: object({ remote: str, key: str, times: { ...num, description: 'How many presses (default 1, at most 20).' }, value: str }, ['remote', 'key']),
    async run({ remote: id, key, times, value }) {
      const s = home()
      const remote = needRemote(s, id)
      const command = String(key ?? '')
      const tv = lgtv.find(remote.id)
      const custom = !tv && (s.remoteButtons[remote.id] ?? []).includes(command) && !standardCommands(remote).includes(command)
      const count = Math.min(20, Math.max(1, Math.round(Number(times) || 1)))
      for (let i = 0; i < count; i++) await engine.sendRemote(remote, command, value == null ? 'default' : String(value), custom)
      return `${remote.name}: ${command}${count > 1 ? ` ×${count}` : ''}`
    },
  },
  {
    name: 'set_air_conditioner',
    description: 'Set an air conditioner remote all at once. mode: 1 auto, 2 cool, 3 dry, 4 fan, 5 heat. fan: 1 auto, 2 low, 3 medium, 4 high. '
      + 'What is not given stays as last set.',
    inputSchema: object({ remote: str, on: bool, temperature: num, mode: num, fan: num }, ['remote', 'on']),
    async run({ remote: id, on, temperature, mode, fan }) {
      const s = home()
      const remote = needRemote(s, id)
      const before = s.acSettings[remote.id] ?? DEFAULT_AC
      const setting = {
        ...before,
        temperature: temperature == null ? before.temperature : Math.round(Math.min(30, Math.max(16, Number(temperature)))),
        mode: mode == null ? before.mode : Math.round(Math.min(5, Math.max(1, Number(mode)))),
        fan: fan == null ? before.fan : Math.round(Math.min(4, Math.max(1, Number(fan)))),
      }
      data.set('acSettings', { ...s.acSettings, [remote.id]: setting })
      await engine.sendRemote(remote, 'setAll', `${setting.temperature},${setting.mode},${setting.fan},${on !== false ? 'on' : 'off'}`)
      return { remote: remote.name, on: on !== false, ...setting }
    },
  },
  {
    name: 'type_on_tv',
    description: 'Type text in the text field open on an LG TV (a search in an app), and press Enter if asked.',
    inputSchema: object({ remote: str, text: str, enter: bool }, ['remote', 'text']),
    async run({ remote: id, text, enter }) {
      const tv = lgtv.requireTv(needRemote(home(), id).id)
      await lgtv.type(tv, '', String(text ?? ''))
      if (enter) await lgtv.enter(tv)
      return 'OK'
    },
  },
  {
    name: 'set_timer',
    description: 'In some minutes from now, switch targets on or off (or run custom devices). A device switched off this way shows '
      + 'its timer in the app. For a given time of day use create_schedule.',
    inputSchema: object({ targets: { type: 'array', items: str }, minutes: num, on: bool }, ['targets', 'minutes', 'on']),
    run({ targets, minutes, on }) {
      const length = Number(minutes)
      if (!Number.isFinite(length) || length <= 0 || length > 7 * 24 * 60) fail('minutes must be between 1 and 10080.')
      const s = home()
      const at = Date.now() + Math.round(length * 60_000)
      const set: string[] = []
      for (const action of (Array.isArray(targets) ? targets : [targets]).flatMap((t: unknown) => actionsOf(s, String(t), on !== false))) {
        if (action.type === ACTION_POWER && action.value === 'off') {
          data.set('timers', { ...data.get<Record<string, number>>('timers'), [action.target]: at })
          set.push(describe(action, s))
        } else set.push(addSchedule(s, action, at, []).label)
      }
      return `At ${localIso(new Date(at))}: ${set.join('; ')}`
    },
  },
  {
    name: 'cancel_timer',
    description: 'Cancel the off timer of a device (off_timer in get_home). Timers of other things are schedules: delete_schedule.',
    inputSchema: object({ device: str }, ['device']),
    run({ device }) {
      engine.cancelTimer(String(device ?? ''))
      return 'OK'
    },
  },
  {
    name: 'create_schedule',
    description: 'Have the home server do something at a time of day: once (on date, or the next time it is that time) or every week on some days. '
      + 'With "key" a remote key is pressed; otherwise targets are switched on/off or run. The server does it even with the app closed.',
    inputSchema: object({
      targets: { type: 'array', items: str }, on: bool, key: { ...str, description: 'A key of the remote, when the target is a remote.' },
      time: { ...str, description: 'HH:MM, in the home time zone.' }, date: { ...str, description: 'YYYY-MM-DD, for once on that day.' },
      days: { type: 'array', items: str, description: 'mon … sun, to repeat every week.' },
    }, ['targets', 'time']),
    run({ targets, on, key, time, date, days }) {
      const s = home()
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim()) ?? fail('time must be HH:MM.')
      const [hour, minute] = [Number(match[1]), Number(match[2])]
      if (hour > 23 || minute > 59) fail('time must be HH:MM.')
      const repeat = dayNumbers(days)
      let at = nextTime(hour, minute, repeat, Date.now())
      if (date && !repeat.length) {
        at = moment(`${String(date).slice(0, 10)}T${match[1].padStart(2, '0')}:${match[2]}`, 'date').getTime()
        if (at <= Date.now()) fail('That moment is already past.')
      }
      const list = Array.isArray(targets) ? targets : [targets]
      const actions = key
        ? list.map((t: unknown) => {
          const remote = needRemote(s, t)
          const custom = !lgtv.find(remote.id) && (s.remoteButtons[remote.id] ?? []).includes(String(key)) && !standardCommands(remote).includes(String(key))
          return { type: ACTION_REMOTE, target: remote.id, value: String(key), custom }
        })
        : list.flatMap((t: unknown) => actionsOf(s, String(t), on !== false))
      return actions.map((a: Action) => scheduleView(addSchedule(s, a, at, repeat)))
    },
  },
  {
    name: 'set_schedule_enabled',
    description: 'Pause or resume a repeating schedule.',
    inputSchema: object({ id: str, enabled: bool }, ['id', 'enabled']),
    run({ id, enabled }) {
      const on = enabled === true
      engine.saveSchedules(data.get<Schedule[]>('schedules').map((it) => it.id !== id ? it
        : { ...it, enabled: on, at: on ? nextTime(it.hour, it.minute, it.days, Date.now()) : it.at }))
      return 'OK'
    },
  },
  {
    name: 'delete_schedule',
    description: 'Delete a schedule (also a timer of something that is not a device switched off).',
    inputSchema: object({ id: str }, ['id']),
    run({ id }) {
      engine.saveSchedules(data.get<Schedule[]>('schedules').filter((it) => it.id !== id))
      return 'OK'
    },
  },
  {
    name: 'create_automation',
    description: 'From now on, each time a device gets to a state, switch targets on/off or run a custom device. '
      + 'when: temperatureAbove, temperatureBelow, humidityAbove, humidityBelow (with threshold), on, off. '
      + 'The server checks about every 2 minutes, even with the app closed.',
    inputSchema: object({ sensor: str, when: str, threshold: num, targets: { type: 'array', items: str }, on: bool }, ['sensor', 'when', 'targets', 'on']),
    run({ sensor, when, threshold, targets, on }) {
      const s = home()
      const device = needDevice(s, sensor)
      if (!assistant.AUTOMATION_TRIGGERS.includes(String(when))) fail(`Unknown "when": ${when}.`)
      const value = Number(threshold ?? 0)
      if (!Number.isFinite(value)) fail('threshold must be a number.')
      return (Array.isArray(targets) ? targets : [targets]).flatMap((t: unknown) => actionsOf(s, String(t), on !== false)).map((action: Action) => {
        const automation: Automation = {
          id: randomUUID(), device: device.applianceId, trigger: String(when), threshold: value, action,
          title: conditionText(device.name, String(when), value), label: describe(action, s), enabled: true,
        }
        data.set('automations', [...data.get<Automation[]>('automations'), automation])
        engine.armAutomation(automation)
        return { id: automation.id, when: automation.title, does: automation.label }
      })
    },
  },
  {
    name: 'set_automation_enabled',
    description: 'Pause or resume an automation.',
    inputSchema: object({ id: str, enabled: bool }, ['id', 'enabled']),
    run({ id, enabled }) {
      const list = data.get<Automation[]>('automations').map((a) => (a.id === id ? { ...a, enabled: enabled === true } : a))
      data.set('automations', list)
      const changed = list.find((a) => a.id === id) ?? fail(`No automation "${id}".`)
      engine.armAutomation(changed)
      return 'OK'
    },
  },
  {
    name: 'delete_automation',
    description: 'Delete an automation.',
    inputSchema: object({ id: str }, ['id']),
    run({ id }) {
      data.set('automations', data.get<Automation[]>('automations').filter((a) => a.id !== id))
      engine.forgetAutomation(String(id))
      return 'OK'
    },
  },
  {
    name: 'set_temperature_alert',
    description: 'Have the server send a notification when a sensor goes above or below a temperature. null for none; both null removes the alert.',
    inputSchema: object({ sensor: str, above: { type: ['number', 'null'] }, below: { type: ['number', 'null'] } }, ['sensor']),
    run({ sensor, above, below }) {
      const device = needDevice(home(), sensor)
      const bound = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
      const alert = { above: bound(above), below: bound(below) }
      const alerts = data.get<Record<string, unknown>>('alerts')
      if (alert.above == null && alert.below == null) delete alerts[device.applianceId]
      else alerts[device.applianceId] = alert
      data.set('alerts', alerts)
      engine.resetAlert(device.applianceId)
      return 'OK'
    },
  },
  {
    name: 'get_sensor_history',
    description: 'How the temperature and humidity of a sensor went in the last 7 days: lowest and highest of each day, and the last reading.',
    inputSchema: object({ sensor: str }, ['sensor']),
    run({ sensor }) {
      const device = needDevice(home(), sensor)
      const readings = data.readings(device.applianceId)
      if (!readings.length) return `No readings of "${device.name}" yet.`
      const last = readings.at(-1)!
      return `${assistant.historyLine(device.name, readings, new Date().getTimezoneOffset())}\nLast: ${last.temperature}°C`
        + `${last.humidity == null ? '' : ` ${last.humidity}%`} at ${localIso(new Date(last.at))}`
    },
  },
  {
    name: 'get_lists',
    description: 'The to-do and shopping lists of the app (from Notion), with their ids.',
    inputSchema: object({}),
    run() {
      if (!notion.linked()) return 'Notion is not linked: there are no lists.'
      const s = home()
      return (s.notionLists ?? []).map((it: any) => ({ id: `${it.kind}:${it.id}`, name: s.listViews?.names?.[`notion:${it.kind}:${it.id}`] ?? it.name }))
    },
  },
  {
    name: 'get_list_items',
    description: 'The items of a list, with whether each is done.',
    inputSchema: object({ list: str }, ['list']),
    async run({ list }) {
      const { kind, id } = source(list)
      return (await notion.items(kind, id)).map((it) => ({ id: it.id, name: it.name, done: it.completed }))
    },
  },
  {
    name: 'add_list_items',
    description: 'Add items to a list (a dish asked for can become its ingredients, one per item).',
    inputSchema: object({ list: str, items: { type: 'array', items: str } }, ['list', 'items']),
    async run({ list, items }) {
      const { kind, id } = source(list)
      const names = (Array.isArray(items) ? items : [items]).map((it: unknown) => String(it ?? '').trim()).filter(Boolean).slice(0, 50)
      for (const name of names) await notion.add(kind, id, name)
      return `Added ${names.length}`
    },
  },
  {
    name: 'update_list_item',
    description: 'Tick or untick an item of a list, or rename it.',
    inputSchema: object({ list: str, item: str, done: bool, name: str }, ['list', 'item']),
    async run({ list, item, done, name }) {
      const { kind, id } = source(list)
      if (name != null && String(name).trim()) await notion.rename(kind, id, String(item), String(name).trim())
      if (typeof done === 'boolean') await notion.setDone(kind, id, String(item), done)
      return 'OK'
    },
  },
  {
    name: 'remove_list_item',
    description: 'Remove an item from a list.',
    inputSchema: object({ list: str, item: str }, ['list', 'item']),
    async run({ list, item }) {
      await notion.remove(source(list).kind, String(item))
      return 'OK'
    },
  },
  {
    name: 'list_notes',
    description: 'The notes of the app (Notion pages), with their ids.',
    inputSchema: object({}),
    async run() {
      if (!notion.linked()) return 'Notion is not linked: there are no notes.'
      const chosen = (data.get<{ kind: string; id: string }[] | null>('notionNotes') ?? []).map((it) => ({ kind: it.kind, id: it.id }))
      return (await notion.notes(chosen)).map((it) => ({ id: it.id, title: it.title, edited: localIso(new Date(it.edited)) }))
    },
  },
  {
    name: 'read_note',
    description: 'The text of a note.',
    inputSchema: object({ id: str }, ['id']),
    async run({ id }) {
      if (!notion.linked()) fail('Notion is not linked.')
      return (await notion.noteBlocks(String(id))).map((b) => `${'  '.repeat(b.depth)}${b.type === 'to_do' ? (b.checked ? '[x] ' : '[ ] ') : ''}${b.text}`).join('\n')
    },
  },
  {
    name: 'append_to_note',
    description: 'Add a paragraph at the end of a note.',
    inputSchema: object({ id: str, text: str }, ['id', 'text']),
    async run({ id, text }) {
      if (!notion.linked()) fail('Notion is not linked.')
      await notion.addToNote(String(id), String(text ?? '').slice(0, 20_000))
      return 'OK'
    },
  },
  {
    name: 'list_calendars',
    description: 'The Google calendars of the account; "shown" are those the app shows.',
    inputSchema: object({}),
    async run() {
      if (!calendar.linked()) return 'Google Calendar is not linked.'
      return (await calendar.calendars()).map(({ id, name, primary, writable, shown }) => ({ id, name, primary, writable, shown }))
    },
  },
  {
    name: 'list_events',
    description: 'The events between two moments (YYYY-MM-DD or YYYY-MM-DDTHH:MM, home time zone), of the shown calendars or of those given.',
    inputSchema: object({ from: str, to: str, calendars: { type: 'array', items: str } }, ['from', 'to']),
    async run({ from, to, calendars: ids }) {
      if (!calendar.linked()) fail('Google Calendar is not linked: link it in the app, Settings → Calendar.')
      const chosen = Array.isArray(ids) && ids.length ? ids.map(String) : (await calendar.calendars()).filter((c) => c.shown).map((c) => c.id)
      return calendar.events(chosen, moment(from, 'from').toISOString(), moment(to, 'to').toISOString())
    },
  },
  {
    name: 'create_event',
    description: 'Add an event to a calendar (the primary one when none is given). start/end as YYYY-MM-DDTHH:MM in the home time zone; '
      + 'with all_day, YYYY-MM-DD (end is the day after the last). Without end it lasts an hour.',
    inputSchema: object({ title: str, start: str, end: str, all_day: bool, location: str, notes: str, calendar: str }, ['title', 'start']),
    async run(args) {
      return calendar.create(await writableCalendar(args.calendar), eventInput(args))
    },
  },
  {
    name: 'update_event',
    description: 'Change an event: give all its fields again, as for create_event, with its calendar and id from list_events.',
    inputSchema: object({ calendar: str, id: str, title: str, start: str, end: str, all_day: bool, location: str, notes: str }, ['calendar', 'id', 'title', 'start']),
    async run(args) {
      return calendar.update(String(args.calendar), String(args.id), eventInput(args))
    },
  },
  {
    name: 'delete_event',
    description: 'Delete an event, by its calendar and id from list_events.',
    inputSchema: object({ calendar: str, id: str }, ['calendar', 'id']),
    async run({ calendar: cal, id }) {
      await calendar.remove(String(cal), String(id))
      return 'OK'
    },
  },
]

const DEFAULT_AC = { temperature: 24, mode: 2, fan: 1 }

/** What the client is told when it connects: how to use the tools. */
export const INSTRUCTIONS = `Hommaterial is the owner's self-hosted smart home. Call get_home first: it gives every device, group, custom device
and remote with its id and state, and what the owner wrote about them ("owner_says", "notes"): follow those notes to tell
which thing is meant ("la luce grande" may be a lamp whose notes say so). Use only ids from get_home. Rooms are named by
the owner: "tutte le luci della cucina" means every device that can be switched in that room. Times are in the home's time
zone (get_home "now"). Switching things is done at once; for schedules, automations, deleting things or anything costly
or surprising, say what you will do and do it only if it is clearly what was asked.`
