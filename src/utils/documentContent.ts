import type { EditorState, Text } from '@codemirror/state'

export const MAX_PREVIEW = 12 * 1024 * 1024
export const MAX_TEXT = 2 * 1024 * 1024

/** Use the bytes rather than the extension. Never load remote markup as HTML. */
export function imageType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((n, i) => bytes[i] === n)
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'image/png'
  if (starts(255, 216, 255)) return 'image/jpeg'
  if (starts(71, 73, 70, 56)) return 'image/gif'
  if (starts(66, 77) && bytes.length >= 26 && bytes[5] === 0) return 'image/bmp'
  if (starts(82, 73, 70, 70) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp'
  return null
}

export function decodeText(bytes: Uint8Array) {
  if (bytes.length > MAX_TEXT) throw new Error('DOCUMENT_TEXT_LIMIT')
  try {
    // Keep the BOM for the byte-for-byte comparison on save.
    const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    if (/[\x00-\x08\x0e-\x1f]/.test(raw)) throw new Error()
    return raw
  } catch {
    throw new Error('DOCUMENT_BINARY')
  }
}

export function textFormat(raw: string) {
  const bom = raw.startsWith('\ufeff') ? '\ufeff' : ''
  // With an explicit separator CodeMirror preserves other line endings verbatim.
  const eol = raw.includes('\r\n') && !/(^|[^\r])\n/.test(raw) ? '\r\n'
    : raw.includes('\r') && !raw.includes('\n') ? '\r' : '\n'
  return { bom, eol, text: raw.slice(bom.length) }
}

/** Snapshot the immutable CodeMirror document, not a mutable live editor.
 * A save acknowledgement covers only the text actually sent. */
export class DocumentRevision {
  private confirmed: Text

  constructor(private original: string, private bom: string, state: EditorState) {
    this.confirmed = state.doc
  }

  isDirty(state: EditorState) {
    return !this.confirmed.eq(state.doc)
  }

  async save(state: EditorState, conflict: string | null,
    write: (edit: { expected: string; content: string }) => Promise<string | null>) {
    const content = this.bom + state.sliceDoc()
    const length = new TextEncoder().encode(content).length
    if (length > MAX_TEXT) throw new Error('DOCUMENT_TEXT_LIMIT')
    const changed = await write({ expected: conflict ?? this.original, content })
    // A previous upload may have succeeded but lost the acknowledgement.
    if (changed !== null && changed !== content) return { conflict: changed, length }
    this.original = content
    this.confirmed = state.doc
    return { conflict: null, length }
  }
}
