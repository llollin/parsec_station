import { ref, shallowRef } from 'vue'
import type { RemoteProto } from '@/utils/remoteFs'
import type { FileEntry } from '@/components/sftp/FilePanel.vue'
import { EyeIcon, FilePenIcon, ExternalLinkIcon } from 'lucide-vue-next'
import { t } from '@/i18n'
import { openRemoteFile } from './remoteEdit'

export interface DocumentTarget {
  proto: RemoteProto
  tabId: string
  file: FileEntry
  preview: boolean
  refresh: () => void
}

export const currentDocument = shallowRef<DocumentTarget | null>(null)
export const documentDirty = ref(false)
export const documentSaving = ref(false)

export function showDocument(proto: RemoteProto, tabId: string, file: FileEntry, preview: boolean, refresh: () => void) {
  if (currentDocument.value || file.isDir) return
  currentDocument.value = { proto, tabId, file, preview, refresh }
}

export function documentMenu(proto: RemoteProto, tabId: string, file: FileEntry, refresh: () => void) {
  return [
    { label: t('editor.preview'), icon: EyeIcon, shortcut: 'F3', action: () => showDocument(proto, tabId, file, true, refresh) },
    { label: t('editor.edit'), icon: FilePenIcon, shortcut: 'F4', action: () => showDocument(proto, tabId, file, false, refresh) },
    { label: t('editor.external'), icon: ExternalLinkIcon, action: () => openRemoteFile(proto, tabId, file.path, file.name, 'edit') },
    { label: t('files.openDefault'), icon: ExternalLinkIcon, action: () => openRemoteFile(proto, tabId, file.path, file.name, 'open') },
  ]
}
