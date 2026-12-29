export interface Macro {
  id: string
  name: string
  /** One or more commands, one per line */
  text: string
  /** Press Enter after the last line (otherwise it's left typed, unsent) */
  sendEnter: boolean
  shell?: 'sh' | 'bash'
  folder?: string
  sessionId?: string
  shortcut?: number
  parameters?: boolean
  filePath?: string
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

// Substitution is opt-in so existing templates (e.g. Docker format strings) stay literal.
const parameter = /\{\{\s*([a-zA-Z_][a-zA-Z_0-9]*)\s*\}\}/g

export function parameterNames(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(parameter), match => match[1]))]
}

export function fillParameters(text: string, values: Map<string, string>): string {
  return text.replace(parameter, (original, key) => values.get(key) ?? original)
}

export function matchesSession(m: Macro, sessionId: string): boolean {
  return m.sessionId === undefined || m.sessionId === sessionId
}

export function decodeScript(bytes: ArrayBuffer): string {
  const script = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (!validScript(script)) throw new Error('Invalid script')
  return script.replace(/\r\n?/g, '\n')
}

export async function readScript(path: string): Promise<string> {
  if (!/\.sh$/i.test(path)) throw new Error('Invalid script path')
  const { invoke } = await import('@tauri-apps/api/core')
  return decodeScript(await invoke<ArrayBuffer>('import_read_file', { path }))
}
