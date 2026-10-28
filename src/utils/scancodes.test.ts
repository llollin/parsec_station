import { describe, it, expect } from 'vitest'
import { scancodeFor } from './scancodes'

describe('scancodeFor', () => {
  it('maps physical keys to set 1 scancodes', () => {
    expect(scancodeFor('KeyA')).toBe(0x1e)
    expect(scancodeFor('Enter')).toBe(0x1c)
    expect(scancodeFor('F12')).toBe(0x58)
  })

  it('marks extended keys with 0xE0', () => {
    expect(scancodeFor('ArrowUp')).toBe(0xe048)
    expect(scancodeFor('ControlRight')).toBe(0xe01d)
    expect(scancodeFor('NumpadEnter')).toBe(0xe01c)
  })

  it('knows nothing about unmapped keys', () => {
    expect(scancodeFor('Fn')).toBeUndefined()
  })
})
