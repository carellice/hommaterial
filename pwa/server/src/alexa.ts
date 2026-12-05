import { createHash, randomBytes } from 'node:crypto'
import { str } from '../../shared/i18n.js'
import { emptyState } from '../../shared/model.js'
import { currentUserId, getSecret, setSecret } from './db.ts'
import type { Command, Device, DeviceState, Provider } from './devices.ts'
import { HttpError, request } from './errors.ts'

// Alexa as its own app speaks to it, for the devices of the home linked to it (lights, plugs,
// switches, sensors of any brand). Optional: only the accounts that link it use it. The user signs
// in on the page of Amazon; the server gets only the code in the final address, trades it for a
// refresh token and keeps that, never the password. Undocumented API, as alexa-remote uses it.

/** Amazon always signs the Alexa app in on amazon.com, whatever the account's marketplace. */
const LOGIN_DOMAIN = 'amazon.com'

/** The national Amazon sites an Alexa account can belong to. */
export const MARKETPLACES = [
  { domain: 'amazon.it', locale: 'it-IT' },
  { domain: 'amazon.de', locale: 'de-DE' },
  { domain: 'amazon.fr', locale: 'fr-FR' },
  { domain: 'amazon.es', locale: 'es-ES' },
  { domain: 'amazon.co.uk', locale: 'en-GB' },
  { domain: 'amazon.com', locale: 'en-US' },
]

type Market = (typeof MARKETPLACES)[number]

// Amazon only issues tokens to clients that identify as its own Alexa app.
const APP_VERSION = '2.2.651540.0'
const USER_AGENT = `AmazonWebView/Amazon Alexa/${APP_VERSION}/iOS/18.3.1/iPhone`
const APP_NAME = 'Hommaterial'
const DEVICE_TYPE = 'A2IVLV5VM2W81'

const DEVICES_QUERY = `query Endpoints { endpoints { items {
  friendlyName
  displayCategories { primary { value } }
  legacyAppliance { applianceId entityId isEnabled capabilities }
} } }`

// Echo and Fire TV devices also report a power capability but are not home devices.
const VOICE_DEVICE_CATEGORY = 'ALEXA_VOICE_ENABLED'

// The keys avoid the "alexa_" prefix that db.ts (forgetAlexa) once cleared.
type Account = { refresh: string; marketplace: string }
type Attempt = { deviceId: string; frc: string; mapMd: string; verifier: string; url: string; marketplace: string }
type Session = { cookie: string; csrf: string }
type Answer = { status: number; cookies: string[]; body: string }

const hex = (bytes: Buffer) => bytes.toString('hex')
const base64Url = (bytes: Buffer) => bytes.toString('base64url')

export const accountOf = () => getSecret<Account | null>('alexa', null)
export const connected = () => accountOf() != null
const market = (domain = accountOf()?.marketplace): Market => MARKETPLACES.find((m) => m.domain === domain) ?? MARKETPLACES[0]
/** The Amazon site of the linked account, shown in the settings. */
export const marketplace = () => (connected() ? market().domain : '')

function parseCookies(lines: string[]): Record<string, string> {
  const jar: Record<string, string> = {}
  for (const line of lines) {
    const pair = line.split(';')[0]
    const i = pair.indexOf('=')
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim()
  }
  return jar
}

const cookieHeader = (jar: Record<string, string>) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')

/** One request to Amazon, without following redirects: their cookies matter. */
async function call(url: string, method: string, headers: Record<string, string>, body: string | null = null): Promise<Answer> {
  const response = await request(url, { method, headers, body: body ?? undefined, redirect: 'manual' })
  return { status: response.status, cookies: response.headers.getSetCookie(), body: await response.text() }
}

// --- sign-in -----------------------------------------------------------------------------------

