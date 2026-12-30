<template>
  <dialog ref="dialog" :aria-label="t('monitor.title')" @close="emit('close')" @click.self="dialog?.close()">
    <div class="monitor">
      <header>
        <ActivityIcon :size="20" />
        <div class="identity">
          <strong>{{ t('monitor.title') }}</strong>
          <div class="truncate">{{ endpoint }}</div>
        </div>
        <nav>
          <button :aria-pressed="!processes" @click="processes = false">{{ t('monitor.overview') }}</button>
          <button :aria-pressed="processes" @click="processes = true">{{ t('monitor.processes') }}</button>
        </nav>
        <button :title="t('common.close')" @click="dialog?.close()"><XIcon :size="17" /></button>
      </header>
      <ProcessList v-if="processes" :tab-id="tab.id" :endpoint="endpoint" />
      <div v-else class="overview">
        <div v-if="failure" class="notice" role="alert">
          {{ t(failure === 'unsupported' ? 'monitor.unsupported' : 'monitor.unavailable') }}
          <button @click="emit('refresh')">{{ t('common.retry') }}</button>
        </div>
        <template v-if="stats && history.length">
          <div class="system">
            <div><small>{{ t('monitor.os') }}</small>{{ stats.details?.os || '—' }}</div>
            <div><small>{{ t('monitor.kernel') }}</small>{{ stats.details?.kernel || '—' }} {{ stats.details?.arch }}</div>
            <div><small>{{ t('statusBar.uptime') }}</small>{{ formatUptime(stats.uptimeSec) }}</div>
            <div><small>{{ t('statusBar.users') }}</small>{{ stats.users }}</div>
          </div>
          <div class="charts">
            <MetricChart title="CPU" :history="history" unit="%" :series="[{field:'cpuPct', color:blue}]" />
            <MetricChart :title="memory" :history="history" unit="%" :series="[{field:'memoryPct', color:green}]" />
            <MetricChart :title="t('monitor.network')" :history="history" :unit="t('monitor.mbps')"
              :series="[{field:'rxMbps',label:'↓',color:blue},{field:'txMbps',label:'↑',color:green}]" />
            <MetricChart :title="t('monitor.disk')" :history="history" :unit="t('monitor.mib')"
              :series="[{field:'readMiB',label:t('monitor.read'),color:blue},{field:'writeMiB',label:t('monitor.write'),color:orange}]" />
          </div>
          <h3>{{ t('monitor.cores') }} <small v-if="stats.cores.length">{{ stats.cores.length }}</small></h3>
          <div class="cores">
            <div v-for="core in stats.cores" :key="core.id" class="core">
              <span>CPU {{ core.id }}</span>
              <div class="meter"><div :style="{ width: (core.pct ?? 0) + '%' }" /></div>
              <span>{{ core.pct === null ? '—' : Math.round(core.pct) + '%' }}</span>
            </div>
          </div>
          <h3>{{ t('monitor.volumes') }}</h3>
          <div v-for="v in stats.details?.volumes" :key="v.mount" class="volume">
            <span>{{ v.mount }} <small>{{ v.device }}</small></span>
            <span>{{ space(v.usedKb / 1048576) }} / {{ space(v.totalKb / 1048576) }}</span>
            <div class="meter"><div :style="{ width: Math.min(100, v.pct) + '%', background: v.pct >= 90 ? orange : blue }" /></div>
            <span>{{ v.pct }}%</span>
          </div>
          <small v-if="stats.details && !stats.details.volumes.length">{{ t('monitor.noVolumes') }}</small>
          <small class="note">{{ t('monitor.interval') }} · {{ new Date(stats.at).toLocaleTimeString(locale, { hour12: false }) }}</small>
        </template>
        <p v-else-if="!failure">{{ t('monitor.loading') }}</p>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ActivityIcon, XIcon } from 'lucide-vue-next'
import type { Tab } from '@/types'
import { formatUptime, type ServerStats } from '@/utils/serverStats'
import MetricChart from './MetricChart.vue'
import ProcessList from './ProcessList.vue'

const props = defineProps<{ tab: Tab; stats: ServerStats | null; history: ServerStats[]; failure: string | null }>()
const emit = defineEmits<{ close: []; refresh: [] }>()
const { t, locale } = useI18n()
const dialog = ref<HTMLDialogElement>()
const processes = ref(false)
const endpoint = computed(() => {
  const { host, username, port } = props.tab
  return (username ? username + '@' : '') + (host.includes(':') ? '[' + host + ']' : host) + ':' + port
})
const blue = 'var(--color-info)', green = 'var(--color-success)', orange = 'var(--color-warning)'
function space(gib: number) {
  return t('units.gb', { n: gib.toLocaleString(locale.value, { maximumFractionDigits: 2 }) })
}
const memory = computed(() => props.stats
  ? t('monitor.memory') + ' · ' + space(props.stats.memUsedGb) + ' / ' + space(props.stats.memTotalGb)
  : '')
onMounted(() => dialog.value?.showModal())
</script>

<style scoped>
dialog {
  width: min(1050px, 94vw); height: min(810px, 90vh); margin: auto;
  background: var(--bg-app); color: var(--text-primary); border: 1px solid var(--border-default);
  border-radius: var(--r-lg); font-size: 13px; box-shadow: 0 20px 70px #0006;
}
dialog::backdrop { background: #0007; }
.monitor { display: flex; flex-direction: column; height: 100%; }
header, nav, .notice { display: flex; align-items: center; gap: 10px; }
header { padding: 12px 16px; border-bottom: 1px solid var(--border-default); background: var(--bg-panel); }
header > svg { color: var(--accent-blue); }
.identity { flex: 1; min-width: 0; }
.identity strong { font-size: 15px; }
.identity div, small { font-size: 12px; color: var(--text-secondary); font-weight: 400; }
button { padding: 7px 10px; border-radius: var(--r-sm); color: var(--text-secondary); }
button:hover { background: var(--bg-hover); }
button[aria-pressed=true], .notice button { background: var(--accent-blue-glow); color: var(--color-info); }
.overview { padding: 16px 20px; overflow: auto; font-variant-numeric: tabular-nums; }
.notice { color: var(--color-warning); margin-bottom: 12px; }
.system { display: flex; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 16px; user-select: text; overflow-wrap: anywhere; }
.system small { display: block; margin-bottom: 4px; }
.charts, .cores { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 10px; }
.cores { grid-template-columns: repeat(auto-fit,minmax(170px,1fr)); max-height: 165px; overflow: auto; gap: 8px 18px; }
h3 { font-size: 13px; margin: 18px 0 10px; }
.core, .volume { display: grid; align-items: center; gap: 10px; grid-template-columns: auto 1fr 36px; font-size: 12px; }
.volume { grid-template-columns: 2fr auto 1fr 36px; padding: 7px 0; border-top: 1px solid var(--border-subtle); }
.volume span:first-child { overflow-wrap: anywhere; user-select: text; }
.core span:last-child, .volume span:last-child { text-align: right; }
.meter { background: var(--bg-elevated); height: 6px; border-radius: 4px; overflow: hidden; }
.meter div { height: 100%; background: var(--color-info); }
.note { display: block; margin-top: 14px; color: var(--text-muted); }
@media (max-width: 760px) { .charts { grid-template-columns: 1fr; } header { flex-wrap: wrap; } }
</style>
