import { beforeEach, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { layout, leaves, restoreGroups } from '@/utils/panes'
import { useSessionsStore } from './sessions'
import { useTabsStore } from './tabs'
import { useUiStore } from './ui'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

it('preserves nested proportions and per-tab focus across navigation and restart', async () => {
  const tabs = useTabsStore()
  await tabs.restoreWorkspace()
  const a = tabs.open(useSessionsStore().allSessions[0])
  tabs.duplicate(a.id, 'x')
  const b = tabs.activeTab!
  tabs.duplicate(b.id, 'y')
  const c = tabs.activeTab!
  const bars = layout(tabs.groups, false).dividers
  bars[0].node.ratio = .6
  bars[1].node.ratio = .25
  tabs.focusPane(1)
  expect(tabs.activeTab).toBe(a)
  tabs.focusPane(-1)
  expect(tabs.activeTab).toBe(c)
  tabs.duplicate(a.id)
  const other = tabs.activeTab!
  expect(tabs.isVisible(b.id)).toBe(false)
  expect(tabs.headers).toEqual([c, other])
  tabs.activateRelative(1)
  expect(tabs.activeTab).toBe(c)
  expect(tabs.isVisible(a.id)).toBe(true)
  expect(tabs.isVisible(other.id)).toBe(false)
  await nextTick()
  setActivePinia(createPinia())
  const restored = useTabsStore()
  await restored.restoreWorkspace()
  expect(restored.activeTab?.id).toBe(c.id)
  expect(restored.groups).toHaveLength(2)
  expect(leaves(restored.groups[0].root)).toEqual([a.id, b.id, c.id])
  expect(layout([restored.groups[0]], false).panes.get(c.id))
    .toEqual({ left: .6, top: .25, width: .4, height: .75 })
  useUiStore().tileTabs = true
  expect(restored.isVisible(other.id)).toBe(true)
  expect(layout(restored.groups, true).panes.get(c.id))
    .toEqual({ left: .3, top: .25, width: .2, height: .75 })
})

it('collapses only the selected branch and closes the remaining group as a tab', () => {
  const tabs = useTabsStore()
  const a = tabs.open(useSessionsStore().allSessions[0])
  tabs.duplicate(a.id)
  const other = tabs.activeTab!
  tabs.duplicate(a.id, 'x')
  const b = tabs.activeTab!
  tabs.duplicate(a.id, 'y')
  const c = tabs.activeTab!
  tabs.close(c.id)
  expect(tabs.activeTab).toBe(b)
  expect(tabs.paneCount(a.id)).toBe(2)
  tabs.close(a.id, true)
  expect(tabs.tabs).toEqual([other])
  expect(tabs.activeTab).toBe(other)
  expect(tabs.groups).toEqual([{ root: other.id, focus: other.id }])
})

it('rejects duplicate or stale references and bounds invalid divider positions', () => {
  const groups = restoreGroups([{
    root: { axis: 'x', ratio: 2, first: 'a', second: { axis: 'y', first: 'gone', second: 'b' } },
    focus: 'gone',
  }, { root: { axis: 'x', first: 'a', second: 'b' } }], new Set(['a', 'b']))
  expect(groups).toEqual([{ root: { axis: 'x', ratio: .9, first: 'a', second: 'b' }, focus: 'a' }])
})
