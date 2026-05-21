<template>
  <aside class="actbar">
    <div class="actbar__top">
      <button
        v-for="item in topItems"
        :key="item.id"
        class="actbar__btn"
        :class="{ 'actbar__btn--active': ui.activePanel === item.id && ui.sidebarOpen }"
        :title="item.label"
        @click="ui.setPanel(item.id as any)"
      >
        <component :is="item.icon" :size="18" />
        <span v-if="item.badge" class="actbar__badge">{{ item.badge }}</span>
      </button>
    </div>

    <div class="actbar__bottom">
      <button class="actbar__btn" title="Settings">
        <SettingsIcon :size="18" />
      </button>
      <button class="actbar__btn" title="Help & Feedback">
        <HelpCircleIcon :size="18" />
      </button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import {
  ServerIcon, FolderOpenIcon, ZapIcon,
  ActivityIcon, SettingsIcon, HelpCircleIcon,
} from 'lucide-vue-next'
import { useUiStore } from '@/stores/ui'
import { useSessionsStore } from '@/stores/sessions'

const ui = useUiStore()
const sessions = useSessionsStore()

const topItems = [
  { id: 'sessions', label: 'Sessions',     icon: ServerIcon,     badge: sessions.connectedCount || null },
  { id: 'sftp',     label: 'File Manager', icon: FolderOpenIcon, badge: null },
  { id: 'macros',   label: 'Macros',       icon: ZapIcon,        badge: null },
  { id: 'monitor',  label: 'Monitor',      icon: ActivityIcon,   badge: null },
]
</script>

<style scoped>
.actbar {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  width: var(--actbar-w);
  background: var(--bg-app);
  border-right: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.actbar__top,
.actbar__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 0;
  gap: 2px;
}

.actbar__btn {
  position: relative;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.actbar__btn:hover {
  color: var(--text-secondary);
  background: var(--bg-hover);
}
.actbar__btn--active {
  color: var(--text-primary) !important;
  background: var(--bg-active) !important;
  box-shadow: inset 2px 0 0 var(--accent-blue);
}

.actbar__badge {
  position: absolute;
  top: 4px;
  right: 4px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  background: var(--color-success);
  color: #fff;
  font-size: 9px;
  font-weight: 600;
  border-radius: 7px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
</style>
