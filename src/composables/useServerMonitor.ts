import { ref, shallowRef, watch, onScopeDispose, type Ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { MONITOR_COMMAND, DETAIL_COMMAND, parseSample, computeStats, type RawSample, type ServerStats } from '@/utils/serverStats'

const INTERVAL_MS = 3000

/**
 * Polls the load of the server behind `tabId` (an SSH or SFTP tab) while
 * `enabled` is true. Only ask for per-core and mount details with the panel open.
 */
export function useServerMonitor(tabId: Ref<string | null>, enabled: Ref<boolean>, expanded: Ref<boolean>) {
  const stats = shallowRef<ServerStats | null>(null)
  const history = shallowRef<ServerStats[]>([])
  const failure = ref<'unsupported' | 'unavailable' | null>(null)

  let timer: ReturnType<typeof setTimeout> | null = null
  let seq = 0
  let prev: RawSample | null = null

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
    seq++
    prev = null
    stats.value = null
    history.value = []
    failure.value = null
  }

  async function poll(id: string, mySeq: number) {
    let sample: RawSample | null = null
    const detailed = expanded.value
    try {
      const out = await invoke<string>('ssh_exec', { tabId: id, command: detailed ? DETAIL_COMMAND : MONITOR_COMMAND })
      if (mySeq !== seq) return
      sample = parseSample(out, Date.now())
      failure.value = sample ? null : 'unsupported'
    } catch {
      if (mySeq !== seq) return
      failure.value = 'unavailable'
    }
    if (mySeq !== seq) return // tab switched meanwhile
    if (sample) {
      if (prev && prev.uptimeSec > sample.uptimeSec) history.value = []
      stats.value = computeStats(prev, sample)
      // Avoid retaining mount lists and per-core counters for every point.
      history.value = [...history.value.slice(-59), { ...stats.value, details: null, cores: [] }]
      prev = sample
    }
    if (failure.value !== 'unsupported') timer = setTimeout(() => poll(id, mySeq), INTERVAL_MS)
  }

  watch(
    [tabId, enabled],
    ([id, on]) => {
      stop()
      if (id && on) void poll(id, seq)
    },
    { immediate: true },
  )

  function refresh() {
    if (!tabId.value || !enabled.value) return
    if (timer) clearTimeout(timer)
    void poll(tabId.value, ++seq)
  }
  watch(expanded, open => { if (open) refresh() })
  onScopeDispose(stop)
  return { stats, history, failure, refresh }
}
