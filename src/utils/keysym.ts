/**
 * X11 keysyms for VNC key events. VNC sends the meaning of a key, not its
 * position: letters and symbols as typed (layout and Shift already applied),
 * everything else by name.
 */
const NAMED: Record<string, number> = {
  Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Escape: 0xff1b, Delete: 0xffff,
  Home: 0xff50, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54,
  PageUp: 0xff55, PageDown: 0xff56, End: 0xff57, Insert: 0xff63,
  Pause: 0xff13, ScrollLock: 0xff14, PrintScreen: 0xff61, ContextMenu: 0xff67, NumLock: 0xff7f, CapsLock: 0xffe5,
}

/** Modifiers and keypad keys depend on the side / position, so they go by `code` */
const BY_CODE: Record<string, number> = {
  ShiftLeft: 0xffe1, ShiftRight: 0xffe2, ControlLeft: 0xffe3, ControlRight: 0xffe4,
  AltLeft: 0xffe9, AltRight: 0xffea, MetaLeft: 0xffeb, MetaRight: 0xffec,
  NumpadEnter: 0xff8d,
}

export function keysymFor(e: Pick<KeyboardEvent, 'key' | 'code'>): number | undefined {
  const byCode = BY_CODE[e.code]
  if (byCode !== undefined) return byCode
  const named = NAMED[e.key]
  if (named !== undefined) return named
  const f = /^F([1-9]|1[0-9]|2[0-4])$/.exec(e.key)
  if (f) return 0xffbe + Number(f[1]) - 1
  const chars = [...e.key]
  if (chars.length !== 1) return undefined
  const cp = chars[0].codePointAt(0)!
  // Latin-1 keysyms equal the code point; the rest of Unicode is 0x01000000 + code point
  return cp < 0x100 ? cp : 0x01000000 + cp
}
