<template>
  <div class="processes">
    <div class="tools">
      <input v-model="query" type="search" :placeholder="t('monitor.search')" :aria-label="t('monitor.search')" />
      <span>{{ filtered.length }} / {{ rows.length }}</span>
      <label><input v-model="automatic" type="checkbox" />{{ t('monitor.auto') }}</label>
      <button :disabled="loading || pending" :title="t('common.refresh')" @click="load">
        <RefreshCwIcon :size="14" /> {{ t('common.refresh') }}
      </button>
    </div>
    <div v-if="notice" role="status" :class="{ warning: !success }">{{ notice }}</div>
    <div v-if="error || truncated" class="warning" role="alert">{{ error || t('monitor.truncated') }}</div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th v-for="col in columns" :key="col" :aria-sort="sort === col ? desc ? 'descending' : 'ascending' : 'none'">
              <button @click="order(col)">
                {{ t('monitor.' + col) }} <span>{{ sort === col ? desc ? '↓' : '↑' : '' }}</span>
              </button>
            </th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in pageRows" :key="p.pid + ':' + p.start">
            <td>{{ p.pid }}</td><td class="name">{{ p.name }}</td><td>{{ p.user }}</td>
            <td>{{ p.cpu.toFixed(1) }}</td><td>{{ (p.rss / 1024).toFixed(1) }}</td><td>{{ p.state }}</td>
            <td>
              <button class="end" :disabled="pending || !!error || !canTerminate(p)"
                      :title="canTerminate(p) ? 'SIGTERM' : t('monitor.protected')" @click="terminate(p)">
                <SquareIcon :size="10" />{{ t('monitor.end') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!pageRows.length && !error">{{ loading ? t('monitor.loading') : t('common.noMatches') }}</p>
    </div>
    <footer>
      <span>{{ t('monitor.legend') }}</span>
      <template v-if="pages > 1">
        <button :disabled="page === 0" @click="page--">←</button>
        {{ page + 1 }} / {{ pages }}
        <button :disabled="page + 1 >= pages" @click="page++">→</button>
      </template>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, computed, watch, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useI18n } from 'vue-i18n'
import { RefreshCwIcon, SquareIcon } from 'lucide-vue-next'
import { confirmDialog } from '@/utils/dialogs'
import { useTabsStore } from '@/stores/tabs'
import { PROCESS_COMMAND, parseProcesses, filterProcesses, canTerminate, terminateCommand, type ServerProcess, type SortField } from '@/utils/serverProcesses'

const props = defineProps<{ tabId: string; endpoint: string }>()
const tabs = useTabsStore()
const { t } = useI18n()
const rows = shallowRef<ServerProcess[]>([])
const columns: SortField[] = ['pid', 'name', 'user', 'cpu', 'rss', 'state']
const query = ref('')
const sort = ref<SortField>('cpu')
const desc = ref(true)
const filtered = computed(() => filterProcesses(rows.value, query.value, sort.value, desc.value))
const page = ref(0)
const pages = computed(() => Math.ceil(filtered.value.length / 100))
const pageRows = computed(() => filtered.value.slice(page.value * 100, page.value * 100 + 100))
const error = ref('')
const notice = ref('')
const success = ref(false)
const truncated = ref(false)
const loading = ref(false)
const pending = ref(false)
const automatic = ref(true)
let disposed = false
let timer: ReturnType<typeof setTimeout> | undefined

watch(query, () => { page.value = 0 })
watch(pages, n => { page.value = Math.max(0, Math.min(page.value, n - 1)) })
function order(col: SortField) {
  desc.value = col === sort.value ? !desc.value : col === 'cpu' || col === 'rss'
  sort.value = col
  page.value = 0
}

function schedule() {
  clearTimeout(timer)
  if (!disposed && automatic.value && !pending.value && !loading.value) timer = setTimeout(load, 5000)
}

async function load() {
  if (loading.value || pending.value || disposed) return
  clearTimeout(timer)
  loading.value = true
  try {
    const output = await invoke<string>('ssh_exec', { tabId: props.tabId, command: PROCESS_COMMAND })
    const result = parseProcesses(output)
    if (!result.processes.length) throw new Error()
    rows.value = result.processes
    truncated.value = result.truncated
    error.value = ''
  } catch {
    error.value = t('monitor.noProcesses')
  } finally {
    loading.value = false
    schedule()
  }
}

async function terminate(p: ServerProcess) {
  const command = terminateCommand(p)
  if (!command || pending.value || error.value) return
  const { tabId, endpoint } = props
  pending.value = true
  clearTimeout(timer)
  notice.value = ''
  success.value = false
  try {
    const ok = await confirmDialog(t('monitor.confirm', { host: endpoint, name: p.name, pid: p.pid, user: p.user }),
      { title: t('monitor.end'), okLabel: t('monitor.end') })
    if (!ok || disposed || tabs.activeTab?.id !== tabId || tabs.activeTab.status !== 'connected' || props.endpoint !== endpoint) return
    const result = (await invoke<string>('ssh_exec', { tabId, command })).trim()
    success.value = result === 'sent'
    notice.value = result === 'sent' ? t('monitor.sent', { pid: p.pid })
      : result === 'stale' ? t('monitor.stale') : result === 'denied' ? t('monitor.denied') : t('monitor.unknown')
  } catch {
    notice.value = t('monitor.unknown')
  } finally {
    pending.value = false
    if (notice.value) void load()
    else schedule()
  }
}

watch(automatic, schedule)
onMounted(load)
onUnmounted(() => { disposed = true; clearTimeout(timer) })
</script>

<style scoped>
.processes { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.tools, footer, label, button { display: flex; align-items: center; gap: 8px; }
.tools, footer { padding: 12px 16px; color: var(--text-secondary); font-size: 12px; flex-wrap: wrap; }
.tools input[type=search] { padding: 8px 10px; min-width: 150px; flex: 1; }
label { margin-left: auto; cursor: pointer; }
button { padding: 6px 9px; border-radius: var(--r-sm); }
button:hover:enabled { color: var(--text-primary); background: var(--bg-hover); }
button:disabled { opacity: .45; cursor: default; }
.scroll { overflow: auto; flex: 1; }
table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
thead { position: sticky; top: 0; background: var(--bg-elevated); z-index: 1; }
th button { width: 100%; white-space: nowrap; padding: 10px 12px; }
th span { width: 10px; color: var(--color-info); }
td { padding: 4px 12px; border-bottom: 1px solid var(--border-subtle); user-select: text; }
td.name { width: 35%; font-family: var(--font-mono); overflow-wrap: anywhere; }
tbody tr:hover { background: var(--bg-panel); }
button.end { color: var(--color-danger); margin-left: auto; }
button.end:hover:enabled { color: var(--color-danger); }
[role=status], .warning, p { padding: 6px 18px; color: var(--color-success); }
.warning, [role=status].warning { color: var(--color-warning); }
p { color: var(--text-muted); }
footer { border-top: 1px solid var(--border-default); }
footer span { margin-right: auto; }
</style>
