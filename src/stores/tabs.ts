import { leaves, replacePane, restoreGroups, type Axis, type Group } from '@/utils/panes'
import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { useSettingsStore } from './settings'
import { forgetSessionFolders, loadSessionFolders, rememberSessionFolder } from '@/utils/sessionFolders'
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
    rdpOptions:    session.rdpOptions && { ...session.rdpOptions },
    serialOptions: session.serialOptions && { ...session.serialOptions },
    jumpSessionId: session.jumpSessionId,
    forwards:      session.forwards?.map(rule => ({ ...rule })),
    ftpOptions:    session.ftpOptions && { ...session.ftpOptions },
    localOptions:  session.localOptions && { ...session.localOptions },
    x11Forwarding: session.x11Forwarding,
  }
}

/** SSH and SFTP reach a server the same way: each can be opened as the other. */
export function alternateMode(type: SessionType | undefined): SessionType | null {
  return type === 'ssh' ? 'sftp' : type === 'sftp' ? 'ssh' : null
}

const workspaceKey = 'parsec.tabs.v1'
const newId = () => 't' + crypto.randomUUID()

export const useTabsStore = defineStore('tabs', () => {
  // One live view per connection. Only split tabs need an explicit layout tree.
  const tabs = ref<Tab[]>([])
  const activeTab = computed(() => tabs.value.find(t => t.isActive) ?? null)
  const { settings } = useSettingsStore()

  const splits = ref<Group[]>([])
  const membership = computed(() => {
    const map = new Map<string, Group>()
    for (const group of splits.value) for (const id of leaves(group.root)) map.set(id, group)
    return map
  })
  const groups = computed<Group[]>(() => {
    const result: Group[] = []
    const seen = new Set<Group>()
    for (const { id } of tabs.value) {
      const group = membership.value.get(id)
      if (group && seen.has(group)) continue
      if (group) seen.add(group)
      result.push(group ?? { root: id, focus: id })
    }
    return result
  })
  const headers = computed(() => groups.value.map(g => tabs.value.find(t => t.id === g.focus)!))
  const activeGroup = computed(() => groups.value.find(g => g.focus === activeTab.value?.id))
  const paneCount = (id: string) => leaves(membership.value.get(id)?.root ?? id).length

  // Persist references only. Credentials and executable paths come from trusted
  // session settings or the installed shell list, never from the workspace.
  function snapshot() {
    if (!settings.restoreTabs) return null
    const rows = tabs.value.map(({ id, sessionId, type, isActive, status }) =>
      ({ id, sessionId, type, isActive, idle: status === 'idle' }))
    return JSON.stringify({ tabs: rows, splits: splits.value })
  }

  const ready = ref(false)
  watch(() => ready.value ? snapshot() : undefined, value => {
    try {
      if (value) localStorage.setItem(workspaceKey, value)
      else localStorage.removeItem(workspaceKey)
    } catch { /* storage unavailable */ }
  })

  async function restoreWorkspace() {
    if (ready.value) return
    let rows: unknown = []
    let savedSplits: unknown
    try {
      if (settings.restoreTabs) {
        const saved = JSON.parse(localStorage.getItem(workspaceKey) ?? '[]')
        rows = Array.isArray(saved) ? saved : saved?.tabs
        savedSplits = saved?.splits
      }
    } catch { /* start empty */ }
    const restored: Tab[] = []
    if (Array.isArray(rows)) {
      const sessions = useSessionsStore().allSessions
      const seen = new Set<string>()
      for (const row of rows) {
        if (!row || typeof row.id !== 'string' || !/^t[\da-f-]{36}$/.test(row.id) || seen.has(row.id)) continue
        const { id, sessionId, type } = row
        const session = sessions.find(s => s.id === sessionId)
        const base = { id, sessionId, type, isActive: row.isActive === true }
        if (session && (type === session.type || (type != null && type === alternateMode(session.type)))) {
          const idle = row.idle && (type === 'rdp' || type === 'vnc')
          restored.push({ ...base, ...connectionFields(session), status: idle ? 'idle' : 'connecting' })
        } else if (type === 'local' && typeof sessionId === 'string' && sessionId.startsWith('quick_')) {
          const { localShells } = await import('@/composables/localShell')
          const [shell] = await localShells().catch(() => [])
          if (!shell) continue
          restored.push({ ...base, title: shell.label, host: shell.command, port: 0, status: 'connecting' })
        } else continue
        seen.add(id)
      }
    }
    splits.value.push(...restoreGroups(savedSplits, new Set(restored.map(tab => tab.id))))
    const selected = activeTab.value ?? restored.find(tab => tab.isActive) ?? restored[0]
    tabs.value.unshift(...restored)
    if (selected) activate(selected.id)
    ready.value = true
  }

  // A copy starts with the live tab's parameters, even if its saved session
  // has since been edited. Later reconnects pick up edits as usual.
  const freshCopies = new WeakSet<Tab>()

  function duplicate(tabId: string, axis?: Axis) {
    const source = tabs.value.find(tab => tab.id === tabId)
    if (!source) return
    const copy: Tab = {
      ...connectionFields({ ...source, name: source.title }),
      id: newId(), sessionId: source.sessionId, type: source.type, status: 'connecting', isActive: false,
    }
    if (settings.restoreFolder && (copy.type === 'sftp' || copy.type === 'ftp')) {
      const folders = loadSessionFolders(source.id)
      for (const side of ['local', 'remote'] as const) {
        if (folders[side]) rememberSessionFolder(copy.id, side, folders[side])
      }
    }
    const index = axis ? tabs.value.indexOf(source) + 1 : tabs.value.length
    tabs.value.splice(index, 0, copy)
    freshCopies.add(tabs.value[index])
    if (axis) {
      const branch = { axis, ratio: .5, first: source.id, second: copy.id }
      const group = membership.value.get(source.id)
      if (group) group.root = replacePane(group.root, source.id, branch)!
      else splits.value.push({ root: branch, focus: copy.id })
    }
    activate(copy.id)
  }

  const hasWelcome = computed(() => tabs.value.length === 0)

  function isVisible(tabId: string) {
    return useUiStore().tileTabs || (membership.value.get(tabId)?.focus ?? tabId) === activeTab.value?.id
  }

  function activate(tabId: string) {
    if (!tabs.value.some(tab => tab.id === tabId)) return
    const group = membership.value.get(tabId)
    if (group) group.focus = tabId
    tabs.value.forEach(t => { t.isActive = t.id === tabId })
  }

  function cycle(ids: string[], delta: number) {
    const i = ids.indexOf(activeTab.value?.id ?? '')
    if (i >= 0 && ids.length > 1) activate(ids[(i + delta + ids.length) % ids.length])
  }

  function activateRelative(delta: number) {
    cycle(groups.value.map(group => group.focus), delta)
  }

  function focusPane(delta: number) {
    if (activeGroup.value) cycle(leaves(activeGroup.value.root), delta)
  }

  function close(tabId: string, wholeGroup = false) {
    const ids = wholeGroup ? leaves(membership.value.get(tabId)?.root ?? tabId) : [tabId]
    const queues = ids.flatMap(id => [id, 'sb_' + id]).filter(hasJobs)
    if (queues.length) {
      void import('@/utils/dialogs').then(async ({ confirmDialog }) => {
        if (await confirmDialog(t('manager.closeQueue'))) {
          await Promise.all(queues.map(id => stopTransfers(id)))
          ids.forEach(closeTab)
        }
      })
    } else ids.forEach(closeTab)
  }

  function closeTab(tabId: string) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const { isActive: wasActive, sessionId } = tabs.value[idx]
    const group = membership.value.get(tabId)
    let neighbor: string | undefined
    if (group) {
      const ids = leaves(group.root)
      const i = ids.indexOf(tabId)
      neighbor = ids[i + 1] ?? ids[i - 1]
      group.root = replacePane(group.root, tabId, null)!
      if (group.focus === tabId) group.focus = neighbor
      if (typeof group.root === 'string') splits.value.splice(splits.value.indexOf(group), 1)
    }
    tabs.value.splice(idx, 1)
    forgetSessionFolders(tabId)
    // Closing the tab tears the connection down (the view unmounts) — reflect that
    // in the session list, however the tab was closed (×, hotkey, toolbar)
    updateSessionStatus(sessionId)
    if (wasActive && useUiStore().activePanel === 'sftp') useUiStore().activePanel = 'sessions'
    if (wasActive && tabs.value.length > 0) {
      const fallback = tabs.value[Math.min(idx, tabs.value.length - 1)].id
      activate(neighbor ?? membership.value.get(fallback)?.focus ?? fallback)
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
      id:        newId(),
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
      id:        newId(),
      sessionId: `quick_${newId()}`,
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
    if (tab && freshCopies.delete(tab)) return
    const session = tab && useSessionsStore().allSessions.find(s => s.id === tab.sessionId)
    if (!tab || !session) return
    // A password typed in at the prompt stays for the tab's other connections
    // (sidebar files, reconnects) while the session has none saved
    const typed = tab.password
    Object.assign(tab, connectionFields(session))
    if (!tab.password && tab.authMode !== 'key') tab.password = typed
  }

  function updateSessionStatus(sessionId: string) {
    const states = tabs.value.filter(tab => tab.sessionId === sessionId).map(tab => tab.status)
    const priority: SessionStatus[] = ['connected', 'connecting', 'error']
    useSessionsStore().setSessionStatus(sessionId, priority.find(s => states.includes(s)) ?? 'idle')
  }

  function setStatus(tabId: string, status: SessionStatus) {
    const tab = tabs.value.find(t => t.id === tabId)
    if (!tab) return
    tab.status = status
    updateSessionStatus(tab.sessionId)
  }

  return {
    tabs, groups, headers, activeGroup, activeTab, hasWelcome, paneCount, isVisible,
    activate, activateRelative, focusPane, close, open, openQuick, openAlternate,
    syncFromSession, setStatus, duplicate, restoreWorkspace,
  }
})
