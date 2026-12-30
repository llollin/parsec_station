<template>
  <div
    class="fpanel"
    :style="{ '--col-size': colWidths.size + 'px', '--col-date': colWidths.date + 'px' }"
    :class="{ 'fpanel--active': active, 'fpanel--drop': dropHover }"
    :data-drag-panel="dragId"
    :data-os-drop="osDropId"
    @mousedown.capture="$emit('focus')"
    @focusin="$emit('focus')"
    @keydown="onKeyDown"
    tabindex="0"
    ref="rootEl"
  >
    <!-- Panel header -->
    <div class="fpanel__header">
      <span class="fpanel__label">{{ label }}</span>
      <div class="fpanel__header-actions">
        <button class="fpanel__btn" :title="t('manager.back')" :disabled="loading || history.index <= 0" @click="travel(-1)"><ArrowLeftIcon :size="13" /></button>
        <button class="fpanel__btn" :title="t('manager.forward')" :disabled="loading || history.index >= history.paths.length - 1" @click="travel(1)"><ArrowRightIcon :size="13" /></button>
        <FolderBookmarks v-if="scope" :scope="scope" :path="path" @navigate="emit('navigate', $event)" />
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
      <select
        v-if="drives && drives.length > 1"
        class="fpanel__drive"
        :value="currentDrive"
        :title="t('files.drive')"
        @change="onDriveChange"
        @click.stop
      >
        <option v-if="!currentDrive" value="" disabled>—</option>
        <option v-for="d in drives" :key="d" :value="d">{{ driveLabel(d) }}</option>
      </select>
      <div v-if="!editing" ref="crumbBar" class="crumbs" :title="path" @dblclick="editPath">
        <template v-for="(part, index) in breadcrumbs(path)" :key="part.path">
          <ChevronRightIcon v-if="index" :size="11" />
          <button :title="part.path" @click="part.path === path ? editPath() : emit('navigate', part.path)">{{ part.name }}</button>
        </template>
      </div>
      <button v-if="!editing" class="fpanel__btn" :title="t('manager.edit')" @click="editPath"><PencilIcon :size="12" /></button>
      <input v-if="editing" ref="pathInput"
        class="fpanel__path-input"
        v-model="pathEdit"
        @keydown.enter.stop="commitPath"
        @keydown.escape.stop="editing = false"
        @blur="editing = false"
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
        <span class="fpanel__col-grip" :title="t('files.resizeColumn')" @click.stop @mousedown.prevent.stop="startColResize('size', $event)" />
        {{ t('common.size') }}
        <span class="fpanel__sort-icon" v-if="sortField === 'size'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
      </div>
      <div class="fpanel__col fpanel__col--date" @click="toggleSort('date')">
        <span class="fpanel__col-grip" :title="t('files.resizeColumn')" @click.stop @mousedown.prevent.stop="startColResize('date', $event)" />
        {{ t('common.modified') }}
        <span class="fpanel__sort-icon" v-if="sortField === 'date'">{{ sortDir === 'asc' ? '↑' : '↓' }}</span>
      </div>
    </div>

    <!-- File list -->
    <div
      class="fpanel__list"
      ref="listEl"
      @contextmenu.prevent
      @mousedown.right="onRightDown"
      @mousedown.left="onLeftDown"
    >
      <div v-if="loading" class="fpanel__loading">
        <div class="fpanel__spinner" />
        {{ t('files.loading') }}
      </div>

      <template v-else>
        <button v-if="showParent && parentPath" class="fpanel__item fpanel__item--dir parent-row"
          :title="t('files.goUp')" @click.stop="navigateUp">
          <span class="fpanel__item-icon"><CornerUpLeftIcon :size="14" /></span>
          {{ t('common.up') }}
        </button>
        <div
          v-for="entry in sorted"
          :key="entry.path"
          class="fpanel__item"
          :class="{
            'fpanel__item--dir': entry.isDir,
            'fpanel__item--selected': selectedSet.has(entry.path),
            'fpanel__item--cursor': cursor === entry.path,
            'fpanel__item--drop': dropDir === entry.path,
          }"
          :data-path="entry.path"
          :data-dir-path="entry.isDir && entry.name !== '..' ? entry.path : undefined"
          @click.exact.stop="setCursor(entry, $event)"
          @click.ctrl.stop="toggleSelect(entry)"
          @click.shift.stop="shiftSelect(entry)"
          @dblclick.stop="onDblClick(entry)"
          @mouseenter="onRightEnter(entry)"
        >
          <span class="fpanel__item-icon">
            <FolderIcon v-if="entry.isDir && entry.name !== '..'" :size="14" />
            <CornerUpLeftIcon v-else-if="entry.name === '..'" :size="14" />
            <FileIcon v-else :size="14" />
          </span>
          <span class="fpanel__item-name" :title="entry.permissions != null ? `${entry.name}\n${permString(entry.permissions)}` : entry.name">
            {{ entry.name }}
            <span v-if="entry.isSymlink" class="fpanel__symlink-badge">→</span>
          </span>
          <span class="fpanel__item-size">{{ entry.isDir ? '' : fmtSize(entry.size) }}</span>
          <span class="fpanel__item-date">{{ fmtDate(entry.modified) }}</span>
        </div>

        <div v-if="!loading && error" class="fpanel__empty fpanel__empty--err">
          <AlertCircleIcon :size="16" />
          <span>{{ error }}</span>
        </div>
        <div v-else-if="!loading && sorted.length === 0" class="fpanel__empty">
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

    <ContextMenu
      v-if="menuState"
      :items="menuState.items"
      :x="menuState.x"
      :y="menuState.y"
      @close="menuState = null"
    />
  </div>
