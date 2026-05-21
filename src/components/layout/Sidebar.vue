<template>
  <aside class="sidebar" :style="{ width: ui.sidebarWidth + 'px' }">
    <!-- Panel header -->
    <div class="sidebar__header">
      <span class="sidebar__title">{{ panelTitle }}</span>
      <div class="sidebar__header-actions">
        <button class="sidebar__icon-btn" title="Sort" v-if="ui.activePanel === 'sessions'">
          <ArrowUpDownIcon :size="13" />
        </button>
        <button class="sidebar__icon-btn" title="Group by" v-if="ui.activePanel === 'sessions'">
          <LayersIcon :size="13" />
        </button>
        <button class="sidebar__icon-btn" @click="ui.toggleSidebar" title="Close panel">
          <PanelLeftCloseIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Panel content -->
    <div class="sidebar__content">
      <SessionTree v-if="ui.activePanel === 'sessions'" />

      <div v-else-if="ui.activePanel === 'sftp'" class="sidebar__placeholder">
        <FolderOpenIcon :size="32" />
        <p>Open a SFTP session<br />to browse files</p>
      </div>

      <div v-else-if="ui.activePanel === 'macros'" class="sidebar__placeholder">
        <ZapIcon :size="32" />
        <p>No macros yet.<br />
          <button class="sidebar__link">Create one</button>
        </p>
      </div>

      <div v-else-if="ui.activePanel === 'monitor'" class="sidebar__placeholder">
        <ActivityIcon :size="32" />
        <p>Connect to a session<br />to see live metrics</p>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  ArrowUpDownIcon, LayersIcon, PanelLeftCloseIcon,
  FolderOpenIcon, ZapIcon, ActivityIcon,
} from 'lucide-vue-next'
import SessionTree from '@/components/sessions/SessionTree.vue'
import { useUiStore } from '@/stores/ui'

const ui = useUiStore()

const panelTitle = computed(() => ({
  sessions: 'Sessions',
  sftp: 'File Manager',
  macros: 'Macros',
  monitor: 'Monitor',
}[ui.activePanel]))
</script>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  flex-shrink: 0;
  overflow: hidden;
  animation: slide-in-left var(--ease-normal);
}

.sidebar__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px 0 12px;
  height: 36px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sidebar__title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--text-secondary);
}

.sidebar__header-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.sidebar__icon-btn {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.sidebar__icon-btn:hover { color: var(--text-primary); background: var(--bg-hover); }

.sidebar__content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sidebar__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  height: 100%;
  color: var(--text-muted);
  font-size: 12px;
  text-align: center;
  line-height: 1.7;
}

.sidebar__link {
  color: var(--accent-blue);
  background: none;
  border: none;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
}
.sidebar__link:hover { opacity: .8; }
</style>
