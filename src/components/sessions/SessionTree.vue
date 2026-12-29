<template>
  <div class="tree" @pointerdown="startMove" @pointermove="trackMove" @pointerup="finishMove"
    @pointercancel="cancelMove" @lostpointercapture="cancelMove">
    <div v-if="moving?.folder" data-target="" class="root-target">{{ t('common.root') }}</div>
    <!-- Search -->
    <div v-show="!moving?.folder" class="tree__search">
      <SearchIcon :size="13" class="tree__search-icon" />
      <input
        v-model="sessions.searchQuery"
        class="tree__search-input"
        type="text"
        :placeholder="t('tree.search')"
        spellcheck="false"
      />
      <button v-if="sessions.searchQuery" class="tree__search-clear" @click="sessions.searchQuery = ''">
        <XIcon :size="11" />
      </button>
    </div>

    <div v-if="selected.size" class="batch">
      <span>{{ t('tree.selected', { n: selected.size }) }}</span>
      <button :title="t('sessionItem.addFavorite')" @click="batchFavorite(true)"><StarIcon :size="14" /></button>
      <button :title="t('sessionItem.removeFavorite')" @click="batchFavorite(false)"><StarOffIcon :size="14" /></button>
      <button :title="t('common.cancel')" @click="selected.clear()"><XIcon :size="14" /></button>
      <select value="" :aria-label="t('tree.move')" @change="moveSelected">
        <option disabled value="">{{ t('tree.move') }}</option>
        <option v-for="g in sessions.allGroups" :key="g.id" :value="g.id">{{ groupDisplayName(g) }}</option>
      </select>
      <ColorPicker :model-value="batchMarker" @update:model-value="batchColor" />
    </div>
    <!-- Groups -->
    <div class="tree__body" @click="selectRow">
      <template v-if="view.flat">
        <SessionItem
          v-for="session in view.flat"
          :key="session.id"
          :session="session"
          :style="{ '--depth': 0 }"
        />
      </template>
      <template v-else>
        <SessionGroupNode
          v-for="group in view.groups"
          :key="group.id"
          :group="group"
          :depth="0"
        />
      </template>

      <!-- Empty state -->
      <div v-if="isEmpty" class="tree__empty">
        <SearchIcon :size="24" />
        <i18n-t v-if="sessions.searchQuery" keypath="tree.noMatch" tag="p" scope="global">
          <template #br><br /></template>
          <template #query><strong>{{ sessions.searchQuery }}</strong></template>
        </i18n-t>
        <p v-else>{{ t('tree.empty') }}</p>
      </div>
    </div>

    <!-- Import / export result -->
    <div v-if="ioMessage" class="tree__message" :class="{ 'tree__message--error': ioError }" @click="ioMessage = ''">
      {{ ioMessage }}
    </div>

    <!-- Footer -->
    <div class="tree__footer">
      <button class="tree__add-btn" @click="ui.showNewSession = true">
        <PlusIcon :size="13" />
        {{ t('tree.newSession') }}
      </button>
      <button class="tree__add-folder-btn" :title="t('tree.newGroup')" @click="addNewGroup">
        <FolderPlusIcon :size="13" />
      </button>
      <button class="tree__import-btn" :title="t('tree.importTitle')" :disabled="ioBusy" @click="importSessions">
        <DownloadIcon :size="13" />
      </button>
      <button class="tree__import-btn" :title="t('tree.exportTitle')" :disabled="ioBusy" @click="exportToFile">
        <UploadIcon :size="13" />
      </button>
    </div>

    <InputDialog
      v-if="passwordAsk"
      :key="passwordAsk.title"
      type="password"
      :trim="false"
      :title="passwordAsk.title"
      :placeholder="t('common.password')"
      @submit="answerPassword"
      @cancel="answerPassword(null)"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, provide, watch, onUnmounted } from 'vue'
import { StarIcon, StarOffIcon, SearchIcon, XIcon, PlusIcon, DownloadIcon, UploadIcon, FolderPlusIcon } from 'lucide-vue-next'
import SessionGroupNode from './SessionGroupNode.vue'
import SessionItem from './SessionItem.vue'
import { useSessionsStore } from '@/stores/sessions'
import { useUiStore } from '@/stores/ui'
import { useMacrosStore } from '@/stores/macros'
import ColorPicker from './ColorPicker.vue'
import { groupDisplayName, arrangeSessions } from '@/utils/sessionView'
import {
  exportSessions, decodeImportFile, parseImport,
  collectSecrets, encryptSecrets, decryptSecrets, applySecrets, WrongPasswordError,
} from '@/utils/sessionsIo'
import InputDialog from '@/components/common/InputDialog.vue'
import { confirmDialog } from '@/utils/dialogs'
import { useI18n } from 'vue-i18n'

