import { describe, it, expect } from 'vitest'
import { isDeadSession } from './deadSession'

describe('isDeadSession', () => {
  it('recognises a session that is gone', () => {
    expect(isDeadSession('SFTP session not found')).toBe(true)
    expect(isDeadSession('Connection not found')).toBe(true)
    expect(isDeadSession('Connection lost')).toBe(true)
    expect(isDeadSession('Timeout')).toBe(true)
    expect(isDeadSession('Connection reset by peer')).toBe(true)
    expect(isDeadSession('421 Service not available, closing control connection')).toBe(true)
    expect(isDeadSession(new Error('broken pipe'))).toBe(true)
  })

  it('leaves folder problems alone', () => {
    expect(isDeadSession("Can't open folder /root: permission denied")).toBe(false)
    expect(isDeadSession('No such file')).toBe(false)
    expect(isDeadSession(null)).toBe(false)
  })
})
