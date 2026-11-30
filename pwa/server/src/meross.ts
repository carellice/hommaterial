import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { str } from '../../shared/i18n.js'
import { COLOR_CHOICES, emptyState } from '../../shared/model.js'
import { getSecret, setSecret } from './db.ts'
import type { Command, Device, DeviceState, Provider } from './devices.ts'
import { HttpError, OfflineError, request } from './errors.ts'
import { MqttClient } from './mqtt.ts'

// Meross, as its app speaks to it (the way of the MerossIot library): the account is signed in
// once on the cloud over HTTP, which gives a token and a key; the devices are then asked and
// commanded through the MQTT broker of Meross, each message signed with the key. The password is
// never kept, only what the sign-in gives.

const SECRET = '23x17ahWarFH6w29'
const DEFAULT_API = 'https://iotx-eu.meross.com'
const DEFAULT_MQTT = 'mqtt.meross.com'
const TIMEOUT_MS = 10_000
// How long an MQTT connection stays open with nothing asked.
const IDLE_MS = 5 * 60_000

const OK = 0, NO_ACCOUNT = 1002, WRONG_PASSWORD = 1004, TOKEN_ERROR = 1022, REDIRECT = 1030, WRONG_MFA = 1032, MFA_REQUIRED = 1033,
  TOKEN_EXPIRED = 1200, TOO_MANY_TOKENS = 1301

type Creds = { token: string; key: string; userid: string; email: string; domain: string; mqttDomain: string }
/** What a device can do, as it told when asked: its namespaces and, for a lamp, the capacity bits. */
type Abilities = { toggle: 'togglex' | 'toggle' | null; light: number | null; hub: boolean }

const md5 = (s: string) => createHash('md5').update(s).digest('hex')
const nonce = () => Array.from(randomBytes(16), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 36]).join('')

export const creds = () => getSecret<Creds | null>('meross', null)
export const connected = () => creds() != null
export const account = () => creds()?.email ?? ''

/** The signed envelope of a call to the cloud API: the data as base64 JSON, signed with the app's secret. */
export function signedBody(data: unknown, timestamp = Date.now(), n = nonce()) {
  const params = Buffer.from(JSON.stringify(data)).toString('base64')
  return { params, sign: md5(SECRET + timestamp + n + params), timestamp, nonce: n }
}

async function api(base: string, path: string, data: unknown, token = '') {
  const response = await request(base + path, {
    method: 'POST',
    headers: {
      AppVersion: '0.4.9.0', Authorization: token ? `Basic ${token}` : 'Basic', vender: 'meross', AppType: 'MerossIOT',
      AppLanguage: 'EN', 'User-Agent': 'MerossIOT/0.4.9.0', 'Content-Type': 'application/json',
    },
    body: JSON.stringify(signedBody(data)),
  })
  if (!response.ok) throw new HttpError(502, str('meross_error', response.status))
  const json = await response.json().catch(() => null) as { apiStatus?: number; data?: any; info?: string } | null
  if (!json) throw new HttpError(502, str('meross_error', response.status))
  return { code: Number(json.apiStatus ?? -1), data: json.data, info: json.info ?? '' }
}

/** Signs in with the email and the password of the Meross app, and keeps what the cloud gives. */
export async function connect(email: string, password: string, mfa = '') {
  let base = DEFAULT_API
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await api(base, '/v1/Auth/signIn', {
      email, password: md5(password), accountCountryCode: 'us', encryption: 1, agree: 0,
      mobileInfo: { deviceModel: 'Hommaterial', mobileOsVersion: '', mobileOs: 'Linux', uuid: randomUUID(), carrier: '' },
      ...(mfa ? { mfaCode: mfa } : {}),
    })
    // An account of another region: the cloud says where it lives.
    if (answer.code === REDIRECT && answer.data?.domain) {
      base = answer.data.domain
      continue
    }
    if (answer.code === NO_ACCOUNT || answer.code === WRONG_PASSWORD) throw new HttpError(400, str('meross_wrong_login'))
    if (answer.code === MFA_REQUIRED) throw new HttpError(400, str('meross_mfa_required'))
    if (answer.code === WRONG_MFA) throw new HttpError(400, str('meross_mfa_wrong'))
    if (answer.code === TOO_MANY_TOKENS) throw new HttpError(400, str('meross_too_many'))
    if (answer.code !== OK || !answer.data?.token) throw new HttpError(502, str('meross_refused', answer.info || String(answer.code)))
    const d = answer.data
    setSecret('meross', { token: d.token, key: d.key, userid: String(d.userid), email: d.email || email, domain: d.domain || base, mqttDomain: d.mqttDomain || DEFAULT_MQTT })
    setSecret('meross_abilities', {})
    return
  }
  throw new HttpError(502, str('meross_refused', String(REDIRECT)))
}

