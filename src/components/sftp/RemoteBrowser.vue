<template>
  <div class="rbrowser">
    <!-- No browsable connection -->
    <div v-if="!source" class="rbrowser__placeholder">
      <FolderOpenIcon :size="32" />
      <i18n-t keypath="transfer.noSource" tag="p" scope="global"><template #br><br /></template></i18n-t>
    </div>

    <template v-else>
      <!-- Connection header -->
      <div class="rbrowser__head">
        <span class="rbrowser__dot" :class="`dot--${source.tab.status}`" />
        <span class="rbrowser__title" :title="source.tab.title">{{ source.tab.title }}</span>
        <button
          v-if="source.isSidebar"
          class="rbrowser__follow"
          :class="{ 'rbrowser__follow--on': settings.followTerminalFolder }"
          :title="t('files.followTerminal')"
          @click="settings.followTerminalFolder = !settings.followTerminalFolder"
        >
          <FolderSyncIcon :size="13" />
        </button>
        <span class="rbrowser__badge" :class="`badge--${source.proto}`">{{ source.proto.toUpperCase() }}</span>
      </div>

      <!-- Connecting / error overlay for sidebar SSH sftp session -->
      <div v-if="connState === 'connecting'" class="rbrowser__state">
        <div class="rbrowser__spinner" /> {{ t('transfer.connecting') }}
      </div>
      <div v-else-if="connState === 'error'" class="rbrowser__state rbrowser__state--err">
        <AlertCircleIcon :size="20" />
        <span>{{ connError || t('terminal.connectionFailed') }}</span>
        <button class="rbrowser__retry" @click="reload(true)">{{ t('common.retry') }}</button>
      </div>

      <!-- File panel -->
      <template v-else>
        <FilePanel show-parent
          ref="panelRef"
          :label="source.proto === 'ftp' ? t('transfer.remoteFtp') : t('transfer.remote')"
          :path="path"
          :entries="entries"
          :loading="loading"
          :error="listError"
          :active="true"
          :os-drop-id="`sidebar:${source.sessionId}`"
          :menu="remoteMenu"
          @os-drop="(paths, dir) => uploadPaths(paths, dir)"
          @open="e => openRemoteFile(source!.proto, source!.sessionId, e.path, e.name, 'edit')"
          @navigate="navigate"
          @refresh="() => reload()"
          @mkdir="openMkdir"
          @focus="() => {}"
        />

        <!-- Action bar -->
        <div class="rbrowser__actions">
          <button class="rbrowser__abtn" :title="t('transfer.downloadSelectedShort')" :disabled="busy" @click="downloadSelected">
            <DownloadIcon :size="13" />
          </button>
          <button class="rbrowser__abtn" :title="t('transfer.uploadFiles')" :disabled="busy" @click="uploadFiles(false)">
            <UploadIcon :size="13" />
          </button>
          <div class="rbrowser__sep" />
          <button class="rbrowser__abtn" :title="t('common.rename')" :disabled="busy" @click="renameSelected">
            <PencilIcon :size="13" />
          </button>
          <button class="rbrowser__abtn rbrowser__abtn--danger" :title="t('common.delete')" :disabled="busy" @click="deleteSelected">
            <Trash2Icon :size="13" />
          </button>
        </div>

        <!-- Transfer progress -->
        <div v-if="transfer" class="rbrowser__progress">
          <span class="rbrowser__progress-name">
            {{ transfer.direction === 'upload' ? '↑' : '↓' }} {{ transfer.name }}
          </span>
          <div class="rbrowser__progress-bar">
            <div class="rbrowser__progress-fill" :style="{ width: transferPct + '%' }" />
          </div>
          <span v-if="transfer.count > 1" class="rbrowser__progress-count">{{ transfer.index }}/{{ transfer.count }}</span>
          <button class="rbrowser__progress-cancel" :title="t('transfer.cancelTransfer')" @click="cancelTransfer">
            <XIcon :size="11" />
          </button>
        </div>
      </template>
    </template>

    <PermissionsDialog
      v-if="permsTarget"
      :names="permsTarget.map(e => e.name).join(', ')"
      :mode="permsTarget[0].permissions ?? 0o644"
      @submit="commitPerms"
      @cancel="permsTarget = null"
    />

    <!-- New folder dialog -->
    <InputDialog
      v-if="mkdirOpen"
      :title="t('transfer.newRemoteFolder')"
      :placeholder="t('transfer.folderName')"
      :okLabel="t('common.create')"
      @submit="commitMkdir"
      @cancel="mkdirOpen = false"
    />

    <!-- Rename dialog -->
    <InputDialog
      v-if="renameTarget"
      :title="t('common.rename')"
      :initial="renameTarget.name"
      :selectAll="true"
      :okLabel="t('common.rename')"
      @submit="commitRename"
      @cancel="renameTarget = null"
    />

    <!-- Keyboard-interactive auth prompt (sidebar SSH session) -->
    <InputDialog
      v-if="kbdPrompt"
      :type="kbdPrompt.echo ? 'text' : 'password'"
      :trim="false"
      :title="t('terminal.authTitle', { host: kbdPrompt.canSave ? source?.tab.host : kbdPrompt.label })"
      :placeholder="kbdPrompt.canSave ? t('common.password') : t('transfer.response')"
      :okLabel="t('terminal.authenticate')"
      @submit="submitKbd"
      @cancel="cancelKbd"
    >
      <label v-if="kbdPrompt.canSave" class="cred-save-password">
        <input v-model="savePassword" type="checkbox" />
        {{ t('common.savePassword') }}
      </label>
    </InputDialog>
  </div>
