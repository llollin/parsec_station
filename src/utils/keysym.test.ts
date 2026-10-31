import { describe, it, expect } from 'vitest'
import { keysymFor } from './keysym'

describe('keysymFor', () => {
  it('sends typed characters as they are', () => {
    expect(keysymFor({ key: 'a', code: 'KeyA' })).toBe(0x61)
    expect(keysymFor({ key: 'A', code: 'KeyA' })).toBe(0x41)
    expect(keysymFor({ key: 'ф', code: 'KeyA' })).toBe(0x01000444)
  })

  it('names the special keys', () => {
    expect(keysymFor({ key: 'Enter', code: 'Enter' })).toBe(0xff0d)
    expect(keysymFor({ key: 'F1', code: 'F1' })).toBe(0xffbe)
    expect(keysymFor({ key: 'F12', code: 'F12' })).toBe(0xffc9)
    expect(keysymFor({ key: 'Control', code: 'ControlRight' })).toBe(0xffe4)
  })

  it('ignores keys with no meaning', () => {
    expect(keysymFor({ key: 'Unidentified', code: '' })).toBeUndefined()
    expect(keysymFor({ key: 'Dead', code: 'Quote' })).toBeUndefined()
  })
})
