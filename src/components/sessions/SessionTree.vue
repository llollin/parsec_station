<template>
  <div class="tree">
    <!-- Search -->
    <div class="tree__search">
      <SearchIcon :size="13" class="tree__search-icon" />
      <input
        v-model="sessions.searchQuery"
        class="tree__search-input"
        type="text"
        placeholder="Search sessions..."
        spellcheck="false"
      />
      <button v-if="sessions.searchQuery" class="tree__search-clear" @click="sessions.searchQuery = ''">
        <XIcon :size="11" />
      </button>
    </div>

    <!-- Groups -->
    <div class="tree__body">
      <div
        v-for="group in sessions.filteredGroups"
        :key="group.id"
        class="tree__group"
      >
        <!-- Group header -->
        <div
          class="tree__group-header"
          :class="{ 'tree__group-header--renaming': renamingId === group.id }"
          role="button"
          tabindex="0"
          @click="renamingId === group.id ? null : sessions.toggleGroup(group.id)"
          @keydown.enter.space.prevent="renamingId === group.id ? null : sessions.toggleGroup(group.id)"
        >
          <component
            :is="group.expanded ? ChevronDownIcon : ChevronRightIcon"
            :size="12"
            class="tree__chevron"
          />
          <FolderIcon v-if="group.id !== 'favorites'" :size="13" class="tree__folder-icon" />
          <StarIcon v-else :size="13" class="tree__star-icon" />

          <!-- Inline rename input -->
          <input
            v-if="renamingId === group.id"
            :ref="el => renamingId === group.id && (renameInput = el as HTMLInputElement)"
            v-model="renameValue"
            class="tree__rename-input"
            spellcheck="false"
            @blur="saveRename(group.id)"
            @keydown.enter.prevent="saveRename(group.id)"
            @keydown.esc.prevent="cancelRename"
            @click.stop
          />
          <span
            v-else
            class="tree__group-name"
            @dblclick.stop="startRename(group)"
          >{{ group.name }}</span>

          <span v-if="renamingId !== group.id" class="tree__group-count">{{ group.sessions.length }}</span>

          <!-- Hover actions (not shown during rename) -->
          <div v-if="renamingId !== group.id" class="tree__group-actions">
            <button
              class="tree__group-action"
              title="Rename group"
              @click.stop="startRename(group)"
            >
              <PencilIcon :size="10" />
            </button>
            <button
              v-if="group.id !== 'favorites'"
              class="tree__group-action tree__group-action--danger"
              title="Delete group"
              @click.stop="requestDeleteGroup(group)"
            >
              <Trash2Icon :size="10" />
            </button>
            <button class="tree__group-action tree__group-action--add" title="New session in group" @click.stop="ui.showNewSession = true">
              <PlusIcon :size="10" />
            </button>
          </div>
        </div>

        <!-- Inline delete confirmation -->
        <div v-if="deletingGroup?.id === group.id" class="tree__group-confirm">
          <span class="tree__group-confirm__text">
            Delete <strong>{{ group.name }}</strong>
            <template v-if="group.sessions.length"> + {{ group.sessions.length }} session{{ group.sessions.length > 1 ? 's' : '' }}</template>?
          </span>
          <div class="tree__group-confirm__actions">
            <button class="tree__confirm-btn" @click="deletingGroup = null">No</button>
            <button class="tree__confirm-btn tree__confirm-btn--danger" @click="doDeleteGroup(group.id)">Delete</button>
          </div>
        </div>

        <!-- Sessions -->
        <div v-if="group.expanded" class="tree__sessions">
          <SessionItem
            v-for="session in group.sessions"
            :key="session.id"
            :session="session"
          />
        </div>
      </div>

      <!-- Empty state -->
      <div v-if="sessions.filteredGroups.length === 0" class="tree__empty">
        <SearchIcon :size="24" />
        <p>No sessions match<br /><strong>{{ sessions.searchQuery }}</strong></p>
      </div>
    </div>

    <!-- Footer -->
    <div class="tree__footer">
      <button class="tree__add-btn" @click="ui.showNewSession = true">
        <PlusIcon :size="13" />
        New Session
      </button>
      <button class="tree__add-folder-btn" title="New group" @click="addNewGroup">
        <FolderPlusIcon :size="13" />
      </button>
      <button class="tree__import-btn" title="Import sessions">
        <DownloadIcon :size="13" />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, nextTick } from 'vue'
