<template>
  <div class="tabbar">
    <div class="tabbar__tabs" ref="tabsEl">
      <div
        v-for="tab in tabs.tabs"
        :key="tab.id"
        class="tabbar__tab"
        :class="[`tabbar__tab--${tab.type}`, { 'tabbar__tab--active': tab.isActive }]"
        role="tab"
        :aria-selected="tab.isActive"
        tabindex="0"
        @click="tabs.activate(tab.id)"
        @keydown.enter.space.prevent="tabs.activate(tab.id)"
        @mousedown.middle.prevent="tabs.close(tab.id)"
      >
        <span class="tabbar__tab-dot" :class="`dot--${tab.status}`" />
        <component :is="typeIcon(tab.type)" :size="13" class="tabbar__tab-icon" />
        <span class="tabbar__tab-title">{{ tab.title }}</span>
        <button
          class="tabbar__tab-close"
          @click.stop="tabs.close(tab.id)"
          :title="t('common.closeTab')"
        >
          <XIcon :size="10" />
        </button>
      </div>

      <button
        class="tabbar__new-btn"
        :title="t('titleBar.quickConnect')"
        @click="picker?.open()"
      >
        <PlusIcon :size="14" />
      </button>
      <button
        class="tabbar__new-btn"
        :title="t('tabBar.localTerminal')"
        @click="openLocalTerminal"
      >
        <SquareTerminalIcon :size="14" />
      </button>
    </div>

    <div class="tabbar__tools">
      <button
        v-if="ui.tileTabs"
        class="tabbar__tool"
        :class="{ 'tabbar__tool--warn': ui.multiExec }"
        :title="t('tabBar.multiExec')"
        @click="ui.multiExec = !ui.multiExec"
      >
        <RadioTowerIcon :size="14" />
      </button>
      <button
        class="tabbar__tool"
        :class="{ 'tabbar__tool--on': ui.tileTabs }"
        :disabled="tabs.tabs.length < 2 && !ui.tileTabs"
        :title="t('tabBar.tile')"
        @click="ui.tileTabs = !ui.tileTabs"
      >
        <LayoutGridIcon :size="14" />
      </button>
    </div>

  </div>
  <QuickConnect ref="picker" />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import QuickConnect from '../sessions/QuickConnect.vue'
import {
  XIcon, PlusIcon,
  TerminalIcon, MonitorIcon, FolderOpenIcon, RadioIcon, SquareTerminalIcon, LayoutGridIcon, RadioTowerIcon,
} from 'lucide-vue-next'
import { openLocalTerminal } from '@/composables/localShell'
import type { SessionType } from '@/types'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'

const picker = ref<InstanceType<typeof QuickConnect>>()
const tabs = useTabsStore()
const ui = useUiStore()
const { t } = useI18n()
const tabsEl = ref<HTMLElement>()

function typeIcon(type: SessionType) {
  const map: Record<SessionType, any> = {
    ssh: TerminalIcon,
    rdp: MonitorIcon,
    vnc: MonitorIcon,
    sftp: FolderOpenIcon,
    ftp: FolderOpenIcon,
    telnet: RadioIcon,
    serial: RadioIcon,
    local: SquareTerminalIcon,
  }
  return map[type]
}
</script>

<style scoped>
.tabbar {
  display: flex;
  align-items: center;
  height: var(--tabbar-h);
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  overflow: hidden;
}

.tabbar__tabs {
  display: flex;
  align-items: stretch;
  flex: 1;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  height: 100%;
}
.tabbar__tabs::-webkit-scrollbar { display: none; }

.tabbar__tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px 0 11px;
  min-width: 120px;
  max-width: 200px;
  height: 100%;
  border-right: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  position: relative;
  transition: background var(--ease-fast), color var(--ease-fast);
  flex-shrink: 0;
}
.tabbar__tab:hover { background: var(--bg-hover); color: var(--text-secondary); }

.tabbar__tab--active {
  background: var(--bg-sidebar) !important;
  color: var(--text-primary) !important;
}
.tabbar__tab--active::after {
  content: '';
  position: absolute;
  bottom: 0; left: 0; right: 0;
  height: 2px;
}
.tabbar__tab--ssh.tabbar__tab--active::after    { background: var(--type-ssh-text); }
.tabbar__tab--rdp.tabbar__tab--active::after    { background: var(--type-rdp-text); }
.tabbar__tab--vnc.tabbar__tab--active::after    { background: var(--type-vnc-text); }
.tabbar__tab--sftp.tabbar__tab--active::after   { background: var(--type-sftp-text); }
.tabbar__tab--telnet.tabbar__tab--active::after { background: var(--type-tel-text); }

/* Status dot inside tab */
.tabbar__tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot--connected  { background: var(--status-connected); }
.dot--connecting { background: var(--status-connecting); animation: pulse-dot 1.2s infinite; }
.dot--idle       { background: var(--status-idle); }
.dot--error      { background: var(--status-error); }

.tabbar__tab-icon {
  flex-shrink: 0;
  opacity: .7;
}
.tabbar__tab--active .tabbar__tab-icon { opacity: 1; }

.tabbar__tab-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  font-weight: 450;
}

.tabbar__tab-close {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  opacity: 0;
  transition: opacity var(--ease-fast), background var(--ease-fast);
  flex-shrink: 0;
}
.tabbar__tab:hover .tabbar__tab-close { opacity: 1; }
.tabbar__tab-close:hover { background: var(--bg-elevated); color: var(--text-primary); }

/* Actions area */
.tabbar__new-btn {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.tabbar__new-btn:hover { color: var(--text-primary); background: var(--bg-hover); }

/* New-session button sits right after the last tab */
.tabbar__tabs .tabbar__new-btn {
  flex-shrink: 0;
  align-self: center;
  margin-left: 4px;
}

.tabbar__tools {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
  padding: 0 8px;
  flex-shrink: 0;
}
.tabbar__tool {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--text-muted);
  transition: color var(--ease-fast), background var(--ease-fast);
}
.tabbar__tool:hover:not(:disabled) { color: var(--text-primary); background: var(--bg-hover); }
.tabbar__tool:disabled { opacity: .35; }
.tabbar__tool--on { color: var(--accent-blue); }
.tabbar__tool--warn { color: var(--color-warning); background: #d2992222; }
</style>
