import { shallowRef } from 'vue'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'
import { t } from '@/i18n'
import { hasTerminal, sendToTerminal } from './terminalRegistry'
import { macroToInput, matchesSession, parameterNames, readScript, type Macro } from '@/utils/macros'
import type { Tab } from '@/types'

export const pendingRun = shallowRef<{ macro: Macro; targets: Tab[]; names: string[] }>()
let loading = false

export function eligible(macro: Macro, tab: Tab) {
  return matchesSession(macro, tab.sessionId) && tab.status === 'connected' && hasTerminal(tab.id)
}

export function deliver(macro: Macro, targets: Tab[]) {
  const tabs = useTabsStore()
  const input = macroToInput(macro)
  const failed = targets.filter(tab => !input || !tabs.tabs.includes(tab)
    || !eligible(macro, tab) || !sendToTerminal(tab.id, input))
  if (failed.length) useUiStore().toast(t('macros.notSentTo', { list: failed.map(tab => tab.title).join(', ') }), 'error')
}

export async function runMacro(source: Macro, all = false) {
  if (loading || pendingRun.value) return
  const macro = { ...source }
  const targets = useTabsStore().tabs.filter(tab => (all || tab.isActive) && eligible(macro, tab))
  if (!targets.length) return useUiStore().toast(t('macros.unavailable'), 'error')
  if (macro.filePath) {
    loading = true
    try {
      macro.text = await readScript(macro.filePath)
    } catch {
      return useUiStore().toast(t('macros.readError'), 'error')
    } finally {
      loading = false
    }
  }
  const names = macro.parameters ? parameterNames(macro.text) : []
  if (all || names.length || macro.filePath) pendingRun.value = { macro, targets, names }
  else deliver(macro, targets)
}
