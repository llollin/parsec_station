import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { DETAIL_COMMAND, MONITOR_COMMAND } from '@/utils/serverStats'
import { useServerMonitor } from './useServerMonitor'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
const sample = 'cpu 2 0 0 8\n@@\nMemTotal: 1024 kB\nMemAvailable: 512 kB\n@@\n@@\n100\n@@\n1\n@@\n/dev/sda 100 80 20 80% /'

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('polls only the active connection, ignores late replies and bounds history', async () => {
  vi.useFakeTimers()
  let release!: (value: string) => void
  const delayed = new Promise<string>(resolve => { release = resolve })
  const request = vi.mocked(invoke).mockResolvedValue(sample).mockReturnValueOnce(delayed)
  const id = ref('first'), enabled = ref(true), open = ref(false)
  const scope = effectScope()
  const monitor = scope.run(() => useServerMonitor(id, enabled, open))!
  expect(request).toHaveBeenCalledWith('ssh_exec', { tabId: 'first', command: MONITOR_COMMAND })
  id.value = 'second'
  await nextTick()
  release('old data')
  await vi.advanceTimersByTimeAsync(0)
  expect(monitor.failure.value).toBeNull()
  expect(monitor.history.value).toHaveLength(1)
  open.value = true
  await nextTick()
  expect(request).toHaveBeenLastCalledWith('ssh_exec', { tabId: 'second', command: DETAIL_COMMAND })
  await vi.advanceTimersByTimeAsync(190000)
  expect(monitor.history.value).toHaveLength(60)
  expect(vi.getTimerCount()).toBe(1)
  enabled.value = false
  await nextTick()
  expect(monitor.history.value).toEqual([])
  expect(vi.getTimerCount()).toBe(0)
  scope.stop()
})

it('recovers from denied access without scheduling work for inactive connections', async () => {
  vi.useFakeTimers()
  const request = vi.mocked(invoke).mockRejectedValueOnce(new Error('Permission denied')).mockResolvedValue(sample)
  const id = ref('a')
  const scope = effectScope()
  const monitor = scope.run(() => useServerMonitor(id, ref(true), ref(false)))!
  await vi.advanceTimersByTimeAsync(0)
  expect(monitor.failure.value).toBe('unavailable')
  expect(monitor.stats.value).toBeNull()
  for (const tab of ['b', 'c', 'd']) {
    id.value = tab
    await nextTick()
  }
  await vi.advanceTimersByTimeAsync(30000)
  expect(monitor.failure.value).toBeNull()
  expect(request).toHaveBeenCalledTimes(14)
  expect(request.mock.calls.slice(3).every(([, args]) => (args as {tabId: string}).tabId === 'd')).toBe(true)
  expect(vi.getTimerCount()).toBe(1)
  scope.stop()
})

it('stops polling unsupported servers and allows retry after reconnect', async () => {
  vi.useFakeTimers()
  const id = ref<string | null>('a')
  const request = vi.mocked(invoke).mockResolvedValueOnce('unsupported').mockResolvedValue(sample)
  const scope = effectScope()
  const monitor = scope.run(() => useServerMonitor(id, ref(true), ref(false)))!
  await vi.advanceTimersByTimeAsync(9000)
  expect(monitor.failure.value).toBe('unsupported')
  expect(request).toHaveBeenCalledTimes(1)
  id.value = null
  await nextTick()
  id.value = 'a'
  await vi.advanceTimersByTimeAsync(0)
  expect(monitor.stats.value?.diskPct).toBe(80)
  scope.stop()
  expect(vi.getTimerCount()).toBe(0)
})
