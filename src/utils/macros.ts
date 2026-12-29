export interface Macro {
  id: string
  name: string
  /** One or more commands, one per line */
  text: string
  /** Press Enter after the last line (otherwise it's left typed, unsent) */
  sendEnter: boolean
  shell?: 'sh' | 'bash'
}

/**
 * Turns macro text into terminal input: every line ends with Enter (CR, what a
 * terminal sends for the Return key). Windows / Unix line endings are both fine.
 */
export function macroToInput(macro: Pick<Macro, 'text' | 'sendEnter' | 'shell'>): string {
  if (macro.shell === 'sh' || macro.shell === 'bash') {
    // One terminal line keeps tabs from triggering completion and Enter optional.
    const script = macro.text.replace(/\r\n?/g, '\n')
    if (!validScript(script)) return ''
    const escaped = script.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/'/g, "'\\''")
    return macro.shell + " -c \"$(printf '%b' '" + escaped + "')\"" + (macro.sendEnter ? '\r' : '')
  }
  const lines = macro.text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')
  const input = lines.join('\r')
  return macro.sendEnter && input ? input + '\r' : input
}

export function validScript(text: string): boolean {
  return !!text.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)
    && new TextEncoder().encode(text).length <= 65536
}