export function disconnect() {
  const c = creds()
  if (c) {
    sessions.get(c.userid)?.client.close()
    api(c.domain, '/v1/Profile/logout', {}, c.token).catch(() => {})
  }
  setSecret('meross', null)
  setSecret('meross_abilities', null)
}

async function cloud(path: string, data: unknown) {
  const c = creds()
  if (!c) throw new HttpError(400, str('meross_not_connected'))
  const answer = await api(c.domain, path, data, c.token)
  if (answer.code === TOKEN_ERROR || answer.code === TOKEN_EXPIRED) throw new HttpError(409, str('meross_login_again'))
  if (answer.code !== OK) throw new HttpError(502, str('meross_refused', answer.info || String(answer.code)))
  return answer.data
}

// --- MQTT: one connection per account, opened when needed, closed when idle ---------------------

type Waiting = { resolve: (payload: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
type Session = { client: MqttClient; appId: string; waiting: Map<string, Waiting>; idle: NodeJS.Timeout | null }
const sessions = new Map<string, Session>()
const opening = new Map<string, Promise<Session>>()

async function session(c: Creds): Promise<Session> {
  const open = sessions.get(c.userid)
  if (open && !open.client.closed) return open
  if (!opening.has(c.userid)) {
    opening.set(c.userid, (async () => {
      const appId = md5(`API${randomUUID()}`)
      const [host, port] = c.mqttDomain.split(':')
      const client = await MqttClient.open(host, Number(port) || 443, `app:${appId}`, c.userid, md5(c.userid + c.key))
      const s: Session = { client, appId, waiting: new Map(), idle: null }
      client.subscribe([`/app/${c.userid}-${appId}/subscribe`, `/app/${c.userid}/subscribe`])
      client.onMessage = (_topic, payload) => {
        let message
        try {
          message = JSON.parse(payload.toString('utf8'))
        } catch {
          return
        }
        const header = message?.header
        const waiting = header && s.waiting.get(header.messageId)
        if (!waiting) return
        s.waiting.delete(header.messageId)
        clearTimeout(waiting.timer)
        if (header.method === 'ERROR') waiting.reject(new HttpError(502, str('meross_refused', JSON.stringify(message.payload).slice(0, 120))))
        else waiting.resolve(message.payload)
      }
      client.onClose = () => {
        sessions.delete(c.userid)
        for (const w of s.waiting.values()) {
          clearTimeout(w.timer)
          w.reject(new OfflineError())
        }
      }
      sessions.set(c.userid, s)
      return s
    })().finally(() => opening.delete(c.userid)))
  }
  return opening.get(c.userid)!
}

/** The message envelope Meross devices take, signed with the key of the account. */
export function envelope(c: Creds, from: string, uuid: string, method: string, namespace: string, payload: unknown, timestamp = Math.round(Date.now() / 1000)) {
  const messageId = md5(nonce())
  return {
    header: { from, messageId, method, namespace, payloadVersion: 1, sign: md5(`${messageId}${c.key}${timestamp}`), timestamp, triggerSrc: 'Android', uuid },
    payload,
  }
}

/** Asks [uuid] something and waits for its answer. */
async function ask(uuid: string, method: 'GET' | 'SET', namespace: string, payload: unknown = {}): Promise<any> {
  const c = creds()
  if (!c) throw new HttpError(400, str('meross_not_connected'))
  const s = await session(c)
  if (s.idle) clearTimeout(s.idle)
  s.idle = setTimeout(() => s.client.close(), IDLE_MS)
  const message = envelope(c, `/app/${c.userid}-${s.appId}/subscribe`, uuid, method, namespace, payload)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      s.waiting.delete(message.header.messageId)
      reject(new OfflineError(str('meross_no_answer')))
    }, TIMEOUT_MS)
    s.waiting.set(message.header.messageId, { resolve, reject, timer })
    s.client.publish(`/appliance/${uuid}/subscribe`, JSON.stringify(message))
  })
}

// --- the devices ----------------------------------------------------------------------------------

