import { describe, it, expect } from 'vitest'
import { joinPath, parentOf } from './path'

describe('joinPath', () => {
  it('uses the separator of the base path', () => {
    expect(joinPath('C:\\Users\\me', 'a.txt')).toBe('C:\\Users\\me\\a.txt')
    expect(joinPath('/home/user', 'a.txt')).toBe('/home/user/a.txt')
  })

  it('does not double trailing separators', () => {
    expect(joinPath('C:\\', 'a.txt')).toBe('C:\\a.txt')
    expect(joinPath('/home/user/', 'a')).toBe('/home/user/a')
    expect(joinPath('/', 'a')).toBe('/a')
  })

  it('keeps unusual remote folder names', () => {
    expect(joinPath('/install:', 'game.nsz')).toBe('/install:/game.nsz')
  })
})

describe('parentOf', () => {
  it('goes up to the remote root', () => {
    expect(parentOf('/root')).toBe('/')
    expect(parentOf('/var/log/')).toBe('/var')
    expect(parentOf('/')).toBeNull()
  })

  it('stops at a Windows drive root', () => {
    expect(parentOf('C:\\Users\\me')).toBe('C:\\Users')
    expect(parentOf('C:\\Users')).toBe('C:\\')
    expect(parentOf('C:\\')).toBeNull()
  })
})
