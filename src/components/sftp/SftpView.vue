<template>
  <div
    class="sftp-view"
    @keydown="onGlobalKeyDown"
    tabindex="-1"
  >
    <!-- Toolbar -->
    <div class="sftp-toolbar">
      <div class="sftp-toolbar__left">
        <span class="sftp-dot" :class="`dot--${tab.status}`" />
        <span class="sftp-toolbar__title">{{ tab.title }}</span>
        <span class="sftp-toolbar__host mono">{{ tab.username ? tab.username + '@' : '' }}{{ tab.host }}:{{ tab.port }}</span>
      </div>
      <div class="sftp-toolbar__right">
        <button class="sftp-tbtn" :title="t('mode.openSsh')" @click="tabs.openAlternate(tab.id)">
          <SquareTerminalIcon :size="13" />
        </button>
        <button class="sftp-tbtn" :title="t('common.disconnect')" @click="disconnect">
          <UnplugIcon :size="13" />
        </button>
        <button class="sftp-tbtn" :title="t('common.reconnect')" @click="retryNow" v-if="tab.status === 'error'">
          <RefreshCwIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Main content -->
    <div class="sftp-body" ref="bodyEl">
      <!-- Panels -->
      <div class="sftp-panels" ref="panelsEl" v-show="tab.status === 'connected'">
        <div class="sftp-panel-left" :style="{ width: leftWidth + 'px' }">
          <FilePanel
            ref="localPanelRef"
            :label="t('transfer.local')"
            :path="localPath"
            :entries="localEntries"
            :loading="localLoading"
            :error="localError"
            :active="activePanel === 'local'"
            @navigate="navigateLocal"
            @refresh="refreshLocal"
            @mkdir="mkdirLocal"
            @focus="activePanel = 'local'"
            :drag-id="`${tab.id}:local`"
            :accept-from="`${tab.id}:remote`"
            :drives="drives"
            :menu="localMenu"
            @open="e => openLocalFile(e.path, 'open').catch(err => notify(backendError(err)))"
            @drop="downloadSelected"
          />
        </div>

        <div
          class="sftp-splitter"
          @mousedown.prevent="startResize"
          :title="t('transfer.dragResize')"
        />

        <div class="sftp-panel-right">
          <FilePanel
            ref="remotePanelRef"
            :scope="bookmarkKey(tab)"
            :label="t('transfer.remote')"
            :path="remotePath"
            :entries="remoteEntries"
            :loading="remoteLoading"
            :error="remoteError"
            :active="activePanel === 'remote'"
            @navigate="navigateRemote"
            @refresh="refreshRemote"
            @mkdir="mkdirRemote"
            @focus="activePanel = 'remote'"
            :drag-id="`${tab.id}:remote`"
            :accept-from="`${tab.id}:local`"
            :os-drop-id="`${tab.id}:remote`"
            :menu="remoteMenu"
            @os-drop="(paths, dir) => uploadPaths(paths, dir)"
            remote-document
            @preview="e => showDocument(PROTO, tab.id, e, true, refreshRemote)"
            @open="e => showDocument(PROTO, tab.id, e, false, refreshRemote)"
            @drop="uploadSelected"
          />
        </div>
      </div>

      <!-- Connecting overlay -->
      <div v-if="tab.status === 'connecting' && !kbdPrompts.length" class="sftp-overlay sftp-connecting">
        <div class="sftp-spinner" />
        <div>
          <i18n-t keypath="transfer.connectingTo" tag="p" class="sftp-overlay__title" scope="global">
            <template #host><strong>{{ tab.host }}</strong></template>
          </i18n-t>
          <p class="sftp-overlay__sub">{{ tab.username ? `${t('terminal.asUser', { user: tab.username })} · ` : '' }}{{ t('transfer.sftpPort', { n: tab.port }) }}</p>
        </div>
      </div>

      <!-- Keyboard-interactive overlay -->
      <div v-if="kbdPrompts.length" class="sftp-overlay sftp-creds" @keydown.stop>
        <div class="cred-box">
          <div class="cred-box__header">
            <KeyIcon :size="15" />
            <span>{{ t('terminal.authTitle', { host: tab.host }) }}</span>
          </div>
          <div class="cred-box__body">
            <div v-for="(p, i) in kbdPrompts" :key="i" class="cred-field">
              <label class="cred-label">{{ backendError(p.prompt).replace(/:?\s*$/, '') }}</label>
              <input
                :ref="el => { if (tab.isActive && el && i === 0) (el as HTMLInputElement).focus() }"
                class="cred-input"
                :type="p.echo ? 'text' : 'password'"
                v-model="kbdAnswers[i]"
                @keydown.enter="submitKbd"
              />
            </div>
            <label v-if="canSavePassword" class="cred-save-password">
              <input v-model="savePassword" type="checkbox" />
              {{ t('common.savePassword') }}
            </label>
          </div>
          <div class="cred-box__footer">
            <button class="cred-btn cred-btn--ghost" @click="disconnect">{{ t('common.cancel') }}</button>
            <button class="cred-btn cred-btn--primary" @click="submitKbd">
              <LogInIcon :size="13" /> {{ t('terminal.authenticate') }}
            </button>
          </div>
        </div>
      </div>

      <!-- Error overlay -->
      <div v-if="tab.status === 'error'" class="sftp-overlay sftp-error">
        <AlertCircleIcon :size="32" />
        <p class="sftp-overlay__msg">{{ errorMsg || t('terminal.connectionFailed') }}</p>
        <RetryCountdown :countdown="countdown" @cancel="cancel" />
        <button class="sftp-error__retry" @click="retryNow">
          <RefreshCwIcon :size="13" /> {{ t('common.retry') }}
        </button>
      </div>
    </div>

    <!-- Action bar -->
    <div class="sftp-actions" v-if="tab.status === 'connected'">
      <button class="sftp-action-btn sftp-action-btn--primary" @click="uploadSelected" :disabled="busy" :title="t('transfer.uploadSelected')">
        <UploadIcon :size="13" /> {{ t('transfer.uploadBtn') }}
      </button>
      <button class="sftp-action-btn sftp-action-btn--primary" @click="downloadSelected" :disabled="busy" :title="t('transfer.downloadSelected')">
        <DownloadIcon :size="13" /> {{ t('transfer.downloadBtn') }}
      </button>
      <button class="sftp-action-btn" :disabled="busy || localLoading || remoteLoading || !localPath || !remotePath || !!localError || !!remoteError || hasJobs(fs.tabId)"
        :title="t('manager.sync')" @click="syncing = true">
        <FolderSyncIcon :size="14" /> {{ t('manager.sync') }}
      </button>
      <div class="sftp-actions__sep" />
      <button class="sftp-action-btn" @click="deleteSelected" :disabled="busy || hasJobs(fs.tabId)" :title="t('transfer.deleteKey')">
        <Trash2Icon :size="13" /> {{ t('common.delete') }}
      </button>
      <button class="sftp-action-btn" @click="renameSelected" :disabled="busy || hasJobs(fs.tabId)" :title="t('transfer.renameKey')">
        <PencilIcon :size="13" /> {{ t('common.rename') }}
      </button>
      <button class="sftp-action-btn" @click="mkdirActive" :disabled="busy || hasJobs(fs.tabId)" :title="t('transfer.newFolderKey')">
        <FolderPlusIcon :size="13" /> {{ t('transfer.newFolderBtn') }}
      </button>
    </div>

    <FolderSync v-if="syncing" :fs="fs" :local="localPath" :remote="remotePath" @close="syncing = false" />
    <TransferQueue :connection="tab.id" />

    <!-- Rename dialog -->
    <div class="sftp-overlay sftp-rename-overlay" v-if="renameTarget" @keydown.stop v-on="renameBackdrop">
      <div class="rename-box">
        <div class="rename-box__header">{{ t('common.rename') }}</div>
        <input
          class="rename-input"
          v-model="renameName"
          ref="renameInputEl"
          @keydown.enter="commitRename"
          @keydown.escape="renameTarget = null"
          spellcheck="false"
        />
        <div class="rename-box__footer">
          <button class="cred-btn cred-btn--ghost" @click="renameTarget = null">{{ t('common.cancel') }}</button>
          <button class="cred-btn cred-btn--primary" @click="commitRename">{{ t('common.rename') }}</button>
        </div>
      </div>
    </div>

    <PermissionsDialog
      v-if="permsTarget"
      :names="permsTarget.map(e => e.name).join(', ')"
      :mode="permsTarget[0].permissions ?? 0o644"
      @submit="commitPerms"
      @cancel="permsTarget = null"
    />

    <!-- New folder dialog -->
    <InputDialog
      v-if="folderDialog"
      :title="t('transfer.newFolderIn', activePanel === 'remote' ? 2 : 1)"
      :placeholder="t('transfer.folderName')"
      :okLabel="t('common.create')"
      @submit="commitMkdir"
      @cancel="folderDialog = false"
    />
  </div>
