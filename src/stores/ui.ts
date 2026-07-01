import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { SessionType } from '@/types'

export type ActivityPanel = 'sessions' | 'sftp' | 'macros' | 'monitor'

export const useUiStore = defineStore('ui', () => {
  const sidebarOpen    = ref(true)
  const activePanel    = ref<ActivityPanel>('sessions')
  const showNewSession = ref(false)
  const showFilePanel  = ref(false)
  const sidebarWidth   = ref(264)
  const editSessionId  = ref<string | null>(null)
  const presetType     = ref<SessionType | null>(null)
  const presetGroup    = ref<string | null>(null)
  const pendingRenameGroupId = ref<string | null>(null)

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
    sidebarOpen, activePanel, showNewSession, showFilePanel, sidebarWidth, editSessionId, presetType, presetGroup, pendingRenameGroupId,
    toggleSidebar, setPanel, openEditSession, openNewSession,
  }
})