/** "<uuid>", "<uuid>.<channel>" for a socket of a power strip, "<hub>#<sensor>" for a sensor of a hub. */
const parse = (id: string) => {
  const hub = id.indexOf('#')
  if (hub > 0) return { uuid: id.slice(0, hub), channel: 0, sensor: id.slice(hub + 1) }
  const dot = id.indexOf('.')
  return dot > 0 ? { uuid: id.slice(0, dot), channel: Number(id.slice(dot + 1)), sensor: null } : { uuid: id, channel: 0, sensor: null }
}

/** What [ability], the answer to Appliance.System.Ability, says the device can do. */
export function abilitiesOf(ability: Record<string, any>): Abilities {
  return {
    toggle: ability['Appliance.Control.ToggleX'] ? 'togglex' : ability['Appliance.Control.Toggle'] ? 'toggle' : null,
    light: ability['Appliance.Control.Light'] ? Number(ability['Appliance.Control.Light'].capacity ?? 4) : null,
    hub: !!ability['Appliance.Hub.SubdeviceList'] || !!ability['Appliance.Hub.Sensor.All'],
  }
}

/** The devices the app shows for one of the device list of the cloud, given what it can do. */
export function toDevices(item: { uuid: string; devName?: string; deviceType?: string; channels?: { devName?: string }[] }, can: Abilities): Device[] {
  const name = item.devName || item.deviceType || 'Meross'
  if (can.light != null) {
    return [{
      applianceId: item.uuid, entityId: item.uuid, name, category: 'LIGHT', room: null, hasPower: true,
      hasBrightness: (can.light & 4) !== 0, isSensor: false, hasColor: (can.light & 1) !== 0, hasColorTemperature: (can.light & 2) !== 0,
    }]
  }
  if (!can.toggle) return []
  const plug = (id: string, label: string): Device => ({
    applianceId: id, entityId: id, name: label, category: 'SMARTPLUG', room: null, hasPower: true,
    hasBrightness: false, isSensor: false, hasColor: false, hasColorTemperature: false,
  })
  const channels = item.channels ?? []
  // A power strip lists the whole strip first, then each socket: the sockets are the devices.
  if (channels.length > 1) return channels.slice(1).map((ch, i) => plug(`${item.uuid}.${i + 1}`, ch.devName || `${name} ${i + 1}`))
  return [plug(item.uuid, name)]
}

/** The temperature sensors of a hub, as the cloud lists them. */
export function toSensors(hub: string, list: { subDeviceId?: string; subDeviceType?: string; subDeviceName?: string }[]): Device[] {
  return list.filter((s) => s.subDeviceId && /^ms1/i.test(s.subDeviceType ?? '')).map((s) => ({
    applianceId: `${hub}#${s.subDeviceId}`, entityId: `${hub}#${s.subDeviceId}`, name: s.subDeviceName || s.subDeviceType || 'Sensore',
    category: 'TEMPERATURE_SENSOR', room: null, hasPower: false, hasBrightness: false, isSensor: true, hasColor: false, hasColorTemperature: false,
  }))
}

// The shades of white of the app on the 1-100 scale of Meross, warm to cool.
const WHITES: Record<string, number> = { warm_white: 1, soft_white: 25, white: 50, daylight_white: 75, cool_white: 100 }
const rgbInt = (hex: string) => parseInt(hex.slice(1), 16)

/** The state of a device, or of one socket of it, from the answer to Appliance.System.All. */
export function toState(all: any, channel: number): DeviceState {
  const state = emptyState() as DeviceState
  const digest = all?.all?.digest ?? {}
  const togglex = Array.isArray(digest.togglex) ? digest.togglex : digest.togglex ? [digest.togglex] : []
  const toggle = togglex.find((t: any) => Number(t.channel ?? 0) === channel) ?? all?.all?.control?.toggle
  const light = Array.isArray(digest.light) ? digest.light[0] : digest.light
  if (toggle?.onoff != null) state.power = Number(toggle.onoff) === 1
  else if (light?.onoff != null) state.power = Number(light.onoff) === 1
  if (light) {
    if (Number.isFinite(light.luminance)) state.brightness = Number(light.luminance)
    // The capacity tells what the lamp is showing now: a color (1) or a white (2).
    if ((Number(light.capacity) & 1) && Number.isFinite(light.rgb)) {
      state.colorName = COLOR_CHOICES.find((c) => rgbInt(c.rgb) === Number(light.rgb))?.alexaName ?? null
    } else if ((Number(light.capacity) & 2) && Number.isFinite(light.temperature)) {
      const t = Number(light.temperature)
      state.colorName = Object.entries(WHITES).reduce((best, w) => (Math.abs(w[1] - t) < Math.abs(best[1] - t) ? w : best))[0]
    }
  }
  return state
}

