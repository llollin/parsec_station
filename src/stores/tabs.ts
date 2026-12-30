import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Tab, Session, SessionType, SessionStatus } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { hasJobs, stopTransfers } from '@/composables/transfers'
import { t } from '@/i18n'
import { useUiStore } from '@/stores/ui'

/** Connection settings a tab copies from its session (everything but the type, which picks the view). */
function connectionFields(session: Session) {
  return {
    title:         session.name,
    host:          session.host,
    port:          session.port,
    username:      session.username,
    password:      session.password,
    keyPath:       session.keyPath,
    authMode:      session.authMode,
    rdpOptions:    session.rdpOptions,
    serialOptions: session.serialOptions,
    jumpSessionId: session.jumpSessionId,
    forwards:      session.forwards,
    ftpOptions:    session.ftpOptions,
    localOptions:  session.localOptions,
    x11Forwarding: session.x11Forwarding,
  }
}

/** SSH and SFTP reach a server the same way: each can be opened as the other. */
export function alternateMode(type: SessionType | undefined): SessionType | null {
  return type === 'ssh' ? 'sftp' : type === 'sftp' ? 'ssh' : null
}

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<Tab[]>([])

  const activeTab  = computed(() => tabs.value.find(t => t.isActive) ?? null)
  const hasWelcome = computed(() => tabs.value.length === 0)

  /** On screen: the active tab, or every tab when they are tiled */
  function isVisible(tabId: string): boolean {
    return useUiStore().tileTabs || tabs.value.some(t => t.id === tabId && t.isActive)
  }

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
    if (hasJobs(tabId) || hasJobs('sb_' + tabId)) {
      void import('@/utils/dialogs').then(async ({ confirmDialog }) => {
        if (await confirmDialog(t('manager.closeQueue'))) {
          await Promise.all([stopTransfers(tabId), stopTransfers('sb_' + tabId)])
          closeTab(tabId)
        }
      })
    } else closeTab(tabId)
  }

  function closeTab(tabId: string) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const { isActive: wasActive, sessionId } = tabs.value[idx]
    tabs.value.splice(idx, 1)
    // Closing the tab tears the connection down (the view unmounts) — reflect that
    // in the session list, however the tab was closed (×, hotkey, toolbar)
    if (!tabs.value.some(t => t.sessionId === sessionId)) {
      useSessionsStore().setSessionStatus(sessionId, 'idle')
    }
    if (wasActive && useUiStore().activePanel === 'sftp') useUiStore().activePanel = 'sessions'
    if (wasActive && tabs.value.length > 0) {
      tabs.value[Math.min(idx, tabs.value.length - 1)].isActive = true
    }
  }

  /**
   * Opens the session in a tab, or switches to its open tab. `as` opens an
   * SSH session as an SFTP file manager or the other way round — the same
   * server and credentials, a different view.
   */
  function open(session: Session, as: SessionType = session.type): Tab {
    const existing = tabs.value.find(t => t.sessionId === session.id && t.type === as)
    if (existing) { activate(existing.id); return existing }

    useSessionsStore().touchLastConnected(session.id)

    const tab: Tab = {
      id:        `t${Date.now()}`,
      sessionId: session.id,
      type:      as,
      ...connectionFields(session),
      status:    'connecting',
      isActive:  false,
    }
    tabs.value.push(tab)
    activate(tab.id)
    return tabs.value[tabs.value.length - 1]
  }

  /**
   * The same server in the other mode: terminal (SSH) ↔ file manager (SFTP).
   * A password typed in for this tab goes along, so it isn't asked again.
   */
  function openAlternate(tabId: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    const as = alternateMode(tab?.type)
    if (!tab || !as) return
    const session = useSessionsStore().allSessions.find(s => s.id === tab.sessionId)
    const opened = session
      ? open(session, as)
      : (openQuick({ ...tab, name: tab.title, type: as }), tabs.value[tabs.value.length - 1])
    if (!opened.password && tab.password && tab.authMode !== 'key') opened.password = tab.password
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

  /**
   * Picks up the session's current settings before a (re)connect, so a password
   * added or a host fixed after a failed attempt is used without reopening the tab.
   * Quick-connect tabs have no stored session and keep what they were opened with.
   */
  function syncFromSession(tabId: string) {
    const tab = tabs.value.find(t => t.id === tabId)
    const session = tab && useSessionsStore().allSessions.find(s => s.id === tab.sessionId)
    if (!tab || !session) return
    // A password typed in at the prompt stays for the tab's other connections
    // (sidebar files, reconnects) while the session has none saved
    const typed = tab.password
    Object.assign(tab, connectionFields(session))
    if (!tab.password && tab.authMode !== 'key') tab.password = typed
  }

  function setStatus(tabId: string, status: SessionStatus) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (tab) tab.status = status
  }

  return { tabs, activeTab, hasWelcome, isVisible, activate, activateRelative, close, open, openQuick, openAlternate, syncFromSession, setStatus }
})
