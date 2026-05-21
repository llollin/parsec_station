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

      <div v-if="activeTab?.type === 'ssh'" class="statusbar__item statusbar__item--latency">
        <ActivityIcon :size="11" />
        <span>{{ latency }}ms</span>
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
import { ref, onMounted, onUnmounted } from 'vue'
import { ServerIcon, ActivityIcon, GlobeIcon, BellIcon } from 'lucide-vue-next'
import { SESSION_LABELS } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'

const sessions = useSessionsStore()
const tabs = useTabsStore()
const ui = useUiStore()

const activeTab = tabs.activeTab
const latency = ref(24)
const bellEnabled = ref(true)

let interval: ReturnType<typeof setInterval>
onMounted(() => {
  interval = setInterval(() => {
    latency.value = Math.floor(18 + Math.random() * 30)
  }, 3000)
})
onUnmounted(() => clearInterval(interval))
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
