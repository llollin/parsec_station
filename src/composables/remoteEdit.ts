import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { remoteFs, type RemoteProto } from '@/utils/remoteFs'
import { backendError } from '@/utils/backendError'
import { notify } from '@/utils/dialogs'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'
import { t } from '@/i18n'

/**
 * Remote files opened in local programs, MobaXterm-style: the file is
 * downloaded to a temporary copy, and every time the copy is saved it is
 * uploaded back over the same connection.
 */
interface OpenCopy { proto: RemoteProto; tabId: string; remotePath: string; name: string; uploading: boolean; again: boolean }

const copies = new Map<string, OpenCopy>()
let listening: Promise<unknown> | null = null

function ensureListener() {
  listening ??= listen<string>('local_file_changed', e => { void upload(e.payload) })
  return listening
}

/** Sidebar connections of SSH tabs are named `sb_<tab id>`. */
function tabIsOpen(tabId: string) {
  return useTabsStore().tabs.some(tab => tab.id === tabId || `sb_${tab.id}` === tabId)
}

async function upload(localPath: string) {
  const copy = copies.get(localPath)
  if (!copy) return
  // A save during an upload is sent once the current upload is done
  if (copy.uploading) { copy.again = true; return }
  copy.uploading = true
  const ui = useUiStore()
  try {
    do {
      copy.again = false
      await remoteFs(copy.proto, copy.tabId).upload(localPath, copy.remotePath)
    } while (copy.again)
    ui.toast(t('files.savedToServer', { name: copy.name }), 'success')
  } catch (e) {
    const error = backendError(e)
    // The tab is closed: later saves can't be delivered either. (While it is
    // open, "not found" may also mean the FTP connection is busy with a transfer)
    if (!tabIsOpen(copy.tabId)) {
      copies.delete(localPath)
      invoke('unwatch_local_file', { path: localPath }).catch(() => {})
      notify(t('files.editDetached', { name: copy.name, path: localPath }))
    } else {
      notify(t('files.saveBackFailed', { name: copy.name, error }))
    }
  } finally {
    copy.uploading = false
  }
}

/**
 * Downloads a remote file and opens it — in the configured editor (`edit`) or
 * with the program associated with its type (`open`). Changes saved to the
 * copy go back to the server.
 */
export async function openRemoteFile(proto: RemoteProto, tabId: string, remotePath: string, name: string, mode: 'edit' | 'open') {
  try {
    await ensureListener()
    const localPath = await invoke<string>('edit_temp_path', { name })
    await remoteFs(proto, tabId).download(remotePath, localPath)
    copies.set(localPath, { proto, tabId, remotePath, name, uploading: false, again: false })
    await invoke('watch_local_file', { path: localPath })
    await openLocalFile(localPath, mode)
  } catch (e) {
    notify(t('files.openFailed', { name, error: backendError(e) }))
  }
}

/** Opens a local file in the editor or with its associated program. */
export function openLocalFile(path: string, mode: 'edit' | 'open') {
  return mode === 'edit'
    ? invoke('open_in_editor', { path, editor: useSettingsStore().settings.editorPath || null })
    : invoke('open_local', { path })
}

/** Stops sending saves for files opened through a connection that has closed. */
export function forgetRemoteFiles(tabId: string) {
  for (const [path, copy] of copies) {
    if (copy.tabId !== tabId) continue
    copies.delete(path)
    invoke('unwatch_local_file', { path }).catch(() => {})
  }
}
