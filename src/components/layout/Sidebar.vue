<template>
  <aside class="sidebar" :style="{ width: ui.sidebarWidth + 'px' }">
    <div
      class="sidebar__resizer"
      :title="t('sidebar.resize')"
      @mousedown.prevent="startResize"
      @dblclick="ui.setSidebarWidth(SIDEBAR_DEFAULT_WIDTH)"
    />
    <!-- Panel header -->
    <div class="sidebar__header">
      <span class="sidebar__title">{{ panelTitle }}</span>
      <div class="sidebar__header-actions">
        <template v-if="ui.activePanel === 'sessions'">
          <button
            class="sidebar__icon-btn"
            :class="{ 'sidebar__icon-btn--on': ui.sessionSort !== 'manual' || openMenu === 'sort' }"
            :title="t('sidebar.sortTitle', { label: currentLabel(SORT_OPTIONS, ui.sessionSort) })"
            @click.stop="toggleMenu('sort')"
          >
            <ArrowUpDownIcon :size="13" />
          </button>
          <button
            class="sidebar__icon-btn"
            :class="{ 'sidebar__icon-btn--on': ui.sessionGroupBy !== 'folders' || openMenu === 'group' }"
            :title="t('sidebar.groupTitle', { label: currentLabel(GROUP_OPTIONS, ui.sessionGroupBy) })"
            @click.stop="toggleMenu('group')"
          >
            <LayersIcon :size="13" />
          </button>
        </template>
        <button class="sidebar__icon-btn" @click="ui.toggleSidebar" :title="t('sidebar.closePanel')">
          <PanelLeftCloseIcon :size="13" />
        </button>
      </div>
    </div>

    <!-- Sort / group menu -->
    <div v-if="openMenu" class="sidebar__menu" @click.stop>
      <div class="sidebar__menu-title">{{ openMenu === 'sort' ? t('sidebar.sortBy') : t('sidebar.groupBy') }}</div>
      <button
        v-for="opt in (openMenu === 'sort' ? SORT_OPTIONS : GROUP_OPTIONS)"
        :key="opt.value"
        class="sidebar__menu-item"
        @click="pick(opt.value)"
      >
        <CheckIcon :size="12" class="sidebar__menu-check" :class="{ 'sidebar__menu-check--on': isPicked(opt.value) }" />
        {{ t(opt.labelKey) }}
      </button>
    </div>

    <!-- Panel content -->
    <div class="sidebar__content">
      <SessionTree v-if="ui.activePanel === 'sessions'" />

      <div v-if="ui.activePanel === 'sftp' || sidebarBusy" v-show="ui.activePanel === 'sftp'" class="sftp-panel">
        <!-- Quick switcher across all file-transfer connections -->
        <template v-if="fileManagerTabs.length">
          <div class="sftp-panel__label">{{ t('sidebar.openConnections') }}</div>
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

      <MacrosPanel v-if="ui.activePanel === 'macros'" />

    </div>
  </aside>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import {
  ArrowUpDownIcon, LayersIcon, PanelLeftCloseIcon, CheckIcon,
} from 'lucide-vue-next'
import SessionTree from '@/components/sessions/SessionTree.vue'
import { jobs } from '@/composables/transfers'
import RemoteBrowser from '@/components/sftp/RemoteBrowser.vue'
import MacrosPanel from '@/components/macros/MacrosPanel.vue'
import { useUiStore, SIDEBAR_DEFAULT_WIDTH } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'
import { useI18n } from 'vue-i18n'
import { SORT_OPTIONS, GROUP_OPTIONS, type SessionSort, type SessionGroupBy, type SessionViewLabelKey } from '@/utils/sessionView'

const ui = useUiStore()
const sidebarBusy = computed(() => jobs.some(j => j.fs.tabId.startsWith('sb_')))
const tabs = useTabsStore()
const { t } = useI18n()

const fileManagerTabs = computed(() => tabs.tabs.filter(t => t.type === 'sftp' || t.type === 'ftp'))

const panelTitle = computed(() => ({
  sessions: t('panels.sessions'),
  sftp: t('panels.fileManager'),
  macros: t('panels.macros'),
}[ui.activePanel]))

// ── Sort / group menu ─────────────────────────────────────────────────────
const openMenu = ref<'sort' | 'group' | null>(null)

function toggleMenu(menu: 'sort' | 'group') {
  openMenu.value = openMenu.value === menu ? null : menu
}

function currentLabel(options: readonly { value: string; labelKey: SessionViewLabelKey }[], value: string) {
  const opt = options.find(o => o.value === value)
  return opt ? t(opt.labelKey) : value
}

function isPicked(value: string) {
  return openMenu.value === 'sort' ? ui.sessionSort === value : ui.sessionGroupBy === value
}

function pick(value: string) {
  if (openMenu.value === 'sort') ui.sessionSort = value as SessionSort
  else ui.sessionGroupBy = value as SessionGroupBy
  openMenu.value = null
}

// ── Width ───────────────────────────────────────────────────────────────────
function startResize(e: MouseEvent) {
  const startX = e.clientX
  const startW = ui.sidebarWidth
  const onMove = (ev: MouseEvent) => ui.setSidebarWidth(startW + ev.clientX - startX, false)
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    document.body.classList.remove('sidebar-resizing')
    ui.setSidebarWidth(ui.sidebarWidth) // remember the final width
  }
  document.body.classList.add('sidebar-resizing')
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function closeMenu() { openMenu.value = null }
onMounted(() => window.addEventListener('click', closeMenu))
onUnmounted(() => window.removeEventListener('click', closeMenu))
</script>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  flex-shrink: 0;
  overflow: hidden;
  position: relative;
  animation: slide-in-left var(--ease-normal);
}

.sidebar__resizer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 5px;
  z-index: 5;
  cursor: col-resize;
  transition: background var(--ease-fast);
}
.sidebar__resizer:hover { background: var(--accent-blue-dim); }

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
.sidebar__icon-btn--on { color: var(--accent-blue); }

.sidebar__content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* Sort / group menu */
.sidebar__menu {
  position: absolute;
  top: 34px;
  right: 8px;
  z-index: 20;
  min-width: 170px;
  padding: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--r-sm);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .4);
  animation: fade-in var(--ease-fast);
}
.sidebar__menu-title {
  padding: 4px 8px 6px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.sidebar__menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border-radius: var(--r-xs);
  font-size: 12px;
  color: var(--text-primary);
  text-align: left;
}
.sidebar__menu-item:hover { background: var(--bg-hover); }
.sidebar__menu-check { visibility: hidden; color: var(--accent-blue); }
.sidebar__menu-check--on { visibility: visible; }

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

<style>
body.sidebar-resizing, body.sidebar-resizing * { cursor: col-resize !important; user-select: none; }
</style>
