import { describe, it, expect, afterEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { BACKEND_PATTERNS, backendError } from './backendError'
import { setLocale } from '@/i18n'

const rustDir = join(__dirname, '../../src-tauri/src')
const rustSource = readdirSync(rustDir)
  .filter(f => f.endsWith('.rs'))
  .map(f => readFileSync(join(rustDir, f), 'utf8'))
  .join('\n')

describe('backendError', () => {
  afterEach(() => setLocale('en'))

  it('every pattern still matches a message in the Rust sources', () => {
    const missing = BACKEND_PATTERNS.filter(p => !rustSource.includes(`"${p.prefix}`))
    expect(missing.map(p => p.prefix)).toEqual([])
  })

  it('keeps English messages as they are', () => {
    expect(backendError('Failed to connect to 10.0.0.1:22: Connection refused'))
      .toBe('Failed to connect to 10.0.0.1:22: Connection refused')
    expect(backendError(new Error('Authentication failed'))).toBe('Authentication failed')
  })

  it('translates known messages and keeps the appended OS error', () => {
    setLocale('ru')
    expect(backendError('Failed to connect to 10.0.0.1:22: os error 10061'))
      .toBe('Не удалось подключиться к 10.0.0.1:22: os error 10061')
    expect(backendError('Session ended (exit code 130)')).toBe('Сессия завершена (код выхода 130)')
    expect(backendError("Passphrase for key 'id_ed25519':")).toBe('Пароль ключа «id_ed25519»:')
    expect(backendError('Password for root@10.0.0.1:')).toBe('Пароль для root@10.0.0.1:')
    expect(backendError('[jump host bastion] Wrong password. Password for me@bastion:'))
      .toBe('[jump host bastion] Неверный пароль. Пароль для me@bastion:')
  })

  it('passes unknown messages through', () => {
    setLocale('ru')
    expect(backendError('something odd')).toBe('something odd')
    expect(backendError(null)).toBe('')
  })
})
