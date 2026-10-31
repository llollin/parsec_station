/**
 * Terminal output → plain text for session logs: escape sequences (colors,
 * cursor moves, titles) are dropped, backspaces applied, CRLF made LF.
 * Sequences split between chunks are carried over to the next one.
 */
export class LogTextFilter {
  private carry = ''

  process(chunk: string): string {
    let s = this.carry + chunk
    this.carry = ''
    // An unfinished escape sequence at the end waits for the next chunk
    const tail = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b]*(?:\x1b)?|[ -/]*)?$/.exec(s)
    if (tail && tail[0]) {
      this.carry = tail[0]
      s = s.slice(0, tail.index)
    }
    s = s
      .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')            // CSI: colors, cursor, erase
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')  // OSC: window title, cwd
      .replace(/\x1b[ -/]*[0-~]/g, '')                   // other ESC sequences
      .replace(/\r+\n/g, '\n')
    let out = ''
    for (const ch of s) {
      if (ch === '\b') {
        if (out && !out.endsWith('\n')) out = out.slice(0, -1)
      } else if (ch === '\r' || ch === '\x07' || ch === '\x00') {
        // a lone CR (progress bars) or a bell adds nothing readable
      } else {
        out += ch
      }
    }
    return out
  }
}
