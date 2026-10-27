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
          <template v-for="tab in tabs.tabs" :key="tab.id">
            <RdpView
              v-if="tab.type === 'rdp'"
              v-show="tab.isActive"
              :tab="tab"
            />
            <SftpView
              v-else-if="tab.type === 'sftp'"
              v-show="tab.isActive"
              :tab="tab"
            />
            <FtpView
              v-else-if="tab.type === 'ftp'"
              v-show="tab.isActive"
              :tab="tab"
            />
            <UnsupportedView
              v-else-if="tab.type === 'vnc'"
              v-show="tab.isActive"
              :tab="tab"
            />
            <!-- ssh, telnet, serial -->
            <TerminalView
              v-else
              v-show="tab.isActive"
              :tab="tab"
            />
          </template>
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
import UnsupportedView from '@/components/common/UnsupportedView.vue'
import { useUiStore } from '@/stores/ui'
import { useTabsStore } from '@/stores/tabs'

const ui = useUiStore()
const tabs = useTabsStore()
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

.content-area {
  flex: 1;
  overflow: hidden;
  position: relative;
  background: var(--bg-terminal);
}
</style>
