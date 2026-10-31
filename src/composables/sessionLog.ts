import { ref, type Ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { LogTextFilter } from '@/utils/termLog'
import { useSettingsStore } from '@/stores/settings'
import { backendError } from '@/utils/backendError'

const FLUSH_MS = 1000

let defaultDir: Promise<string> | null = null

/** The folder logs go to: the one in the settings, or Documents/Parsec/Logs */
export async function logDir(): Promise<string> {
  const { settings } = useSettingsStore()
  if (settings.logDir.trim()) return settings.logDir.trim()
  defaultDir ??= invoke<string>('log_default_dir')
  return defaultDir
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

/**
 * Session log of one terminal tab: output is turned into plain text and
 * appended to "<title>_<date>.log" about once a second. The file is created
 * when logging is first switched on and kept for later reconnects of the tab.
 */
export function useSessionLog(title: () => string, onError: (msg: string) => void) {
  const { settings } = useSettingsStore()
  const enabled = ref(settings.logSessions)
  const path: Ref<string | null> = ref(null)
  const filter = new LogTextFilter()
  let buffer = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  let writing: Promise<unknown> = Promise.resolve()

  async function ensureFile(): Promise<string | null> {
    if (path.value) return path.value
    try {
      path.value = await invoke<string>('log_open', { dir: await logDir(), name: `${title()}_${stamp()}` })
    } catch (e) {
      enabled.value = false
      onError(backendError(e))
    }
    return path.value
  }

  function flush() {
    timer = null
    const text = buffer
    buffer = ''
    if (!text) return
    writing = writing.then(async () => {
      const file = await ensureFile()
      if (file) await invoke('log_append', { path: file, text }).catch(e => onError(backendError(e)))
    })
  }

  /** Terminal output as it arrives */
  function write(chunk: string) {
    if (!enabled.value) return
    buffer += filter.process(chunk)
    timer ??= setTimeout(flush, FLUSH_MS)
  }

  async function toggle(): Promise<string | null> {
    enabled.value = !enabled.value
    if (!enabled.value) { flush(); return null }
    return ensureFile()
  }

  function close() {
    if (timer) clearTimeout(timer)
    flush()
  }

  return { enabled, path, write, toggle, close }
}
