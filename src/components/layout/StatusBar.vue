<template>
  <footer class="statusbar">
    <!-- Left side -->
    <div class="statusbar__left">
      <div class="statusbar__item statusbar__item--connections" @click="ui.setPanel('sessions')">
        <span class="statusbar__conn-dot" />
        <span>{{ t('statusBar.connected', { n: sessions.connectedCount }) }}</span>
      </div>

      <div v-if="activeTab" class="statusbar__item statusbar__host" :title="activeTab.host">
        <ServerIcon :size="11" />
        <span class="mono truncate">{{ activeTab.host }}</span>
      </div>

      <button
        v-if="pingable && activeTab?.status === 'connected'"
        class="statusbar__item statusbar__item--latency"
        :disabled="!monitorOn"
        @click="expanded = true"
        :title="latency === null ? t('statusBar.measuringRtt') : t('statusBar.rtt')"
      >
        <ActivityIcon :size="11" />
        <span>{{ latency === null ? '—' : t('units.ms', { n: latency }) }}</span>
      </button>

      <!-- Server monitor (Linux servers behind SSH/SFTP tabs) -->
      <div v-if="monitoredTab && monitorOn" class="metrics" role="button" tabindex="0"
           :aria-label="t('monitor.title')" :title="t('monitor.title')"
           @click="expanded = true" @keydown.enter.space.prevent="expanded = true">
        <span v-if="!stats" class="statusbar__item"><CpuIcon :size="11" />{{ t('monitor.title') }}</span>
        <template v-else>
          <div class="statusbar__sep" />
          <div class="statusbar__item" :title="t('statusBar.cpu')">
            <CpuIcon :size="11" />
            <span class="statusbar__num">{{ stats.cpuPct === null ? '—' : `${fmt(stats.cpuPct, 0)}%` }}</span>
            <span class="statusbar__meter"><span :style="{ width: `${stats.cpuPct ?? 0}%` }" /></span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.memory')">
            <MemoryStickIcon :size="11" />
            <span class="statusbar__num">{{ t('units.gb', { n: fmt(stats.memUsedGb, 2) }) }} / {{ t('units.gb', { n: fmt(stats.memTotalGb, 2) }) }}</span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.upload')">
            <ArrowUpIcon :size="11" class="statusbar__up" />
            <span class="statusbar__num">{{ rate(stats.txMbps) }}</span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.download')">
            <ArrowDownIcon :size="11" class="statusbar__down" />
            <span class="statusbar__num">{{ rate(stats.rxMbps) }}</span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.uptime')">
            <ClockIcon :size="11" />
            <span>{{ formatUptime(stats.uptimeSec) }}</span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.users')">
            <UsersIcon :size="11" />
            <span>{{ stats.users }}</span>
          </div>
          <div class="statusbar__item" :title="t('statusBar.disk')">
            <HardDriveIcon :size="11" />
            <span>/: {{ stats.diskPct === null ? '—' : stats.diskPct + '%' }}</span>
          </div>
        </template>
      </div>
    </div>

    <!-- Right side -->
    <div class="statusbar__right">
      <TransferQueue />
      <div v-if="activeTab" class="statusbar__item">
        <span class="statusbar__type-pill" :class="`pill--${activeTab.type}`">
          {{ SESSION_LABELS[activeTab.type] }}
        </span>
      </div>

      <div class="statusbar__item statusbar__item--encoding">
        <span>UTF-8</span>
      </div>

      <div class="statusbar__item">
        <span>{{ t('statusBar.sessions', sessions.totalCount) }}</span>
      </div>
    </div>
  </footer>
  <ServerMonitor v-if="expanded && monitoredTab && activeTab" :key="monitoredTab"
    :tab="activeTab" :stats="stats" :history="history" :failure="failure"
    @refresh="refresh" @close="expanded = false" />
</template>

