import { describe, it, expect, beforeEach } from 'vitest'
import { loadSessionFolders, rememberSessionFolder, forgetSessionFolders } from './sessionFolders'

describe('session folder memory', () => {
  beforeEach(() => localStorage.clear())

  it('returns nothing for an unknown tab', () => {
    expect(loadSessionFolders('t1')).toEqual({})
  })

  it('remembers folders per key and keeps the others', () => {
    rememberSessionFolder('t1', 'remote', '/var/log')
    rememberSessionFolder('t1', 'local', '/home/me')
    expect(loadSessionFolders('t1')).toEqual({ remote: '/var/log', local: '/home/me' })
    expect(loadSessionFolders('t2')).toEqual({})
  })

  it('overwrites a folder of the same key', () => {
    rememberSessionFolder('t1', 'shell', '/root')
    rememberSessionFolder('t1', 'shell', '/srv')
    expect(loadSessionFolders('t1').shell).toBe('/srv')
  })

  it('ignores an empty path', () => {
    rememberSessionFolder('t1', 'remote', '')
    expect(loadSessionFolders('t1')).toEqual({})
  })

  it('forgets a tab', () => {
    rememberSessionFolder('t1', 'remote', '/srv')
    forgetSessionFolders('t1')
    expect(loadSessionFolders('t1')).toEqual({})
  })

  it('survives broken storage', () => {
    localStorage.setItem('parsec.sessionFolders', 'not json')
    expect(loadSessionFolders('t1')).toEqual({})
  })
})
