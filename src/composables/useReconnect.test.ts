import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useReconnect } from './useReconnect'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => { vi.useRealTimers() })

it('starts only on loss, counts down and stops at the configured limit', () => {
  const scope = effectScope()
  const connect = vi.fn()
  useSettingsStore().settings.reconnectAttempts = 2
  const retry = scope.run(() => useReconnect(connect))!
  retry.failed()
  expect(retry.countdown.value.attempt).toBe(0)
  retry.schedule()
  retry.schedule()
  vi.advanceTimersByTime(1000)
  expect(retry.countdown.value.secondsLeft).toBe(1)
  vi.advanceTimersByTime(1000)
  retry.failed()
  expect(retry.countdown.value.secondsLeft).toBe(5)
  vi.advanceTimersByTime(5000)
  retry.failed()
  vi.runAllTimers()
  expect(connect).toHaveBeenCalledTimes(2)
  scope.stop()
})

it('cancels pending work on manual retry, disconnect, disabling retries and closing', async () => {
  const scope = effectScope()
  const connect = vi.fn()
  const retry = scope.run(() => useReconnect(connect))!
  retry.schedule()
  retry.retryNow()
  retry.schedule()
  retry.cancel()
  retry.failed()
  vi.runAllTimers()
  expect(connect).toHaveBeenCalledTimes(1)
  retry.schedule()
  useSettingsStore().settings.autoReconnect = false
  await nextTick()
  vi.runAllTimers()
  useSettingsStore().settings.autoReconnect = true
  retry.schedule()
  scope.stop()
  retry.schedule()
  vi.runAllTimers()
  expect(connect).toHaveBeenCalledTimes(1)
})
