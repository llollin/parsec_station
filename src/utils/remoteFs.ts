import { invoke } from '@tauri-apps/api/core'
import type { FileEntry } from '@/components/sftp/FilePanel.vue'
import { joinPath } from '@/utils/path'

export type RemoteProto = 'sftp' | 'ftp'

/** The SFTP or FTP commands of one connection behind a common interface. */
export function remoteFs(proto: RemoteProto, tabId: string) {
  return {
    proto,
    tabId,
    list: (path: string) => invoke<FileEntry[]>(`${proto}_list_dir`, { tabId, path }),
    upload: (localPath: string, remotePath: string) => invoke(`${proto}_upload`, { tabId, localPath, remotePath }),
    download: (remotePath: string, localPath: string) => invoke(`${proto}_download`, { tabId, remotePath, localPath }),
    mkdir: (path: string) => invoke(`${proto}_mkdir`, { tabId, path }),
    remove: (path: string, isDir: boolean) => invoke(`${proto}_delete`, { tabId, path, isDir }),
    rename: (fromPath: string, toPath: string) => invoke(`${proto}_rename`, { tabId, fromPath, toPath }),
  }
}
export type RemoteFs = ReturnType<typeof remoteFs>

/** One step of a transfer queue: a file to copy or a folder to create. */
export interface TransferStep {
  name: string
  size: number
  isDir: boolean
  run: () => Promise<unknown>
}

interface WalkEntry { path: string; rel: string; isDir: boolean; size: number }

/** Remote paths always use `/`, whatever the local OS. */
export function joinRemote(dir: string, rel: string): string {
  return dir.replace(/\/+$/, '') + '/' + rel
}

export function remoteParent(path: string): string {
  const cleaned = path.replace(/\/+$/, '')
  const i = cleaned.lastIndexOf('/')
  return i <= 0 ? '/' : cleaned.slice(0, i)
}

export function baseName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path
}

/**
 * Steps that copy local files and folders (with everything inside) into a
 * remote folder. Folders are created before their contents; a folder that
 * already exists is fine.
 */
export async function planUpload(fs: RemoteFs, localPaths: string[], remoteDir: string, cancelled = () => false): Promise<TransferStep[]> {
  const steps: TransferStep[] = []
  for (const path of localPaths) {
    if (cancelled()) return []
    for (const w of await invoke<WalkEntry[]>('local_walk', { path })) {
      const target = joinRemote(remoteDir, w.rel)
      steps.push(w.isDir
        ? { name: w.rel, size: 0, isDir: true, run: () => fs.mkdir(target).catch(() => {}) }
        : { name: baseName(w.rel), size: w.size, isDir: false, run: () => fs.upload(w.path, target) })
    }
  }
  return steps
}

const MAX_DEPTH = 64

/** Steps that copy remote files and folders (recursively) into a local folder. */
export async function planDownload(fs: RemoteFs, entries: FileEntry[], localDir: string, cancelled = () => false): Promise<TransferStep[]> {
  const steps: TransferStep[] = []
  async function add(entry: FileEntry, dir: string, depth: number) {
    if (cancelled()) throw new Error('Cancelled')
    const target = joinPath(dir, entry.name)
    if (!entry.isDir) {
      steps.push({ name: entry.name, size: entry.size, isDir: false, run: () => fs.download(entry.path, target) })
      return
    }
    // Symlinked folders could point at their own parents
    if (depth > MAX_DEPTH) throw new Error(`Folders nested too deep: ${entry.path}`)
    steps.push({ name: entry.name, size: 0, isDir: true, run: () => invoke('local_mkdir', { path: target }).catch(() => {}) })
    for (const child of await fs.list(entry.path)) {
      if (child.name === '..' || child.name === '.') continue
      await add(child, target, depth + 1)
    }
  }
  for (const e of entries) {
    if (e.name !== '..') await add(e, localDir, 0)
  }
  return steps
}