</template>

<script setup lang="ts">
import RetryCountdown from '@/components/common/RetryCountdown.vue'
import { useFileReconnect } from '@/composables/useFileReconnect'
import { isEditableTarget } from '@/utils/dom'
import { confirmDialog, notify } from '@/utils/dialogs'
import { backendError } from '@/utils/backendError'
import { useI18n } from 'vue-i18n'
import { useBackdropClose } from '@/composables/useBackdropClose'
import { joinPath } from '@/utils/path'
import { buildSshConfig, isSshPasswordPrompt } from '@/utils/sshConfig'
import { loadSessionFolders, rememberSessionFolder } from '@/utils/sessionFolders'
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import {
  UnplugIcon, RefreshCwIcon, KeyIcon, LogInIcon, AlertCircleIcon,
  UploadIcon, DownloadIcon, Trash2Icon, PencilIcon, FolderPlusIcon,
} from 'lucide-vue-next'
import FilePanel from './FilePanel.vue'
import type { FileEntry } from './FilePanel.vue'
import InputDialog from '@/components/common/InputDialog.vue'
import PermissionsDialog from './PermissionsDialog.vue'
import type { MenuItem } from '@/components/common/ContextMenu.vue'
import { bookmarkKey } from '@/utils/fileNavigation'
import FolderSync from '@/components/sftp/FolderSync.vue'
import { FolderSyncIcon } from 'lucide-vue-next'
import TransferQueue from '@/components/sftp/TransferQueue.vue'
import { panelTransfers } from '@/composables/panelTransfers'
import { hasJobs } from '@/composables/transfers'
import { remoteFs } from '@/utils/remoteFs'
import { documentMenu, showDocument } from '@/composables/remoteDocument'
import { openLocalFile, forgetRemoteFiles } from '@/composables/remoteEdit'
import {
  FolderOpenIcon, FilePenIcon, ExternalLinkIcon, CopyIcon, FolderUpIcon, SquareTerminalIcon, ShieldIcon,
} from 'lucide-vue-next'
import type { Tab } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { useSettingsStore } from '@/stores/settings'

