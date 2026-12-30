import { onScopeDispose, ref, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'

const delays = [2, 5, 10, 20, 30]

/** One timer per view. Only a transport loss starts a retry sequence. */
export function useReconnect(connect: () => void) {
  const { settings } = useSettingsStore()
  const countdown = ref({ attempt: 0, secondsLeft: null as number | null })
  let timer: ReturnType<typeof setInterval> | undefined
  let disposed = false

  function cancel() {
    clearInterval(timer)
    timer = undefined
    countdown.value = { attempt: 0, secondsLeft: null }
  }

  function schedule() {
    if (disposed || timer !== undefined) return
    const attempt = countdown.value.attempt + 1
    if (!settings.autoReconnect || !(attempt <= Math.min(100, settings.reconnectAttempts))) {
      cancel()
      return
    }
    let left = delays[Math.min(attempt - 1, delays.length - 1)]
    countdown.value = { attempt, secondsLeft: left }
    timer = setInterval(() => {
      if (--left > 0) {
        countdown.value.secondsLeft = left
        return
      }
      clearInterval(timer)
      timer = undefined
      countdown.value.secondsLeft = null
      connect()
    }, 1000)
  }

  function failed() {
    if (countdown.value.attempt) schedule()
  }

  function retryNow() {
    cancel()
    connect()
  }

  watch(() => settings.autoReconnect, enabled => { if (!enabled) cancel() })
  onScopeDispose(() => { disposed = true; cancel() })
  return { countdown, cancel, schedule, failed, retryNow }
}
