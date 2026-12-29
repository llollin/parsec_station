<template>
  <div class="node" :style="{ '--depth': depth }">
    <!-- Group header -->
    <div
      class="node__header"
      :data-move="!group.virtual && group.id !== 'favorites' ? group.id : undefined"
      :data-target="group.virtual ? undefined : group.id"
      :class="{ 'node__header--renaming': renamingId === group.id }"
      role="button"
      tabindex="0"
      @contextmenu.prevent="openMenu"
      @click="toggle"
      @keydown.enter.space.prevent="toggle"
    >
      <component
        :is="group.expanded ? ChevronDownIcon : ChevronRightIcon"
        :size="12"
        class="node__chevron"
      />
      <span v-if="group.color" class="marker" :style="{ backgroundColor: group.color }" />
      <TreeIcon v-if="group.icon" :value="group.icon" />
      <FolderIcon v-else-if="group.id !== 'favorites'" :size="13" class="node__folder-icon" />
      <StarIcon v-else :size="13" class="node__star-icon" />

      <!-- Inline rename input -->
      <input
        v-if="renamingId === group.id"
        :ref="el => renamingId === group.id && (renameInput = el as HTMLInputElement)"
        v-model="renameValue"
        class="node__rename-input"
        spellcheck="false"
        @blur="saveRename(group.id)"
        @keydown.enter.prevent="saveRename(group.id)"
        @keydown.esc.prevent="cancelRename"
        @click.stop
      />
      <span
        v-else
        class="node__name"
        :class="{ 'node__name--top': depth === 0 }"
        @dblclick.stop="!group.virtual && startRename(group)"
      >{{ groupDisplayName(group) }}</span>

      <span v-if="renamingId !== group.id" class="node__count">{{ totalCount }}</span>

      <!-- Hover actions (not shown during rename) -->
      <div v-if="renamingId !== group.id && !group.virtual" class="node__actions">
        <button class="node__action" :title="t('common.icon')" @click.stop="picking = !picking"><PaletteIcon :size="11" /></button>
        <button class="node__action" :title="t('group.newSubfolder')" @click.stop="addSubfolder">
          <FolderPlusIcon :size="10" />
        </button>
        <button class="node__action" :title="t('common.rename')" @click.stop="startRename(group)">
          <PencilIcon :size="10" />
        </button>
        <button
          v-if="group.id !== 'favorites'"
          class="node__action node__action--danger"
          :title="t('common.delete')"
          @click.stop="requestDelete"
        >
          <Trash2Icon :size="10" />
        </button>
        <button class="node__action node__action--add" :title="t('group.newSessionHere')" @click.stop="newSessionHere">
          <PlusIcon :size="10" />
        </button>
      </div>
    </div>

    <div v-if="picking">
      <ColorPicker :model-value="group.color" @update:model-value="setColor" />
      <IconPicker :model-value="group.icon" @update:model-value="setIcon" />
    </div>
    <div v-if="!group.virtual" ref="menu" popover class="folder-menu" @click="menu?.hidePopover()">
      <button @click="newSessionHere">{{ t('group.newSessionHere') }}</button>
      <button @click="addSubfolder">{{ t('group.newSubfolder') }}</button>
      <button @click="startRename(group)">{{ t('common.rename') }}</button>
      <button @click="picking = true">{{ t('common.icon') }}</button>
      <ColorPicker :model-value="group.color" @update:model-value="setColor" />
      <button v-if="depth" @click="sessions.moveGroup(group.id)">{{ t('common.root') }}</button>
      <button v-if="group.id !== 'favorites'" class="danger" @click="requestDelete">{{ t('common.delete') }}</button>
    </div>

    <!-- Inline delete confirmation -->
    <div v-if="deleting" class="node__confirm">
      <span class="node__confirm-text">
        <i18n-t v-if="deleteCount" keypath="group.confirmDeleteWith" :plural="deleteCount" scope="global">
          <template #name><strong>{{ groupDisplayName(group) }}</strong></template>
          <template #n>{{ deleteCount }}</template>
        </i18n-t>
        <i18n-t v-else keypath="group.confirmDelete" scope="global">
          <template #name><strong>{{ groupDisplayName(group) }}</strong></template>
        </i18n-t>
      </span>
      <div class="node__confirm-actions">
        <button class="node__confirm-btn" @click="deleting = false">{{ t('group.no') }}</button>
        <button class="node__confirm-btn node__confirm-btn--danger" @click="doDelete">{{ t('common.delete') }}</button>
      </div>
    </div>

    <!-- Contents -->
    <div v-if="group.expanded" class="node__body">
      <SessionItem
        v-for="session in group.sessions"
        :key="session.id"
        :session="session"
        :parent-id="group.id"
        :style="{ '--depth': depth }"
      />
      <SessionGroupNode
        v-for="child in group.children ?? []"
        :key="child.id"
        :group="child"
        :depth="depth + 1"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted } from 'vue'
