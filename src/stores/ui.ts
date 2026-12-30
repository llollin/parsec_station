import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { SessionType } from '@/types'
import type { SessionSort, SessionGroupBy } from '@/utils/sessionView'
import type { HelpPageId } from '@/help'

export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error' }

const TOAST_MS = 3500

export type ActivityPanel = 'sessions' | 'sftp' | 'macros'

const VIEW_PREFS_KEY = 'parsec.sessionView'
const SIDEBAR_WIDTH_KEY = 'parsec.sidebarWidth'
export const SIDEBAR_DEFAULT_WIDTH = 264
const SIDEBAR_MIN_WIDTH = 200

function loadSidebarWidth(): number {
  try {
    const w = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY))
    return w >= SIDEBAR_MIN_WIDTH ? w : SIDEBAR_DEFAULT_WIDTH
  } catch {
    return SIDEBAR_DEFAULT_WIDTH
  }
}

function loadViewPrefs(): { sort?: SessionSort; groupBy?: SessionGroupBy; collapsed?: string[] } {
  try {
    return JSON.parse(localStorage.getItem(VIEW_PREFS_KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export const useUiStore = defineStore('ui', () => {
  const sidebarOpen    = ref(true)
  const activePanel    = ref<ActivityPanel>('sessions')
  const showPalette = ref(false)
  const showQuickConnect = ref(false)
  const showNewSession = ref(false)
  const showSettings   = ref(false)
  const showKeys       = ref(false)
  const showHelp       = ref(false)
  const helpPage       = ref<HelpPageId>('start')
  const showWhatsNew   = ref(false)
  const showFilePanel  = ref(false)
  const sidebarWidth   = ref(loadSidebarWidth())
  const editSessionId  = ref<string | null>(null)
  const presetType     = ref<SessionType | null>(null)
  const presetGroup    = ref<string | null>(null)
  const pendingRenameGroupId = ref<string | null>(null)
  /** All tabs on screen at once, in a grid */
  const tileTabs = ref(false)
  /** In tiled mode: what is typed in one terminal goes to every terminal */
  const multiExec = ref(false)
  watch(tileTabs, (on) => { if (!on) multiExec.value = false })

  // Session list view preferences (remembered per machine)
  const prefs = loadViewPrefs()
  const sessionSort      = ref<SessionSort>(prefs.sort ?? 'manual')
  const sessionGroupBy   = ref<SessionGroupBy>(prefs.groupBy ?? 'folders')
  const collapsedVirtual = ref<string[]>(prefs.collapsed ?? [])

  watch([sessionSort, sessionGroupBy, collapsedVirtual], () => {
    try {
      localStorage.setItem(VIEW_PREFS_KEY, JSON.stringify({
        sort: sessionSort.value, groupBy: sessionGroupBy.value, collapsed: collapsedVirtual.value,
      }))
    } catch { /* storage unavailable — preferences just won't persist */ }
  }, { deep: true })

  function toggleVirtualGroup(id: string) {
    const i = collapsedVirtual.value.indexOf(id)
    if (i === -1) collapsedVirtual.value.push(id)
    else collapsedVirtual.value.splice(i, 1)
  }

  // Short non-blocking notices (a file saved back to the server, an upload done)
  const toasts = ref<Toast[]>([])
  let toastSeq = 0
  function toast(text: string, kind: Toast['kind'] = 'info') {
    const id = ++toastSeq
    toasts.value.push({ id, text, kind })
    setTimeout(() => { toasts.value = toasts.value.filter(t => t.id !== id) }, TOAST_MS)
  }

  /** Keeps at least half of the window for the tabs. `persist` = remember it (end of a drag). */
  function setSidebarWidth(width: number, persist = true) {
    const max = Math.max(SIDEBAR_MIN_WIDTH, Math.floor(window.innerWidth / 2))
    sidebarWidth.value = Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(max, width)))
    if (persist) {
      try { localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value)) } catch { /* not remembered */ }
    }
  }

  /** Opens the sidebar on the file browser of the active connection. */
  function showFileBrowser() {
    activePanel.value = 'sftp'
    sidebarOpen.value = true
  }

  function toggleSidebar() { sidebarOpen.value = !sidebarOpen.value }
  function setPanel(p: ActivityPanel) {
    if (activePanel.value === p && sidebarOpen.value) {
      sidebarOpen.value = false
    } else {
      activePanel.value = p
      sidebarOpen.value = true
    }
  }

  function openEditSession(id: string) {
    editSessionId.value = id
    showNewSession.value = true
  }

  function openHelp(page: HelpPageId = 'start') {
    helpPage.value = page
    showHelp.value = true
  }

  function openNewSession(type?: SessionType) {
    editSessionId.value = null
    presetType.value = type ?? null
    showNewSession.value = true
  }

  return {
    sidebarOpen, activePanel, showPalette, showQuickConnect, showNewSession, showSettings, showKeys, showHelp, helpPage, showWhatsNew, showFilePanel, sidebarWidth, editSessionId, presetType, presetGroup, pendingRenameGroupId,
    sessionSort, sessionGroupBy, collapsedVirtual, toasts, tileTabs, multiExec,
    toast,
    toggleSidebar, setPanel, setSidebarWidth, showFileBrowser, openEditSession, openNewSession, openHelp, toggleVirtualGroup,
  }
})
