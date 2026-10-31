<template>
  <div class="app-shell">
    <TitleBar />
    <div class="app-body">
      <ActivityBar />
      <Sidebar v-show="ui.sidebarOpen" />
      <main class="main-area">
        <TabBar v-if="!tabs.hasWelcome" />
        <div class="content-area">
          <WelcomeScreen v-if="tabs.tabs.length === 0" />
          <div
            v-for="tab in tabs.tabs"
            :key="tab.id"
            v-show="tabs.isVisible(tab.id)"
            class="tab-pane"
            :class="{
              'tab-pane--tiled': ui.tileTabs,
              'tab-pane--active': ui.tileTabs && tab.isActive,
              'tab-pane--broadcast': ui.tileTabs && ui.multiExec && isTerminal(tab),
            }"
            :style="paneStyle(tab.id)"
            @mousedown.capture="tabs.activate(tab.id)"
          >
            <RdpView v-if="tab.type === 'rdp'" :tab="tab" />
            <SftpView v-else-if="tab.type === 'sftp'" :tab="tab" />
            <FtpView v-else-if="tab.type === 'ftp'" :tab="tab" />
            <VncView v-else-if="tab.type === 'vnc'" :tab="tab" />
            <!-- ssh, telnet, serial, local shell -->
            <TerminalView v-else :tab="tab" />
          </div>
        </div>
      </main>
    </div>
    <StatusBar />
  </div>
</template>

<script setup lang="ts">
import TitleBar from './TitleBar.vue'
import ActivityBar from './ActivityBar.vue'
import Sidebar from './Sidebar.vue'
import TabBar from './TabBar.vue'
import StatusBar from './StatusBar.vue'
import WelcomeScreen from '@/components/welcome/WelcomeScreen.vue'
import TerminalView from '@/components/terminal/TerminalView.vue'
import RdpView from '@/components/rdp/RdpView.vue'
import SftpView from '@/components/sftp/SftpView.vue'
import FtpView from '@/components/ftp/FtpView.vue'
import VncView from '@/components/vnc/VncView.vue'
import { useUiStore } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'
import { isTerminal } from '@/utils/tabKinds'

const ui = useUiStore()
const tabs = useTabsStore()

/** In tiled mode: the visible tabs in a near-square grid, in tab order */
function paneStyle(tabId: string) {
  if (!ui.tileTabs) return undefined
  const ids = tabs.tabs.map(t => t.id)
  const n = ids.length
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)
  const i = ids.indexOf(tabId)
  return {
    left: `${((i % cols) / cols) * 100}%`,
    top: `${(Math.floor(i / cols) / rows) * 100}%`,
    width: `${100 / cols}%`,
    height: `${100 / rows}%`,
  }
}
</script>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-app);
}

.app-body {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.main-area {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  min-width: 0;
}

.tab-pane {
  position: absolute;
  inset: 0;
}
.tab-pane--tiled {
  inset: auto;
  border: 1px solid var(--border-default);
}
.tab-pane--active { border-color: var(--accent-blue); z-index: 1; }
.tab-pane--broadcast { border-color: var(--color-warning); }
.tab-pane--broadcast.tab-pane--active { box-shadow: inset 0 0 0 1px var(--color-warning); }

.content-area {
  flex: 1;
  overflow: hidden;
  position: relative;
  background: var(--bg-terminal);
}
</style>