const sessions = useSessionsStore()
const ui = useUiStore()
const selected = ref(new Set<string>())
provide('sessionSelection', selected)
let anchor = ''
watch(() => [sessions.searchQuery, ui.sessionGroupBy], () => { selected.value.clear(); anchor = '' })
watch(() => sessions.allSessions.map(s => s.id), ids => {
  for (const id of selected.value) if (!ids.includes(id)) selected.value.delete(id)
})

function selectRow(e: MouseEvent) {
  const row = (e.target as Element).closest<HTMLElement>('.session-item')
  const id = row?.dataset.move
  if (!id) return
  const ids = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.session-item'), el => el.dataset.move!)
  if (e.shiftKey && anchor && ids.includes(anchor)) {
    const start = ids.indexOf(anchor)
    const end = ids.indexOf(id)
    selected.value = new Set(ids.slice(Math.min(start, end), Math.max(start, end) + 1))
    return
  }
  anchor = id
  if (!e.ctrlKey && !e.metaKey) selected.value.clear()
  else if (!selected.value.delete(id)) selected.value.add(id)
}

function moveSelected(e: Event) {
  sessions.moveSessions([...selected.value], (e.target as HTMLSelectElement).value)
  selected.value.clear()
}

const batchMarker = computed(() => {
  const values = new Set(sessions.allSessions.filter(s => selected.value.has(s.id)).map(s => s.color ?? ''))
  return values.size === 1 ? [...values][0] : 'mixed'
})

function batchColor(color: string) {
  for (const s of sessions.allSessions) if (selected.value.has(s.id)) s.color = color
}
function batchFavorite(on: boolean) {
  for (const s of sessions.allSessions) if (selected.value.has(s.id)) s.isFavorite = on
}

// Tauri reserves native drag/drop for OS file uploads.
type Move = { id: string; folder: boolean; x: number; y: number; pointer: number }
let pending: Move | null = null
const moving = ref<Move | null>(null)
let highlighted: HTMLElement | null = null

function startMove(e: PointerEvent) {
  if (e.button || !e.isPrimary || ui.sessionGroupBy !== 'folders') return
  const el = e.target as HTMLElement
  if (el.closest('input,button,select')) return
  const row = el.closest<HTMLElement>('[data-move]')
  if (!row?.dataset.move) return
  window.addEventListener('pointerup', cancelMove, { once: true })
  pending = { id: row.dataset.move, folder: row.hasAttribute('data-target'), x: e.clientX, y: e.clientY, pointer: e.pointerId }
}

function trackMove(e: PointerEvent) {
  if (!pending || pending.pointer !== e.pointerId) return
  if (!e.buttons) return cancelMove()
  if (!moving.value) {
    if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < 6) return
    moving.value = pending
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    window.addEventListener('keydown', onMoveKey)
  }
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const body = el?.closest('.tree__body')
  if (body) {
    const box = body.getBoundingClientRect()
    if (e.clientY < box.top + 24) body.scrollTop -= 14
    if (e.clientY > box.bottom - 24) body.scrollTop += 14
  }
  clearHighlight()
  const drop = destination(e, moving.value)
  if (drop) {
    highlighted = drop.row
    drop.row.classList.add(drop.edge)
  }
}

function clearHighlight() {
  highlighted?.classList.remove('drop-target', 'drop-before', 'drop-after')
  highlighted = null
}

function destination(e: PointerEvent, item: Move) {
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-target], [data-parent]')
  if (!row) return
  const folder = row.hasAttribute('data-target')
  const manual = ui.sessionSort === 'manual' && !sessions.searchQuery.trim()
  const bounds = row.getBoundingClientRect()
  const fraction = (e.clientY - bounds.top) / bounds.height
  if (folder) {
    if (item.folder && manual && row.dataset.move && (fraction < .22 || fraction > .78)) {
      return { row, edge: fraction < .5 ? 'drop-before' : 'drop-after' }
    }
    return { row, edge: 'drop-target' }
  }
  if (item.folder || !manual) return
  // Starred shortcuts belong to their original folders.
  const owner = sessions.allGroups.find(g => g.id === row.dataset.parent)
  if (!owner?.sessions.some(s => s.id === row.dataset.move)) return
  return { row, edge: fraction < .5 ? 'drop-before' : 'drop-after' }
}

