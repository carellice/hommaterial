import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as accounts from './accounts.ts'
import * as data from './db.ts'
import { HttpError } from './errors.ts'
import { INSTRUCTIONS, TOOLS } from './tools.ts'

// Claude on the phone, the web and the desktop reaches the home through a "custom connector": an
// MCP server that Anthropic's servers call over the internet. This is it, on a port of its own
// (MCP_PORT) that Tailscale Funnel makes public (casaos/claude.sh): it serves only the MCP endpoint
// and the OAuth sign-in, never the app. The sign-in is the D Home account, password and all.

const ACCESS_TTL = 60 * 60_000
const CODE_TTL = 5 * 60_000
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

// Who may be sent back the code: Claude, and the clients on the machine itself (Claude Code, the desktop
// app). A link made by someone else then cannot get a code for a home they do not own.
const REDIRECT_HOSTS = ['claude.ai', 'claude.com']
// Other AI clients the owner trusts: one domain per line in this file of the data folder, read at each
// registration so a new line works without a restart. Lines starting with # are comments.
const EXTRA_HOSTS_FILE = join(data.dataDir, 'mcp-redirect-hosts.txt')
const extraHosts = () => {
  try {
    return readFileSync(EXTRA_HOSTS_FILE, 'utf8').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'))
  } catch {
    return []
  }
}
export const redirectAllowed = (uri: string) => {
  try {
    const url = new URL(uri)
    if (url.protocol === 'https:') return [...REDIRECT_HOSTS, ...extraHosts()].some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

type Code = { userId: number; clientId: string; redirect: string; challenge: string; until: number }
const codes = new Map<string, Code>()

// --- helpers -------------------------------------------------------------------------------------

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

async function body(req: IncomingMessage): Promise<string> {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 1_000_000) throw new HttpError(413, 'Too large')
  }
  return text
}

/** The fields of a form or of a JSON body. */
async function fields(req: IncomingMessage): Promise<Record<string, string>> {
  const text = await body(req)
  if ((req.headers['content-type'] ?? '').includes('json')) {
    try {
      return JSON.parse(text || '{}')
    } catch {
      throw new HttpError(400, 'Bad JSON')
    }
  }
  return Object.fromEntries(new URLSearchParams(text))
}

/** The public address the client used: Funnel's name, in HTTPS; plain HTTP only on the machine itself. */
function origin(req: IncomingMessage): string {
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost').split(',')[0].trim()
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ? `http://${host}` : `https://${host}`
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

// --- sign-in attempts: the page is on the internet --------------------------------------------------

const LOCK_AFTER = 5
const LOCK_MS = 15 * 60_000
const failures = new Map<string, { count: number; since: number }>()

function locked(username: string): boolean {
  const f = failures.get(username.toLowerCase())
  if (!f || Date.now() - f.since > LOCK_MS) return false
  return f.count >= LOCK_AFTER
}

function failed(username: string) {
  const key = username.toLowerCase()
  const f = failures.get(key)
  failures.set(key, !f || Date.now() - f.since > LOCK_MS ? { count: 1, since: Date.now() } : { ...f, count: f.count + 1 })
}

// A few new clients an hour are plenty: each one is a row in the accounts.
const registrations: number[] = []

// --- the sign-in page --------------------------------------------------------------------------------

const WORDS = {
  it: {
    title: 'Collega a D Home', asks: '%s chiede di comandare la tua casa: dispositivi, telecomandi, timer e automazioni.',
    back: 'Dopo l\'accesso tornerai su %s.', user: 'Nome utente', password: 'Password', allow: 'Accedi e consenti',
    wrong: 'Nome utente o password sbagliati.', locked: 'Troppi tentativi: riprova tra 15 minuti.',
    revoke: 'Puoi scollegarlo quando vuoi da D Home, Impostazioni → Account → Claude.', bad: 'Richiesta di collegamento non valida',
  },
  en: {
    title: 'Connect to D Home', asks: '%s asks to control your home: devices, remotes, timers and automations.',
    back: 'After signing in you will go back to %s.', user: 'Username', password: 'Password', allow: 'Sign in and allow',
    wrong: 'Wrong username or password.', locked: 'Too many attempts: try again in 15 minutes.',
    revoke: 'You can disconnect it at any time from D Home, Settings → Account → Claude.', bad: 'Invalid connection request',
  },
}
const words = (req: IncomingMessage) => (String(req.headers['accept-language'] ?? '').toLowerCase().startsWith('it') ? WORDS.it : WORDS.en)

// formTo: where the sign-in sends the browser back; Chrome applies form-action to that redirect too.
function page(res: ServerResponse, status: number, html: string, formTo = '') {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${formTo}; frame-ancestors 'none'`,
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  })
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>D Home</title><style>body{font-family:system-ui,sans-serif;background:#FAF8FF;color:#1A1B21;max-width:420px;margin:auto;padding:24px;line-height:1.5}
input{display:block;width:100%;box-sizing:border-box;padding:14px;margin:6px 0 14px;border:1px solid #C5C6D0;border-radius:12px;font:inherit}
button{width:100%;background:#1A3FB0;color:#fff;border:0;padding:14px;border-radius:99px;font:inherit;font-weight:600}
.e{background:#FFDAD6;color:#410002;padding:10px 14px;border-radius:12px}.s{color:#5B5D72;font-size:.9em}</style></head><body>${html}</body></html>`)
}

