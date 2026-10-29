import type { Session, SessionGroup, SessionType } from '@/types'
import { SESSION_DEFAULTS } from '@/types'
import type { Macro } from '@/utils/macros'

/** Parsec's own export format. Secrets are never written to it. */
export const EXPORT_FORMAT = 'parsec-sessions'
export const EXPORT_VERSION = 1

export interface ImportResult {
  groups: SessionGroup[]
  /** Saved macros carried by the file (empty for MobaXterm imports) */
  macros: Macro[]
  /** Human-readable reasons for entries that could not be imported */
  skipped: string[]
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

export function exportSessions(groups: SessionGroup[], macros: Macro[] = []): string {
  return JSON.stringify({
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    groups: groups.map(sanitizeGroup),
    macros,
  }, null, 2)
}

/** Keeps only well-formed macro entries from an imported file. */
function normalizeMacros(raw: any): Macro[] {
  if (!Array.isArray(raw)) return []
  const macros: Macro[] = []
  for (const m of raw) {
    if (!m || typeof m.name !== 'string' || typeof m.text !== 'string') continue
    macros.push({
      id: newId('m'),
      name: m.name,
      text: m.text,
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

const SESSION_TYPES = Object.keys(SESSION_DEFAULTS) as SessionType[]

/** Old id → new id of every imported session, to fix up jump host references. */
type IdMap = Map<string, string>

function normalizeGroup(raw: any, skipped: string[], ids: IdMap): SessionGroup {
  const sessions: Session[] = []
  for (const s of Array.isArray(raw?.sessions) ? raw.sessions : []) {
    if (!s || typeof s.host !== 'string' || !SESSION_TYPES.includes(s.type)) {
      skipped.push(`"${s?.name ?? '?'}": unknown type or no host`)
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
    name: String(raw?.name || 'Imported'),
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
  if (!Array.isArray(groups)) throw new Error('Not a Parsec sessions file')
  const skipped: string[] = []
  const ids: IdMap = new Map()
  const result = groups.map(g => normalizeGroup(g, skipped, ids))
  // Point jump hosts at the re-numbered sessions; drop links to sessions not in the file
  forEachSession(result, s => {
    if (!s.jumpSessionId) return
    const mapped = ids.get(s.jumpSessionId)
    if (!mapped) skipped.push(`"${s.name}": its jump host isn't in the file — imported without it`)
    s.jumpSessionId = mapped
  })
  const macros = Array.isArray(data) ? [] : normalizeMacros(data?.macros)
  return { groups: result, macros, skipped }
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
    id: newId('g'), name: 'Imported from MobaXterm', expanded: true, sessions: [], children: [],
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
      skipped.push(`"${key}": ${MOBA_UNSUPPORTED[kind] ?? 'unknown'} sessions are not supported`)
      continue
    }
    const host = fields[1]?.trim()
    if (!host) { skipped.push(`"${key}": no host`); continue }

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
  throw new Error('Unrecognized file: expected a Parsec export or a MobaXterm sessions file')
}
