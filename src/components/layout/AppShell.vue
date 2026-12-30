<template>
  <div class="app-shell">
    <TitleBar />
    <div class="app-body">
      <ActivityBar />
      <Sidebar v-show="ui.sidebarOpen" />
      <main class="main-area">
        <TabBar />
        <div ref="area" class="content-area">
          <WelcomeScreen v-if="tabs.tabs.length === 0" />
          <div
            v-for="tab in tabs.tabs"
            :key="tab.id"
            :data-pane="tab.id"
            tabindex="-1"
            v-show="tabs.isVisible(tab.id)"
            class="tab-pane"
            :class="{
              'tab-pane--tiled': ui.tileTabs || tabs.paneCount(tab.id) > 1,
              'tab-pane--active': tab.isActive && (ui.tileTabs || tabs.paneCount(tab.id) > 1),
              'tab-pane--broadcast': ui.tileTabs && ui.multiExec && isTerminal(tab),
            }"
            :style="paneStyle(tab.id)"
            @mousedown.capture="tabs.activate(tab.id)"
            @focusin="tabs.activate(tab.id)"
          >
            <RdpView v-if="tab.type === 'rdp'" :tab="tab" />
            <SftpView v-else-if="tab.type === 'sftp'" :tab="tab" />
            <FtpView v-else-if="tab.type === 'ftp'" :tab="tab" />
            <VncView v-else-if="tab.type === 'vnc'" :tab="tab" />
            <!-- ssh, telnet, serial, local shell -->
            <TerminalView v-else :tab="tab" />
          </div>
          <div
            v-for="bar in positions.dividers" :key="bar.key"
            role="separator" tabindex="0"
            :aria-label="t('panes.resize')"
            :aria-orientation="bar.node.axis === 'x' ? 'vertical' : 'horizontal'"
            :aria-valuenow="Math.round(bar.node.ratio * 100)"
            aria-valuemin="10" aria-valuemax="90"
            class="divider" :class="'divider--' + bar.node.axis"
            :style="dividerStyle(bar)"
            @pointerdown.prevent="capture"
            @pointermove="resize($event, bar)"
            @keydown="resizeKey($event, bar)"
            @dblclick="bar.node.ratio = .5"
          />
        </div>
      </main>
    </div>
    <StatusBar />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { clampRatio, layout, type Divider } from '@/utils/panes'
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

const { t } = useI18n()
const area = ref<HTMLElement>()
const positions = computed(() => layout(ui.tileTabs ? tabs.groups : tabs.activeGroup ? [tabs.activeGroup] : [], ui.tileTabs))
const pct = (n: number) => n * 100 + '%'

function paneStyle(id: string) {
  const box = positions.value.panes.get(id)
  if (box) return { left: pct(box.left), top: pct(box.top), width: pct(box.width), height: pct(box.height) }
}

function dividerStyle({ node, bounds: b }: Divider) {
  return node.axis === 'x'
    ? { left: pct(b.left + b.width * node.ratio), top: pct(b.top), height: pct(b.height) }
    : { top: pct(b.top + b.height * node.ratio), left: pct(b.left), width: pct(b.width) }
}

function capture(e: PointerEvent) {
  if (e.button === 0) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}

function resize(e: PointerEvent, { node, bounds: b }: Divider) {
  if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return
  const rect = area.value!.getBoundingClientRect()
  node.ratio = clampRatio(node.axis === 'x'
    ? ((e.clientX - rect.left) / rect.width - b.left) / b.width
    : ((e.clientY - rect.top) / rect.height - b.top) / b.height)
}

function resizeKey(e: KeyboardEvent, { node }: Divider) {
  const keys = node.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  if (!keys.includes(e.key) || e.altKey || e.ctrlKey) return
  e.preventDefault()
  node.ratio = clampRatio(node.ratio + (e.key === keys[0] ? -.05 : .05))
}

watch(() => tabs.activeTab?.id, id => {
  const pane = area.value?.querySelector<HTMLElement>('[data-pane="' + id + '"]')
  if (!pane || pane.contains(document.activeElement) || document.querySelector('dialog[open]')) return
  const target = Array.from(pane.querySelectorAll<HTMLElement>('input, textarea, canvas[tabindex]'))
    .find(el => el.offsetWidth && !el.hasAttribute('disabled'))
  const focusTarget = target ?? pane
  focusTarget.focus({ preventScroll: true })
}, { flush: 'post' })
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

.divider { position: absolute; z-index: 3; touch-action: none; }
.divider--x { width: 7px; transform: translateX(-50%); cursor: col-resize; }
.divider--y { height: 7px; transform: translateY(-50%); cursor: row-resize; }
.divider:hover, .divider:focus-visible, .divider:active { background: var(--accent-blue); opacity: .7; }

.tab-pane {
  overflow: hidden;
  outline: none;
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
