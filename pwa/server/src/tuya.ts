import { createCipheriv, createDecipheriv, createHash, createHmac, randomInt, randomUUID } from 'node:crypto'
import { str } from '../../shared/i18n.js'
import { COLOR_CHOICES, emptyState } from '../../shared/model.js'
import { currentUserId, getSecret, setSecret } from './db.ts'
import type { Command, Device, DeviceState, Provider } from './devices.ts'
import { HttpError, request } from './errors.ts'
import { qrRows } from './qr.ts'

// Tuya and Smart Life, signed in as Home Assistant does: the user gives the user code of the
// Smart Life app, scans a QR code with it, and the cloud gives a token for the account. The calls
// then go to the endpoint of the account, signed and encrypted (the way of tuya-device-sharing-sdk).
// The client id is the one Tuya gave Home Assistant: it may stop working if Tuya changes it.

const CLIENT_ID = 'HA_3y9q4ak7g4ephrvke'
const SCHEMA = 'haauthorize'
const LOGIN = 'https://apigw.iotbing.com'

type Account = {
  endpoint: string; terminalId: string; userCode: string; uid: string; username: string
  accessToken: string; refreshToken: string; expiresAt: number
}
type Pending = { qr: string; userCode: string }
/** The range of a numeric DP: what the device takes, from its specifications. */
type Range = { min: number; max: number; scale: number }
/** What a device of the app is made of: the codes of its DPs for each thing, with their ranges. */
type Spec = {
  power: string | null; bright: string | null; brightRange: Range; temp: string | null; tempRange: Range
  colour: string | null; colourV2: boolean; mode: string | null; temperature: string | null; temperatureScale: number
  humidity: string | null; humidityScale: number
}

const md5 = (s: string) => createHash('md5').update(s).digest('hex')

export const accountOf = () => getSecret<Account | null>('tuya', null)
export const connected = () => accountOf() != null
export const username = () => accountOf()?.username ?? ''

// --- signing in with the QR code ------------------------------------------------------------------

async function json(url: string, method: string) {
  const response = await request(url, { method })
  const body = await response.json().catch(() => null) as any
  if (!body) throw new HttpError(502, str('tuya_error', response.status))
  return body
}

/** Starts a sign-in for the [userCode] of the Smart Life app: the QR code to scan with it, as rows of modules. */
export async function startLogin(userCode: string): Promise<string[]> {
  const code = encodeURIComponent(userCode)
  const answer = await json(`${LOGIN}/v1.0/m/life/home-assistant/qrcode/tokens?clientid=${CLIENT_ID}&usercode=${code}&schema=${SCHEMA}`, 'POST')
  const qr = answer?.result?.qrcode
  if (!answer.success || !qr) throw new HttpError(400, str('tuya_refused', answer.msg || answer.code || ''))
  setSecret('tuya_pending', { qr, userCode })
  return qrRows(`tuyaSmart--qrLogin?token=${qr}`)
}

/** Whether the QR code was scanned and the sign-in accepted in the app; the account is kept when it was. */
export async function finishLogin(): Promise<boolean> {
  const pending = getSecret<Pending | null>('tuya_pending', null)
  if (!pending) throw new HttpError(400, str('tuya_not_connected'))
  const answer = await json(`${LOGIN}/v1.0/m/life/home-assistant/qrcode/tokens/${encodeURIComponent(pending.qr)}?clientid=${CLIENT_ID}&usercode=${encodeURIComponent(pending.userCode)}`, 'GET')
  if (!answer.success) return false
  const r = answer.result ?? {}
  setSecret('tuya', {
    endpoint: r.endpoint, terminalId: r.terminal_id, userCode: pending.userCode, uid: r.uid, username: r.username ?? '',
    accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: Number(answer.t ?? Date.now()) + Number(r.expire_time ?? 0) * 1000,
  })
  setSecret('tuya_pending', null)
  setSecret('tuya_specs', {})
  return true
}

export function disconnect() {
  const a = accountOf()
  if (a) call('POST', '/v1.0/m/token/terminal/expire', null, { accessToken: a.accessToken, terminalId: a.terminalId }).catch(() => {})
  setSecret('tuya', null)
  setSecret('tuya_pending', null)
  setSecret('tuya_specs', null)
}

// --- the signed and encrypted calls -----------------------------------------------------------------

const NONCE_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678'

/** AES-128-GCM as the SDK does it: base64 of the 12-character nonce, then base64 of the cipher text and its tag. */
export function encrypt(plain: string, secret: string, nonce = Array.from({ length: 12 }, () => NONCE_CHARS[randomInt(NONCE_CHARS.length)]).join('')) {
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(secret, 'utf8'), Buffer.from(nonce, 'utf8'))
  const sealed = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()])
  return Buffer.from(nonce, 'utf8').toString('base64') + sealed.toString('base64')
}

