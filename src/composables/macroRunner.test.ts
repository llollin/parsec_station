import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useTabsStore } from '@/stores/tabs'
import { useSessionsStore } from '@/stores/sessions'
import { registerTerminal } from './terminalRegistry'
import { runMacro, pendingRun, deliver } from './macroRunner'

const macro = { id: 'm', name: 'status', text: 'uptime', sendEnter: true }
const release: (() => void)[] = []

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
})
afterEach(() => {
  pendingRun.value = undefined
  release.splice(0).forEach(fn => fn())
  vi.useRealTimers()
})

function createTargets() {
  const tabs = useTabsStore()
  return useSessionsStore().allSessions.slice(0, 2).map(s => {
    vi.advanceTimersByTime(1)
    const tab = tabs.open(s)
    tab.status = 'connected'
    const send = vi.fn()
    release.push(registerTerminal(tab.id, send))
    return { tab, send }
  })
}

it('limits broadcast previews to the bound session and never sends without confirmation', async () => {
  const [a, b] = createTargets()
  await runMacro({ ...macro, sessionId: a.tab.sessionId }, true)
  const run = pendingRun.value!
  expect(run.targets).toEqual([a.tab])
  expect(a.send).not.toHaveBeenCalled()
  deliver(run.macro, run.targets)
  expect(a.send).toHaveBeenCalledWith('uptime\r')
  expect(b.send).not.toHaveBeenCalled()
})

it('does not redirect a pending command when its terminal closes', async () => {
  const [a, b] = createTargets()
  await runMacro({ ...macro, parameters: true, text: 'echo {{name}}' })
  const run = pendingRun.value!
  expect(run.names).toEqual(['name'])
  useTabsStore().close(b.tab.id)
  deliver({ ...run.macro, text: 'echo demo' }, run.targets)
  expect(a.send).not.toHaveBeenCalled()
  expect(b.send).not.toHaveBeenCalled()
})
