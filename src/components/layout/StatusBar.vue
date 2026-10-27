<template>
  <footer class="statusbar">
    <!-- Left side -->
    <div class="statusbar__left">
      <div class="statusbar__item statusbar__item--connections" @click="ui.setPanel('sessions')">
        <span class="statusbar__conn-dot" />
        <span>{{ sessions.connectedCount }} connected</span>
      </div>

      <div v-if="activeTab" class="statusbar__item">
        <ServerIcon :size="11" />
        <span class="mono">{{ activeTab.host }}</span>
      </div>

      <div
        v-if="pingable && activeTab?.status === 'connected'"
        class="statusbar__item statusbar__item--latency"
        :title="latency === null ? 'Measuring SSH round-trip time…' : 'SSH round-trip time'"
      >
        <ActivityIcon :size="11" />
        <span>{{ latency === null ? '—' : `${latency} ms` }}</span>
      </div>
    </div>

    <!-- Right side -->
    <div class="statusbar__right">
      <div v-if="activeTab" class="statusbar__item">
        <span class="statusbar__type-pill" :class="`pill--${activeTab.type}`">
          {{ SESSION_LABELS[activeTab.type] }}
        </span>
      </div>

      <div class="statusbar__item statusbar__item--encoding">
        <span>UTF-8</span>
      </div>

      <div class="statusbar__item">
        <GlobeIcon :size="11" />
        <span>LF</span>
      </div>

      <div class="statusbar__item statusbar__item--bell" :class="{ 'statusbar__item--active': bellEnabled }">
        <BellIcon :size="11" />
      </div>

      <div class="statusbar__item">
        <span>{{ sessions.totalCount }} sessions</span>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { ServerIcon, ActivityIcon, GlobeIcon, BellIcon } from 'lucide-vue-next'
import { SESSION_LABELS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'

const sessions = useSessionsStore()
const tabs = useTabsStore()
const ui = useUiStore()

const PING_INTERVAL_MS = 5000
const hasTauri = '__TAURI_INTERNALS__' in window

const activeTab = computed(() => tabs.activeTab)
const latency = ref<number | null>(null)
const bellEnabled = ref(true)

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
  color: rgba(255,255,255,.85);
}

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
.statusbar__item:hover { background: rgba(255,255,255,.15); }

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
  background: rgba(255,255,255,.2);
  letter-spacing: .04em;
}

.statusbar__item--encoding { font-family: var(--font-mono); font-size: 10px; }
.statusbar__item--bell { opacity: .7; }
.statusbar__item--active { opacity: 1; }

.mono { font-family: var(--font-mono); font-size: 10px; }
</style>
