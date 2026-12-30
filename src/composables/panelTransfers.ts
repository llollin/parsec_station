import { watch, type Ref } from 'vue'
import { baseName, planDownload, planUpload, type RemoteFs } from '@/utils/remoteFs'
import { enqueue, hasJobs } from './transfers'
import type { FileEntry } from '@/components/sftp/FilePanel.vue'
import { open } from '@tauri-apps/plugin-dialog'

interface Panel {
  getSelected(): FileEntry[]
  clearSelection(): void
}

export function panelTransfers(fs: RemoteFs, local: Ref<Panel | undefined>, remote: Ref<Panel | undefined>,
  localPath: Ref<string>, remotePath: Ref<string>, busy: Ref<boolean>, refresh: () => void) {
  watch(() => hasJobs(fs.tabId), (active) => { if (!active) refresh() })

  function uploadPaths(paths: string[], dir: string | null) {
    if (busy.value || !paths.length || !('__TAURI_INTERNALS__' in window)) return false
    const to = dir ?? remotePath.value
    if (!to) return false
    enqueue(fs, 'upload', baseName(paths[0]), to, cancelled => planUpload(fs, paths, to, cancelled))
    return true
  }

  function uploadSelected() {
    const paths = local.value?.getSelected().map(e => e.path) ?? []
    if (uploadPaths(paths, null)) local.value?.clearSelection()
  }

  async function pickAndUpload(folders: boolean) {
    const to = remotePath.value
    const paths = await open({ multiple: true, directory: folders })
    if (paths && remote.value) uploadPaths(Array.isArray(paths) ? paths : [paths], to)
  }

  function downloadSelected() {
    const entries = remote.value?.getSelected() ?? []
    const to = localPath.value
    if (busy.value || !entries.length || !to || !('__TAURI_INTERNALS__' in window)) return
    enqueue(fs, 'download', entries[0].name, to, cancelled => planDownload(fs, entries, to, cancelled))
    remote.value?.clearSelection()
  }

  return { uploadPaths, uploadSelected, pickAndUpload, downloadSelected }
}
