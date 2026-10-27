import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Tab, Session, SessionType, SessionStatus } from '@/types'
import { useSessionsStore } from '@/stores/sessions'

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<Tab[]>([])

  const activeTab  = computed(() => tabs.value.find(t => t.isActive) ?? null)
  const hasWelcome = computed(() => tabs.value.length === 0)

  function activate(tabId: string) {
    tabs.value.forEach(t => { t.isActive = t.id === tabId })
  }

  /** Activates the tab `delta` positions away from the active one, wrapping around. */
  function activateRelative(delta: number) {
    const n = tabs.value.length
    if (n < 2) return
    const idx = tabs.value.findIndex(t => t.isActive)
    activate(tabs.value[(idx + delta + n) % n].id)
  }

  function close(tabId: string) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const { isActive: wasActive, sessionId } = tabs.value[idx]
    tabs.value.splice(idx, 1)
    // Closing the tab tears the connection down (the view unmounts) — reflect that
    // in the session list, however the tab was closed (×, hotkey, toolbar)
    if (!tabs.value.some(t => t.sessionId === sessionId)) {
      useSessionsStore().setSessionStatus(sessionId, 'idle')
    }
    if (wasActive && tabs.value.length > 0) {
      tabs.value[Math.min(idx, tabs.value.length - 1)].isActive = true
    }
  }

  function open(session: Session) {
    const existing = tabs.value.find(t => t.sessionId === session.id)
    if (existing) { activate(existing.id); return }

    useSessionsStore().touchLastConnected(session.id)

    const tab: Tab = {
      id:        `t${Date.now()}`,
      sessionId: session.id,
      title:     session.name,
      type:      session.type,
      host:      session.host,
      port:      session.port,
      username:  session.username,
      password:  session.password,
      keyPath:   session.keyPath,
      authMode:  session.authMode,
      rdpOptions: session.rdpOptions,
      serialOptions: session.serialOptions,
      jumpSessionId: session.jumpSessionId,
      forwards: session.forwards,
      ftpOptions: session.ftpOptions,
      status:    'connecting',
      isActive:  false,
    }
    tabs.value.push(tab)
    activate(tab.id)
  }

  function openQuick(params: {
    name: string; type: SessionType; host: string; port: number
    username?: string; password?: string; keyPath?: string; authMode?: 'password' | 'key'
  }) {
    const tab: Tab = {
      id:        `t${Date.now()}`,
      sessionId: `quick_${Date.now()}`,
      title:     params.name || params.host,
      type:      params.type,
      host:      params.host,
      port:      params.port,
      username:  params.username,
      password:  params.password,
      keyPath:   params.keyPath,
      authMode:  params.authMode,
      status:    'connecting',
      isActive:  false,
    }
    tabs.value.push(tab)
    activate(tab.id)
  }

  function setStatus(tabId: string, status: SessionStatus) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) tab.status = status
  }

  return { tabs, activeTab, hasWelcome, activate, activateRelative, close, open, openQuick, setStatus }
})
