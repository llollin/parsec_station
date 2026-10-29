<template>
  <div
    class="fpanel"
    :class="{ 'fpanel--active': active, 'fpanel--drop': dropHover }"
    @mousedown.capture="$emit('focus')"
    @focusin="$emit('focus')"
    @dragover="onDragOver"
    @dragleave="dropHover = false"
    @drop="onDrop"
    @keydown="onKeyDown"
    tabindex="0"
    ref="rootEl"
  >
    <!-- Panel header -->
    <div class="fpanel__header">
      <span class="fpanel__label">{{ label }}</span>
      <div class="fpanel__header-actions">
        <button class="fpanel__btn" :disabled="!parentPath" @click.stop="navigateUp" :title="t('files.goUp')">
          <ArrowUpIcon :size="13" />
        </button>
        <button class="fpanel__btn" @click.stop="$emit('refresh')" :title="t('common.refresh')">
          <RefreshCwIcon :size="13" />
        </button>
        <button class="fpanel__btn" @click.stop="$emit('mkdir')" :title="t('files.newFolderF7')">
          <FolderPlusIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Path bar -->
    <div class="fpanel__path">
      <input
        class="fpanel__path-input"
        v-model="pathEdit"
        @keydown.enter.stop="commitPath"
        @keydown.escape.stop="pathEdit = path"
        @blur="pathEdit = path"
        @focus="$emit('focus')"
        @click.stop
        spellcheck="false"
      />
    </div>

    <!-- Column headers -->
    <div class="fpanel__cols">
      <div class="fpanel__col fpanel__col--name" @click="toggleSort('name')">
        {{ t('common.name') }}
        <span class="fpanel__sort-icon" v-if="sortField === 'name'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
      </div>
      <div class="fpanel__col fpanel__col--size" @click="toggleSort('size')">
        {{ t('common.size') }}
        <span class="fpanel__sort-icon" v-if="sortField === 'size'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
      </div>
      <div class="fpanel__col fpanel__col--date" @click="toggleSort('date')">
        {{ t('common.modified') }}
        <span class="fpanel__sort-icon" v-if="sortField === 'date'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
      </div>
    </div>

    <!-- File list -->
    <div class="fpanel__list" ref="listEl" @contextmenu.prevent>
      <div v-if="loading" class="fpanel__loading">
        <div class="fpanel__spinner" />
        {{ t('files.loading') }}
      </div>

      <template v-else>
        <div
          v-for="entry in sorted"
          :key="entry.path"
          class="fpanel__item"
          :class="{
            'fpanel__item--dir': entry.isDir,
            'fpanel__item--selected': selectedSet.has(entry.path),
            'fpanel__item--cursor': cursor === entry.path,
          }"
          :draggable="!!dragId && entry.name !== '..'"
          @dragstart="onDragStart(entry, $event)"
          @dragend="endDrag"
          @click.exact.stop="setCursor(entry, $event)"
          @click.ctrl.stop="toggleSelect(entry)"
          @click.shift.stop="shiftSelect(entry)"
          @dblclick.stop="onDblClick(entry)"
          @mousedown.right="onRightDown(entry, $event)"
          @mouseenter="onRightEnter(entry)"
        >
          <span class="fpanel__item-icon">
            <FolderIcon v-if="entry.isDir && entry.name !== '..'" :size="14" />
            <CornerUpLeftIcon v-else-if="entry.name === '..'" :size="14" />
            <FileIcon v-else :size="14" />
          </span>
          <span class="fpanel__item-name" :title="entry.name">
            {{ entry.name }}
            <span v-if="entry.isSymlink" class="fpanel__symlink-badge">→</span>
          </span>
          <span class="fpanel__item-size">{{ entry.isDir ? '' : fmtSize(entry.size) }}</span>
          <span class="fpanel__item-date">{{ fmtDate(entry.modified) }}</span>
        </div>

        <div v-if="!loading && sorted.length === 0" class="fpanel__empty">
          {{ t('files.empty') }}
        </div>
      </template>
    </div>

    <!-- Panel status bar -->
    <div class="fpanel__footer">
      <span v-if="selectedSet.size > 0">
        {{ t('files.selected', { n: selectedSet.size, size: fmtSize(selectedTotalSize) }) }}
      </span>
      <span v-else>{{ t('files.items', sorted.length) }}</span>
    </div>
  </div>
</template>