const props = defineProps<{ tab: Tab }>()
const tabs     = useTabsStore()
const { t } = useI18n()
const renameBackdrop = useBackdropClose(() => { renameTarget.value = null })
const sessions = useSessionsStore()
const { settings } = useSettingsStore()

const hasTauri = '__TAURI_INTERNALS__' in window
const PROTO = 'sftp' as const
const fs = remoteFs(PROTO, props.tab.id)
/** Local drive roots for the drive picker */
const drives = ref<string[]>([])

// ── Refs ────────────────────────────────────────────────────────────────────

const bodyEl      = ref<HTMLElement>()
const panelsEl    = ref<HTMLElement>()
const localPanelRef  = ref<InstanceType<typeof FilePanel>>()
const remotePanelRef = ref<InstanceType<typeof FilePanel>>()
const renameInputEl  = ref<HTMLInputElement>()

// ── Connection state ────────────────────────────────────────────────────────

const errorMsg   = ref('')
const kbdPrompts = ref<{ prompt: string; echo: boolean }[]>([])
const kbdAnswers = ref<string[]>([])
const savePassword = ref(false)
const canSavePassword = computed(() =>
  props.tab.authMode !== 'key' && isSshPasswordPrompt(kbdPrompts.value) &&
  sessions.allSessions.some(s => s.id === props.tab.sessionId),
)
let passwordToSave: string | undefined

let unlistenKbd: UnlistenFn | null = null

// ── Panel state ─────────────────────────────────────────────────────────────

const activePanel  = ref<'local' | 'remote'>('local')
const localPath    = ref('')
const remotePath   = ref('')
const localEntries  = ref<FileEntry[]>([])
const remoteEntries = ref<FileEntry[]>([])
const localLoading  = ref(false)
const remoteLoading = ref(false)
const localError    = ref('')
const remoteError   = ref('')

