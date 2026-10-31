import { describe, it, expect } from 'vitest'
import { permString, parseOctal, toOctal } from './perms'

describe('permissions', () => {
  it('formats like ls -l', () => {
    expect(permString(0o100755)).toBe('rwxr-xr-x')
    expect(permString(0o640)).toBe('rw-r-----')
  })

  it('parses and prints octal modes', () => {
    expect(parseOctal('644')).toBe(0o644)
    expect(parseOctal('2775')).toBe(0o2775)
    expect(parseOctal('968')).toBeNull()
    expect(parseOctal('7')).toBeNull()
    expect(toOctal(0o100644)).toBe('644')
    expect(toOctal(0o4755)).toBe('4755')
  })
})