<script lang="ts">
/** Panel a drag started from — shared by every FilePanel in the window */
let dragSource: string | null = null
</script>

<script setup lang="ts">
import { isEditableTarget } from '@/utils/dom'
import { useI18n } from 'vue-i18n'
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import {
  ArrowUpIcon, RefreshCwIcon, FolderPlusIcon,
  FolderIcon, FileIcon, CornerUpLeftIcon,
} from 'lucide-vue-next'

export interface FileEntry {
  name: string
  path: string
  isDir: boolean
  isSymlink: boolean
  size: number
  modified: number | null
  permissions: number | null
}

const props = defineProps<{
  label: string
  path: string
  entries: FileEntry[]
  loading: boolean
  active: boolean
  /** Enables dragging rows to another panel; unique per panel */
  dragId?: string
  /** Panels whose rows may be dropped here */
  acceptFrom?: string
}>()

const { t, locale } = useI18n()

const emit = defineEmits<{
  navigate: [path: string]
  refresh: []
  mkdir: []
  focus: []
  /** Rows dragged from the `acceptFrom` panel were dropped here */
  drop: [sourceId: string]
}>()

// ── Internal state ──────────────────────────────────────────────────────────

const rootEl = ref<HTMLElement>()
const listEl = ref<HTMLElement>()

const pathEdit = ref(props.path)
const cursor   = ref<string | null>(null)
const selected = ref<Set<string>>(new Set())
const lastClickIdx = ref(-1)

type SortField = 'name' | 'size' | 'date'
const sortField = ref<SortField>('name')
const sortDir   = ref<'asc' | 'desc'>('asc')

// ── Computed ────────────────────────────────────────────────────────────────

const selectedSet = computed(() => selected.value)

const parentPath = computed(() => {
  const p = props.path.replace(/\\/g, '/')
  const idx = p.lastIndexOf('/')
  if (idx <= 0) return null
  const parent = p.slice(0, idx) || '/'
  // Windows drive root: e.g., "C:" → stay there
  return parent === props.path ? null : parent
})

const sorted = computed(() => {
  const items = [...props.entries]
  const dotdot = items.findIndex(e => e.name === '..')
  let prefix: FileEntry[] = []
  if (dotdot !== -1) {
    prefix = items.splice(dotdot, 1)
  }

  items.sort((a, b) => {
    // dirs before files
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1

    let cmp = 0
    if (sortField.value === 'name') {
      cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    } else if (sortField.value === 'size') {
      cmp = (a.size ?? 0) - (b.size ?? 0)
    } else {
      cmp = (a.modified ?? 0) - (b.modified ?? 0)
    }
    return sortDir.value === 'asc' ? cmp : -cmp
  })

  return [...prefix, ...items]
})

const selectedTotalSize = computed(() =>
  props.entries.filter(e => selected.value.has(e.path)).reduce((s, e) => s + e.size, 0)
)

// ── Watch ───────────────────────────────────────────────────────────────────

watch(() => props.path, (p) => { pathEdit.value = p })
watch(() => props.entries, () => {
  // keep cursor valid
  if (cursor.value && !props.entries.find(e => e.path === cursor.value)) {
    cursor.value = sorted.value[0]?.path ?? null
  }
})

// ── Navigation ───────────────────────────────────────────────────────────────

function commitPath() {
  if (pathEdit.value && pathEdit.value !== props.path) {
    emit('navigate', pathEdit.value)
  }
}

function navigateUp() {
  if (parentPath.value) emit('navigate', parentPath.value)
}

function onDblClick(entry: FileEntry) {
  if (entry.isDir) {
    emit('navigate', entry.path)
  }
}

// ── Drag & drop between panels ───────────────────────────────────────────────
// HTML5 drag data can't be read during dragover, so the source panel is kept
// in module state (all panels live in one window).

const dropHover = ref(false)

function onDragStart(entry: FileEntry, e: DragEvent) {
  if (!props.dragId || entry.name === '..') return
  // Dragging an unselected row drags just that row
  if (!selected.value.has(entry.path)) {
    selected.value = new Set([entry.path])
    cursor.value = entry.path
  }
  dragSource = props.dragId
  e.dataTransfer?.setData('text/plain', [...selected.value].join('\n'))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
}

function endDrag() {
  dragSource = null
}

function onDragOver(e: DragEvent) {
  if (!props.acceptFrom || dragSource !== props.acceptFrom) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
  dropHover.value = true
}