/** The temperature and the humidity of a sensor of a hub, from Appliance.Hub.Sensor.All; they come in tenths. */
export function sensorState(answer: any, sensor: string): DeviceState {
  const state = emptyState() as DeviceState
  const entry = (answer?.all ?? []).find((s: any) => String(s.id) === sensor)
  if (!entry) return { ...state, reachable: false }
  const t = Number(entry.temperature?.latest), h = Number(entry.humidity?.latest)
  if (Number.isFinite(t)) state.temperature = t / 10
  if (Number.isFinite(h)) state.humidity = Math.round(h / 10)
  if (entry.online && Number(entry.online.status) !== 1) state.reachable = false
  return state
}

const abilities = () => getSecret<Record<string, Abilities>>('meross_abilities', {})

export const provider: Provider = {
  id: 'meross',
  linked: connected,
  async devices() {
    const list: any[] = await cloud('/v1/Device/devList', {}) ?? []
    const known = abilities()
    const out: Device[] = []
    await Promise.all(list.map(async (item) => {
      // What a device can do is asked once, while it is online, and kept.
      let can = known[item.uuid]
      if (!can && Number(item.onlineStatus) === 1) {
        try {
          can = abilitiesOf((await ask(item.uuid, 'GET', 'Appliance.System.Ability')).ability ?? {})
          known[item.uuid] = can
        } catch {
          // Asked again with the next refresh.
        }
      }
      if (!can) return
      out.push(...toDevices(item, can))
      if (can.hub) {
        try {
          out.push(...toSensors(item.uuid, await cloud('/v1/Hub/getSubDevices', { uuid: item.uuid }) ?? []))
        } catch {
          // The sensors come with the next refresh.
        }
      }
    }))
    setSecret('meross_abilities', known)
    return out.sort((a, b) => a.name.localeCompare(b.name))
  },
  async states(ids) {
    const out: Record<string, DeviceState> = {}
    const byDevice = new Map<string, string[]>()
    for (const id of ids) byDevice.set(parse(id).uuid, [...(byDevice.get(parse(id).uuid) ?? []), id])
    await Promise.all([...byDevice].map(async ([uuid, wanted]) => {
      try {
        const sensors = wanted.filter((id) => parse(id).sensor)
        if (sensors.length) {
          const answer = await ask(uuid, 'GET', 'Appliance.Hub.Sensor.All', { all: sensors.map((id) => ({ id: parse(id).sensor })) })
          for (const id of sensors) out[id] = sensorState(answer, parse(id).sensor!)
        }
        const rest = wanted.filter((id) => !parse(id).sensor)
        if (rest.length) {
          const all = await ask(uuid, 'GET', 'Appliance.System.All')
          for (const id of rest) out[id] = toState(all, parse(id).channel)
        }
      } catch {
        for (const id of wanted) out[id] = { ...(emptyState() as DeviceState), reachable: false }
      }
    }))
    return out
  },
  async control(id, command: Command) {
    const { uuid, channel } = parse(id)
    const can = abilities()[uuid] ?? { toggle: 'togglex', light: null, hub: false }
    const light = (fields: Record<string, unknown>) =>
      ask(uuid, 'SET', 'Appliance.Control.Light', { light: { ...fields, channel, gradual: 0 } })
    const power = (on: boolean) => {
      const onoff = on ? 1 : 0
      if (can.toggle === 'togglex') return ask(uuid, 'SET', 'Appliance.Control.ToggleX', { togglex: { onoff, channel } })
      if (can.toggle === 'toggle') return ask(uuid, 'SET', 'Appliance.Control.Toggle', { toggle: { onoff, channel } })
      return light({ onoff })
    }
    switch (command.action) {
      case 'power': return void await power(command.on)
      case 'brightness': return void await light({ luminance: Math.max(1, command.brightness), capacity: 4 })
      case 'color': {
        if (command.white) await light({ temperature: WHITES[command.color] ?? 50, capacity: 2 })
        else await light({ rgb: rgbInt((COLOR_CHOICES.find((c) => c.alexaName === command.color) ?? COLOR_CHOICES[0]).rgb), capacity: 1 })
        // Lamps switch on when asked for a color, as the app shows.
        await power(true)
        return
      }
    }
  },
}