<script setup lang="ts">
import ServerMonitor from '@/components/monitor/ServerMonitor.vue'
import TransferQueue from '@/components/sftp/TransferQueue.vue'
import { ref, computed, watch, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import {
  ServerIcon, ActivityIcon, CpuIcon, MemoryStickIcon, ArrowUpIcon, ArrowDownIcon,
  ClockIcon, UsersIcon, HardDriveIcon,
} from 'lucide-vue-next'
import { SESSION_LABELS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import { useSettingsStore } from '@/stores/settings'
import { useServerMonitor } from '@/composables/useServerMonitor'
import { formatUptime } from '@/utils/serverStats'
import { useI18n } from 'vue-i18n'

const sessions = useSessionsStore()
const tabs = useTabsStore()
const ui = useUiStore()
const { t, locale } = useI18n()

const PING_INTERVAL_MS = 5000
const hasTauri = '__TAURI_INTERNALS__' in window

const activeTab = computed(() => tabs.activeTab)
const latency = ref<number | null>(null)

// Latency is an SSH-level ping over the tab's own connection, so only SSH-based tabs have it
const pingable = computed(() =>
  hasTauri && (activeTab.value?.type === 'ssh' || activeTab.value?.type === 'sftp'),
)

let timer: ReturnType<typeof setTimeout> | null = null
let pingSeq = 0

function stopPing() {
  if (timer) clearTimeout(timer)
  timer = null
  pingSeq++
}

async function ping(tabId: string, seq: number) {
  let ms: number | null = null
  try {
    ms = await invoke<number>('ssh_ping', { tabId })
  } catch {
    ms = null
  }
  if (seq !== pingSeq) return // tab switched while waiting
  latency.value = ms
  timer = setTimeout(() => ping(tabId, seq), PING_INTERVAL_MS)
}

watch(
  () => [activeTab.value?.id, activeTab.value?.status, pingable.value] as const,
  ([id, status, canPing]) => {
    stopPing()
    latency.value = null
    if (id && canPing && status === 'connected') ping(id, pingSeq)
  },
  { immediate: true },
)

onUnmounted(stopPing)

// ── Server monitor ─────────────────────────────────────────────────────────
const { settings } = useSettingsStore()
const monitoredTab = computed(() =>
  pingable.value && activeTab.value?.status === 'connected' ? activeTab.value.id : null)
const monitorOn = computed(() => settings.serverMonitor)
const expanded = ref(false)
watch([monitoredTab, monitorOn], () => { expanded.value = false }, { flush: 'sync' })
const { stats, history, failure, refresh } = useServerMonitor(monitoredTab, monitorOn, expanded)

// Locale-aware numbers: "2,95" in Russian, "2.95" in English
function fmt(n: number, digits: number) {
  return n.toLocaleString(locale.value, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function rate(mbps: number | null) {
  if (mbps === null) return '—'
  return mbps >= 1000 ? t('units.gbps', { n: fmt(mbps / 1000, 2) }) : t('units.mbps', { n: fmt(mbps, 2) })
}
</script>

<style scoped>
.statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--statusbar-h);
  background: var(--accent-blue);
  padding: 0 8px;
  flex-shrink: 0;
  font-size: 11px;
  color: color-mix(in srgb, var(--accent-fg) 85%, transparent);
}

.statusbar__left { min-width: 0; overflow: hidden; }
.statusbar__host { max-width: 22vw; min-width: 0; }
.statusbar__item--latency:enabled { cursor: pointer; }
.metrics { display: flex; overflow-x: auto; scrollbar-width: none; flex-shrink: 1; }
.metrics .statusbar__item { cursor: pointer; }
.metrics:hover { background: color-mix(in srgb, var(--accent-fg) 10%, transparent); }
.statusbar__left,
.statusbar__right {
  display: flex;
  align-items: center;
  gap: 1px;
}

.statusbar__item {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  height: 20px;
  border-radius: var(--r-xs);
  cursor: default;
  transition: background var(--ease-fast);
  white-space: nowrap;
}
.statusbar__item:hover { background: color-mix(in srgb, var(--accent-fg) 15%, transparent); }

.statusbar__item--connections { cursor: pointer; font-weight: 500; }

.statusbar__conn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #7ee787;
  box-shadow: 0 0 4px #7ee787;
}

.statusbar__item--latency .activityicon { opacity: .7; }

.statusbar__type-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--accent-fg) 20%, transparent);
  letter-spacing: .04em;
}

.statusbar__item--encoding { font-family: var(--font-mono); font-size: 10px; }

.mono { font-family: var(--font-mono); font-size: 10px; }

.statusbar__sep {
  width: 1px;
  height: 12px;
  margin: 0 3px;
  background: color-mix(in srgb, var(--accent-fg) 30%, transparent);
}
.statusbar__num { font-variant-numeric: tabular-nums; }
.statusbar__meter {
  width: 28px;
  height: 5px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--accent-fg) 25%, transparent);
  overflow: hidden;
}
.statusbar__meter > span {
  display: block;
  height: 100%;
  background: var(--accent-fg);
  transition: width 400ms ease;
}
.statusbar__up { color: #7ee787; }
.statusbar__down { color: #79c0ff; }
</style>