function onDrop(e: DragEvent) {
  dropHover.value = false
  if (!props.acceptFrom || dragSource !== props.acceptFrom) return
  e.preventDefault()
  const source = dragSource
  dragSource = null
  emit('drop', source)
}

// ── Selection ────────────────────────────────────────────────────────────────

function setCursor(entry: FileEntry, e?: MouseEvent) {
  cursor.value = entry.path
  lastClickIdx.value = sorted.value.findIndex(e => e.path === entry.path)
  if (!e?.ctrlKey && !e?.shiftKey) {
    selected.value = new Set([entry.path])
  }
}

function toggleSelect(entry: FileEntry) {
  const s = new Set(selected.value)
  if (s.has(entry.path)) {
    s.delete(entry.path)
  } else {
    s.add(entry.path)
    cursor.value = entry.path
  }
  selected.value = s
  lastClickIdx.value = sorted.value.findIndex(e => e.path === entry.path)
}

function shiftSelect(entry: FileEntry) {
  const idx = sorted.value.findIndex(e => e.path === entry.path)
  const from = lastClickIdx.value < 0 ? 0 : lastClickIdx.value
  const lo = Math.min(from, idx)
  const hi = Math.max(from, idx)
  const s = new Set(selected.value)
  sorted.value.slice(lo, hi + 1).forEach(e => s.add(e.path))
  selected.value = s
  cursor.value = entry.path
}

// ── Right-button selection (mc-style) ─────────────────────────────────────────

const rightDragging = ref(false)
const rightDragMode = ref<'select' | 'deselect'>('select')

function onRightDown(entry: FileEntry, e: MouseEvent) {
  e.preventDefault()
  emit('focus')
  if (entry.name === '..') return
  cursor.value = entry.path
  lastClickIdx.value = sorted.value.findIndex(en => en.path === entry.path)
  rightDragMode.value = selected.value.has(entry.path) ? 'deselect' : 'select'
  applyRight(entry)
  rightDragging.value = true
}

function onRightEnter(entry: FileEntry) {
  if (!rightDragging.value || entry.name === '..') return
  applyRight(entry)
  cursor.value = entry.path
  lastClickIdx.value = sorted.value.findIndex(en => en.path === entry.path)
}

function applyRight(entry: FileEntry) {
  const s = new Set(selected.value)
  if (rightDragMode.value === 'select') s.add(entry.path)
  else s.delete(entry.path)
  selected.value = s
}

function stopRightDrag() { rightDragging.value = false }

onMounted(() => window.addEventListener('mouseup', stopRightDrag))
onUnmounted(() => window.removeEventListener('mouseup', stopRightDrag))

// ── Sort ────────────────────────────────────────────────────────────────────

function toggleSort(field: SortField) {
  if (sortField.value === field) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortField.value = field
    sortDir.value = 'asc'
  }
}

// ── Keyboard ────────────────────────────────────────────────────────────────

function onKeyDown(e: KeyboardEvent) {
  // Keys typed into the path field edit the path, not the file list
  if (isEditableTarget(e.target)) return
  if (e.key === 'Backspace') {
    e.preventDefault()
    navigateUp()
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    const entry = sorted.value.find(en => en.path === cursor.value)
    if (entry?.isDir) emit('navigate', entry.path)
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    moveCursor(1)
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    moveCursor(-1)
    return
  }
  if (e.key === ' ') {
    e.preventDefault()
    const entry = sorted.value.find(en => en.path === cursor.value)
    if (entry) toggleSelect(entry)
    moveCursor(1)
    return
  }
  if (e.code === 'KeyA' && e.ctrlKey) {
    e.preventDefault()
    selected.value = new Set(sorted.value.map(e => e.path))
    return
  }
}

function moveCursor(delta: number) {
  if (!sorted.value.length) return
  const idx = cursor.value ? sorted.value.findIndex(e => e.path === cursor.value) : -1
  const next = Math.max(0, Math.min(sorted.value.length - 1, idx + delta))
  cursor.value = sorted.value[next].path
  lastClickIdx.value = next
  nextTick(() => scrollCursorIntoView())
}

function scrollCursorIntoView() {
  if (!listEl.value || !cursor.value) return
  const el = listEl.value.querySelector('.fpanel__item--cursor') as HTMLElement | null
  el?.scrollIntoView({ block: 'nearest' })
}

// ── Formatting ───────────────────────────────────────────────────────────────

