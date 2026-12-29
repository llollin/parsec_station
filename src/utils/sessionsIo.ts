import type { Session, SessionGroup, SessionType } from '@/types'
import { SESSION_DEFAULTS } from '@/types'
import type { Macro } from '@/utils/macros'
import { t } from '@/i18n'

/** Parsec's own export format. Secrets are never written to it. */
export const EXPORT_FORMAT = 'parsec-sessions'
export const EXPORT_VERSION = 1

export interface ImportResult {
  groups: SessionGroup[]
  /** Passwords in the file, still locked with the export password */
  secrets?: EncryptedSecrets
  /** Saved macros carried by the file (empty for MobaXterm imports) */
  macros: Macro[]
  /** Human-readable reasons for entries that could not be imported */
  skipped: string[]
  /** File id → new id of each imported session (Parsec files) */
  ids?: Map<string, string>
}

let idSeq = 0
function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${(idSeq++).toString(36)}`
}

// ── Export ────────────────────────────────────────────────────────────────

function sanitizeSession(s: Session): Session {
  const { password: _pw, status: _st, ...rest } = s
  const copy: Session = { ...rest, status: 'idle' }
  if (copy.rdpOptions) {
    const { gatewayPassword: _gw, ...rdp } = copy.rdpOptions
    copy.rdpOptions = rdp
  }
  return copy
}

function sanitizeGroup(g: SessionGroup): SessionGroup {
  return {
    ...g,
    sessions: g.sessions.map(sanitizeSession),
    children: (g.children ?? []).map(sanitizeGroup),
  }
}

/**
 * Sessions keep their ids in the file (re-numbered on import), so the
 * optional encrypted `secrets` block can refer to them.
 */
export function exportSessions(groups: SessionGroup[], macros: Macro[] = [], secrets?: EncryptedSecrets): string {
  return JSON.stringify({
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    groups: groups.map(sanitizeGroup),
    // Machine-local links and keyboard bindings never come from an imported file.
    macros: macros.map(({ filePath: _path, shortcut: _key, ...macro }) => macro),
    ...(secrets ? { secrets } : {}),
  }, null, 2)
}

// ── Passwords in exports ───────────────────────────────────────────────────
// Encrypted with a password the user picks: AES-256-GCM, key from PBKDF2-SHA256.

export interface SessionSecrets { password?: string; gatewayPassword?: string }
export interface EncryptedSecrets { kdf: 'pbkdf2-sha256'; iterations: number; salt: string; iv: string; data: string }

const KDF_ITERATIONS = 600_000

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromB64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Passwords of every session that has one, by session id */
export function collectSecrets(groups: SessionGroup[]): Record<string, SessionSecrets> {
  const out: Record<string, SessionSecrets> = {}
  forEachSession(groups, s => {
    const gatewayPassword = s.rdpOptions?.gatewayPassword
    if (s.password || gatewayPassword) out[s.id] = { password: s.password || undefined, gatewayPassword: gatewayPassword || undefined }
  })
  return out
}

export async function encryptSecrets(secrets: Record<string, SessionSecrets>, password: string): Promise<EncryptedSecrets> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, KDF_ITERATIONS)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(secrets)))
  return { kdf: 'pbkdf2-sha256', iterations: KDF_ITERATIONS, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) }
}

/** Throws WrongPasswordError when the password doesn't open the block. */
export async function decryptSecrets(enc: EncryptedSecrets, password: string): Promise<Record<string, SessionSecrets>> {
  const key = await deriveKey(password, fromB64(enc.salt), enc.iterations)
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(enc.iv) as BufferSource }, key, fromB64(enc.data) as BufferSource)
  } catch {
    throw new WrongPasswordError()
  }
  return JSON.parse(new TextDecoder().decode(plain))
}

export class WrongPasswordError extends Error {
  constructor() { super('Wrong password') }
}

/**
 * Puts decrypted passwords into the imported sessions. Sessions were
 * re-numbered on import: `ids` maps the file's ids to the new ones.
 */
export function applySecrets(result: ImportResult, secrets: Record<string, SessionSecrets>) {
  const byNewId = new Map<string, SessionSecrets>()
  for (const [oldId, sec] of Object.entries(secrets)) {
    const newId = result.ids?.get(oldId)
    if (newId) byNewId.set(newId, sec)
  }
  forEachSession(result.groups, s => {
    const sec = byNewId.get(s.id)
    if (!sec) return
    if (sec.password) s.password = sec.password
    if (sec.gatewayPassword && s.rdpOptions) s.rdpOptions = { ...s.rdpOptions, gatewayPassword: sec.gatewayPassword }
  })
}

/** Keeps only well-formed macro entries from an imported file. */
function normalizeMacros(raw: any, ids: IdMap): Macro[] {
  if (!Array.isArray(raw)) return []
  const macros: Macro[] = []
  for (const m of raw) {
    if (!m || typeof m.name !== 'string' || typeof m.text !== 'string') continue
    macros.push({
      id: newId('m'),
      name: m.name,
      text: m.text,
      ...(m.shell === 'sh' || m.shell === 'bash' ? { shell: m.shell } : {}),
      ...(typeof m.folder === 'string' ? { folder: m.folder.trim() } : {}),
      ...(m.parameters === true ? { parameters: true } : {}),
      ...(m.sessionId !== undefined ? { sessionId: ids.get(m.sessionId) ?? '' } : {}),
      sendEnter: m.sendEnter !== false,
    })
  }
  return macros
}

// ── Decoding ──────────────────────────────────────────────────────────────

/**
 * UTF-8 if the bytes are valid UTF-8, otherwise the ANSI code page matching the
 * UI language — MobaXterm writes its files in the system ANSI encoding.
 */
export function decodeImportFile(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    const cyrillic = /^(ru|uk|be|bg|sr|mk|kk)\b/i.test(navigator.language)
    return new TextDecoder(cyrillic ? 'windows-1251' : 'windows-1252').decode(bytes)
  }
}

// ── Parsec JSON ───────────────────────────────────────────────────────────

function isEncryptedSecrets(v: any): v is EncryptedSecrets {
  return !!v && typeof v === 'object' && v.kdf === 'pbkdf2-sha256'
    && typeof v.salt === 'string' && typeof v.iv === 'string' && typeof v.data === 'string'
    && Number.isInteger(v.iterations) && v.iterations > 0 && v.iterations <= 10_000_000 // a crafted file can't hang the app
}

const SESSION_TYPES = Object.keys(SESSION_DEFAULTS) as SessionType[]

/** Old id → new id of every imported session, to fix up jump host references. */
type IdMap = Map<string, string>

function normalizeGroup(raw: any, skipped: string[], ids: IdMap): SessionGroup {
  const sessions: Session[] = []
  for (const s of Array.isArray(raw?.sessions) ? raw.sessions : []) {
    if (!s || typeof s.host !== 'string' || !SESSION_TYPES.includes(s.type)) {
      skipped.push(t('io.skipUnknown', { name: s?.name ?? '?' }))
      continue
    }
    const session = sanitizeSession({ ...s, id: newId('s'), status: 'idle' })
    if (typeof s.id === 'string') ids.set(s.id, session.id)
    session.name = String(s.name || s.host)
    session.port = Number(s.port) || SESSION_DEFAULTS[s.type as SessionType]
    sessions.push(session)
  }
  return {
    id: raw?.id === 'favorites' ? 'favorites' : newId('g'),
    name: String(raw?.name || t('io.importedFolder')),
    ...(typeof raw?.color === 'string' ? { color: raw.color } : {}),
    ...(typeof raw?.icon === 'string' ? { icon: raw.icon } : {}),
    expanded: raw?.expanded !== false,
    sessions,
    children: (Array.isArray(raw?.children) ? raw.children : []).map((c: any) => normalizeGroup(c, skipped, ids)),
  }
}

function forEachSession(groups: SessionGroup[], fn: (s: Session) => void) {
  for (const g of groups) {
    g.sessions.forEach(fn)
    forEachSession(g.children ?? [], fn)
  }
}

function parseParsecJson(text: string): ImportResult {
  const data = JSON.parse(text)
  // Our export format, or a raw sessions.json (a bare array of groups)
  const groups = Array.isArray(data) ? data : data?.format === EXPORT_FORMAT ? data.groups : null
  if (!Array.isArray(groups)) throw new Error(t('io.notParsec'))
  const skipped: string[] = []
  const ids: IdMap = new Map()
  const result = groups.map(g => normalizeGroup(g, skipped, ids))
  // Point jump hosts at the re-numbered sessions; drop links to sessions not in the file
  forEachSession(result, s => {
    if (!s.jumpSessionId) return
    const mapped = ids.get(s.jumpSessionId)
    if (!mapped) skipped.push(t('io.skipJump', { name: s.name }))
    s.jumpSessionId = mapped
  })
  const macros = Array.isArray(data) ? [] : normalizeMacros(data?.macros, ids)
  const secrets = !Array.isArray(data) && isEncryptedSecrets(data?.secrets) ? data.secrets : undefined
  return { groups: result, macros, skipped, secrets, ids }
}

// ── MobaXterm (.mxtsessions / MobaXterm.ini) ──────────────────────────────

// Session kind is the first %-separated field after "#<icon>#"
const MOBA_TYPES: Record<string, SessionType> = {
  '0': 'ssh',
  '1': 'telnet',
  '4': 'rdp',
  '5': 'vnc',
  '6': 'ftp',
  '7': 'sftp',
}
const MOBA_UNSUPPORTED: Record<string, string> = {
  '2': 'Rlogin', '3': 'XDMCP', '8': 'Serial', '9': 'File', '10': 'Shell',
  '11': 'Browser', '12': 'Mosh', '13': 'S3', '14': 'WSL',
}

function parseMoba(text: string): ImportResult {
  const root: SessionGroup = {
    id: newId('g'), name: t('io.mobaFolder'), expanded: true, sessions: [], children: [],
  }
  const skipped: string[] = []

  function folder(path: string): SessionGroup {
    let g = root
    for (const name of path.split('\\').map(p => p.trim()).filter(Boolean)) {
      let child = g.children!.find(c => c.name === name)
      if (!child) {
        child = { id: newId('g'), name, expanded: false, sessions: [], children: [] }
        g.children!.push(child)
      }
      g = child
    }
    return g
  }

  let inBookmarks = false
  let current = root
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.startsWith('[')) {
      inBookmarks = /^\[Bookmarks(_\d+)?\]$/i.test(line)
      current = root
      continue
    }
    if (!inBookmarks || !line.includes('=')) continue

    const eq = line.indexOf('=')
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    if (key === 'SubRep') { current = folder(value); continue }
    if (key === 'ImgNum' || !value.startsWith('#')) continue

    const fields = (value.split('#')[2] ?? '').split('%')
    const kind = fields[0]
    const type = MOBA_TYPES[kind]
    if (!type) {
      skipped.push(t('io.skipUnsupported', { name: key, kind: MOBA_UNSUPPORTED[kind] ?? t('io.unknownKind') }))
      continue
    }
    const host = fields[1]?.trim()
    if (!host) { skipped.push(t('io.skipNoHost', { name: key })); continue }

    current.sessions.push({
      id: newId('s'),
      name: key,
      type,
      host,
      port: Number(fields[2]) || SESSION_DEFAULTS[type],
      username: type === 'telnet' || type === 'vnc' ? undefined : (fields[3] || undefined),
      authMode: 'password',
      status: 'idle',
    })
  }

  // Drop folders that ended up empty (e.g. only unsupported sessions)
  function prune(g: SessionGroup): boolean {
    g.children = (g.children ?? []).filter(prune)
    return g.sessions.length > 0 || g.children.length > 0
  }
  prune(root)
  return { groups: root.sessions.length || root.children!.length ? [root] : [], macros: [], skipped }
}

// ── Entry point ───────────────────────────────────────────────────────────

export function parseImport(text: string): ImportResult {
  const trimmed = text.trimStart()
  // JSON object, or a JSON array of objects ("[Bookmarks]" also starts with "[")
  if (/^(\{|\[\s*[{\]])/.test(trimmed)) return parseParsecJson(trimmed)
  if (/^\[Bookmarks/im.test(text)) return parseMoba(text)
  throw new Error(t('io.unrecognized'))
}
