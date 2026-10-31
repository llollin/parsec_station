import type { Tab } from '@/types'

/** Tabs shown in the xterm.js terminal view */
export function isTerminal(tab: Pick<Tab, 'type'>): boolean {
  return tab.type === 'ssh' || tab.type === 'telnet' || tab.type === 'serial' || tab.type === 'local'
}