// ── Transfer state ───────────────────────────────────────────────────────────

const busy = ref(false)
const syncing = ref(false)
const { uploadPaths, uploadSelected, pickAndUpload, downloadSelected } = panelTransfers(
  fs, localPanelRef, remotePanelRef, localPath, remotePath,
  computed(() => busy.value || localLoading.value || remoteLoading.value || !!localError.value || !!remoteError.value),
  () => {
    if (!localLoading.value) void refreshLocal()
    if (!remoteLoading.value) void refreshRemote()
  },
)

// ── Rename state ────────────────────────────────────────────────────────────

const renameTarget = ref<FileEntry | null>(null)
const renameName   = ref('')

// ── Splitter resize ──────────────────────────────────────────────────────────

const leftWidth = ref(400)

function startResize(e: MouseEvent) {
  if (!panelsEl.value) return
  const startX = e.clientX
  const startW = leftWidth.value
  const containerW = panelsEl.value.offsetWidth

  const onMove = (ev: MouseEvent) => {
    const newW = startW + ev.clientX - startX
    leftWidth.value = Math.max(160, Math.min(containerW - 160 - 5, newW))
  }
  const onUp = () => {
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', onUp)
  }
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
}

// ── Connect / disconnect ─────────────────────────────────────────────────────

const { countdown, cancel, checkConnection, failed, retryNow } = useFileReconnect(props.tab, errorMsg, reconnect)

async function connect() {
  // Edits made to the session since the last attempt (password, host…) apply now
  tabs.syncFromSession(props.tab.id)
  passwordToSave = undefined
  if (!hasTauri) {
    // Browser mock mode
    tabs.setStatus(props.tab.id, 'connected')
    localPath.value = '/home/demo'
    remotePath.value = '/home/user'
    localEntries.value = mockEntries()
    remoteEntries.value = mockEntries()
    return
  }

  tabs.setStatus(props.tab.id, 'connecting')
  errorMsg.value = ''

  unlistenKbd = await listen<{ prompts: { prompt: string; echo: boolean }[] }>(
    `ssh_keyboard_${props.tab.id}`,
    (e) => {
      kbdPrompts.value = e.payload.prompts
      kbdAnswers.value = e.payload.prompts.map(() => '')
      savePassword.value = false
    },
  )

  try {
    await invoke('sftp_connect', {
      tabId: props.tab.id,
      config: buildSshConfig(props.tab),
    })
    if (passwordToSave) {
      sessions.updateSession(props.tab.sessionId, { password: passwordToSave })
      props.tab.password = passwordToSave
    }
    passwordToSave = undefined

    tabs.setStatus(props.tab.id, 'connected')

    // Set initial panel widths
    await nextTick()
    if (panelsEl.value) {
      leftWidth.value = Math.floor((panelsEl.value.offsetWidth - 5) / 2)
    }

    // Load initial directories — after a dropped connection, back where we were
    const remoteHome = await invoke<string>('sftp_home_dir', { tabId: props.tab.id })
    const localHome = await invoke<string>('local_home_dir')
    const remembered = settings.restoreFolder ? loadSessionFolders(props.tab.id) : {}

    remotePath.value = remembered.remote ?? remoteHome
    localPath.value  = remembered.local ?? localHome

    const [remoteError, localError] = await Promise.all([refreshRemote(), refreshLocal()])
    // A folder that disappeared falls back to home instead of erroring out
    if (props.tab.status === 'error') return
    if (remoteError) {
      remotePath.value = remoteHome
      if (!await refreshRemote()) rememberSessionFolder(props.tab.id, 'remote', remotePath.value)
    }
    if (localError) {
      localPath.value = localHome
      if (!await refreshLocal()) rememberSessionFolder(props.tab.id, 'local', localPath.value)
    }
    if (props.tab.status === 'connected') cancel()
  } catch (err) {
    passwordToSave = undefined
    cleanupListeners()
    tabs.setStatus(props.tab.id, 'error')
    errorMsg.value = backendError(err) || t('terminal.connectionFailed')
    failed()
  }
}

async function reconnect() {
  cleanupListeners()
  kbdPrompts.value = []
  kbdAnswers.value = []
  await connect()
}

function disconnect() {
  tabs.close(props.tab.id)
}

function cleanupListeners() {
  unlistenKbd?.(); unlistenKbd = null
}