function loginPage(req: IncomingMessage, res: ServerResponse, params: Record<string, string>, client: accounts.OAuthClient, error = '') {
  const w = words(req)
  const hidden = ['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource']
    .map((k) => `<input type="hidden" name="${k}" value="${escape(params[k] ?? '')}">`).join('')
  page(res, error ? 401 : 200, `<h1>${w.title}</h1><p>${w.asks.replace('%s', `<b>${escape(client.name)}</b>`)}</p>
${error ? `<p class="e">${escape(error)}</p>` : ''}<form method="post" action="/authorize">${hidden}
<label>${w.user}<input name="username" autocomplete="username" autocapitalize="none" required value="${escape(params.username ?? '')}"></label>
<label>${w.password}<input name="password" type="password" autocomplete="current-password" required></label>
<button>${w.allow}</button></form><p class="s">${w.back.replace('%s', escape(new URL(params.redirect_uri).host))} ${w.revoke}</p>`,
  // Our own origin by name too: a client that opens the sign-in in a sandboxed popup (Meta AI) gives the page
  // an opaque origin, which 'self' no longer matches.
  `${new URL(origin(req)).origin} ${new URL(params.redirect_uri).origin}`)
}

// --- OAuth ---------------------------------------------------------------------------------------

function metadata(req: IncomingMessage, res: ServerResponse) {
  const base = origin(req)
  send(res, 200, {
    issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`, revocation_endpoint: `${base}/revoke`,
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['home'],
  })
}

async function register(req: IncomingMessage, res: ServerResponse) {
  const now = Date.now()
  while (registrations.length && now - registrations[0] > 60 * 60_000) registrations.shift()
  if (registrations.length >= 20) return send(res, 429, { error: 'too_many_requests' })
  const meta = await fields(req) as any
  const redirects = (Array.isArray(meta.redirect_uris) ? meta.redirect_uris : []).map(String).slice(0, 10)
  if (!redirects.length || !redirects.every(redirectAllowed)) {
    console.warn(`MCP: registrazione rifiutata per "${String(meta.client_name ?? '?').slice(0, 100)}", redirect non ammessi: ${redirects.join(' ') || '(nessuno)'} — per accettarli aggiungi il dominio a ${EXTRA_HOSTS_FILE}`)
    return send(res, 400, { error: 'invalid_redirect_uri', error_description: 'Only Claude can be connected.' })
  }
  registrations.push(now)
  const client = accounts.addClient(String(meta.client_name ?? 'Claude').slice(0, 100), redirects)
  send(res, 201, {
    client_id: client.id, client_name: client.name, redirect_uris: client.redirects, client_id_issued_at: Math.floor(now / 1000),
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  })
}

async function authorize(req: IncomingMessage, res: ServerResponse, url: URL) {
  const params = req.method === 'POST' ? await fields(req) : Object.fromEntries(url.searchParams)
  const client = accounts.client(params.client_id ?? '')
  const w = words(req)
  // A wrong client or address is told here: sending anything to an unknown address would help whoever made the link.
  if (!client || !client.redirects.includes(params.redirect_uri ?? '') || params.code_challenge_method !== 'S256' || !params.code_challenge) {
    return page(res, 400, `<h1>${w.bad}</h1>`)
  }
  if (req.method !== 'POST') return loginPage(req, res, params, client)
  const username = String(params.username ?? '').slice(0, 100)
  if (locked(username)) return loginPage(req, res, params, client, w.locked)
  const user = accounts.login(username, String(params.password ?? '').slice(0, 300))
  if (!user) {
    failed(username)
    await new Promise((r) => setTimeout(r, 800))
    return loginPage(req, res, params, client, w.wrong)
  }
  failures.delete(username.toLowerCase())
  const code = randomBytes(32).toString('base64url')
  codes.set(code, { userId: user.id, clientId: client.id, redirect: params.redirect_uri, challenge: params.code_challenge, until: Date.now() + CODE_TTL })
  const back = new URL(params.redirect_uri)
  back.searchParams.set('code', code)
  if (params.state) back.searchParams.set('state', params.state)
  // A page that moves on, not a 302: Chrome checks form-action on every redirect after the form, and a
  // client's callback may redirect again elsewhere (Meta AI: agent.meta.ai → muse.ai). A refresh is a new navigation.
  const to = escape(back.toString())
  page(res, 200, `<meta http-equiv="refresh" content="0;url=${to}"><p><a href="${to}">${w.allow}</a></p>`)
}

function tokens(userId: number, clientId: string, refresh: string) {
  return { access_token: accounts.issueToken('access', userId, clientId, ACCESS_TTL), token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: 'home' }
}

async function token(req: IncomingMessage, res: ServerResponse) {
  const f = await fields(req)
  const grantError = (description: string) => send(res, 400, { error: 'invalid_grant', error_description: description })
  if (f.grant_type === 'authorization_code') {
    const code = codes.get(f.code ?? '')
    codes.delete(f.code ?? '')
    if (!code || code.until < Date.now()) return grantError('Code expired')
    if (code.clientId !== f.client_id || code.redirect !== f.redirect_uri) return grantError('Wrong client')
    if (!f.code_verifier || !same(s256(f.code_verifier), code.challenge)) return grantError('Wrong code_verifier')
    return send(res, 200, tokens(code.userId, code.clientId, accounts.issueToken('refresh', code.userId, code.clientId, null)))
  }
  if (f.grant_type === 'refresh_token') {
    const owner = accounts.tokenOwner('refresh', f.refresh_token ?? '')
    if (!owner || (f.client_id && f.client_id !== owner.clientId)) return grantError('Disconnected: connect again')
    return send(res, 200, tokens(owner.user.id, owner.clientId, f.refresh_token))
  }
  send(res, 400, { error: 'unsupported_grant_type' })
}

// --- MCP: JSON-RPC over HTTP POST, answered as plain JSON (the "Streamable HTTP" transport) ----------

/** The answer to one JSON-RPC request; undefined for a notification. */
export async function rpc(message: any, user: accounts.User): Promise<unknown> {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: message.id, result })
  const error = (code: number, text: string) => ({ jsonrpc: '2.0', id: message.id ?? null, error: { code, message: text } })
  if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') return error(-32600, 'Invalid request')
  if (message.id === undefined) return undefined
  switch (message.method) {
    case 'initialize': {
      const asked = String(message.params?.protocolVersion ?? '')
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0], capabilities: { tools: {} },
        serverInfo: { name: 'hommaterial', title: 'D Home', version: VERSION }, instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return reply({})
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === message.params?.name)
      if (!tool) return error(-32602, `Unknown tool ${message.params?.name}`)
      try {
        const result = await data.withUser(user.id, () => tool.run(message.params?.arguments ?? {}))
        return reply({ content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result) }] })
      } catch (e) {
        if (!(e instanceof HttpError)) console.error(e)
        return reply({ content: [{ type: 'text', text: (e as Error).message || 'Error' }], isError: true })
      }
    }
    default:
      return error(-32601, `Unknown method ${message.method}`)
  }
}

async function mcp(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'POST') return send(res, 405, undefined, { Allow: 'POST' })
  const bearer = /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ''))?.[1] ?? ''
  const owner = bearer ? accounts.tokenOwner('access', bearer) : null
  if (!owner) {
    return send(res, 401, { error: 'invalid_token' }, {
      'WWW-Authenticate': `Bearer resource_metadata="${origin(req)}/.well-known/oauth-protected-resource"`,
    })
  }
  let message
  try {
    message = JSON.parse(await body(req))
  } catch {
    return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
  const answer = Array.isArray(message)
    ? (await Promise.all(message.map((m) => rpc(m, owner.user)))).filter((it) => it !== undefined)
    : await rpc(message, owner.user)
  if (answer === undefined || (Array.isArray(answer) && !answer.length)) return send(res, 202, undefined)
  send(res, 200, answer)
}

// --- server --------------------------------------------------------------------------------------

let VERSION = '0'

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const path = url.pathname.replace(/\/+$/, '') || '/'
  try {
    if (req.method === 'OPTIONS') {
      return send(res, 204, undefined, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version' })
    }
    if (path.startsWith('/.well-known/oauth-protected-resource')) {
      return send(res, 200, { resource: `${origin(req)}/mcp`, authorization_servers: [origin(req)], bearer_methods_supported: ['header'], scopes_supported: ['home'] })
    }
    if (path.startsWith('/.well-known/oauth-authorization-server') || path.startsWith('/.well-known/openid-configuration')) return metadata(req, res)
    if (path === '/register' && req.method === 'POST') return await register(req, res)
    if (path === '/authorize') return await authorize(req, res, url)
    if (path === '/token' && req.method === 'POST') return await token(req, res)
    if (path === '/revoke' && req.method === 'POST') {
      accounts.revokeToken((await fields(req)).token ?? '')
      return send(res, 200, {})
    }
    if (path === '/mcp' || path === '/') return await mcp(req, res)
    send(res, 404, { error: 'not_found' })
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e)
    if (!res.headersSent) send(res, e instanceof HttpError ? e.status : 500, { error: (e as Error).message })
    else res.end()
  }
}

/** Opens the port for Claude, on the machine only: Tailscale Funnel brings the internet to it. */
export function start(port: number, version: string) {
  VERSION = version
  const host = process.env.MCP_HOST ?? '127.0.0.1'
  const server = createServer(handle)
  server.requestTimeout = 10 * 60_000
  server.listen(port, host, () => console.log(`D Home per Claude (MCP) su http://${host}:${port}/mcp`))
}