function finishMove(e: PointerEvent) {
  const item = moving.value
  const drop = item && destination(e, item)
  cancelMove()
  if (!item || !drop) return
  const { target, move, parent } = drop.row.dataset
  const after = drop.edge === 'drop-after'
  if (item.folder) {
    if (drop.edge === 'drop-target') sessions.moveGroup(item.id, target || undefined)
    else if (move) sessions.reorderGroup(item.id, move, after)
  } else {
    const ids = selected.value.has(item.id) ? [...selected.value] : [item.id]
    sessions.moveSessions(ids, target ?? parent!, parent ? move : undefined, after)
    selected.value.clear()
  }
}

function onMoveKey(e: KeyboardEvent) {
  if (e.key === 'Escape') cancelMove()
}

function cancelMove() {
  pending = moving.value = null
  clearHighlight()
  window.removeEventListener('pointerup', cancelMove)
  window.removeEventListener('keydown', onMoveKey)
}
onUnmounted(cancelMove)
const macros = useMacrosStore()
const { t } = useI18n()

const view = computed(() =>
  arrangeSessions(sessions.filteredGroups, ui.sessionSort, ui.sessionGroupBy, ui.collapsedVirtual))

const isEmpty = computed(() => (view.value.flat ? !view.value.flat.length : !view.value.groups.length))

// ── New group ─────────────────────────────────────────────────────────────
function addNewGroup() {
  const id = sessions.addGroup(t('tree.newGroupName'))
  ui.pendingRenameGroupId = id
}

// ── Import / export ───────────────────────────────────────────────────────
const isTauri   = '__TAURI_INTERNALS__' in window
const ioBusy    = ref(false)
const ioMessage = ref('')
const ioError   = ref(false)
let messageTimer: ReturnType<typeof setTimeout> | null = null

function showMessage(text: string, error = false) {
  ioMessage.value = text
  ioError.value = error
  if (messageTimer) clearTimeout(messageTimer)
  messageTimer = setTimeout(() => { ioMessage.value = '' }, error ? 12000 : 8000)
}

// Password prompt for exports/imports with passwords
const passwordAsk = ref<{ title: string; resolve: (v: string | null) => void } | null>(null)

function askPassword(title: string): Promise<string | null> {
  return new Promise(resolve => { passwordAsk.value = { title, resolve } })
}

function answerPassword(value: string | null) {
  const ask = passwordAsk.value
  passwordAsk.value = null
  ask?.resolve(value || null)
}

/** The export password, typed twice; null = export without passwords */
async function chooseExportPassword(): Promise<string | null> {
  let title = t('io.exportPassword')
  for (;;) {
    const first = await askPassword(title)
    if (!first) return null
    const second = await askPassword(t('io.exportPasswordRepeat'))
    if (second === null) return null
    if (first === second) return first
    title = t('io.passwordsDiffer')
  }
}

async function importSessions() {
  if (!isTauri || ioBusy.value) return
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({
    title: t('io.importDialog'),
    multiple: false,
    directory: false,
    filters: [
      { name: t('io.filterSessions'), extensions: ['json', 'mxtsessions', 'ini'] },
      { name: t('io.allFiles'), extensions: ['*'] },
    ],
  })
  if (!path) return

  ioBusy.value = true
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const bytes = await invoke<ArrayBuffer>('import_read_file', { path })
    const result = parseImport(decodeImportFile(bytes))
    const { groups, macros: importedMacros, skipped } = result
    // Passwords in the file are locked with the export password
    let unlocked = !result.secrets
    if (result.secrets) {
      let title = t('io.importPassword')
      for (;;) {
        const password = await askPassword(title)
        if (!password) break
        try {
          applySecrets(result, await decryptSecrets(result.secrets, password))
          unlocked = true
          break
        } catch (e) {
          if (!(e instanceof WrongPasswordError)) throw e
          title = t('io.wrongPassword')
        }
      }
    }
    const resolved = new Map<string, string>()
    const { added, duplicates, passwords } = sessions.importGroups(groups, resolved)
    for (const macro of importedMacros) {
      if (macro.sessionId !== undefined) macro.sessionId = resolved.get(macro.sessionId) ?? ''
    }
    const addedMacros = macros.importMacros(importedMacros)

    const parts = [t('io.imported', added)]
    if (addedMacros) parts.push(t('io.macros', addedMacros))
    if (duplicates) parts.push(t('io.duplicates', { n: duplicates }))
    if (passwords) parts.push(t('io.passwordsFilled', passwords))
    if (!unlocked) parts.push(t('io.withoutPasswords'))
    if (skipped.length) {
      const list = skipped.slice(0, 3).join('; ') + (skipped.length > 3 ? '; …' : '')
      parts.push(t('io.skipped', { n: skipped.length, list }))
    }
    showMessage(parts.join(' · '), added === 0 && addedMacros === 0 && skipped.length > 0)
  } catch (e) {
    showMessage(t('io.importFailed', { error: e instanceof Error ? e.message : String(e) }), true)
  } finally {
    ioBusy.value = false
  }
}