async function submitKbd() {
  const answers = [...kbdAnswers.value]
  passwordToSave = canSavePassword.value && savePassword.value ? answers[0] : undefined
  kbdPrompts.value = []
  kbdAnswers.value = []
  await invoke('ssh_keyboard_response', { tabId: props.tab.id, answers })
}

// ── Directory navigation ─────────────────────────────────────────────────────

// The panel only moves to a folder that could actually be read; otherwise the
// old folder stays current (transfers must never target a bad path)
async function navigateLocal(path: string) {
  if (localLoading.value) return
  const previous = localPath.value
  localPath.value = path
  const error = await refreshLocal()
  if (error) {
    localPath.value = previous
    await refreshLocal()
    notify(t('transfer.cantOpen', { path, error }))
  } else {
    rememberSessionFolder(props.tab.id, 'local', path)
  }
}

async function navigateRemote(path: string) {
  if (remoteLoading.value) return
  const previous = remotePath.value
  remotePath.value = path
  const error = await refreshRemote()
  if (error) {
    remotePath.value = previous
    if (props.tab.status === 'error') return
    await refreshRemote()
    notify(t('transfer.cantOpen', { path, error }))
  } else {
    rememberSessionFolder(props.tab.id, 'remote', path)
  }
}

/** Returns the error, if listing failed. */
async function refreshLocal(): Promise<string | null> {
  localLoading.value = true
  localError.value = ''
  try {
    if (hasTauri) {
      localEntries.value = await invoke<FileEntry[]>('local_list_dir', { path: localPath.value })
    } else {
      localEntries.value = mockEntries()
    }
  } catch (e) {
    localEntries.value = []
    localError.value = backendError(e)
    return localError.value
  } finally {
    localLoading.value = false
  }
  return null
}

/** Returns the error, if listing failed. */
async function refreshRemote(): Promise<string | null> {
  remoteLoading.value = true
  remoteError.value = ''
  try {
    if (hasTauri) {
      remoteEntries.value = await invoke<FileEntry[]>('sftp_list_dir', {
        tabId: props.tab.id,
        path: remotePath.value,
      })
    } else {
      remoteEntries.value = mockEntries()
    }
  } catch (e) {
    remoteEntries.value = []
    remoteError.value = backendError(e)
    checkConnection(e)
    return remoteError.value
  } finally {
    remoteLoading.value = false
  }
  return null
}

// ── File operations ──────────────────────────────────────────────────────────

// ── Permissions (chmod) ──────────────────────────────────────────────────────

const permsTarget = ref<FileEntry[] | null>(null)

async function commitPerms(mode: number) {
  const targets = permsTarget.value ?? []
  permsTarget.value = null
  try {
    await invoke('sftp_chmod', { tabId: props.tab.id, paths: targets.map(e => e.path), mode })
  } catch (e) {
    notify(t('perms.failed', { error: backendError(e) }))
  } finally {
    await refreshRemote()
  }
}

// ── Context menus ────────────────────────────────────────────────────────────

function copyText(text: string) {
  navigator.clipboard.writeText(text).catch(() => {})
}

function remoteMenu(entry: FileEntry | null, sel: FileEntry[]): MenuItem[] {
  const one = sel.length === 1 ? sel[0] : null
  const items: MenuItem[] = []
  if (entry) {
    if (one?.isDir) {
      items.push({ label: t('files.openFolder'), icon: FolderOpenIcon, action: () => navigateRemote(one.path) })
    } else if (one) {
      items.push(
        ...documentMenu(PROTO, props.tab.id, one, refreshRemote),
      )
    }
    items.push(
      { label: t('files.downloadToLocal'), icon: DownloadIcon, shortcut: 'F5', disabled: busy.value, action: downloadSelected },
      { separator: true },
      { label: t('common.rename'), icon: PencilIcon, shortcut: 'F2', disabled: !one, action: renameSelected },
      { label: t('common.delete'), icon: Trash2Icon, shortcut: 'Del', danger: true, action: deleteSelected },
      { label: t('files.copyPath'), icon: CopyIcon, action: () => copyText(sel.map(e => e.path).join('\n')) },
      { label: t('perms.menu'), icon: ShieldIcon, action: () => { permsTarget.value = sel } },
      { separator: true },
    )
  }
  items.push(
    { label: t('files.uploadFilesHere'), icon: UploadIcon, disabled: busy.value, action: () => pickAndUpload(false) },
    { label: t('files.uploadFolderHere'), icon: FolderUpIcon, disabled: busy.value, action: () => pickAndUpload(true) },
    { label: t('transfer.newFolderBtn'), icon: FolderPlusIcon, shortcut: 'F7', action: mkdirRemote },
    { label: t('common.refresh'), icon: RefreshCwIcon, action: () => refreshRemote() },
  )
  return items
}

