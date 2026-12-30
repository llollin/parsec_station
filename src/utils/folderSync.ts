import { invoke } from '@tauri-apps/api/core'
import type { FileEntry } from '@/components/sftp/FilePanel.vue'
import type { Direction } from '@/composables/transfers'
import type { RemoteFs, TransferStep } from './remoteFs'
import { joinRemote, remoteParent } from './remoteFs'
import { joinPath, parentOf } from './path'
import { t } from '@/i18n'

type Listing = (path: string) => Promise<FileEntry[]>
export interface SyncRow {
  relative: string
  action: 'create' | 'replace' | 'unknown' | 'skip'
  source: FileEntry
  target?: FileEntry
  local: string
  remote: string
  parents: string[]
}

function portable(name: string) {
  return !!name && !/[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name)
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)
}

function byName(entries: FileEntry[]) {
  const map = new Map<string, FileEntry | null>()
  for (const entry of entries) {
    const key = entry.name.normalize().toLowerCase()
    map.set(key, map.has(key) ? null : entry)
  }
  return map
}

/** One-way, non-deleting comparison. Null in a name map means an ambiguous match. */
export async function compareFolders(fs: RemoteFs, local: string, remote: string, direction: Direction,
  cancelled = () => false, listLocal: Listing = path => invoke('local_list_dir', { path })) {
  const result: SyncRow[] = []
  const up = direction === 'upload'
  async function visit(left: string, right: string, prefix: string, parents: string[], depth: number) {
    if (cancelled()) throw new Error('Cancelled')
    if (depth > 64) throw new Error(t('manager.depth'))
    const missing = parents.length > 0
    const [a, b] = await Promise.all([
      missing && !up ? [] : listLocal(left),
      missing && up ? [] : fs.list(right),
    ])
    const entries = up ? a : b
    const sources = byName(entries)
    const targets = byName(up ? b : a)
    for (const source of entries) {
      if (cancelled()) throw new Error('Cancelled')
      const name = source.name
      if (name === '.' || name === '..') continue
      const key = name.normalize().toLowerCase()
      const target = targets.get(key)
      const row: SyncRow = { relative: prefix + name, source, target: target ?? undefined, parents,
        local: joinPath(left, name), remote: joinRemote(right, name), action: 'create' }
      if (!portable(name) || !sources.get(key) || source.isSymlink || target === null
        || (target && (target.name !== name || target.isSymlink || target.isDir !== source.isDir))) {
        result.push({ ...row, action: 'skip' })
        continue
      }
      if (source.isDir) {
        const dirs = target ? parents : [...parents, up ? row.remote : row.local]
        const before = result.length
        await visit(row.local, row.remote, row.relative + '/', dirs, depth + 1)
        if (!target && before === result.length) result.push(row)
      } else {
        if (target) {
          const known = source.modified != null && target.modified != null
          if (known && source.size === target.size && source.modified === target.modified) continue
          row.action = !known && source.size === target.size ? 'unknown' : 'replace'
        }
        result.push(row)
      }
    }
  }
  await visit(local, remote, '', [], 0)
  return result
}

function signature(row: SyncRow) {
  return JSON.stringify([row.action, row.parents, row.source.isDir, row.source.size, row.source.modified,
    row.target?.size, row.target?.modified])
}

// A cancelled transfer can remove its partial copy. Stage replacements in
// the same directory so an interrupted copy leaves the old file intact.
async function replaceFile(fs: RemoteFs, up: boolean, row: SyncRow, cancelled: () => boolean) {
  const name = '.parsec-' + crypto.randomUUID()
  if (!up) {
    const dir = parentOf(row.local)
    if (!dir) throw new Error(t('manager.changed'))
    const temp = joinPath(dir, name)
    try {
      await fs.download(row.remote, temp)
      if (cancelled()) throw new Error('Cancelled')
      await invoke('local_rename', { fromPath: temp, toPath: row.local })
    } catch (error) {
      await invoke('local_delete_file', { path: temp }).catch(() => {})
      throw error
    }
    return
  }

  const temp = joinRemote(remoteParent(row.remote), name)
  const backup = temp + '.bak'
  try {
    await fs.upload(row.local, temp)
    if (cancelled()) throw new Error('Cancelled')
    if (fs.proto === 'sftp' && row.target?.permissions != null) {
      await invoke('sftp_chmod', { tabId: fs.tabId, paths: [temp], mode: row.target.permissions & 0o777 })
    }
    if (cancelled()) throw new Error('Cancelled')
    // Some SFTP servers refuse a rename onto an existing path.
    await fs.rename(row.remote, backup)
    try {
      await fs.rename(temp, row.remote)
    } catch (error) {
      await fs.rename(backup, row.remote).catch(() => {
        throw new Error(t('manager.backup', { path: backup }))
      })
      throw error
    }
  } catch (error) {
    await fs.remove(temp, false).catch(() => {})
    throw error
  }
  await fs.remove(backup, false).catch(() => {
    throw new Error(t('manager.backup', { path: backup }))
  })
}

/** Validate the preview against a new listing before the first write. */
export function syncSteps(fs: RemoteFs, direction: Direction, selected: SyncRow[], fresh: SyncRow[], cancelled = () => false): TransferStep[] {
  const current = new Map(fresh.map(row => [row.relative, row]))
  const steps: TransferStep[] = []
  const dirs = new Set<string>()
  const up = direction === 'upload'
  function mkdir(path: string) {
    if (dirs.has(path)) return
    dirs.add(path)
    steps.push({ name: path, isDir: true, size: 0,
      run: () => up ? fs.mkdir(path) : invoke('local_mkdir', { path }) })
  }
  for (const original of selected) {
    const row = current.get(original.relative)
    if (!row || row.action === 'skip' || signature(row) !== signature(original)) throw new Error(t('manager.changed'))
    row.parents.forEach(mkdir)
    if (row.source.isDir) mkdir(up ? row.remote : row.local)
    else steps.push({ name: row.relative, isDir: false, size: row.source.size,
      run: () => row.target ? replaceFile(fs, up, row, cancelled)
        : up ? fs.upload(row.local, row.remote) : fs.download(row.remote, row.local) })
  }
  return steps
}
