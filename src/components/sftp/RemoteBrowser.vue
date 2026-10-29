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
        <FilePanel
          ref="panelRef"
          :label="source.proto === 'ftp' ? t('transfer.remoteFtp') : t('transfer.remote')"
          :path="path"
          :entries="entries"
          :loading="loading"
          :active="true"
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
          <button class="rbrowser__abtn" :title="t('transfer.uploadFiles')" :disabled="busy" @click="uploadFiles">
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
        </div>
      </template>
    </template>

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
      :title="t('terminal.authTitle', { host: kbdPrompt })"
      :placeholder="t('transfer.response')"
      :okLabel="t('terminal.authenticate')"
      @submit="submitKbd"
      @cancel="cancelKbd"
    />
  </div>
</template>

<script setup lang="ts">
import { confirmDialog, notify } from '@/utils/dialogs'
import { buildSshConfig } from '@/utils/sshConfig'
import { backendError } from '@/utils/backendError'
import { useI18n } from 'vue-i18n'
import { ref, computed, watch, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import {
  FolderOpenIcon, AlertCircleIcon, DownloadIcon, UploadIcon, PencilIcon, Trash2Icon,
} from 'lucide-vue-next'
import FilePanel from './FilePanel.vue'
import type { FileEntry } from './FilePanel.vue'
import InputDialog from '@/components/common/InputDialog.vue'
import { useTabsStore } from '@/stores/tabs'
import type { Tab } from '@/types'

const tabs = useTabsStore()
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
const busy     = ref(false)

// sidebar SSH-sftp session lifecycle
const connState = ref<'idle' | 'connecting' | 'connected' | 'error'>('connected')
const connError = ref('')
const sbConnected = new Set<string>()   // tab ids whose sb_ session is live

// transfer + auth
const transfer = ref<{ name: string; transferred: number; total: number; direction: 'upload' | 'download' } | null>(null)
const transferPct = computed(() =>
  !transfer.value || !transfer.value.total ? 0
    : Math.round((transfer.value.transferred / transfer.value.total) * 100))

const kbdPrompt = ref<string | null>(null)
let unlistenKbd: UnlistenFn | null = null
let unlistenProgress: UnlistenFn | null = null

// dialogs
const mkdirOpen    = ref(false)
const renameTarget = ref<FileEntry | null>(null)

// ── helpers ───────────────────────────────────────────────────────────────────

function basename(p: string): string {
  return p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? p
}
function joinRemote(base: string, name: string): string {
  return base.replace(/\/+$/, '') + '/' + name
}
function parentDir(p: string): string {
  const cleaned = p.replace(/\/+$/, '')
  const idx = cleaned.lastIndexOf('/')
  return idx <= 0 ? '/' : cleaned.slice(0, idx)
}

// ── connection (only for sidebar SSH sessions) ─────────────────────────────────

async function ensureSidebarSession(s: Source): Promise<boolean> {
  if (!s.isSidebar || !hasTauri) return true
  const baseId = s.tab.id
  if (sbConnected.has(baseId)) return true

  connState.value = 'connecting'
  connError.value = ''
  cleanupConnListeners()

  unlistenKbd = await listen<{ prompts: { prompt: string; echo: boolean }[] }>(
    `ssh_keyboard_${s.sessionId}`,
    (e) => { kbdPrompt.value = backendError(e.payload.prompts[0]?.prompt ?? '').replace(/:?\s*$/, '') || t('common.password') },
  )
  unlistenProgress = await listen<{ name: string; transferred: number; total: number; direction: 'upload' | 'download' }>(
    `sftp_progress_${s.sessionId}`,
    (e) => { transfer.value = e.payload },
  )

  try {
    await invoke('sftp_connect', {
      tabId: s.sessionId,
      config: buildSshConfig(s.tab),
    })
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
  const s = source.value
  kbdPrompt.value = null
  if (s) await invoke('ssh_keyboard_response', { tabId: s.sessionId, answers: [answer] })
}
function cancelKbd() {
  const s = source.value
  kbdPrompt.value = null
  if (s) invoke('ssh_keyboard_response', { tabId: s.sessionId, answers: [] }).catch(() => {})
}

function cleanupConnListeners() {
  unlistenKbd?.(); unlistenKbd = null
  unlistenProgress?.(); unlistenProgress = null
}

// ── listing ─────────────────────────────────────────────────────────────────

async function reload(reconnect = false) {
  const s = source.value
  if (!s) return
  if (s.isSidebar) {
    if (reconnect) sbConnected.delete(s.tab.id)
    const ok = await ensureSidebarSession(s)
    if (!ok) return
  } else {
    connState.value = 'connected'
  }
  if (!path.value) {
    try {
      path.value = await homeDir(s)
    } catch {
      path.value = '/'
    }
  }
  await list()
}

async function homeDir(s: Source): Promise<string> {
  if (!hasTauri) return '/'
  return s.proto === 'sftp'
    ? await invoke<string>('sftp_home_dir', { tabId: s.sessionId })
    : (await invoke<string>('ftp_home_dir', { tabId: s.sessionId })) || '/'
}

async function list() {
  const s = source.value
  if (!s || !hasTauri) { entries.value = []; return }
  loading.value = true
  try {
    const cmd = s.proto === 'sftp' ? 'sftp_list_dir' : 'ftp_list_dir'
    entries.value = await invoke<FileEntry[]>(cmd, { tabId: s.sessionId, path: path.value })
  } catch (e) {
    console.error('remote list failed:', e)
  } finally {
    loading.value = false
  }
}

async function navigate(p: string) {
  path.value = p
  await list()
}

// ── operations ────────────────────────────────────────────────────────────────

async function downloadSelected() {
  const s = source.value
  if (!s || busy.value) return
  const files = panelRef.value?.getSelected().filter(e => !e.isDir && e.name !== '..') ?? []
  if (!files.length) return
  busy.value = true
  try {
    for (const f of files) {
      const dest = await saveDialog({ defaultPath: f.name })
      if (!dest) continue
      transfer.value = { name: f.name, transferred: 0, total: f.size, direction: 'download' }
      const cmd = s.proto === 'sftp' ? 'sftp_download' : 'ftp_download'
      await invoke(cmd, { tabId: s.sessionId, remotePath: f.path, localPath: dest })
    }
    panelRef.value?.clearSelection()
  } catch (e) {
    notify(t('transfer.downloadFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
    transfer.value = null
  }
}

async function uploadFiles() {
  const s = source.value
  if (!s || busy.value) return
  const picked = await openDialog({ multiple: true })
  if (!picked) return
  const localFiles = Array.isArray(picked) ? picked : [picked]
  busy.value = true
  try {
    for (const lp of localFiles) {
      const name = basename(lp)
      transfer.value = { name, transferred: 0, total: 0, direction: 'upload' }
      const cmd = s.proto === 'sftp' ? 'sftp_upload' : 'ftp_upload'
      await invoke(cmd, { tabId: s.sessionId, localPath: lp, remotePath: joinRemote(path.value, name) })
    }
    await list()
  } catch (e) {
    notify(t('transfer.uploadFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
    transfer.value = null
  }
}

async function deleteSelected() {
  const s = source.value
  if (!s || busy.value) return
  const sel = panelRef.value?.getSelected().filter(e => e.name !== '..') ?? []
  if (!sel.length) return
  const dirNote = sel.some(e => e.isDir) ? `\n\n${t('transfer.foldersRecursive')}` : ''
  if (!(await confirmDialog(`${t('transfer.confirmDelete', sel.length)}\n${sel.map(e => e.name).join(', ')}${dirNote}`, { okLabel: t('common.delete') }))) return
  busy.value = true
  try {
    const cmd = s.proto === 'sftp' ? 'sftp_delete' : 'ftp_delete'
    for (const e of sel) {
      await invoke(cmd, { tabId: s.sessionId, path: e.path, isDir: e.isDir })
    }
    panelRef.value?.clearSelection()
    await list()
  } catch (e) {
    notify(t('transfer.deleteFailed', { error: backendError(e) }))
  } finally {
    busy.value = false
  }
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
    const newPath = joinRemote(parentDir(target.path), newName)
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
  path.value = ''
  entries.value = []
  if (source.value) reload()
  else connState.value = 'connected'
}, { immediate: true })

// Disconnect sidebar SSH sftp sessions whose tab was closed.
watch(() => tabs.tabs.map(t => t.id), (ids) => {
  for (const baseId of [...sbConnected]) {
    if (!ids.includes(baseId)) {
      invoke('sftp_disconnect', { tabId: `sb_${baseId}` }).catch(() => {})
      sbConnected.delete(baseId)
    }
  }
})

onUnmounted(() => {
  cleanupConnListeners()
  for (const baseId of sbConnected) {
    invoke('sftp_disconnect', { tabId: `sb_${baseId}` }).catch(() => {})
  }
  sbConnected.clear()
})
</script>

<style scoped>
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
.rbrowser__progress-fill {
  height: 100%;
  background: var(--accent-blue);
  border-radius: 2px;
  transition: width 200ms ease;
}
</style>
