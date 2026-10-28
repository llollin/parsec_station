export interface Macro {
  id: string
  name: string
  /** One or more commands, one per line */
  text: string
  /** Press Enter after the last line (otherwise it's left typed, unsent) */
  sendEnter: boolean
}

/**
 * Turns macro text into terminal input: every line ends with Enter (CR, what a
 * terminal sends for the Return key). Windows / Unix line endings are both fine.
 */
export function macroToInput(macro: Pick<Macro, 'text' | 'sendEnter'>): string {
  const lines = macro.text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  const input = lines.join('\r')
  return macro.sendEnter && input ? input + '\r' : input
}