function localMenu(entry: FileEntry | null, sel: FileEntry[]): MenuItem[] {
  const one = sel.length === 1 ? sel[0] : null
  const open = (path: string, mode: 'edit' | 'open') =>
    openLocalFile(path, mode).catch(e => notify(backendError(e)))
  const items: MenuItem[] = []
  if (entry) {
    if (one?.isDir) {
      items.push({ label: t('files.openFolder'), icon: FolderOpenIcon, action: () => navigateLocal(one.path) })
    } else if (one) {
      items.push(
        { label: t('files.openDefault'), icon: ExternalLinkIcon, action: () => open(one.path, 'open') },
        { label: t('files.edit'), icon: FilePenIcon, action: () => open(one.path, 'edit') },
      )
    }
    items.push(
      { label: t('files.uploadToServer'), icon: UploadIcon, shortcut: 'F5', disabled: busy.value, action: uploadSelected },
      { separator: true },
      { label: t('common.rename'), icon: PencilIcon, shortcut: 'F2', disabled: !one, action: renameSelected },
      { label: t('common.delete'), icon: Trash2Icon, shortcut: 'Del', danger: true, action: deleteSelected },
      { label: t('files.copyPath'), icon: CopyIcon, action: () => copyText(sel.map(e => e.path).join('\n')) },
      { separator: true },
    )
  }
  items.push(
    { label: t('files.showInExplorer'), icon: FolderOpenIcon, action: () => open(localPath.value, 'open') },
    { label: t('transfer.newFolderBtn'), icon: FolderPlusIcon, shortcut: 'F7', action: mkdirLocal },
    { label: t('common.refresh'), icon: RefreshCwIcon, action: () => refreshLocal() },
  )
  return items
}