/** The answer of the cloud: one base64 block, the 12-byte nonce first, the tag last. */
export function decrypt(data: string, secret: string) {
  const raw = Buffer.from(data, 'base64')
  const decipher = createDecipheriv('aes-128-gcm', Buffer.from(secret, 'utf8'), raw.subarray(0, 12))
  decipher.setAuthTag(raw.subarray(raw.length - 16))
  return Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString('utf8')
}

/** The headers of a request and its AES key, for the request id [rid]. */
export function signing(rid: string, refreshToken: string, accessToken: string, t: number, encrypted: string[]) {
  const hashKey = md5(rid + refreshToken)
  const secret = createHmac('sha256', rid).update(hashKey).digest('hex').slice(0, 16)
  const headers: Record<string, string> = { 'X-appKey': CLIENT_ID, 'X-requestId': rid, 'X-sid': '', 'X-time': String(t) }
  if (accessToken) headers['X-token'] = accessToken
  const signed = ['X-appKey', 'X-requestId', 'X-sid', 'X-time', 'X-token']
    .filter((k) => headers[k]).map((k) => `${k}=${headers[k]}`).join('||') + encrypted.join('')
  headers['X-sign'] = createHmac('sha256', hashKey).update(signed).digest('hex')
  return { headers, secret }
}

// One renewal at a time for each account: each has its own token, in its own database.
const refreshing = new Map<number | null, Promise<void>>()