</template>

<script lang="ts">
import { ref as moduleRef } from 'vue'

/**
 * Drags between panels, shared by every FilePanel in the window. They are
 * done with mouse events, not HTML5 drag & drop, which WebView2 doesn't
 * deliver while native file drops from the OS are enabled.
 */
interface PanelSlot { acceptFrom?: string; onDrop: (sourceId: string) => void }
const dragPanels = new Map<string, PanelSlot>()
/** Panel under the pointer that would accept the current drag */
const dragHoverPanel = moduleRef<string | null>(null)

/** Size and date column widths, shared by every panel and remembered */
const COLS_KEY = 'parsec.fileColumns'
const COL_DEFAULTS = { size: 64, date: 96 }
const colWidths = moduleRef<{ size: number; date: number }>((() => {
  try {
    const saved = JSON.parse(localStorage.getItem(COLS_KEY) ?? '{}')
    return { ...COL_DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) }
  } catch {
    return { ...COL_DEFAULTS }
  }
})())
</script>

<script setup lang="ts">
import { isEditableTarget } from '@/utils/dom'
import { useI18n } from 'vue-i18n'
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import FolderBookmarks from './FolderBookmarks.vue'
import { breadcrumbs, FolderHistory } from '@/utils/fileNavigation'
import ContextMenu, { type MenuItem } from '@/components/common/ContextMenu.vue'
import { registerOsDrop, osDropHover } from '@/composables/osFileDrop'
import { parentOf } from '@/utils/path'
import { permString } from '@/utils/perms'
import {
  ArrowLeftIcon, ArrowRightIcon, ChevronRightIcon, PencilIcon, ArrowUpIcon, RefreshCwIcon, FolderPlusIcon,
  FolderIcon, FileIcon, CornerUpLeftIcon, AlertCircleIcon,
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
  showParent?: boolean
  remoteDocument?: boolean
  scope?: string
  /** Why the folder could not be read (shown instead of "empty") */
  error?: string
  active: boolean
  /** Enables dragging rows to another panel; unique per panel */
  dragId?: string
  /** Panels whose rows may be dropped here */
  acceptFrom?: string
  /** Accepts files dragged in from the OS; unique per panel */
  osDropId?: string
  /** Local drive roots for the drive picker (shown when there are several) */
  drives?: string[]
  /** Items of the right-click menu: for a row (`entry`) or for the empty space */
  menu?: (entry: FileEntry | null, selected: FileEntry[]) => MenuItem[]
}>()

