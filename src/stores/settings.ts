import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { resolveLocale, setLocale, type LanguagePref } from '@/i18n'

const STORAGE_KEY = 'parsec.settings'

export interface AppSettings {
  /** Interface language */
  language: LanguagePref
  /** Color scheme id, or 'system' to follow the OS theme */
  colorScheme: string
  /** Schemes used by 'system' for a dark and a light OS theme */
  systemSchemes: { dark: string; light: string }
  /** Check for a new version on start and every few hours */
  checkUpdates: boolean
  /** Terminal */
  fontSize: number
  fontFamily: string
  cursorBlink: boolean
  cursorStyle: 'block' | 'bar' | 'underline'
  scrollback: number
  copyOnSelect: boolean
  /** Color IPs, URLs, errors/warnings in output (MobaXterm-style) */
  highlightOutput: boolean
  /** Connections */
  keepaliveSecs: number
  restoreTabs: boolean
  autoReconnect: boolean
  reconnectAttempts: number
  /** CPU / RAM / network / disk of the SSH server in the status bar */
  serverMonitor: boolean
  /** Files */
  /** Program for editing remote files; empty = the system's text editor */
  editorPath: string
  /** The sidebar file browser follows the SSH terminal's current folder */
  followTerminalFolder: boolean
  /** Opening an SSH terminal switches the sidebar to its files */
  autoShowFiles: boolean
  /** After a reconnect, go back to the folder the SSH shell / SFTP / FTP tab was in */
  restoreFolder: boolean
  /** Local X server display for X11 forwarding */
  x11Display: string
  /** Save every terminal session's output to a text file */
  logSessions: boolean
  /** Folder for session logs; empty = Documents/Parsec/Logs */
  logDir: string
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'auto',
  colorScheme: 'dark',
  systemSchemes: { dark: 'dark', light: 'light' },
  checkUpdates: true,
  fontSize: 13,
  fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, "Courier New", monospace',
  cursorBlink: true,
  cursorStyle: 'block',
  scrollback: 5000,
  copyOnSelect: false,
  highlightOutput: true,
  keepaliveSecs: 30,
  restoreTabs: true,
  autoReconnect: true,
  reconnectAttempts: 10,
  serverMonitor: true,
  editorPath: '',
  followTerminalFolder: true,
  autoShowFiles: true,
  restoreFolder: true,
  x11Display: 'localhost:0',
  logSessions: false,
  logDir: '',
}

/** A deep copy: nested defaults (systemSchemes) must not be shared with the live settings */
const defaults = (): AppSettings => structuredClone(DEFAULT_SETTINGS)

function load(): AppSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return { ...defaults(), ...(saved && typeof saved === 'object' ? saved : {}) }
  } catch {
    return defaults()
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

  watch(() => settings.value.language, (lang) => setLocale(resolveLocale(lang)), { immediate: true })

  // Mutate in place: components hold a reference to this object
  function reset() {
    Object.assign(settings.value, defaults())
  }

  return { settings, reset }
})