async function call(method: string, path: string, query: Record<string, string> | null = null, body: unknown = null, refresh = true, retried = false, bare = false): Promise<any> {
  let a = accountOf()
  if (!a) throw new HttpError(400, str('tuya_not_connected'))
  // The token is renewed a minute before it runs out.
  if (refresh && a.expiresAt - 60_000 < Date.now()) {
    const id = currentUserId()
    let renewal = refreshing.get(id)
    if (!renewal) {
      renewal = renew().finally(() => refreshing.delete(id))
      refreshing.set(id, renewal)
    }
    await renewal
    a = accountOf()!
  }
  const rid = randomUUID()
  const plainQuery = query && Object.keys(query).length ? JSON.stringify(query) : null
  const plainBody = body ? JSON.stringify(body) : null
  // The AES key depends on the request id and the refresh token only: the encrypted parts go in the signature.
  const key = signing(rid, a.refreshToken, a.accessToken, 0, []).secret
  const encQuery = plainQuery ? encrypt(plainQuery, key) : null
  const encBody = plainBody ? encrypt(plainBody, key) : null
  // [bare]: without the access token, the second way of renewing it (see renew).
  const { headers, secret } = signing(rid, a.refreshToken, bare ? '' : a.accessToken, Date.now(), [encQuery, encBody].filter((x) => x != null) as string[])
  const url = new URL(a.endpoint + path)
  if (encQuery) url.searchParams.set('encdata', encQuery)
  const response = await request(url.toString(), {
    method,
    headers: { ...headers, ...(encBody ? { 'Content-Type': 'application/json' } : {}) },
    body: encBody ? JSON.stringify({ encdata: encBody }) : undefined,
  })
  const answer = await response.json().catch(() => null) as any
  if (!response.ok || !answer) throw new HttpError(502, str('tuya_error', response.status))
  // A token Tuya calls expired before its time (1010): renewed once, then the call is tried again.
  if (!answer.success && String(answer.code) === '1010' && refresh && !retried) {
    console.warn(`Tuya: token rifiutato (1010) su ${path}, lo rinnovo`)
    // Only if no other call renewed it meanwhile: a second renewal would throw away the new token.
    const now = accountOf()
    if (now && now.accessToken === a.accessToken) setSecret('tuya', { ...now, expiresAt: 0 })
    return call(method, path, query, body, true, true)
  }
  if (!answer.success) throw new HttpError(502, str('tuya_refused', `${answer.code ?? ''} ${answer.msg ?? ''}`.trim()))
  if (typeof answer.result !== 'string') return answer.result
  const text = decrypt(answer.result, secret)
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function renew() {
  const a = accountOf()!
  const path = `/v1.0/m/token/${a.refreshToken}`
  let r: any
  try {
    try {
      // As the SDK does: signed with the access token, even an expired one.
      r = await call('GET', path, null, null, false)
    } catch (e) {
      if (!(e as Error).message.includes('1010')) throw e
      r = await call('GET', path, null, null, false, false, true)
    }
    // A token not saved would lose the account: the old one is kept unless the new one is whole.
    if (!r?.accessToken || !r?.refreshToken) throw new HttpError(502, str('tuya_refused', 'token'))
  } catch (e) {
    console.warn('Tuya: rinnovo del token non riuscito:', (e as Error).message)
    throw e
  }
  const expiresAt = Date.now() + Number(r.expireTime ?? 7200) * 1000
  setSecret('tuya', { ...a, uid: r.uid ?? a.uid, accessToken: r.accessToken, refreshToken: r.refreshToken, expiresAt })
  console.log(`Tuya: token rinnovato, scade alle ${new Date(expiresAt).toISOString()}`)
}

// --- the devices ----------------------------------------------------------------------------------

const LIGHTS = ['dj', 'dd', 'dc', 'xdd', 'fwd', 'tgq', 'tgkg']
const PLUGS = ['cz', 'pc']
const SENSORS = ['wsdcg', 'qxj', 'wkcz']

const first = (codes: Set<string>, ...wanted: string[]) => wanted.find((c) => codes.has(c)) ?? null

function range(values: unknown, fallback: Range): Range {
  try {
    const v = typeof values === 'string' ? JSON.parse(values) : values as any
    if (Number.isFinite(v?.max)) return { min: Number(v.min ?? 0), max: Number(v.max), scale: Number(v.scale ?? 0) }
  } catch {
    // The default of the kind of DP.
  }
  return fallback
}

/** What a device is made of, from the codes of its status and, when there, its specifications. */
export function specOf(status: { code: string }[], spec: { functions?: any[]; status?: any[] } | null): Spec {
  const codes = new Set(status.map((s) => s.code))
  const described = new Map<string, unknown>([...(spec?.status ?? []), ...(spec?.functions ?? [])].map((f) => [f.code, f.values]))
  const bright = first(codes, 'bright_value_v2', 'bright_value')
  const temp = first(codes, 'temp_value_v2', 'temp_value')
  const colour = first(codes, 'colour_data_v2', 'colour_data')
  const temperature = first(codes, 'va_temperature', 'temp_current')
  const humidity = first(codes, 'va_humidity', 'humidity_value')
  const v2 = (code: string | null) => !!code?.endsWith('_v2')
  return {
    power: first(codes, 'switch_led', 'switch_1', 'switch'),
    bright, brightRange: range(bright && described.get(bright), v2(bright) ? { min: 10, max: 1000, scale: 0 } : { min: 25, max: 255, scale: 0 }),
    temp, tempRange: range(temp && described.get(temp), v2(temp) ? { min: 0, max: 1000, scale: 0 } : { min: 0, max: 255, scale: 0 }),
    colour, colourV2: v2(colour) || colour === 'colour_data_v2', mode: first(codes, 'work_mode'),
    temperature, temperatureScale: range(temperature && described.get(temperature), { min: 0, max: 0, scale: temperature === 'va_temperature' ? 1 : 0 }).scale,
    humidity, humidityScale: range(humidity && described.get(humidity), { min: 0, max: 0, scale: 0 }).scale,
  }
}

/** The device the app shows for one of the cloud, or null for a kind it cannot drive. */
export function toDevice(d: { id: string; name?: string; category?: string }, s: Spec): Device | null {
  const sensor = SENSORS.includes(d.category ?? '') || (!s.power && s.temperature != null)
  if (!sensor && !s.power) return null
  const light = LIGHTS.includes(d.category ?? '') || s.bright != null
  return {
    applianceId: d.id, entityId: d.id, name: d.name || 'Tuya', room: null,
    category: sensor ? 'TEMPERATURE_SENSOR' : light ? 'LIGHT' : PLUGS.includes(d.category ?? '') ? 'SMARTPLUG' : 'SWITCH',
    hasPower: !sensor && s.power != null, hasBrightness: !sensor && s.bright != null, isSensor: sensor,
    hasColor: !sensor && s.colour != null, hasColorTemperature: !sensor && s.temp != null,
  }
}

const toPercent = (v: number, r: Range) => Math.round(((v - r.min) / Math.max(1, r.max - r.min)) * 100)
const fromPercent = (p: number, r: Range) => Math.round(r.min + (Math.max(1, Math.min(100, p)) / 100) * (r.max - r.min))
// The shades of white of the app on the warm-to-cool scale, from 0 to 1.
const WHITES: Record<string, number> = { warm_white: 0, soft_white: 0.25, white: 0.5, daylight_white: 0.75, cool_white: 1 }

/** The hue, the saturation and the value of a color of the app, on the scales of Tuya. */
export function hsv(hex: string, v2: boolean) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const top = v2 ? 1000 : 255
  return { h: Math.round((h * 60 + 360) % 360), s: Math.round((max ? d / max : 0) * top), v: Math.round(max * top) }
}

