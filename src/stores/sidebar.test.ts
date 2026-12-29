import { expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useTabsStore } from './tabs'
import { useUiStore } from './ui'
import { useSessionsStore } from './sessions'

it('leaves the file browser only when closing the active tab', () => {
  setActivePinia(createPinia())
  const tabs = useTabsStore()
  const ui = useUiStore()
  const session = useSessionsStore().allSessions[0]
  const tab = tabs.open(session)
  tabs.tabs.push({ ...tab, id: 'background', isActive: false })
  ui.showFileBrowser()
  tabs.close('background')
  expect(ui.activePanel).toBe('sftp')
  tabs.close(tab.id)
  expect(ui.activePanel).toBe('sessions')
})