import {
  PaletteIcon, ChevronDownIcon, ChevronRightIcon, FolderIcon, StarIcon,
  PlusIcon, PencilIcon, Trash2Icon, FolderPlusIcon,
} from 'lucide-vue-next'
import ColorPicker from './ColorPicker.vue'
import IconPicker from './IconPicker.vue'
import TreeIcon from './TreeIcon.vue'
import SessionItem from './SessionItem.vue'
import { useSessionsStore } from '@/stores/sessions'
import { useUiStore } from '@/stores/ui'
import type { SessionGroup } from '@/types'
import { groupDisplayName } from '@/utils/sessionView'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ group: SessionGroup; depth: number }>()

const sessions = useSessionsStore()
const ui = useUiStore()
const { t } = useI18n()

const menu = ref<HTMLElement>()
function openMenu(e: MouseEvent) {
  const panel = menu.value
  if (!panel) return
  panel.showPopover()
  panel.style.left = Math.max(0, Math.min(e.clientX, window.innerWidth - panel.offsetWidth - 6)) + 'px'
  panel.style.top = Math.max(0, Math.min(e.clientY, window.innerHeight - panel.offsetHeight - 6)) + 'px'
}
function setColor(color: string) {
  const stored = sessions.allGroups.find(g => g.id === props.group.id)
  if (stored) stored.color = color
}
const picking = ref(false)
function setIcon(icon: string) {
  const stored = sessions.allGroups.find(g => g.id === props.group.id)
  if (stored) stored.icon = icon
  picking.value = false
}

function countSessions(g: SessionGroup): number {
  return g.sessions.length + (g.children ?? []).reduce((acc, c) => acc + countSessions(c), 0)
}
const totalCount = computed(() => countSessions(props.group))

// The shown group may be a search-filtered copy — deleting removes the stored
// group with everything in it, so count that one
const deleteCount = computed(() => {
  const stored = sessions.allGroups.find(g => g.id === props.group.id)
  return stored ? countSessions(stored) : totalCount.value
})

function toggle() {
  if (renamingId.value === props.group.id) return
  // Virtual groups (grouping by type) only exist in the view — remember their state there
  if (props.group.virtual) ui.toggleVirtualGroup(props.group.id)
  else sessions.toggleGroup(props.group.id)
}

// ── Rename ──────────────────────────────────────────────────────────────
const renamingId  = ref<string | null>(null)
const renameValue = ref('')
const renameInput = ref<HTMLInputElement | null>(null)

function startRename(group: SessionGroup) {
  renamingId.value  = group.id
  renameValue.value = groupDisplayName(group)
  nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  })
}

function saveRename(id: string) {
  if (renameValue.value.trim()) sessions.renameGroup(id, renameValue.value)
  renamingId.value = null
}

function cancelRename() {
  renamingId.value = null
}

onMounted(() => {
  if (ui.pendingRenameGroupId === props.group.id) {
    ui.pendingRenameGroupId = null
    startRename(props.group)
  }
})

