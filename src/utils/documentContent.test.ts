import { expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { decodeText, DocumentRevision, imageType, MAX_TEXT, textFormat } from './documentContent'
import { editorLanguage } from './editorLanguage'
import { syntaxTree } from '@codemirror/language'

function open(raw: string) {
  const { text, eol, bom } = textFormat(decodeText(new TextEncoder().encode(raw)))
  const state = EditorState.create({ doc: text, extensions: EditorState.lineSeparator.of(eol) })
  return { state, revision: new DocumentRevision(raw, bom, state) }
}

function append(state: EditorState, insert: string) {
  return state.update({ changes: { from: state.doc.length, insert } }).state
}

it.each(['\ufeffпривет\r\n', 'one\ntwo\n', 'a\r\nb\nc', 'a\rb', ''])('round-trips UTF-8 and line separators in %j', async raw => {
  const { state, revision } = open(raw)
  const edited = append(state, '!')
  const write = vi.fn(async () => null)
  await revision.save(edited, null, write)
  expect(write).toHaveBeenCalledWith({ expected: raw, content: raw + '!' })
  expect(revision.isDirty(edited)).toBe(false)
})

it('compares again on overwrite, even when the conflicting file was emptied', async () => {
  const { state, revision } = open('one')
  const mine = append(state, '!')
  const first = await revision.save(mine, null, async () => '')
  expect(first.conflict).toBe('')
  const again = await revision.save(mine, first.conflict, async edit => {
    expect(edit.expected).toBe('')
    return 'two'
  })
  expect(again.conflict).toBe('two')
  expect(revision.isDirty(mine)).toBe(true)
  await revision.save(mine, again.conflict, async edit => {
    expect(edit.expected).toBe('two')
    return null
  })
  expect(revision.isDirty(mine)).toBe(false)
})

it('preserves unsent edits across failed and overlapping saves', async () => {
  const { state, revision } = open('abc')
  const mine = append(state, '1')
  await expect(revision.save(mine, null, async () => { throw Error('offline') })).rejects.toThrow('offline')
  expect(revision.isDirty(mine)).toBe(true)
  const pending = revision.save(mine, null, async edit => {
    expect(edit.expected).toBe('abc')
    return edit.content
  })
  const newer = append(mine, '2')
  await pending
  expect(revision.isDirty(newer)).toBe(true)
  await revision.save(newer, null, async edit => {
    expect(edit.expected).toBe('abc1')
    return null
  })
  expect(revision.isDirty(newer)).toBe(false)
})

it('detects raster signatures and rejects binary or oversized text', () => {
  expect(imageType(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10))).toBe('image/png')
  expect(imageType(Uint8Array.of(255, 216, 255))).toBe('image/jpeg')
  expect(imageType(new TextEncoder().encode('<svg>'))).toBeNull()
  expect(() => decodeText(Uint8Array.of(255))).toThrow('DOCUMENT_BINARY')
  expect(() => decodeText(Uint8Array.of(0))).toThrow('DOCUMENT_BINARY')
  expect(() => decodeText(new Uint8Array(MAX_TEXT + 1))).toThrow('DOCUMENT_TEXT_LIMIT')
})

it('loads a syntax parser for scripts and configuration files', () => {
  for (const name of ['config.json', 'server.ts', '.bashrc', 'app.yaml', 'nginx.conf', 'Dockerfile', 'main.py']) {
    const state = EditorState.create({ doc: 'test', extensions: editorLanguage(name, 'test') })
    expect(syntaxTree(state).length).toBe(4)
  }
})
