import { describe, it, expect } from 'vitest'
import { localEchoFor } from './localEcho'

describe('localEchoFor', () => {
  it('echoes typed text and turns Enter into a new line', () => {
    expect(localEchoFor('admin')).toBe('admin')
    expect(localEchoFor('\r')).toBe('\r\n')
    expect(localEchoFor('привет')).toBe('привет')
  })

  it('erases a cell on Backspace', () => {
    expect(localEchoFor('\x7f')).toBe('\b \b')
  })

  it('prints nothing for arrows, F-keys and control keys', () => {
    expect(localEchoFor('\x1b[A')).toBe('') // Up
    expect(localEchoFor('\x1bOP')).toBe('') // F1
    expect(localEchoFor('\x1b[1;5C')).toBe('') // Ctrl+Right
    expect(localEchoFor('\x03')).toBe('') // Ctrl+C
  })

  it('handles a pasted multi-line block once', () => {
    expect(localEchoFor('show run\r\nexit\r\n')).toBe('show run\r\nexit\r\n')
  })
})
