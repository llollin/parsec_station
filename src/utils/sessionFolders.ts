/**
 * The folder a tab was last working in, so a dropped connection can be put
 * back where it was after reconnecting. Kept in the WebView's local storage,
 * keyed by tab id. Restored tabs retain their ids across restarts. Closing a
 * tab explicitly removes its paths (see `forgetSessionFolders`).
 */

const STORAGE_KEY = 'parsec.sessionFolders'
/** Oldest entries are dropped beyond this — files are hard to lose, storage isn't */
const MAX_ENTRIES = 500

export interface SessionFolders {
  /** SSH terminal: folder of the remote shell */
  shell?: string
  /** SFTP/FTP file manager: current folder of the remote panel */
  remote?: string
  /** SFTP/FTP file manager: current folder of the local panel */
  local?: string
}

type FolderMap = Record<string, SessionFolders>

function readAll(): FolderMap {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved as FolderMap : {}
  } catch {
    return {}
  }
}

function writeAll(map: FolderMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch { /* storage unavailable — folders just won't be restored */ }
}

export function loadSessionFolders(tabId: string): SessionFolders {
  const saved = readAll()[tabId]
  return saved && typeof saved === 'object' ? saved : {}
}

/** Remembers one folder of a tab, keeping the others. */
export function rememberSessionFolder(tabId: string, key: keyof SessionFolders, path: string) {
  if (!path) return
  const all = readAll()
  const current = all[tabId] ?? {}
  if (current[key] === path) return
  const next: SessionFolders = { ...current, [key]: path }
  // Re-insert to the end: insertion order is what the size limit trims
  delete all[tabId]
  all[tabId] = next
  const ids = Object.keys(all)
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_ENTRIES))) delete all[old]
  writeAll(all)
}

export function forgetSessionFolders(tabId: string) {
  const all = readAll()
  if (!(tabId in all)) return
  delete all[tabId]
  writeAll(all)
}
