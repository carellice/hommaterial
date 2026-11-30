import { createHmac, randomUUID } from 'node:crypto'
import { str } from '../../shared/i18n.js'
import { COLOR_CHOICES, WHITE_CHOICES, emptyState } from '../../shared/model.js'
import { getSecret, setSecret } from './db.ts'
import type { Command, Device, DeviceState, Provider } from './devices.ts'
import { HttpError, request } from './errors.ts'

// The official SwitchBot API: the infrared remotes, and the devices of the account (plugs, lamps,
// sensors) as a provider of devices.ts. The token and the secret come from the SwitchBot app and
// stay on the server.

const HOST = 'https://api.switch-bot.com/v1.1'
const SUCCESS = 100

export type Remote = { id: string; name: string; type: string }
type Keys = { token: string; secret: string }

/** The signature SwitchBot wants on a request: the token, the time and a one-off value, keyed with the secret. */
export function switchBotSign(token: string, secret: string, time: string, nonce: string): string {
  return createHmac('sha256', secret).update(`${token}${time}${nonce}`).digest('base64').toUpperCase()
}

export const keys = () => getSecret<Keys | null>('switchbot', null)

export const connected = () => keys() != null

export const connect = (token: string, secret: string) => setSecret('switchbot', { token, secret })

export const disconnect = () => setSecret('switchbot', null)

async function call(method: string, path: string, body: unknown = null, with_: Keys | null = keys()): Promise<any> {
  if (!with_) throw new HttpError(400, str('switchbot_not_connected'))
  // Every request is signed with the secret over the token, the time and a one-off value.
  const time = String(Date.now())
  const nonce = randomUUID()
  const response = await request(HOST + path, {
    method,
    headers: {
      Authorization: with_.token,
      sign: switchBotSign(with_.token, with_.secret, time, nonce),
      t: time,
      nonce,
      ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  // A wrong token, a wrong secret and the daily limit all come back as unauthorized.
  if (response.status === 401) throw new HttpError(400, str('switchbot_unauthorized'))
  let json
  try {
    json = JSON.parse(await response.text())
  } catch {
    throw new HttpError(502, str('switchbot_error', response.status))
  }
  const status = json.statusCode ?? response.status
  if (status !== SUCCESS) throw new HttpError(502, str('switchbot_refused', json.message || '', status))
  return json.body || {}
}

/** The infrared remotes of the account, with the keys [with_] when they are being tried. */
export async function fetchRemotes(with_: Keys | null = keys()): Promise<Remote[]> {
  const body = await call('GET', '/devices', null, with_)
  return (body.infraredRemoteList || []).map((it: { deviceId: string; deviceName?: string; remoteType?: string }) => ({
    id: it.deviceId,
    name: it.deviceName || '',
    type: it.remoteType || '',
  }))
}

/** Presses a button: one of those SwitchBot knows for the kind of remote, or a [custom] one by its name. */
export function send(remote: Remote, command: string, parameter = 'default', custom = false) {
  return call('POST', `/devices/${remote.id}/commands`, {
    command,
    parameter,
    commandType: custom ? 'customize' : 'command',
  })
}

// --- the devices of the account, as a provider ---------------------------------------------------

/** The SwitchBot device types the app knows, by what they can do. */
const PLUGS = ['Plug', 'Plug Mini (US)', 'Plug Mini (JP)', 'Plug Mini (EU)', 'Relay Switch 1', 'Relay Switch 1PM', 'Bot']
const COLOR_LAMPS = ['Color Bulb', 'Strip Light', 'Strip Light 3', 'Floor Lamp']
const WHITE_LAMPS = ['Ceiling Light', 'Ceiling Light Pro', 'Color Bulb', 'Floor Lamp']
const SENSORS = ['Meter', 'MeterPlus', 'Meter Pro', 'Meter Pro(CO2)', 'WoIOSensor', 'Hub 2', 'Hub 3']

// The shades of white of the app as color temperatures, in kelvin.
const KELVIN: Record<string, number> = { warm_white: 2700, soft_white: 3000, white: 4000, daylight_white: 5500, cool_white: 6500 }

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(':')

/** A device of the list SwitchBot gives as the app shows it; null for one it cannot drive. */
export function toDevice(it: { deviceId: string; deviceName?: string; deviceType?: string }): Device | null {
  const type = it.deviceType ?? ''
  const lamp = COLOR_LAMPS.includes(type) || WHITE_LAMPS.includes(type)
  const sensor = SENSORS.includes(type)
  if (!lamp && !sensor && !PLUGS.includes(type)) return null
  return {
    applianceId: it.deviceId,
    entityId: it.deviceId,
    name: it.deviceName || type,
    category: lamp ? 'LIGHT' : sensor ? 'TEMPERATURE_SENSOR' : type === 'Bot' ? 'SWITCH' : 'SMARTPLUG',
    room: null,
    hasPower: !sensor,
    hasBrightness: lamp,
    isSensor: sensor,
    hasColor: COLOR_LAMPS.includes(type),
    hasColorTemperature: WHITE_LAMPS.includes(type),
  }
}

/** The state of a device from what SwitchBot says of it. */
export function toState(body: Record<string, any>): DeviceState {
  const state: DeviceState = emptyState()
  if (body.power != null) state.power = body.power === 'on'
  if (Number.isFinite(body.brightness)) state.brightness = body.brightness
  if (Number.isFinite(body.temperature)) state.temperature = body.temperature
  if (Number.isFinite(body.humidity)) state.humidity = Math.trunc(body.humidity)
  if (typeof body.color === 'string') state.colorName = COLOR_CHOICES.find((c) => rgbOf(c.rgb) === body.color)?.alexaName ?? null
  if (body.onlineStatus === 'offline') state.reachable = false
  return state
}

export const provider: Provider = {
  id: 'switchbot',
  linked: connected,
  async devices() {
    const body = await call('GET', '/devices')
    return (body.deviceList || []).map(toDevice).filter((d: Device | null) => d != null)
  },
  async states(ids) {
    const out: Record<string, DeviceState> = {}
    await Promise.all(ids.map(async (id) => {
      try {
        out[id] = toState(await call('GET', `/devices/${id}/status`))
      } catch {
        out[id] = { ...emptyState(), reachable: false }
      }
    }))
    return out
  },
  async control(id, command: Command) {
    const send = (name: string, parameter: unknown = 'default') =>
      call('POST', `/devices/${id}/commands`, { command: name, parameter, commandType: 'command' })
    switch (command.action) {
      case 'power': return void await send(command.on ? 'turnOn' : 'turnOff')
      case 'brightness': return void await send('setBrightness', Math.max(1, command.brightness))
      case 'color': {
        if (command.white) return void await send('setColorTemperature', KELVIN[command.color] ?? 4000)
        const choice = COLOR_CHOICES.find((c) => c.alexaName === command.color) ?? WHITE_CHOICES[2]
        return void await send('setColor', rgbOf(choice.rgb))
      }
    }
  },
}