async function exportToFile() {
  if (!isTauri || ioBusy.value) return
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({
    title: t('io.exportDialog'),
    defaultPath: 'parsec-sessions.json',
    filters: [{ name: t('io.filterParsec'), extensions: ['json'] }],
  })
  if (!path) return

  // Passwords go only into an encrypted block, and only if the user wants them
  const secrets = collectSecrets(sessions.groups)
  let password: string | null = null
  if (Object.keys(secrets).length
    && await confirmDialog(t('io.includePasswords', { n: Object.keys(secrets).length }), { okLabel: t('io.withPasswords') })) {
    password = await chooseExportPassword()
    if (!password) return
  }

  ioBusy.value = true
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const block = password ? await encryptSecrets(secrets, password) : undefined
    await invoke('export_write_file', { path, contents: exportSessions(sessions.groups, macros.macros, block) })
    if (block) showMessage(t('io.exportedEncrypted', sessions.totalCount))
    else showMessage(macros.macros.length
      ? t('io.exportedWithMacros', {
        sessions: t('io.sessionsCount', sessions.totalCount),
        macros: t('io.macros', macros.macros.length),
      })
      : t('io.exported', sessions.totalCount))
  } catch (e) {
    showMessage(t('io.exportFailed', { error: e instanceof Error ? e.message : String(e) }), true)
  } finally {
    ioBusy.value = false
  }
}
</script>

<style scoped>
.batch { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 12px; font-size: 12px; color: var(--text-secondary); }
.batch span { flex: 1; }
.batch button { padding: 3px; }
.batch button:hover { color: var(--accent-blue); }
.batch select { width: 100%; padding: 4px; background: var(--bg-elevated); color: inherit; }
.tree :deep(.drop-before) { box-shadow: inset 0 2px var(--accent-blue); }
.tree :deep(.drop-after) { box-shadow: inset 0 -2px var(--accent-blue); }
.tree :deep(.drop-target) { outline: 1px solid var(--accent-blue); background: var(--bg-active); }
.root-target { padding: 6px; margin: 4px; border: 1px dashed var(--border-default); text-align: center; color: var(--text-secondary); }
.tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

/* Search bar */
.tree__search {
  position: relative;
  display: flex;
  align-items: center;
  margin: 8px 8px 4px;
  flex-shrink: 0;
}

.tree__search-icon {
  position: absolute;
  left: 9px;
  color: var(--text-muted);
  pointer-events: none;
}

.tree__search-input {
  width: 100%;
  height: 28px;
  padding: 0 28px 0 30px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  font-size: 12px;
  color: var(--text-primary);
}
.tree__search-input::placeholder { color: var(--text-muted); }

.tree__search-clear {
  position: absolute;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: var(--r-xs);
  color: var(--text-muted);
}
.tree__search-clear:hover { color: var(--text-primary); background: var(--bg-hover); }

/* Body */
.tree__body {
  flex: 1;
  overflow-y: auto;
  padding: 4px 4px;
}

/* Empty state */
.tree__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px 16px;
  color: var(--text-muted);
  text-align: center;
  font-size: 12px;
  line-height: 1.6;
}

/* Footer */
.tree__footer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.tree__add-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 1;
  height: 28px;
  padding: 0 10px;
  background: var(--bg-active);
  color: var(--accent-blue);
  border-radius: var(--r-sm);
  font-size: 12px;
  font-weight: 500;
  border: 1px solid var(--accent-blue-dim);
  transition: background var(--ease-fast);
}
.tree__add-btn:hover { background: var(--bg-hover); }

.tree__add-folder-btn {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--text-muted);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.tree__add-folder-btn:hover { color: var(--accent-blue); background: var(--bg-hover); }

.tree__import-btn {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--text-muted);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.tree__import-btn:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-hover); }
.tree__import-btn:disabled { opacity: .5; cursor: progress; }

/* Import / export result */
.tree__message {
  margin: 0 8px 6px;
  padding: 6px 8px;
  border-radius: var(--r-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-secondary);
  cursor: pointer;
  word-break: break-word;
}
.tree__message--error { color: var(--color-danger); border-color: var(--color-danger); }
</style>