/** A new sign-in on the Amazon site [domain]: the page to open and the cookies it wants (the Android WebView sets them). */
export function startLogin(domain: string): Attempt {
  if (!MARKETPLACES.some((m) => m.domain === domain)) throw new HttpError(400, str('something_wrong'))
  const mapMd = JSON.stringify({
    device_user_dictionary: [],
    device_registration_data: { software_version: '1' },
    app_identifier: { app_version: APP_VERSION, bundle_id: 'com.amazon.echo' },
  })
  // Hex of an upper-case hex serial, followed by hex("#" + DEVICE_TYPE).
  const deviceId = hex(Buffer.from(hex(randomBytes(16)).toUpperCase())) + hex(Buffer.from(`#${DEVICE_TYPE}`))
  const verifier = base64Url(randomBytes(32))
  const challenge = base64Url(createHash('sha256').update(verifier).digest())
  const enc = encodeURIComponent
  const url = `https://www.${LOGIN_DOMAIN}/ap/signin` +
    `?openid.return_to=${enc(`https://www.${LOGIN_DOMAIN}/ap/maplanding`)}` +
    '&openid.assoc_handle=amzn_dp_project_dee_ios' +
    `&openid.identity=${enc('http://specs.openid.net/auth/2.0/identifier_select')}` +
    '&pageId=amzn_dp_project_dee_ios' +
    '&accountStatusPolicy=P1' +
    `&openid.claimed_id=${enc('http://specs.openid.net/auth/2.0/identifier_select')}` +
    '&openid.mode=checkid_setup' +
    `&openid.ns.oa2=${enc(`http://www.${LOGIN_DOMAIN}/ap/ext/oauth/2`)}` +
    `&openid.oa2.client_id=${enc(`device:${deviceId}`)}` +
    `&openid.ns.pape=${enc('http://specs.openid.net/extensions/pape/1.0')}` +
    '&openid.oa2.response_type=code' +
    `&openid.ns=${enc('http://specs.openid.net/auth/2.0')}` +
    '&openid.pape.max_auth_age=0' +
    '&openid.oa2.scope=device_auth_access' +
    '&openid.oa2.code_challenge_method=S256' +
    `&openid.oa2.code_challenge=${challenge}` +
    `&language=${market(domain).locale.replace('-', '_')}`
  const attempt = {
    deviceId, frc: randomBytes(313).toString('base64'), mapMd: Buffer.from(mapMd).toString('base64'), verifier, url, marketplace: domain,
  }
  setSecret('alexaAttempt', attempt)
  return attempt
}

/** The authorization code in the final address of the sign-in, or the code itself when pasted alone. */
export function codeIn(landing: string): string {
  const value = landing.trim()
  try {
    return new URL(value).searchParams.get('openid.oa2.authorization_code') ?? ''
  } catch {
    return value
  }
}

/** Trades the code of the final address for a long-lived refresh token, and keeps it only if Alexa then answers. */
export async function finishLogin(landing: string) {
  const attempt = getSecret<Attempt | null>('alexaAttempt', null)
  if (!attempt) throw new HttpError(400, str('alexa_restart'))
  const code = codeIn(landing)
  if (!code) throw new HttpError(400, str('alexa_no_code'))
  const cookies = { frc: attempt.frc, 'map-md': attempt.mapMd }
  const body = {
    requested_extensions: ['device_info', 'customer_info'],
    cookies: { domain: `.${LOGIN_DOMAIN}`, website_cookies: Object.entries(cookies).map(([Name, Value]) => ({ Name, Value })) },
    registration_data: {
      domain: 'Device', app_version: APP_VERSION, device_type: DEVICE_TYPE, device_name: `%FIRST_NAME%'s%DUPE_STRATEGY_1ST%${APP_NAME}`,
      os_version: '18.3.1', device_serial: hex(randomBytes(16)), device_model: 'iPhone', app_name: APP_NAME, software_version: '1',
    },
    auth_data: {
      client_id: attempt.deviceId, authorization_code: code, code_verifier: attempt.verifier, code_algorithm: 'SHA-256', client_domain: 'DeviceLegacy',
    },
    user_context_map: { frc: attempt.frc },
    requested_token_type: ['bearer', 'mac_dms', 'website_cookies'],
  }
  const response = await call(`https://api.${LOGIN_DOMAIN}/auth/register`, 'POST', {
    'User-Agent': USER_AGENT,
    'Accept-Language': market(attempt.marketplace).locale,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Cookie: cookieHeader(cookies),
    'x-amzn-identity-auth-domain': `api.${LOGIN_DOMAIN}`,
  }, JSON.stringify(body))
  let refresh: string | undefined
  try {
    refresh = JSON.parse(response.body)?.response?.success?.tokens?.bearer?.refresh_token
  } catch {
    // Told below, with the status of the answer.
  }
  if (!refresh) throw new HttpError(400, str('alexa_refused', response.status))
  const before = accountOf()
  setSecret('alexa', { refresh, marketplace: attempt.marketplace })
  setSecret('alexaSession', null)
  try {
    await session(true)
  } catch (e) {
    setSecret('alexa', before)
    throw e
  }
  setSecret('alexaAttempt', null)
}

