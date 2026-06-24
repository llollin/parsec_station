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

      <div v-else-if="ui.activePanel === 'sftp'" class="sftp-panel">
        <!-- Quick switcher across all file-transfer connections -->
        <template v-if="fileManagerTabs.length">
          <div class="sftp-panel__label">Open connections</div>
          <button
            v-for="t in fileManagerTabs"
            :key="t.id"
            class="sftp-session-item"
            :class="{ 'sftp-session-item--active': t.isActive }"
            @click="tabs.activate(t.id)"
          >
            <span class="sftp-session-item__dot" :class="`dot--${t.status}`" />
            <span class="sftp-session-item__name">{{ t.title }}</span>
            <span class="sftp-session-item__badge" :class="`badge--${t.type}`">{{ t.type.toUpperCase() }}</span>
          </button>
          <div class="sftp-panel__divider" />
        </template>

        <!-- Single-panel remote browser of the active connection -->
        <RemoteBrowser class="sftp-panel__browser" />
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
  ZapIcon, ActivityIcon,
} from 'lucide-vue-next'
import SessionTree from '@/components/sessions/SessionTree.vue'
import RemoteBrowser from '@/components/sftp/RemoteBrowser.vue'
import { useUiStore } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'

const ui = useUiStore()
const tabs = useTabsStore()

const fileManagerTabs = computed(() => tabs.tabs.filter(t => t.type === 'sftp' || t.type === 'ftp'))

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

/* SFTP panel */
.sftp-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.sftp-panel__label {
  padding: 8px 12px 4px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.sftp-session-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  height: 36px;
  cursor: pointer;
  transition: background var(--ease-fast);
  text-align: left;
}
.sftp-session-item:hover { background: var(--bg-hover); }
.sftp-session-item--active { background: var(--bg-active); }

.sftp-session-item__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); }
.dot--connecting { background: var(--status-connecting); }
.dot--error      { background: var(--status-error); }
.dot--idle       { background: var(--status-idle); }

.sftp-session-item__name {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sftp-session-item__badge {
  font-size: 9px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  letter-spacing: .04em;
  flex-shrink: 0;
}
.badge--sftp { background: var(--type-sftp-bg); color: var(--type-sftp-text); }
.badge--ftp  { background: var(--type-ftp-bg);  color: var(--type-ftp-text); }

.sftp-panel__divider {
  height: 1px;
  background: var(--border-subtle);
  margin: 4px 0 0;
  flex-shrink: 0;
}

.sftp-panel__browser {
  flex: 1;
  min-height: 0;
}
</style>