const { t, locale } = useI18n()

const emit = defineEmits<{
  navigate: [path: string]
  refresh: []
  mkdir: []
  focus: []
  /** Rows dragged from the `acceptFrom` panel were dropped here */
  drop: [sourceId: string]
  /** A file was double-clicked or opened with Enter */
  open: [entry: FileEntry]
  preview: [entry: FileEntry]
  /** Files from the OS were dropped — on a folder row (`dir`) or elsewhere (null) */
  osDrop: [paths: string[], dir: string | null]
}>()

// ── Internal state ──────────────────────────────────────────────────────────

const rootEl = ref<HTMLElement>()
const listEl = ref<HTMLElement>()

const pathEdit = ref(props.path)
const editing = ref(false)
const pathInput = ref<HTMLInputElement>()
const crumbBar = ref<HTMLElement>()
const history = ref(new FolderHistory())

function travel(delta: number) {
  if (props.loading) return
  const path = history.value.move(delta)
  if (path) emit('navigate', path)
}
function editPath() {
  pathEdit.value = props.path
  editing.value = true
  nextTick(() => { pathInput.value?.focus(); pathInput.value?.select() })
}
watch(() => props.scope, () => { history.value = new FolderHistory() })
watch(() => [props.path, props.loading, props.error, props.scope], () => {
  if (!props.loading && !props.error && props.path) history.value.visit(props.path)
  else if (props.error) history.value.pending = -1
}, { immediate: true })
watch([crumbBar, () => props.path], () => {
  if (crumbBar.value) crumbBar.value.scrollLeft = crumbBar.value.scrollWidth
}, { flush: 'post' })
const cursor   = ref<string | null>(null)
const selected = ref<Set<string>>(new Set())
const lastClickIdx = ref(-1)

type SortField = 'name' | 'size' | 'date'
const sortField = ref<SortField>('name')
const sortDir   = ref<'asc' | 'desc'>('asc')

// ── Computed ────────────────────────────────────────────────────────────────

const selectedSet = computed(() => selected.value)

const parentPath = computed(() => parentOf(props.path))