export function disconnect() {
  for (const key of ['alexa', 'alexaSession', 'alexaAttempt', 'alexaEntities']) setSecret(key, null)
}

const refreshing = new Map<number, Promise<Session>>()

/** The web session the Alexa API wants, made from the refresh token when missing or stale. */
async function session(forceRefresh = false): Promise<Session> {
  const saved = getSecret<Session | null>('alexaSession', null)
  if (!forceRefresh && saved) return saved
  // Callers that find the session stale together wait for one renewal.
  const id = currentUserId() ?? 0
  let pending = refreshing.get(id)
  if (!pending) {
    pending = exchangeForSession().finally(() => refreshing.delete(id))
    refreshing.set(id, pending)
  }
  return pending
}

async function exchangeForSession(): Promise<Session> {
  const account = accountOf()
  if (!account) throw new HttpError(400, str('alexa_not_connected'))
  const m = market()
  const host = `alexa.${m.domain}`
  const form = new URLSearchParams({
    'di.os.name': 'iOS', app_version: APP_VERSION, domain: `.${m.domain}`, source_token: account.refresh,
    requested_token_type: 'auth_cookies', source_token_type: 'refresh_token', 'di.hw.version': 'iPhone',
    'di.sdk.version': '6.12.4', app_name: APP_NAME, 'di.os.version': '16.6',
  })
  const exchange = await call(`https://www.${m.domain}/ap/exchangetoken/cookies`, 'POST', {
    'User-Agent': USER_AGENT,
    'Accept-Language': m.locale,
    Accept: '*/*',
    'Content-Type': 'application/x-www-form-urlencoded',
    'x-amzn-identity-auth-domain': `api.${m.domain}`,
  }, form.toString())
  let cookies: { Name: string; Value: string }[] | undefined
  try {
    cookies = JSON.parse(exchange.body)?.response?.tokens?.cookies?.[`.${m.domain}`]
  } catch {
    // Told below.
  }
  if (!Array.isArray(cookies)) {
    // The token is kept: a new sign-in replaces it, and a passing refusal heals by itself.
    if (exchange.status === 400 || exchange.status === 401) throw new HttpError(401, str('alexa_login_again'))
    throw new HttpError(502, str('alexa_error', exchange.status))
  }
  const jar: Record<string, string> = {}
  for (const c of cookies) jar[c.Name] = c.Value
  // Any authenticated Alexa page hands out the csrf cookie the API requires.
  const page = await call(`https://${host}/api/language`, 'GET', {
    'User-Agent': USER_AGENT, Accept: '*/*', Referer: `https://${host}/spa/index.html`, Origin: `https://${host}`, Cookie: cookieHeader(jar),
  })
  Object.assign(jar, parseCookies(page.cookies))
  if (!jar.csrf) throw new HttpError(502, str('alexa_unexpected'))
  const fresh = { cookie: cookieHeader(jar), csrf: jar.csrf }
  setSecret('alexaSession', fresh)
  return fresh
}

// --- the API -------------------------------------------------------------------------------------

async function api(method: string, path: string, body: unknown = null): Promise<any> {
  const host = `alexa.${market().domain}`
  let current = await session()
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call(`https://${host}${path}`, method, {
      'User-Agent': USER_AGENT,
      Accept: 'application/json; charset=utf-8',
      'Accept-Language': market().locale,
      Referer: `https://${host}/spa/index.html`,
      Origin: `https://${host}`,
      csrf: current.csrf,
      Cookie: current.cookie,
      ...(body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
    }, body ? JSON.stringify(body) : null)
    // The web session lasts a few days; the first 401 just means it needs renewing.
    if (response.status === 401 && attempt === 0) {
      current = await session(true)
      continue
    }
    if (response.status === 401) throw new HttpError(401, str('alexa_login_again'))
    if (response.status < 200 || response.status >= 300) throw new HttpError(502, str('alexa_error', response.status))
    if (!response.body.trim()) return {}
    try {
      return JSON.parse(response.body)
    } catch {
      throw new HttpError(502, str('alexa_unexpected'))
    }
  }
  throw new HttpError(502, str('alexa_unexpected'))
}