import {
  SearchIcon, XIcon, ChevronDownIcon, ChevronRightIcon,
  FolderIcon, StarIcon, PlusIcon, DownloadIcon,
  PencilIcon, Trash2Icon, FolderPlusIcon,
} from 'lucide-vue-next'
import SessionItem from './SessionItem.vue'
import { useSessionsStore } from '@/stores/sessions'
import { useUiStore } from '@/stores/ui'
import type { SessionGroup } from '@/types'

const sessions = useSessionsStore()
const ui = useUiStore()

// ── Rename ──────────────────────────────────────────────────────────────
const renamingId  = ref<string | null>(null)
const renameValue = ref('')
const renameInput = ref<HTMLInputElement | null>(null)

function startRename(group: SessionGroup) {
  renamingId.value  = group.id
  renameValue.value = group.name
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

// ── Delete ───────────────────────────────────────────────────────────────
const deletingGroup = ref<SessionGroup | null>(null)

function requestDeleteGroup(group: SessionGroup) {
  deletingGroup.value = group
}

function doDeleteGroup(id: string) {
  sessions.removeGroup(id)
  deletingGroup.value = null
}

// ── New group ─────────────────────────────────────────────────────────────
function addNewGroup() {
  const id = sessions.addGroup('New Group')
  nextTick(() => {
    const group = sessions.groups.find(g => g.id === id)
    if (group) startRename(group)
  })
}
</script>

<style scoped>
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

/* Group */
.tree__group { margin-bottom: 2px; }

.tree__group-header {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 4px 6px 4px 6px;
  border-radius: var(--r-xs);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  transition: background var(--ease-fast);
}
.tree__group-header:hover { background: var(--bg-hover); }
.tree__group-header:hover .tree__group-actions { opacity: 1; }
.tree__group-header:hover .tree__group-count { opacity: 0; }
.tree__group-header--renaming { background: var(--bg-hover); cursor: default; }

.tree__chevron { color: var(--text-muted); flex-shrink: 0; }
.tree__folder-icon { color: var(--accent-blue); flex-shrink: 0; }
.tree__star-icon { color: var(--color-warning); flex-shrink: 0; }

.tree__group-name {
  flex: 1;
  text-align: left;
  cursor: text;
}

.tree__group-count {
  font-size: 10px;
  color: var(--text-muted);
  background: var(--bg-elevated);
  padding: 0 5px;
  border-radius: 8px;
  min-width: 18px;
  text-align: center;
  transition: opacity var(--ease-fast);
}

/* Inline rename input */
.tree__rename-input {
  flex: 1;
  height: 20px;
  padding: 0 5px;
  background: var(--bg-base, var(--bg-elevated));
  border: 1px solid var(--accent-blue);
  border-radius: var(--r-xs);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--text-primary);
  outline: none;
}

/* Group hover actions */
.tree__group-actions {
  display: flex;
  align-items: center;
  gap: 1px;
  opacity: 0;
  transition: opacity var(--ease-fast);
  flex-shrink: 0;
}

.tree__group-action {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: background var(--ease-fast), color var(--ease-fast);
}
.tree__group-action:hover { background: var(--bg-active); color: var(--text-primary); }
.tree__group-action--add:hover { color: var(--accent-blue); }
.tree__group-action--danger:hover { color: var(--color-danger); background: rgba(239,68,68,.12); }

/* Inline delete confirmation */
.tree__group-confirm {
  margin: 2px 6px 4px;
  padding: 8px 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  display: flex;
  align-items: center;
  gap: 8px;
  animation: fade-in var(--ease-fast);
}

.tree__group-confirm__text {
  flex: 1;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.tree__group-confirm__actions {
  display: flex;
  gap: 5px;
  flex-shrink: 0;
}

.tree__confirm-btn {
  height: 24px;
  padding: 0 10px;
  border-radius: var(--r-xs);
  font-size: 11px;
  font-weight: 500;
  transition: all var(--ease-fast);
  color: var(--text-secondary);
  background: var(--bg-hover);
}
.tree__confirm-btn:hover { color: var(--text-primary); }
.tree__confirm-btn--danger {
  color: #fff;
  background: var(--color-danger);
}
.tree__confirm-btn--danger:hover { opacity: .85; }

.tree__sessions { padding: 1px 0; }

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
.tree__import-btn:hover { color: var(--text-primary); background: var(--bg-hover); }
</style>