async function deleteSelected() {
  if (busy.value || hasJobs(fs.tabId)) return
  const panel = activePanel.value
  const panelRef = panel === 'local' ? localPanelRef.value : remotePanelRef.value
  const selected = panelRef?.getSelected() ?? []
  if (!selected.length) return

  const names = selected.map(e => e.name).join(', ')
  const dirNote = selected.some(e => e.isDir) ? `\n\n${t('transfer.foldersRecursive')}` : ''
  if (!(await confirmDialog(`${t('transfer.confirmDelete', selected.length)}\n${names}${dirNote}`, { okLabel: t('common.delete') }))) return

  busy.value = true
  try {
    if (panel === 'remote') {
      for (const entry of selected) {
        await invoke('sftp_delete', { tabId: props.tab.id, path: entry.path, isDir: entry.isDir })
      }
      panelRef?.clearSelection()
      await refreshRemote()
    } else {
      for (const entry of selected) {
        if (entry.isDir) {
          await invoke('local_delete_dir', { path: entry.path }).catch(() => {})
        } else {
          await invoke('local_delete_file', { path: entry.path }).catch(() => {})
        }
      }
      panelRef?.clearSelection()
      await refreshLocal()
    }
  } catch (e) {
    notify(t('transfer.deleteFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
  }
}

function renameSelected() {
  if (busy.value || hasJobs(fs.tabId)) return
  const panel = activePanel.value
  const panelRef = panel === 'local' ? localPanelRef.value : remotePanelRef.value
  const selected = panelRef?.getSelected() ?? []
  if (selected.length !== 1) {
    notify(t('transfer.selectOne'), 'info')
    return
  }
  renameTarget.value = selected[0]
  renameName.value = selected[0].name
  nextTick(() => {
    renameInputEl.value?.focus()
    renameInputEl.value?.select()
  })
}

async function commitRename() {
  if (!renameTarget.value || !renameName.value.trim()) return
  const target = renameTarget.value
  const newName = renameName.value.trim()
  if (newName === target.name) { renameTarget.value = null; return }

  busy.value = true
  renameTarget.value = null
  try {
    if (activePanel.value === 'remote') {
      const dir = target.path.substring(0, target.path.lastIndexOf('/') + 1)
      const newPath = dir + newName
      await invoke('sftp_rename', { tabId: props.tab.id, fromPath: target.path, toPath: newPath })
      await refreshRemote()
    } else {
      const dir = target.path.substring(0, target.path.lastIndexOf(target.path.includes('\\') ? '\\' : '/') + 1)
      await invoke('local_rename', { fromPath: target.path, toPath: dir + newName })
      await refreshLocal()
    }
  } catch (e) {
    notify(t('transfer.renameFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
  }
}

const folderDialog = ref(false)

function mkdirLocal() { activePanel.value = 'local';  folderDialog.value = true }
function mkdirRemote() { activePanel.value = 'remote'; folderDialog.value = true }

function mkdirActive() {
  folderDialog.value = true
}

async function commitMkdir(name: string) {
  folderDialog.value = false
  try {
    if (activePanel.value === 'remote') {
      await invoke('sftp_mkdir', { tabId: props.tab.id, path: joinPath(remotePath.value, name) })
      await refreshRemote()
    } else if (hasTauri) {
      await invoke('local_mkdir', { path: joinPath(localPath.value, name) })
      await refreshLocal()
    }
  } catch (e) {
    notify(t('transfer.mkdirFailed', { error: backendError(e) }))
  }
}

// ── Keyboard shortcuts ───────────────────────────────────────────────────────

function onGlobalKeyDown(e: KeyboardEvent) {
  // Delete/F2/F5/F7 act on files — never while typing in a field (path bar, dialogs)
  if (isEditableTarget(e.target)) return
  if (e.key === 'F5') { e.preventDefault(); activePanel.value === 'local' ? uploadSelected() : downloadSelected() }
  if (e.key === 'Delete') { e.preventDefault(); deleteSelected() }
  if (e.key === 'F2') { e.preventDefault(); renameSelected() }
  if (e.key === 'F7') { e.preventDefault(); mkdirActive() }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function mockEntries(): FileEntry[] {
  return [
    { name: '..', path: '/home', isDir: true, isSymlink: false, size: 0, modified: null, permissions: null },
    { name: '.ssh', path: '/home/user/.ssh', isDir: true, isSymlink: false, size: 0, modified: Date.now() / 1000 - 86400, permissions: 0o700 },
    { name: 'projects', path: '/home/user/projects', isDir: true, isSymlink: false, size: 0, modified: Date.now() / 1000 - 3600, permissions: 0o755 },
    { name: '.bashrc', path: '/home/user/.bashrc', isDir: false, isSymlink: false, size: 3721, modified: Date.now() / 1000 - 7200, permissions: 0o644 },
    { name: 'Makefile', path: '/home/user/Makefile', isDir: false, isSymlink: false, size: 1240, modified: Date.now() / 1000 - 900, permissions: 0o644 },
    { name: 'README.md', path: '/home/user/README.md', isDir: false, isSymlink: false, size: 4096, modified: Date.now() / 1000 - 300, permissions: 0o644 },
  ]
}

// ── Lifecycle ────────────────────────────────────────────────────────────────

onMounted(() => {
  if (hasTauri) invoke<string[]>('local_drives').then(d => { drives.value = d }).catch(() => {})
  connect()
})

onUnmounted(() => {
  passwordToSave = undefined
  cleanupListeners()
  forgetRemoteFiles(props.tab.id)
  if (hasTauri) invoke('sftp_disconnect', { tabId: props.tab.id }).catch(() => {})
})

watch(() => props.tab.isActive, (active) => {
  if (active && tab.status === 'connected') {
    nextTick(() => {
      if (panelsEl.value && leftWidth.value === 400) {
        leftWidth.value = Math.floor((panelsEl.value.offsetWidth - 5) / 2)
      }
    })
  }
})

// expose tab for use in template
const tab = props.tab
</script>

<style scoped>
.sftp-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-app);
  position: absolute;
  inset: 0;
  outline: none;
}

/* Toolbar */
.sftp-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 34px;
  padding: 0 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sftp-toolbar__left,
.sftp-toolbar__right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sftp-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); box-shadow: 0 0 5px var(--status-connected); }
.dot--connecting { background: var(--status-connecting); animation: pulse-dot 1.2s infinite; }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }
@keyframes pulse-dot { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }

