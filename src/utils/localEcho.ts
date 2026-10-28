// Escape sequences sent by keys (arrows, F-keys, Home/End…): CSI, SS3, Alt+key
const KEY_SEQUENCE = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|O.|.)?/g

/**
 * What to print locally for user input when the remote side doesn't echo
 * (Telnet without WILL ECHO). Printable text as is, Enter as a new line,
 * Backspace erases a cell; other control keys and key sequences print nothing.
 */
export function localEchoFor(input: string): string {
  let out = ''
  for (const ch of input.replace(KEY_SEQUENCE, '')) {
    if (ch === '\r') out += '\r\n'
    else if (ch === '\n') continue // CR LF from a paste — CR already broke the line
    else if (ch === '\x7f' || ch === '\b') out += '\b \b'
    else if (ch === '\t' || ch >= ' ') out += ch
  }
  return out
}
