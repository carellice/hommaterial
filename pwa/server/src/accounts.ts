import { DatabaseSync } from 'node:sqlite'
import { rmSync } from 'node:fs'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { closeUser, dataDir, setMeta, userDir, withUser } from './db.ts'

// Family accounts: each one has its own Hommaterial (its own linked services, rooms, groups,
// timers...), reached with a username and a password. No email: the server lives at home. A new
// account needs the family code chosen at install time (INVITE_CODE), when there is one.

const db = new DatabaseSync(join(dataDir, 'accounts.db'))
db.exec('PRAGMA journal_mode = WAL;')
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  hash TEXT NOT NULL, createdAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY NOT NULL, userId INTEGER NOT NULL, createdAt INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS index_sessions_userId ON sessions (userId);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_clients (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, redirects TEXT NOT NULL, createdAt INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_tokens (
  hash TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, userId INTEGER NOT NULL, clientId TEXT NOT NULL,
  expiresAt INTEGER, createdAt INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS index_oauth_tokens_userId ON oauth_tokens (userId);
`)

export class AccountError extends Error {}

export type User = { id: number; username: string }

// --- server wide settings (the Web Push keys) -------------------------------------------------

export function getServerMeta(key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value ?? null
}

export function setServerMeta(key: string, value: string) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

// --- passwords --------------------------------------------------------------------------------

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, 64).toString('hex')}`
}

function passwordMatches(password: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$')
  if (!salt || !hash) return false
  const expected = Buffer.from(hash, 'hex')
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), expected.length)
  return timingSafeEqual(expected, actual)
}

function checkPassword(password: string) {
  if (password.length < 6) throw new AccountError('La password deve avere almeno 6 caratteri.')
  if (password.length > 200) throw new AccountError('Password troppo lunga.')
}

// --- accounts ---------------------------------------------------------------------------------

const userRow = (id: number) =>
  db.prepare('SELECT id, username, hash FROM users WHERE id = ?').get(id) as { id: number; username: string; hash: string } | undefined

export function userIds(): number[] {
  return (db.prepare('SELECT id FROM users ORDER BY id').all() as { id: number }[]).map((r) => Number(r.id))
}

const INVITE_CODE = (process.env.INVITE_CODE ?? '').trim()

/** Whether creating an account asks for the family code. */
export const inviteRequired = INVITE_CODE.length > 0

function inviteMatches(code: string): boolean {
  if (!inviteRequired) return true
  const a = Buffer.from(code.trim())
  const b = Buffer.from(INVITE_CODE)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function register(rawUsername: string, password: string, invite = ''): User {
  const username = rawUsername.trim()
  if (!inviteMatches(invite)) throw new AccountError('Il codice famiglia non è corretto: chiedilo a chi ha installato il server.')
  if (!/^[\p{L}\p{N}._-]{3,24}$/u.test(username)) {
    throw new AccountError('Il nome utente deve avere da 3 a 24 caratteri: lettere, numeri, punto, trattino o trattino basso.')
  }
  checkPassword(password)
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) throw new AccountError('Nome utente già usato, scegline un altro.')
  const id = Number(db.prepare('INSERT INTO users (username, hash, createdAt) VALUES (?, ?, ?)')
    .run(username, hashPassword(password), Date.now()).lastInsertRowid)
  // A new account never had Alexa: nothing of it to forget (db.ts, forgetAlexa).
  withUser(id, () => setMeta('alexa_gone', '1'))
  return { id, username }
}

export function login(username: string, password: string): User | null {
  const row = db.prepare('SELECT id, username, hash FROM users WHERE username = ?').get(username.trim()) as
    { id: number; username: string; hash: string } | undefined
  if (!row || !passwordMatches(password, row.hash)) return null
  return { id: Number(row.id), username: row.username }
}

export function changePassword(userId: number, current: string, password: string) {
  const row = userRow(userId)
  if (!row || !passwordMatches(current, row.hash)) throw new AccountError('La password attuale non è corretta.')
  checkPassword(password)
  db.prepare('UPDATE users SET hash = ? WHERE id = ?').run(hashPassword(password), userId)
}

