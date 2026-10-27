import { ref, watch, onUnmounted, type Ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { MONITOR_COMMAND, parseSample, computeStats, type RawSample, type ServerStats } from '@/utils/serverStats'

const INTERVAL_MS = 3000

/**
 * Polls the load of the server behind `tabId` (an SSH or SFTP tab) while
 * `enabled` is true. Servers that aren't Linux (no /proc) are remembered and
 * not asked again.
 */
export function useServerMonitor(tabId: Ref<string | null>, enabled: Ref<boolean>) {
  const stats = ref<ServerStats | null>(null)
  const unsupported = new Set<string>()

  let timer: ReturnType<typeof setTimeout> | null = null
  let seq = 0
  let prev: RawSample | null = null

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
    seq++
    prev = null
    stats.value = null
  }

  async function poll(id: string, mySeq: number) {
    let sample: RawSample | null = null
    try {
      const out = await invoke<string>('ssh_exec', { tabId: id, command: MONITOR_COMMAND })
      sample = parseSample(out, Date.now())
      if (!sample) unsupported.add(id)
    } catch {
      // Transient (timeout, reconnect in progress) — keep trying
    }
    if (mySeq !== seq) return // tab switched meanwhile
    if (sample) {
      stats.value = computeStats(prev, sample)
      prev = sample
    }
    if (!unsupported.has(id)) timer = setTimeout(() => poll(id, mySeq), INTERVAL_MS)
  }

  watch(
    [tabId, enabled],
    ([id, on]) => {
      stop()
      if (id && on && !unsupported.has(id)) poll(id, seq)
    },
    { immediate: true },
  )

  onUnmounted(stop)
  return { stats }
}