/** The state of a device from its status, a list of DP codes and values. */
export function toState(status: { code: string; value: unknown }[], s: Spec, online = true): DeviceState {
  const state = emptyState() as DeviceState
  const value = new Map(status.map((x) => [x.code, x.value]))
  if (s.power) state.power = value.get(s.power) === true
  if (s.bright && Number.isFinite(Number(value.get(s.bright)))) state.brightness = toPercent(Number(value.get(s.bright)), s.brightRange)
  if (s.temperature && Number.isFinite(Number(value.get(s.temperature)))) state.temperature = Number(value.get(s.temperature)) / 10 ** s.temperatureScale
  if (s.humidity && Number.isFinite(Number(value.get(s.humidity)))) state.humidity = Math.round(Number(value.get(s.humidity)) / 10 ** s.humidityScale)
  const mode = s.mode ? value.get(s.mode) : null
  if (mode === 'white' && s.temp && Number.isFinite(Number(value.get(s.temp)))) {
    const t = (Number(value.get(s.temp)) - s.tempRange.min) / Math.max(1, s.tempRange.max - s.tempRange.min)
    state.colorName = Object.entries(WHITES).reduce((best, w) => (Math.abs(w[1] - t) < Math.abs(best[1] - t) ? w : best))[0]
  } else if (mode === 'colour' && s.colour) {
    try {
      const c = JSON.parse(String(value.get(s.colour)))
      state.colorName = COLOR_CHOICES.find((choice) => Math.abs(hsv(choice.rgb, s.colourV2).h - Number(c.h)) <= 8)?.alexaName ?? null
    } catch {
      // A color the app has no name for.
    }
  }
  state.reachable = online
  return state
}

const specs = () => getSecret<Record<string, Spec>>('tuya_specs', {})

export const provider: Provider = {
  id: 'tuya',
  linked: connected,
  async devices() {
    const homes: { ownerId: unknown }[] = await call('GET', '/v1.0/m/life/users/homes') ?? []
    const known = specs()
    const out: Device[] = []
    for (const home of homes) {
      const list: any[] = await call('GET', '/v1.0/m/life/ha/home/devices', { homeId: String(home.ownerId) }) ?? []
      for (const d of list) {
        if (out.some((o) => o.entityId === d.id)) continue
        let spec: any = null
        try {
          spec = await call('GET', `/v1.1/m/life/${d.id}/specifications`)
        } catch {
          // The ranges of the kind of DP are used instead.
        }
        known[d.id] = specOf(d.status ?? [], spec)
        const device = toDevice(d, known[d.id])
        if (device) out.push(device)
      }
    }
    setSecret('tuya_specs', known)
    return out.sort((a, b) => a.name.localeCompare(b.name))
  },
  async states(ids) {
    const out: Record<string, DeviceState> = {}
    const known = specs()
    const list: any[] = await call('GET', '/v1.0/m/life/ha/devices/detail', { devIds: ids.join(',') }) ?? []
    for (const d of list) if (known[d.id]) out[d.id] = toState(d.status ?? [], known[d.id], d.online !== false)
    for (const id of ids) out[id] ??= { ...(emptyState() as DeviceState), reachable: false }
    return out
  },
  async control(id, command: Command) {
    const s = specs()[id]
    if (!s) throw new HttpError(404, str('quick_not_found'))
    const commands: { code: string; value: unknown }[] = []
    switch (command.action) {
      case 'power':
        if (s.power) commands.push({ code: s.power, value: command.on })
        break
      case 'brightness':
        if (s.bright) commands.push({ code: s.bright, value: fromPercent(command.brightness, s.brightRange) })
        break
      case 'color':
        if (s.power) commands.push({ code: s.power, value: true })
        if (command.white && s.temp) {
          if (s.mode) commands.push({ code: s.mode, value: 'white' })
          const r = s.tempRange
          commands.push({ code: s.temp, value: Math.round(r.min + (WHITES[command.color] ?? 0.5) * (r.max - r.min)) })
        } else if (s.colour) {
          if (s.mode) commands.push({ code: s.mode, value: 'colour' })
          const choice = COLOR_CHOICES.find((c) => c.alexaName === command.color) ?? COLOR_CHOICES[0]
          commands.push({ code: s.colour, value: JSON.stringify(hsv(choice.rgb, s.colourV2)) })
        }
        break
    }
    if (commands.length) await call('POST', `/v1.1/m/thing/${id}/commands`, null, { commands })
  },
}