</template>

<script setup lang="ts">
import { confirmDialog, notify } from '@/utils/dialogs'
import { useSessionsStore } from '@/stores/sessions'
import { buildSshConfig, isSshPasswordPrompt } from '@/utils/sshConfig'
import { backendError } from '@/utils/backendError'
import { useI18n } from 'vue-i18n'
import { ref, computed, watch, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import {
  FolderOpenIcon, AlertCircleIcon, DownloadIcon, UploadIcon, PencilIcon, Trash2Icon,
  FolderSyncIcon, XIcon, FilePenIcon, ExternalLinkIcon, CopyIcon, FolderUpIcon, FolderPlusIcon, RefreshCwIcon, ShieldIcon,
} from 'lucide-vue-next'
import FilePanel from './FilePanel.vue'
import type { FileEntry } from './FilePanel.vue'
import InputDialog from '@/components/common/InputDialog.vue'
import PermissionsDialog from './PermissionsDialog.vue'
import type { MenuItem } from '@/components/common/ContextMenu.vue'
import { useTabsStore } from '@/stores/tabs'
import { useSettingsStore } from '@/stores/settings'
import { useUiStore } from '@/stores/ui'
import { remoteFs, planUpload, planDownload, joinRemote, remoteParent, type TransferStep } from '@/utils/remoteFs'
import { loadSessionFolders, rememberSessionFolder } from '@/utils/sessionFolders'
import { isDeadSession } from '@/utils/deadSession'
import { openRemoteFile, forgetRemoteFiles } from '@/composables/remoteEdit'
import type { Tab } from '@/types'

const tabs = useTabsStore()
const { settings } = useSettingsStore()
const ui = useUiStore()
const { t } = useI18n()
const hasTauri = '__TAURI_INTERNALS__' in window

type Proto = 'sftp' | 'ftp'
interface Source { tab: Tab; proto: Proto; sessionId: string; isSidebar: boolean }

// Active connection the sidebar can browse. SSH → dedicated sidebar SFTP session.
const source = computed<Source | null>(() => {
  const tb = tabs.activeTab
  if (!tb) return null
  if (tb.type === 'sftp') return { tab: tb, proto: 'sftp', sessionId: tb.id, isSidebar: false }
  if (tb.type === 'ftp')  return { tab: tb, proto: 'ftp',  sessionId: tb.id, isSidebar: false }
  if (tb.type === 'ssh' && tb.status === 'connected')
    return { tab: tb, proto: 'sftp', sessionId: `sb_${tb.id}`, isSidebar: true }
  return null
})

const panelRef = ref<InstanceType<typeof FilePanel>>()
const path     = ref('')
const entries  = ref<FileEntry[]>([])
const loading  = ref(false)
const listError = ref('')
const busy     = ref(false)

// sidebar SSH-sftp session lifecycle
const connState = ref<'idle' | 'connecting' | 'connected' | 'error'>('connected')
const connError = ref('')
const sbConnected = new Set<string>()   // tab ids whose sb_ session is live

// transfer + auth
const transfer = ref<{ name: string; transferred: number; total: number; direction: 'upload' | 'download'; index: number; count: number } | null>(null)
let cancelRequested = false
const transferPct = computed(() =>
  !transfer.value || !transfer.value.total ? 0
    : Math.round((transfer.value.transferred / transfer.value.total) * 100))

const sessions = useSessionsStore()
const savePassword = ref(false)
const kbdPrompt = ref<{
  id: string; label: string; echo: boolean; canSave: boolean
  remember: (answer: string) => void
} | null>(null)
let unlistenKbd: UnlistenFn | null = null
let unlistenProgress: UnlistenFn | null = null

// dialogs
const mkdirOpen    = ref(false)
const renameTarget = ref<FileEntry | null>(null)

function fsOf(s: Source) {
  return remoteFs(s.proto, s.sessionId)
}

// ── connection (only for sidebar SSH sessions) ─────────────────────────────────

async function ensureSidebarSession(s: Source, force = false): Promise<boolean> {
  if (!s.isSidebar || !hasTauri) return true
  const baseId = s.tab.id
  if (!force && sbConnected.has(baseId)) return true
  sbConnected.delete(baseId)

  connState.value = 'connecting'
  connError.value = ''
  cleanupConnListeners()

  let passwordToSave: string | undefined
  unlistenKbd = await listen<{ prompts: { prompt: string; echo: boolean }[] }>(
    `ssh_keyboard_${s.sessionId}`,
    ({ payload: { prompts } }) => {
      if (source.value?.sessionId !== s.sessionId) return
      passwordToSave = undefined
      savePassword.value = false
      kbdPrompt.value = {
        id: s.sessionId,
        label: backendError(prompts[0]?.prompt ?? '').replace(/:?\s*$/, '') || t('common.password'),
        echo: !!prompts[0]?.echo,
        canSave: s.tab.authMode !== 'key' && isSshPasswordPrompt(prompts)
          && sessions.allSessions.some(item => item.id === s.tab.sessionId),
        remember: answer => { passwordToSave = answer },
      }
    },
  )
  listenProgress(s)

  try {
    await invoke('sftp_connect', {
      tabId: s.sessionId,
      config: buildSshConfig(s.tab),
    })
    if (passwordToSave) {
      sessions.updateSession(s.tab.sessionId, { password: passwordToSave })
      s.tab.password = passwordToSave
      passwordToSave = undefined
    }
    sbConnected.add(baseId)
    connState.value = 'connected'
    return true
  } catch (err) {
    connState.value = 'error'
    connError.value = backendError(err) || t('terminal.connectionFailed')
    return false
  }
}

async function submitKbd(answer: string) {
  const prompt = kbdPrompt.value
  kbdPrompt.value = null
  if (!prompt) return
  if (prompt.canSave && savePassword.value) prompt.remember(answer)
  await invoke('ssh_keyboard_response', { tabId: prompt.id, answers: [answer] })
}
function cancelKbd() {
  const prompt = kbdPrompt.value
  kbdPrompt.value = null
  if (prompt) invoke('ssh_keyboard_response', { tabId: prompt.id, answers: [] }).catch(() => {})
}

// SFTP/FTP tabs have their own listeners; this one only feeds the sidebar's bar
async function listenProgress(s: Source) {
  unlistenProgress?.()
  unlistenProgress = await listen<{ transferred: number; total: number }>(
    `${s.proto}_progress_${s.sessionId}`,
    (e) => { if (transfer.value) transfer.value = { ...transfer.value, ...e.payload } },
  )
}

function cleanupConnListeners() {
  cancelKbd()
  unlistenKbd?.(); unlistenKbd = null
  unlistenProgress?.(); unlistenProgress = null
}

// ── listing ─────────────────────────────────────────────────────────────────

async function reload(reconnect = false) {
  const s = source.value
  if (!s) return
  if (s.isSidebar) {
    const ok = await ensureSidebarSession(s, reconnect)
    if (!ok) return
  } else {
    connState.value = 'connected'
    listenProgress(s)
  }
  if (!path.value) {
    // Back to the folder of the previous session of this tab, if it still exists
    const remembered = settings.restoreFolder ? loadSessionFolders(s.tab.id).remote : undefined
    path.value = remembered ?? await homeDir(s).catch(() => '/')
  }
  await list()
  // The remembered folder may be gone (unmounted, deleted): fall back to home
  const home = await homeDir(s).catch(() => '/')
  if (listError.value && home && home !== path.value) {
    path.value = home
    await list()
  }
}

async function homeDir(s: Source): Promise<string> {
  if (!hasTauri) return '/'
  return s.proto === 'sftp'
    ? await invoke<string>('sftp_home_dir', { tabId: s.sessionId })
    : (await invoke<string>('ftp_home_dir', { tabId: s.sessionId })) || '/'
}

/**
 * Lists the current folder. A dead session (the tab was reconnected, the
 * channel dropped) is reopened once instead of leaving an empty panel behind.
 */
async function list() {
  const s = source.value
  if (!s || !hasTauri) { entries.value = []; return }
  loading.value = true
  listError.value = ''
  try {
    entries.value = await invoke<FileEntry[]>(listCmd(s), { tabId: s.sessionId, path: path.value })
    rememberSessionFolder(s.tab.id, 'remote', path.value)
  } catch (e) {
    if (!s.isSidebar || !isDeadSession(e)) {
      listError.value = backendError(e)
    } else if (await ensureSidebarSession(s, true)) {
      // The sidebar session came back: try the same folder once more
      try {
        entries.value = await invoke<FileEntry[]>(listCmd(s), { tabId: s.sessionId, path: path.value })
        rememberSessionFolder(s.tab.id, 'remote', path.value)
      } catch (retryErr) {
        listError.value = backendError(retryErr)
      }
    } else {
      listError.value = connError.value || backendError(e)
    }
  } finally {
    loading.value = false
  }
}

function listCmd(s: Source) {
  return s.proto === 'sftp' ? 'sftp_list_dir' : 'ftp_list_dir'
}

async function navigate(p: string) {
  path.value = p
  await list()
}

// ── operations ────────────────────────────────────────────────────────────────

async function runSteps(direction: 'upload' | 'download', steps: TransferStep[]): Promise<number> {
  cancelRequested = false
  const count = steps.filter(st => !st.isDir).length
  let index = 0
  for (const step of steps) {
    if (cancelRequested) break
    if (!step.isDir) {
      index++
      transfer.value = { name: step.name, transferred: 0, total: step.size, direction, index, count }
    }
    try {
      await step.run()
    } catch (e) {
      if (String(e) === 'Cancelled') break
      throw e
    }
  }
  return index
}

function cancelTransfer() {
  const s = source.value
  cancelRequested = true
  if (s) invoke('transfer_cancel', { tabId: s.sessionId }).catch(() => {})
}

/** A single file goes through a save dialog; anything else into a chosen folder. */
async function downloadEntries(sel: FileEntry[]) {
  const s = source.value
  if (!s || busy.value || !sel.length) return
  let steps: TransferStep[]
  if (sel.length === 1 && !sel[0].isDir) {
    const f = sel[0]
    const dest = await saveDialog({ defaultPath: f.name })
    if (!dest) return
    steps = [{ name: f.name, size: f.size, isDir: false, run: () => fsOf(s).download(f.path, dest) }]
  } else {
    const dir = await openDialog({ directory: true })
    if (typeof dir !== 'string') return
    busy.value = true
    try {
      steps = await planDownload(fsOf(s), sel, dir)
    } catch (e) {
      busy.value = false
      notify(t('transfer.downloadFailed', { error: backendError(e) }))
      return
    }
  }
  busy.value = true
  try {
    const n = await runSteps('download', steps)
    if (n > 1) ui.toast(t('files.downloaded', n), 'success')
    panelRef.value?.clearSelection()
  } catch (e) {
    notify(t('transfer.downloadFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
    transfer.value = null
  }
}

function downloadSelected() {
  return downloadEntries(panelRef.value?.getSelected() ?? [])
}

/** Uploads local files and folders into `dir` (default: the current folder). */
async function uploadPaths(paths: string[], dir: string | null) {
  const s = source.value
  if (!s || busy.value || !paths.length) return
  busy.value = true
  try {
    const n = await runSteps('upload', await planUpload(fsOf(s), paths, dir ?? path.value))
    if (n) ui.toast(t('files.uploaded', n), 'success')
  } catch (e) {
    notify(t('transfer.uploadFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
    transfer.value = null
    await list()
  }
}

async function uploadFiles(folders = false) {
  if (!source.value || busy.value) return
  const picked = await openDialog({ multiple: true, directory: folders })
  if (picked) await uploadPaths(Array.isArray(picked) ? picked : [picked], null)
}

async function deleteSelected() {
  const s = source.value
  if (!s || busy.value) return
  const sel = panelRef.value?.getSelected() ?? []
  if (!sel.length) return
  const dirNote = sel.some(e => e.isDir) ? `\n\n${t('transfer.foldersRecursive')}` : ''
  if (!(await confirmDialog(`${t('transfer.confirmDelete', sel.length)}\n${sel.map(e => e.name).join(', ')}${dirNote}`, { okLabel: t('common.delete') }))) return
  busy.value = true
  try {
    for (const e of sel) await fsOf(s).remove(e.path, e.isDir)
    panelRef.value?.clearSelection()
  } catch (e) {
    notify(t('transfer.deleteFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
    await list()
  }
}


// ── Permissions (chmod) ──────────────────────────────────────────────────────

const permsTarget = ref<FileEntry[] | null>(null)

async function commitPerms(mode: number) {
  const targets = permsTarget.value ?? []
  permsTarget.value = null
  try {
    await invoke('sftp_chmod', { tabId: source.value?.sessionId, paths: targets.map(e => e.path), mode })
  } catch (e) {
    notify(t('perms.failed', { error: backendError(e) }))
  } finally {
    await list()
  }
}

function remoteMenu(entry: FileEntry | null, sel: FileEntry[]): MenuItem[] {
  const s = source.value
  if (!s) return []
  const one = sel.length === 1 ? sel[0] : null
  const items: MenuItem[] = []
  if (entry) {
    if (one?.isDir) {
      items.push({ label: t('files.openFolder'), icon: FolderOpenIcon, action: () => navigate(one.path) })
    } else if (one) {
      items.push(
        { label: t('files.edit'), icon: FilePenIcon, action: () => openRemoteFile(s.proto, s.sessionId, one.path, one.name, 'edit') },
        { label: t('files.openDefault'), icon: ExternalLinkIcon, action: () => openRemoteFile(s.proto, s.sessionId, one.path, one.name, 'open') },
      )
    }
    items.push(
      { label: t('files.downloadTo'), icon: DownloadIcon, disabled: busy.value, action: () => downloadEntries(sel) },
      { separator: true },
      { label: t('common.rename'), icon: PencilIcon, disabled: !one, action: renameSelected },
      { label: t('common.delete'), icon: Trash2Icon, danger: true, action: deleteSelected },
      { label: t('files.copyPath'), icon: CopyIcon, action: () => navigator.clipboard.writeText(sel.map(e => e.path).join('\n')).catch(() => {}) },
      ...(s.proto === 'sftp' ? [{ label: t('perms.menu'), icon: ShieldIcon, action: () => { permsTarget.value = sel } }] : []),
      { separator: true },
    )
  }
  items.push(
    { label: t('files.uploadFilesHere'), icon: UploadIcon, disabled: busy.value, action: () => uploadFiles(false) },
    { label: t('files.uploadFolderHere'), icon: FolderUpIcon, disabled: busy.value, action: () => uploadFiles(true) },
    { label: t('common.newFolder'), icon: FolderPlusIcon, action: openMkdir },
    { label: t('common.refresh'), icon: RefreshCwIcon, action: () => reload() },
  )
  return items
}

function renameSelected() {
  if (busy.value) return
  const sel = panelRef.value?.getSelected().filter(e => e.name !== '..') ?? []
  if (sel.length !== 1) return
  renameTarget.value = sel[0]
}

async function commitRename(newName: string) {
  const s = source.value
  const target = renameTarget.value
  renameTarget.value = null
  if (!s || !target || newName === target.name) return
  busy.value = true
  try {
    const newPath = joinRemote(remoteParent(target.path), newName)
    const cmd = s.proto === 'sftp' ? 'sftp_rename' : 'ftp_rename'
    await invoke(cmd, { tabId: s.sessionId, fromPath: target.path, toPath: newPath })
    await list()
  } catch (e) {
    notify(t('transfer.renameFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
  }
}

function openMkdir() { mkdirOpen.value = true }

async function commitMkdir(name: string) {
  const s = source.value
  mkdirOpen.value = false
  if (!s) return
  try {
    const cmd = s.proto === 'sftp' ? 'sftp_mkdir' : 'ftp_mkdir'
    await invoke(cmd, { tabId: s.sessionId, path: joinRemote(path.value, name) })
    await list()
  } catch (e) {
    notify(t('transfer.mkdirFailed', { error: backendError(e) }))
  }
}

// ── reactivity ─────────────────────────────────────────────────────────────────

// Reload whenever the browsable connection changes.
watch(() => source.value?.sessionId, () => {
  cancelKbd()
  path.value = ''
  entries.value = []
  if (source.value) reload()
  else connState.value = 'connected'
}, { immediate: true })

// ── follow the terminal folder ────────────────────────────────────────────────

const FOLLOW_INTERVAL_MS = 1500
let followTimer: ReturnType<typeof setInterval> | null = null
/** Last folder seen in the terminal: browsing elsewhere sticks until the terminal moves */
let terminalCwd = ''
let polling = false

async function pollTerminalCwd() {
  const s = source.value
  if (!s?.isSidebar || polling || document.hidden || connState.value !== 'connected') return
  polling = true
  try {
    const cwd = await invoke<string | null>('terminal_cwd', { tabId: s.tab.id }).catch(() => null)
    if (!cwd || cwd === terminalCwd || source.value !== s) return
    terminalCwd = cwd
    if (cwd !== path.value) await navigate(cwd)
  } finally {
    polling = false
  }
}

watch(
  () => [settings.followTerminalFolder && source.value?.isSidebar && connState.value === 'connected', source.value?.sessionId] as const,
  ([on]) => {
    if (followTimer) { clearInterval(followTimer); followTimer = null }
    terminalCwd = ''
    if (!on || !hasTauri) return
    followTimer = setInterval(pollTerminalCwd, FOLLOW_INTERVAL_MS)
    pollTerminalCwd()
  },
  { immediate: true },
)

function closeSidebarSession(baseId: string) {
  invoke('sftp_disconnect', { tabId: `sb_${baseId}` }).catch(() => {})
  forgetRemoteFiles(`sb_${baseId}`)
  sbConnected.delete(baseId)
}

// Disconnect sidebar SSH sftp sessions whose tab was closed.
watch(() => tabs.tabs.map(t => t.id), (ids) => {
  for (const baseId of [...sbConnected]) {
    if (!ids.includes(baseId)) closeSidebarSession(baseId)
  }
})

// A dropped SSH tab takes its sidebar sftp session with it: drop the cached
// "already connected" mark, so the next listing opens a fresh session instead
// of failing on the dead one and showing an empty folder.
watch(() => tabs.tabs.map(t => `${t.id}:${t.status}`), (states) => {
  for (const baseId of [...sbConnected]) {
    if (!states.includes(`${baseId}:connected`)) {
      sbConnected.delete(baseId)
    }
  }
})

onUnmounted(() => {
  cleanupConnListeners()
  if (followTimer) clearInterval(followTimer)
  for (const baseId of [...sbConnected]) closeSidebarSession(baseId)
})
</script>

<style scoped>
.cred-save-password {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 10px 16px 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.rbrowser {
  display: flex;
  flex-direction: column;
  height: 100%;
  position: relative;
  overflow: hidden;
}

.rbrowser__placeholder {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
  line-height: 1.7;
}

.rbrowser__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.rbrowser__dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.dot--connected  { background: var(--status-connected); }
.dot--connecting { background: var(--status-connecting); }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }

.rbrowser__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rbrowser__follow {
  width: 22px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  flex-shrink: 0;
}
.rbrowser__follow:hover { color: var(--text-primary); background: var(--bg-hover); }
.rbrowser__follow--on { color: var(--accent-blue); }

.rbrowser__badge {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  flex-shrink: 0;
}
.badge--sftp { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.badge--ftp  { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }

.rbrowser__state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex: 1;
  font-size: 12px;
  color: var(--text-muted);
  padding: 16px;
  text-align: center;
}
.rbrowser__state--err { flex-direction: column; color: var(--color-danger); }

.rbrowser__spinner {
  width: 14px; height: 14px;
  border: 2px solid var(--border-default);
  border-top-color: var(--accent-blue);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.rbrowser__retry {
  margin-top: 4px;
  padding: 4px 12px;
  background: var(--color-danger);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 11px;
}
.rbrowser__retry:hover { opacity: .85; }

.rbrowser__actions {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 32px;
  padding: 0 6px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.rbrowser__sep {
  width: 1px;
  height: 14px;
  background: var(--border-default);
  margin: 0 4px;
}

.rbrowser__abtn {
  width: 26px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.rbrowser__abtn:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-hover); }
.rbrowser__abtn--danger:hover:not(:disabled) { color: var(--color-danger); }
.rbrowser__abtn:disabled { opacity: .35; cursor: not-allowed; }

.rbrowser__progress {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 24px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.rbrowser__progress-name {
  font-size: 10px;
  font-family: var(--font-mono);
  color: var(--text-secondary);
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}
.rbrowser__progress-bar {
  flex: 1;
  height: 3px;
  background: var(--border-default);
  border-radius: 2px;
  overflow: hidden;
}
.rbrowser__progress-count {
  font-size: 10px;
  color: var(--text-muted);
  flex-shrink: 0;
}
.rbrowser__progress-cancel {
  display: flex;
  align-items: center;
  color: var(--text-muted);
  flex-shrink: 0;
}
.rbrowser__progress-cancel:hover { color: var(--color-danger); }
.rbrowser__progress-fill {
  height: 100%;
  background: var(--accent-blue);
  border-radius: 2px;
  transition: width 200ms ease;
}
</style>