/** Removes the account with all its data: the keys of its services, the choices, the history. */
export function deleteAccount(userId: number, password: string) {
  const row = userRow(userId)
  if (!row || !passwordMatches(password, row.hash)) throw new AccountError('La password non è corretta.')
  db.prepare('DELETE FROM sessions WHERE userId = ?').run(userId)
  db.prepare('DELETE FROM oauth_tokens WHERE userId = ?').run(userId)
  db.prepare('DELETE FROM users WHERE id = ?').run(userId)
  closeUser(userId)
  rmSync(userDir(userId), { recursive: true, force: true })
}

// --- sessions ---------------------------------------------------------------------------------

export function startSession(userId: number): string {
  const token = randomBytes(32).toString('hex')
  db.prepare('INSERT INTO sessions (token, userId, createdAt) VALUES (?, ?, ?)').run(token, userId, Date.now())
  return token
}

export function sessionUser(token: string | undefined): User | null {
  if (!token) return null
  const row = db.prepare('SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.userId WHERE s.token = ?').get(token) as
    { id: number; username: string } | undefined
  return row ? { id: Number(row.id), username: row.username } : null
}

export function endSession(token: string) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

// --- OAuth: what Claude (or another MCP client) is let in with, see oauth.ts ------------------
// Only the hashes of the tokens are kept: a copy of the data folder lets nobody in.

export type OAuthClient = { id: string; name: string; redirects: string[] }

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

export function addClient(name: string, redirects: string[]): OAuthClient {
  const id = randomBytes(16).toString('hex')
  db.prepare('INSERT INTO oauth_clients (id, name, redirects, createdAt) VALUES (?, ?, ?, ?)').run(id, name, JSON.stringify(redirects), Date.now())
  return { id, name, redirects }
}

export function client(id: string): OAuthClient | null {
  const row = db.prepare('SELECT id, name, redirects FROM oauth_clients WHERE id = ?').get(id) as { id: string; name: string; redirects: string } | undefined
  return row ? { id: row.id, name: row.name, redirects: JSON.parse(row.redirects) } : null
}

/** A new token of [kind] ("access" or "refresh") for the account; [ttl] in milliseconds, null for no end. */
export function issueToken(kind: string, userId: number, clientId: string, ttl: number | null): string {
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  db.prepare('DELETE FROM oauth_tokens WHERE expiresAt IS NOT NULL AND expiresAt < ?').run(now)
  db.prepare('INSERT INTO oauth_tokens (hash, kind, userId, clientId, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sha256(token), kind, userId, clientId, ttl == null ? null : now + ttl, now)
  return token
}

/** The account and the client a valid token of [kind] belongs to. */
export function tokenOwner(kind: string, token: string): { user: User; clientId: string } | null {
  const row = db.prepare(`SELECT u.id, u.username, t.clientId, t.expiresAt FROM oauth_tokens t JOIN users u ON u.id = t.userId
    WHERE t.hash = ? AND t.kind = ?`).get(sha256(token), kind) as { id: number; username: string; clientId: string; expiresAt: number | null } | undefined
  if (!row || (row.expiresAt != null && row.expiresAt < Date.now())) return null
  return { user: { id: Number(row.id), username: row.username }, clientId: row.clientId }
}

export const revokeToken = (token: string) => db.prepare('DELETE FROM oauth_tokens WHERE hash = ?').run(sha256(token))

/** The clients the account let in, with when the first was; for the settings. */
export function connections(userId: number): { name: string; since: number }[] {
  return (db.prepare(`SELECT c.name, MIN(t.createdAt) AS since FROM oauth_tokens t JOIN oauth_clients c ON c.id = t.clientId
    WHERE t.userId = ? AND t.kind = 'refresh' GROUP BY c.id ORDER BY since`).all(userId) as { name: string; since: number }[])
    .map((r) => ({ name: r.name, since: Number(r.since) }))
}

/** Signs every client out of the account: they must be connected again, with the password. */
export function revokeAll(userId: number) {
  db.prepare('DELETE FROM oauth_tokens WHERE userId = ?').run(userId)
}
