import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

const STORAGE_KEY = 'parsec.settings'

export interface AppSettings {
  /** Terminal */
  fontSize: number
  fontFamily: string
  cursorBlink: boolean
  cursorStyle: 'block' | 'bar' | 'underline'
  scrollback: number
  copyOnSelect: boolean
  /** Connections */
  keepaliveSecs: number
  autoReconnect: boolean
  reconnectAttempts: number
}

export const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 13,
  fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  cursorBlink: true,
  cursorStyle: 'block',
  scrollback: 5000,
  copyOnSelect: false,
  keepaliveSecs: 30,
  autoReconnect: true,
  reconnectAttempts: 10,
}

function load(): AppSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return { ...DEFAULT_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** Per-machine preferences, kept in the WebView's local storage. */
export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<AppSettings>(load())

  watch(settings, (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    } catch { /* storage unavailable — settings just won't persist */ }
  }, { deep: true })

  // Mutate in place: components hold a reference to this object
  function reset() {
    Object.assign(settings.value, DEFAULT_SETTINGS)
  }

  return { settings, reset }
})