// ── Delete ────────────────────────────────────────────────────────────────
const deleting = ref(false)

function requestDelete() {
  deleting.value = true
}

function doDelete() {
  sessions.removeGroup(props.group.id)
  deleting.value = false
}

// ── New subfolder ──────────────────────────────────────────────────────────
function addSubfolder() {
  if (!props.group.expanded) sessions.toggleGroup(props.group.id)
  const id = sessions.addGroup(t('group.newFolderName'), props.group.id)
  ui.pendingRenameGroupId = id
}

function newSessionHere() {
  ui.presetGroup = props.group.id
  ui.showNewSession = true
}
</script>

<style scoped>
.folder-menu { position: fixed; inset: auto; margin: 0; padding: 5px; background: var(--bg-elevated); color: var(--text-primary); border: 1px solid var(--border-default); border-radius: var(--r-md); box-shadow: 0 8px 26px #0005; }
.folder-menu > button { display: block; width: 100%; text-align: left; padding: 7px 10px; font-size: 13px; border-radius: var(--r-xs); }
.folder-menu > button:hover { background: var(--bg-hover); }
.danger { color: var(--color-danger); }
.marker { width: 4px; height: 14px; border-radius: 3px; flex: none; }
.node { margin-bottom: 2px; }

.node__header {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 4px 6px 4px calc(6px + var(--depth) * 14px);
  border-radius: var(--r-xs);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .01em;
  transition: background var(--ease-fast);
}
.node__header:hover { background: var(--bg-hover); }
.node__header:hover .node__actions, .node__actions:focus-within { opacity: 1; pointer-events: auto; }
.node__header:hover .node__count { opacity: 0; }
.node__header--renaming { background: var(--bg-hover); cursor: default; }

.node__chevron { color: var(--text-muted); flex-shrink: 0; }
.node__folder-icon { color: var(--accent-blue); flex-shrink: 0; }
.node__star-icon { color: var(--color-warning); flex-shrink: 0; }

.node__name {
  flex: 1;
  text-align: left;
  cursor: grab;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.node__name:not(.node__name--top) {
  font-weight: 500;
}

.node__count {
  font-size: 10px;
  color: var(--text-muted);
  background: var(--bg-elevated);
  padding: 0 5px;
  border-radius: 8px;
  min-width: 18px;
  text-align: center;
  transition: opacity var(--ease-fast);
}

.node__rename-input {
  flex: 1;
  height: 20px;
  padding: 0 5px;
  background: var(--bg-base, var(--bg-elevated));
  border: 1px solid var(--accent-blue);
  border-radius: var(--r-xs);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .01em;
  color: var(--text-primary);
  outline: none;
}

.node__actions {
  position: absolute;
  right: 4px;
  background: var(--bg-hover);
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 1px;
  opacity: 0;
  transition: opacity var(--ease-fast);
  flex-shrink: 0;
}

.node__action {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.node__action:hover { background: var(--bg-active); color: var(--text-primary); }
.node__action--add:hover { color: var(--accent-blue); }
.node__action--danger:hover { color: var(--color-danger); background: rgba(239,68,68,.12); }

.node__confirm {
  margin: 2px 6px 4px calc(6px + var(--depth) * 14px);
  padding: 8px 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  display: flex;
  align-items: center;
  gap: 8px;
  animation: fade-in var(--ease-fast);
}

.node__confirm-text {
  flex: 1;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.node__confirm-actions {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
}

.node__confirm-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: var(--r-xs);
  font-size: 11px;
  font-weight: 500;
  transition: all var(--ease-fast);
  color: var(--text-secondary);
  background: var(--bg-hover);
}
.node__confirm-btn:hover { color: var(--text-primary); }
.node__confirm-btn--danger {
  color: #fff;
  background: var(--color-danger);
}
.node__confirm-btn--danger:hover { opacity: .85; }

.node__body { padding: 1px 0; }
</style>