/** The devices of an answer of the endpoints query, each in its Alexa room; [entities] gets the id each is commanded by. */
export function toDevices(endpoints: any, groups: any, entities: Record<string, string> = {}): Device[] {
  const roomOf: Record<string, string> = {}
  for (const group of groups?.applianceGroups ?? []) {
    for (const id of group.applianceIds ?? []) if (!(id in roomOf)) roomOf[id] = group.name
  }
  const items = endpoints?.data?.endpoints?.items
  if (!Array.isArray(items)) throw new HttpError(502, str('alexa_unexpected'))
  const list: Device[] = []
  for (const item of items) {
    const appliance = item.legacyAppliance
    if (!appliance?.applianceId || appliance.isEnabled === false) continue
    const interfaces = new Set((appliance.capabilities ?? []).map((c: { interfaceName: string }) => c.interfaceName))
    const category = item.displayCategories?.primary?.value || 'OTHER'
    const device: Device = {
      // The provider's own id is the applianceId: states are asked by it.
      applianceId: appliance.applianceId,
      entityId: appliance.applianceId,
      name: item.friendlyName || '',
      category,
      room: roomOf[appliance.applianceId] ?? null,
      hasPower: interfaces.has('Alexa.PowerController'),
      hasBrightness: interfaces.has('Alexa.BrightnessController'),
      isSensor: interfaces.has('Alexa.TemperatureSensor'),
      hasColor: interfaces.has('Alexa.ColorController'),
      hasColorTemperature: interfaces.has('Alexa.ColorTemperatureController'),
    }
    if (category === VOICE_DEVICE_CATEGORY || !(device.hasPower || device.isSensor)) continue
    entities[appliance.applianceId] = appliance.entityId || appliance.applianceId
    list.push(device)
  }
  return list.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
}

/** The states of an answer of /api/phoenix/state, by applianceId. */
export function toStates(response: any): Record<string, DeviceState> {
  const result: Record<string, DeviceState> = {}
  for (const entry of response?.deviceStates ?? []) {
    const state = emptyState() as DeviceState
    for (const raw of entry.capabilityStates ?? []) {
      // Each capability arrives as a JSON document encoded inside a string.
      let cap
      try {
        cap = typeof raw === 'string' ? JSON.parse(raw) : raw
      } catch {
        continue
      }
      switch (cap?.name) {
        case 'powerState': state.power = cap.value === 'ON'; break
        case 'brightness': state.brightness = Number(cap.value); break
        case 'temperature': state.temperature = cap.value?.value ?? null; break
        case 'relativeHumidity': state.humidity = Math.trunc(Number(cap.value)); break
        case 'colorProperties': state.colorName = cap.value?.name || null; break
        default: break
      }
    }
    if (entry.entity?.entityId) result[entry.entity.entityId] = state
  }
  for (const error of response?.errors ?? []) {
    const id = error.entity?.entityId
    if (id) result[id] = { ...(emptyState() as DeviceState), reachable: false }
  }
  return result
}

/** What Alexa wants for [command]. */
export function parametersOf(command: Command): Record<string, unknown> {
  switch (command.action) {
    case 'power': return { action: command.on ? 'turnOn' : 'turnOff' }
    case 'brightness': return { action: 'setBrightness', brightness: Math.round(Math.min(100, Math.max(0, command.brightness))) }
    case 'color': return command.white
      ? { action: 'setColorTemperature', colorTemperatureName: command.color }
      : { action: 'setColor', colorName: command.color }
  }
}

export const provider: Provider = {
  id: 'alexa',
  linked: connected,
  async devices() {
    const [endpoints, groups] = await Promise.all([api('POST', '/nexus/v1/graphql', { query: DEVICES_QUERY }), api('GET', '/api/phoenix/group')])
    const entities: Record<string, string> = {}
    const list = toDevices(endpoints, groups, entities)
    setSecret('alexaEntities', entities)
    return list
  },
  async states(ids) {
    if (!ids.length) return {}
    return toStates(await api('POST', '/api/phoenix/state', { stateRequests: ids.map((entityId) => ({ entityId, entityType: 'APPLIANCE' })) }))
  },
  async control(id, command) {
    const entityId = getSecret<Record<string, string>>('alexaEntities', {})[id] ?? id
    const response = await api('PUT', '/api/phoenix/state', { controlRequests: [{ entityId, entityType: 'APPLIANCE', parameters: parametersOf(command) }] })
    const error = response.errors?.[0]
    if (error) {
      throw new HttpError(502, ['ENDPOINT_UNREACHABLE', 'NO_SUCH_ENDPOINT'].includes(error.code)
        ? str('alexa_unreachable') : str('alexa_command_refused', error.code))
    }
  },
}
