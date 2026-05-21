import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Tab, SessionType } from '@/types'

export const useTabsStore = defineStore('tabs', () => {
  const tabs = ref<Tab[]>([
    { id: 't1', sessionId: 's1', title: 'prod-web-01',    type: 'ssh', host: '10.0.1.10',      status: 'connected', isActive: true  },
    { id: 't2', sessionId: 's2', title: 'prod-db',        type: 'ssh', host: '10.0.1.20',      status: 'connected', isActive: false },
    { id: 't3', sessionId: 's3', title: 'k8s-master',     type: 'ssh', host: '10.0.1.30',      status: 'connected', isActive: false },
    { id: 't4', sessionId: 's13', title: 'pi-4',          type: 'ssh', host: '192.168.1.10',   status: 'connected', isActive: false },
  ])

  const activeTab = computed(() => tabs.value.find(t => t.isActive) ?? null)
  const hasWelcome = computed(() => tabs.value.length === 0)

  function activate(tabId: string) {
    tabs.value.forEach(t => { t.isActive = t.id === tabId })
  }

  function close(tabId: string) {
    const idx = tabs.value.findIndex(t => t.id === tabId)
    if (idx === -1) return
    const wasActive = tabs.value[idx].isActive
    tabs.value.splice(idx, 1)
    if (wasActive && tabs.value.length > 0) {
      tabs.value[Math.min(idx, tabs.value.length - 1)].isActive = true
    }
  }

  function open(session: { id: string; name: string; type: SessionType; host: string }) {
    const existing = tabs.value.find(t => t.sessionId === session.id)
    if (existing) { activate(existing.id); return }

    const tab: Tab = {
      id: `t${Date.now()}`,
      sessionId: session.id,
      title: session.name,
      type: session.type,
      host: session.host,
      status: 'connecting',
      isActive: false,
    }
    tabs.value.push(tab)
    activate(tab.id)
    setTimeout(() => { tab.status = 'connected' }, 1400)
  }

  return { tabs, activeTab, hasWelcome, activate, close, open }
})
