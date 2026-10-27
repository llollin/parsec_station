/**
 * MobaXterm-style highlighting of terminal output: IP addresses, URLs and
 * words like "error" / "warning" / "ok" get colored as the text streams in.
 *
 * Works on the raw byte stream before it reaches xterm.js, so it has to be
 * careful: escape sequences are passed through untouched (even when split
 * between chunks), and text the program already colored itself — `ls --color`,
 * git, compilers — is left alone.
 */

const ESC = '\x1b'

// SGR foreground codes; each match is closed with "default foreground"
const RULES: { name: string; pattern: string; open: string; close: string }[] = [
  { name: 'url',  pattern: String.raw`\bhttps?:\/\/[^\s'"<>()]+`, open: '\x1b[94;4m', close: '\x1b[39;24m' },
  {
    name: 'ip',
    pattern: String.raw`\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\/\d{1,2})?\b`,
    open: '\x1b[95m', close: '\x1b[39m',
  },
  {
    name: 'error',
    pattern: String.raw`\b(?:errors?|fail(?:ed|ure|s)?|fatal|denied|refused|forbidden|invalid|unable|cannot|can't|no such file(?: or directory)?|not found|timed? ?out|critical|panic|unreachable|corrupt(?:ed)?|segmentation fault)\b`,
    open: '\x1b[91m', close: '\x1b[39m',
  },
  { name: 'warn', pattern: String.raw`\b(?:warn(?:ing|ings)?|deprecated|obsolete)\b`, open: '\x1b[93m', close: '\x1b[39m' },
  {
    name: 'ok',
    pattern: String.raw`\b(?:ok|success(?:ful(?:ly)?)?|succeeded|passed|enabled|active|running|online|healthy|up-to-date)\b`,
    open: '\x1b[92m', close: '\x1b[39m',
  },
]

const COMBINED = new RegExp(RULES.map(r => `(?<${r.name}>${r.pattern})`).join('|'), 'gi')

function highlightText(text: string): string {
  return text.replace(COMBINED, (match, ...args) => {
    const groups = args[args.length - 1] as Record<string, string | undefined>
    const rule = RULES.find(r => groups[r.name] !== undefined)
    return rule ? rule.open + match + rule.close : match
  })
}

/** Length of the escape sequence starting at `i`, or -1 if it is incomplete. */
function escapeLength(s: string, i: number): number {
  if (i + 1 >= s.length) return -1
  const kind = s[i + 1]
  if (kind === '[') {
    // CSI: parameters, then a final byte in 0x40–0x7E
    for (let j = i + 2; j < s.length; j++) {
      const c = s.charCodeAt(j)
      if (c >= 0x40 && c <= 0x7e) return j - i + 1
    }
    return -1
  }
  if (kind === ']' || kind === 'P' || kind === '_' || kind === '^') {
    // OSC / DCS / APC / PM: up to BEL or ST (ESC \)
    for (let j = i + 2; j < s.length; j++) {
      if (s[j] === '\x07') return j - i + 1
      if (s[j] === ESC) return j + 1 < s.length ? (s[j + 1] === '\\' ? j - i + 2 : j - i) : -1
    }
    return -1
  }
  if ('()*+'.includes(kind)) return i + 2 < s.length ? 3 : -1 // charset designation
  return 2
}

export class OutputHighlighter {
  /** Incomplete escape sequence carried over to the next chunk */
  private pending = ''
  /** The program set its own foreground color — don't paint over it */
  private appColored = false

  /** Tracks SGR (CSI … m) to know whether the program is coloring text itself. */
  private trackSgr(seq: string) {
    if (!seq.endsWith('m') || seq[1] !== '[') return
    const params = seq.slice(2, -1).split(/[;:]/).map(p => (p === '' ? 0 : Number(p)))
    for (let k = 0; k < params.length; k++) {
      const p = params[k]
      if (p === 0 || p === 39) this.appColored = false
      else if ((p >= 30 && p <= 37) || (p >= 90 && p <= 97)) this.appColored = true
      else if (p === 38) {
        this.appColored = true
        k += params[k + 1] === 5 ? 2 : 4 // skip 5;n or 2;r;g;b
      } else if (p === 48) {
        k += params[k + 1] === 5 ? 2 : 4
      }
    }
  }

  /**
   * Returns the chunk with highlighting applied. Always call it (also when
   * highlighting is off) so escape-sequence and color state stay in sync.
   */
  process(chunk: string, enabled: boolean): string {
    const s = this.pending + chunk
    this.pending = ''
    let out = ''
    let textStart = 0

    const flushText = (end: number) => {
      if (end <= textStart) return
      const text = s.slice(textStart, end)
      out += enabled && !this.appColored ? highlightText(text) : text
    }

    let i = s.indexOf(ESC)
    while (i !== -1) {
      const len = escapeLength(s, i)
      if (len === -1) {
        flushText(i)
        this.pending = s.slice(i)
        return out
      }
      flushText(i)
      const seq = s.slice(i, i + len)
      this.trackSgr(seq)
      out += seq
      textStart = i + len
      i = s.indexOf(ESC, textStart)
    }
    flushText(s.length)
    return out
  }
}