const sorted = computed(() => {
  const items = [...props.entries]
  const dotdot = items.findIndex(e => e.name === '..')
  let prefix: FileEntry[] = []
  if (dotdot !== -1) {
    const parent = items.splice(dotdot, 1)
    if (!props.showParent) prefix = parent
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

watch(() => props.path, () => {
  editing.value = false
  selected.value.clear()
  lastClickIdx.value = -1
  cursor.value = null
  if (listEl.value) listEl.value.scrollTop = 0
})
watch(() => props.entries, () => {
  // keep cursor valid
  if (cursor.value && !props.entries.find(e => e.path === cursor.value)) {
    cursor.value = sorted.value[0]?.path ?? null
  }
})

// ── Navigation ───────────────────────────────────────────────────────────────

function commitPath() {
  editing.value = false
  rootEl.value?.focus()
  if (pathEdit.value && pathEdit.value !== props.path) {
    emit('navigate', pathEdit.value)
  }
}

function navigateUp() {
  if (parentPath.value) emit('navigate', parentPath.value)
}

function onDblClick(entry: FileEntry) {
  if (entry.isDir) emit('navigate', entry.path)
  else emit('open', entry)
}

// ── Drives ───────────────────────────────────────────────────────────────────

const driveLabel = (d: string) => d.replace(/[\\/]+$/, '') || d

const currentDrive = computed(() => {
  const p = props.path.toLowerCase()
  return props.drives?.find(d => p.startsWith(driveLabel(d).toLowerCase())) ?? ''
})

function onDriveChange(e: Event) {
  const drive = (e.target as HTMLSelectElement).value
  if (drive) emit('navigate', drive)
}

function entryAt(target: EventTarget | null): FileEntry | null {
  const path = (target as Element | null)?.closest?.<HTMLElement>('[data-path]')?.dataset.path
  return path === undefined ? null : sorted.value.find(e => e.path === path) ?? null
}

// ── Drag & drop between panels ───────────────────────────────────────────────

const DRAG_THRESHOLD = 5

let pressed: { x: number; y: number; entry: FileEntry } | null = null
let dragging = false
let ghost: HTMLElement | null = null
/** The click that ends a drag must not reset the selection */
let swallowClick = false

const dropHover = computed(() =>
  (!!props.dragId && dragHoverPanel.value === props.dragId)
  || (!!props.osDropId && osDropHover.value?.id === props.osDropId))

/** Folder row the OS files would be dropped into */
const dropDir = computed(() => {
  const hover = osDropHover.value
  if (!props.osDropId || hover?.id !== props.osDropId) return null
  return hover.el.closest<HTMLElement>('[data-dir-path]')?.dataset.dirPath ?? null
})

function onLeftDown(e: MouseEvent) {
  const entry = entryAt(e.target)
  if (!props.dragId || !entry || entry.name === '..' || e.ctrlKey || e.shiftKey) return
  pressed = { x: e.clientX, y: e.clientY, entry }
  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragEnd)
}

function panelUnder(e: MouseEvent): string | null {
  const id = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)
    ?.closest<HTMLElement>('[data-drag-panel]')?.dataset.dragPanel
  return id && dragPanels.get(id)?.acceptFrom === props.dragId ? id : null
}

function onDragMove(e: MouseEvent) {
  if (!pressed) return
  if (!dragging) {
    if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < DRAG_THRESHOLD) return
    dragging = true
    // Dragging an unselected row drags just that row
    if (!selected.value.has(pressed.entry.path)) {
      selected.value = new Set([pressed.entry.path])
      cursor.value = pressed.entry.path
    }
    ghost = document.createElement('div')
    ghost.className = 'fpanel-drag-ghost'
    const n = selected.value.size
    ghost.textContent = n === 1 ? pressed.entry.name : t('files.dragCount', { n })
    document.body.appendChild(ghost)
    document.body.classList.add('fpanel-dragging')
  }
  ghost!.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`
  dragHoverPanel.value = panelUnder(e)
}

function onDragEnd(e: MouseEvent) {
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  const wasDragging = dragging
  pressed = null
  dragging = false
  ghost?.remove()
  ghost = null
  document.body.classList.remove('fpanel-dragging')
  dragHoverPanel.value = null
  if (!wasDragging) return
  swallowClick = true
  setTimeout(() => { swallowClick = false })
  const target = panelUnder(e)
  if (target && props.dragId) dragPanels.get(target)?.onDrop(props.dragId)
}

watch(() => [props.dragId, props.acceptFrom] as const, ([id, accept], old) => {
  if (old?.[0]) dragPanels.delete(old[0])
  if (id) dragPanels.set(id, { acceptFrom: accept, onDrop: src => emit('drop', src) })
}, { immediate: true })

// ── Files dropped from the OS ─────────────────────────────────────────────────

let unregisterOsDrop: (() => void) | null = null
watch(() => props.osDropId, (id) => {
  unregisterOsDrop?.()
  unregisterOsDrop = id
    ? registerOsDrop(id, (paths, el) => {
        emit('osDrop', paths, el.closest<HTMLElement>('[data-dir-path]')?.dataset.dirPath ?? null)
      })
    : null
}, { immediate: true })

// ── Selection ────────────────────────────────────────────────────────────────

function setCursor(entry: FileEntry, e?: MouseEvent) {
  if (swallowClick) return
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

// ── Right button: click = context menu, drag = mc-style selection ─────────────

const rightDragging = ref(false)
const rightDragMode = ref<'select' | 'deselect'>('select')
/** Row the right button went down on; selection painting starts once the pointer leaves it */
let rightStart: FileEntry | null = null
let rightMoved = false

function onRightDown(e: MouseEvent) {
  e.preventDefault()
  emit('focus')
  rootEl.value?.focus({ preventScroll: true })
  const entry = entryAt(e.target)
  rightStart = entry && entry.name !== '..' ? entry : null
  rightMoved = false
  rightDragging.value = true
  if (rightStart) {
    rightDragMode.value = selected.value.has(rightStart.path) ? 'deselect' : 'select'
  }
}

function onRightEnter(entry: FileEntry) {
  if (!rightDragging.value || entry.name === '..') return
  if (!rightMoved) {
    if (entry === rightStart) return
    rightMoved = true
    if (rightStart) applyRight(rightStart)
  }
  applyRight(entry)
  cursor.value = entry.path
  lastClickIdx.value = sorted.value.findIndex(en => en.path === entry.path)
}

function onRightUp(e: MouseEvent) {
  if (e.button !== 2 || !rightDragging.value) return
  rightDragging.value = false
  if (!rightMoved) openMenu(rightStart, e.clientX, e.clientY)
}

// ── Context menu ──────────────────────────────────────────────────────────────

const menuState = ref<{ items: MenuItem[]; x: number; y: number } | null>(null)

/** Like Explorer: a row outside the selection becomes the selection */
function openMenu(entry: FileEntry | null, x: number, y: number) {
  if (!props.menu) return
  if (entry) {
    if (!selected.value.has(entry.path)) selected.value = new Set([entry.path])
    cursor.value = entry.path
    lastClickIdx.value = sorted.value.findIndex(en => en.path === entry.path)
  }
  const sel = sorted.value.filter(e => e.name !== '..' && selected.value.has(e.path))
  const items = props.menu(entry, entry ? sel : [])
  if (items.length) menuState.value = { items, x, y }
}

/** Menu key / Shift+F10: the menu of the row under the cursor */
function openMenuAtCursor() {
  const entry = sorted.value.find(en => en.path === cursor.value && en.name !== '..') ?? null
  const row = listEl.value?.querySelector('.fpanel__item--cursor')?.getBoundingClientRect()
  const box = row ?? listEl.value?.getBoundingClientRect()
  if (box) openMenu(entry, box.left + 24, box.top + (row ? row.height : 8))
}

function applyRight(entry: FileEntry) {
  const s = new Set(selected.value)
  if (rightDragMode.value === 'select') s.add(entry.path)
  else s.delete(entry.path)
  selected.value = s
}

onMounted(() => window.addEventListener('mouseup', onRightUp))
onUnmounted(() => {
  window.removeEventListener('mouseup', onRightUp)
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  ghost?.remove()
  document.body.classList.remove('fpanel-dragging')
  if (props.dragId) dragPanels.delete(props.dragId)
  unregisterOsDrop?.()
})

// ── Column widths ───────────────────────────────────────────────────────────

const COL_MIN = 32
const COL_MAX = 240

/** The grip sits on the column's left edge: dragging left widens it */
function startColResize(col: 'size' | 'date', e: MouseEvent) {
  const startX = e.clientX
  const startW = colWidths.value[col]
  const onMove = (ev: MouseEvent) => {
    colWidths.value = { ...colWidths.value, [col]: Math.max(COL_MIN, Math.min(COL_MAX, startW + startX - ev.clientX)) }
  }
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    document.body.classList.remove('fpanel-col-resizing')
    try {
      localStorage.setItem(COLS_KEY, JSON.stringify(colWidths.value))
      window.dispatchEvent(new Event('parsec-preferences'))
    } catch { /* not remembered */ }
  }
  document.body.classList.add('fpanel-col-resizing')
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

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
  if (e.ctrlKey && e.code === 'KeyL') { e.preventDefault(); editPath(); return }
  if (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault()
    travel(e.key === 'ArrowLeft' ? -1 : 1)
    return
  }
  if ((e.target as HTMLElement).closest('button') && ['Enter', ' '].includes(e.key)) return
  // Keys typed into the path field edit the path, not the file list
  if (isEditableTarget(e.target)) return
  if (e.key === 'Backspace') {
    e.preventDefault()
    navigateUp()
    return
  }
  if (props.remoteDocument && !e.altKey && !e.ctrlKey && !e.shiftKey && (e.key === 'F3' || e.key === 'F4')) {
    e.preventDefault()
    const entry = sorted.value.find(en => en.path === cursor.value)
    if (entry && !entry.isDir) {
      if (e.key === 'F3') emit('preview', entry)
      else emit('open', entry)
    }
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    const entry = sorted.value.find(en => en.path === cursor.value)
    if (entry) onDblClick(entry)
    return
  }
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    e.preventDefault()
    openMenuAtCursor()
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

.crumbs { display: flex; align-items: center; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; background: var(--bg-app); border: 1px solid var(--border-default); border-radius: var(--r-xs); color: var(--text-muted); }
.crumbs > * { flex: none; }
.crumbs button { font: 12px var(--font-mono); color: var(--text-primary); padding: 2px 4px; white-space: pre; }
.crumbs button:hover { background: var(--bg-hover); color: var(--accent-blue); }
.fpanel__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  display: flex;
  gap: 4px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.fpanel__drive {
  flex-shrink: 0;
  height: 24px;
  padding: 0 4px;
  background: var(--bg-app);
  border: 1px solid var(--border-default);
  border-radius: var(--r-xs);
  color: var(--text-primary);
  font-size: 12px;
  font-family: var(--font-mono);
}
.fpanel__drive:focus { border-color: var(--accent-blue); outline: none; }

.fpanel__path-input {
  flex: 1;
  min-width: 0;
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
.fpanel__col--size { width: var(--col-size); flex-shrink: 0; text-align: right; justify-content: flex-end; position: relative; }
.fpanel__col--date { width: var(--col-date); flex-shrink: 0; text-align: right; justify-content: flex-end; position: relative; }

.fpanel__col-grip {
  position: absolute;
  left: -3px;
  top: -4px;
  bottom: -4px;
  width: 7px;
  cursor: col-resize;
}
.fpanel__col-grip::after {
  content: '';
  position: absolute;
  left: 3px;
  top: 6px;
  bottom: 6px;
  width: 1px;
  background: var(--border-default);
}
.fpanel__col-grip:hover::after { background: var(--accent-blue); }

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

.fpanel__empty--err {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px 12px;
  color: var(--accent-red, #e5534b);
  word-break: break-word;
}

.parent-row { width: 100%; font-size: 12px; cursor: pointer; }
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
.fpanel__item--drop { background: var(--accent-blue-glow); outline: 1px solid var(--accent-blue); outline-offset: -1px; }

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
  width: var(--col-size);
  overflow: hidden;
  white-space: nowrap;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-muted);
  text-align: right;
  font-family: var(--font-mono);
}

.fpanel__item-date {
  width: var(--col-date);
  overflow: hidden;
  text-overflow: ellipsis;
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

<style>
/* Lives in <body>, outside the scoped styles */
.fpanel-drag-ghost {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 1000;
  max-width: 260px;
  padding: 3px 8px;
  background: var(--bg-elevated);
  border: 1px solid var(--accent-blue);
  border-radius: var(--r-xs);
  font-size: 11px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
body.fpanel-dragging, body.fpanel-dragging * { cursor: copy !important; }
body.fpanel-col-resizing, body.fpanel-col-resizing * { cursor: col-resize !important; user-select: none; }
</style>
