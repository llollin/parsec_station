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
      <SessionGroupNode
        v-for="group in sessions.filteredGroups"
        :key="group.id"
        :group="group"
        :depth="0"
      />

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
import { SearchIcon, XIcon, PlusIcon, DownloadIcon, FolderPlusIcon } from 'lucide-vue-next'
import SessionGroupNode from './SessionGroupNode.vue'
import { useSessionsStore } from '@/stores/sessions'
import { useUiStore } from '@/stores/ui'

const sessions = useSessionsStore()
const ui = useUiStore()

// ── New group ─────────────────────────────────────────────────────────────
function addNewGroup() {
  const id = sessions.addGroup('New Group')
  ui.pendingRenameGroupId = id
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