function fmtSize(bytes: number): string {
  const units = t('files.sizeUnits').split(',')
  if (bytes === 0) return `0 ${units[0]}`
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  const val = bytes / Math.pow(1024, i)
  const digits = val < 10 ? 1 : 0
  return `${val.toLocaleString(locale.value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[i]}`
}

function fmtDate(ts: number | null): string {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const now = new Date()
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(locale.value, { month: 'short', day: 'numeric' })
      + ' '
      + d.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: 'short', day: 'numeric' })
}

// ── Exposed API ──────────────────────────────────────────────────────────────

defineExpose({
  // '..' points at the parent directory — never hand it to file operations (delete!)
  getSelected: () => sorted.value.filter(e => e.name !== '..' && selected.value.has(e.path)),
  clearSelection: () => { selected.value = new Set() },
  focus: () => rootEl.value?.focus(),
})
</script>

<style scoped>
.fpanel {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-panel);
  overflow: hidden;
  outline: none;
}

.fpanel--active {
  box-shadow: inset 0 0 0 1px var(--accent-blue-dim);
}

/* Header */
.fpanel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 28px;
  padding: 0 6px 0 10px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.fpanel__label {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.fpanel__header-actions {
  display: flex;
  gap: 1px;
}

.fpanel__btn {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.fpanel__btn:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-hover); }
.fpanel__btn:disabled { opacity: .3; cursor: not-allowed; }
.fpanel--drop { outline: 2px dashed var(--accent-blue); outline-offset: -4px; }

/* Path bar */
.fpanel__path {
  padding: 4px 6px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.fpanel__path-input {
  width: 100%;
  height: 24px;
  padding: 0 8px;
  background: var(--bg-app);
  border: 1px solid var(--border-default);
  border-radius: var(--r-xs);
  color: var(--text-primary);
  font-size: 12px;
  font-family: var(--font-mono);
}
.fpanel__path-input:focus { border-color: var(--accent-blue); outline: none; }

/* Column headers */
.fpanel__cols {
  display: flex;
  align-items: center;
  height: 24px;
  padding: 0 6px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
  flex-shrink: 0;
}

.fpanel__col {
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .06em;
  color: var(--text-muted);
  cursor: pointer;
  user-select: none;
  transition: color var(--ease-fast);
  display: flex;
  align-items: center;
  gap: 3px;
}
.fpanel__col:hover { color: var(--text-secondary); }

.fpanel__col--name { flex: 1; min-width: 0; }
.fpanel__col--size { width: 64px; flex-shrink: 0; text-align: right; justify-content: flex-end; }
.fpanel__col--date { width: 96px; flex-shrink: 0; text-align: right; justify-content: flex-end; }

.fpanel__sort-icon { font-size: 10px; }

/* File list */
.fpanel__list {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
}

.fpanel__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 80px;
  color: var(--text-muted);
  font-size: 12px;
}

.fpanel__spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--border-default);
  border-top-color: var(--accent-blue);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.fpanel__empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
}

.fpanel__item {
  display: flex;
  align-items: center;
  height: 22px;
  padding: 0 6px;
  gap: 6px;
  cursor: default;
  user-select: none;
  transition: background var(--ease-fast);
}
.fpanel__item:hover { background: var(--bg-hover); }
.fpanel__item--selected { background: var(--bg-active); }
.fpanel__item--cursor { outline: 1px solid var(--accent-blue-dim); outline-offset: -1px; }
.fpanel__item--dir .fpanel__item-name { color: var(--accent-blue); }

.fpanel__item-icon {
  flex-shrink: 0;
  color: var(--text-muted);
  display: flex;
  align-items: center;
}
.fpanel__item--dir .fpanel__item-icon { color: var(--color-warning); }

.fpanel__item-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fpanel__symlink-badge {
  font-size: 10px;
  color: var(--text-muted);
  margin-left: 3px;
}

.fpanel__item-size {
  width: 64px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-muted);
  text-align: right;
  font-family: var(--font-mono);
}

.fpanel__item-date {
  width: 96px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-muted);
  text-align: right;
  white-space: nowrap;
}

/* Footer */
.fpanel__footer {
  height: 20px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}

/* Scrollbar */
.fpanel__list::-webkit-scrollbar { width: 6px; }
.fpanel__list::-webkit-scrollbar-track { background: transparent; }
.fpanel__list::-webkit-scrollbar-thumb { background: var(--border-emphasis); border-radius: 3px; }
</style>
