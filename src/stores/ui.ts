import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { SessionType } from '@/types'
import type { SessionSort, SessionGroupBy } from '@/utils/sessionView'

export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error' }

const TOAST_MS = 3500

export type ActivityPanel = 'sessions' | 'sftp' | 'macros'

const VIEW_PREFS_KEY = 'parsec.sessionView'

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
  const showNewSession = ref(false)
  const showSettings   = ref(false)
  const showFilePanel  = ref(false)
  const sidebarWidth   = ref(264)
  const editSessionId  = ref<string | null>(null)
  const presetType     = ref<SessionType | null>(null)
  const presetGroup    = ref<string | null>(null)
  const pendingRenameGroupId = ref<string | null>(null)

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

  function openNewSession(type?: SessionType) {
    editSessionId.value = null
    presetType.value = type ?? null
    showNewSession.value = true
  }

  return {
    sidebarOpen, activePanel, showNewSession, showSettings, showFilePanel, sidebarWidth, editSessionId, presetType, presetGroup, pendingRenameGroupId,
    sessionSort, sessionGroupBy, collapsedVirtual, toasts,
    toast,
    toggleSidebar, setPanel, openEditSession, openNewSession, toggleVirtualGroup,
  }
})