.sftp-toolbar__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.sftp-toolbar__host {
  font-size: 11px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.sftp-tbtn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.sftp-tbtn:hover { color: var(--color-danger); background: var(--bg-hover); }

/* Body */
.sftp-body {
  flex: 1;
  display: flex;
  overflow: hidden;
  position: relative;
}

/* Panels */
.sftp-panels {
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.sftp-panel-left {
  flex-shrink: 0;
  overflow: hidden;
  min-width: 0;
}

.sftp-splitter {
  width: 5px;
  flex-shrink: 0;
  background: var(--border-subtle);
  cursor: col-resize;
  transition: background var(--ease-fast);
}
.sftp-splitter:hover { background: var(--accent-blue-dim); }

.sftp-panel-right {
  flex: 1;
  overflow: hidden;
  min-width: 0;
}

/* Overlays */
.sftp-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-app);
  z-index: 10;
}

.sftp-connecting {
  gap: 16px;
  animation: fade-in var(--ease-slow);
}
@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }

.sftp-spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--border-default);
  border-top-color: var(--accent-blue);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  flex-shrink: 0;
}
@keyframes spin { to { transform: rotate(360deg); } }

.sftp-overlay__title { font-size: 14px; color: var(--text-primary); }
.sftp-overlay__sub   { font-size: 12px; color: var(--text-muted); margin-top: 3px; }

.sftp-error {
  flex-direction: column;
  gap: 12px;
  color: var(--color-danger);
}

.sftp-overlay__msg {
  font-size: 13px;
  color: var(--text-secondary);
  max-width: 360px;
  text-align: center;
}

.sftp-error__retry {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  background: var(--color-danger);
  color: #fff;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
}
.sftp-error__retry:hover { opacity: .85; }

/* Credentials overlay */
.sftp-creds { background: rgba(13, 17, 23, 0.85); backdrop-filter: blur(4px); }

.cred-box {
  width: 360px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 20px 60px rgba(0,0,0,.5);
  overflow: hidden;
  animation: fade-in var(--ease-normal);
}

.cred-box__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 18px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.cred-box__body {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cred-save-password {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 12px;
}

.cred-field { display: flex; flex-direction: column; gap: 5px; }

.cred-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.cred-input {
  height: 32px;
  padding: 0 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  color: var(--text-primary);
  font-size: 13px;
  font-family: var(--font-mono);
  transition: border-color var(--ease-fast);
  width: 100%;
}
.cred-input:focus { border-color: var(--accent-blue); outline: none; }

.cred-box__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--border-subtle);
}

.cred-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  transition: all var(--ease-fast);
}
.cred-btn--ghost { color: var(--text-secondary); }
.cred-btn--ghost:hover { color: var(--text-primary); background: var(--bg-hover); }
.cred-btn--primary { background: var(--accent-blue); color: var(--accent-fg); }
.cred-btn--primary:hover { opacity: .85; }

/* Rename overlay */
.sftp-rename-overlay { background: rgba(13, 17, 23, 0.75); backdrop-filter: blur(4px); }

.rename-box {
  width: 320px;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-default);
  border-radius: var(--r-lg);
  box-shadow: 0 16px 48px rgba(0,0,0,.4);
  overflow: hidden;
}

.rename-box__header {
  padding: 12px 16px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.rename-input {
  width: 100%;
  height: 36px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border: none;
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-primary);
  font-size: 13px;
  font-family: var(--font-mono);
}
.rename-input:focus { outline: none; border-bottom-color: var(--accent-blue); }

.rename-box__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 16px;
}

/* Action bar */
.sftp-actions {
  overflow-x: auto;
  white-space: nowrap;
  scrollbar-width: thin;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0 8px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sftp-actions__sep {
  width: 1px;
  height: 16px;
  background: var(--border-default);
  margin: 0 4px;
}

.sftp-action-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-secondary);
  transition: all var(--ease-fast);
}
.sftp-action-btn:hover:not(:disabled) { background: var(--bg-hover); color: var(--text-primary); }
.sftp-action-btn:disabled { opacity: .4; cursor: not-allowed; }
.sftp-action-btn--primary { color: var(--accent-blue); }
.sftp-action-btn--primary:hover:not(:disabled) { background: var(--accent-blue-glow); }

</style>
