import { describe, it, expect, vi, beforeEach } from 'vitest'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }))

import { remoteFs, planUpload, planDownload, joinRemote, remoteParent } from './remoteFs'

const entry = (path: string, isDir: boolean, size = 0) => ({
  name: path.split('/').pop()!, path, isDir, isSymlink: false, size, modified: null, permissions: null,
})

beforeEach(() => invoke.mockReset())

describe('remote paths', () => {
  it('joins and splits with /', () => {
    expect(joinRemote('/root/', 'a/b.txt')).toBe('/root/a/b.txt')
    expect(remoteParent('/root/a')).toBe('/root')
    expect(remoteParent('/a')).toBe('/')
  })
})

describe('planUpload', () => {
  it('creates folders before their files', async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'local_walk') return [
        { path: 'C:\\x\\site', rel: 'site', isDir: true, size: 0 },
        { path: 'C:\\x\\site\\index.html', rel: 'site/index.html', isDir: false, size: 10 },
      ]
    })
    const steps = await planUpload(remoteFs('sftp', 't1'), ['C:\\x\\site'], '/var/www')
    expect(steps.map(s => [s.name, s.isDir])).toEqual([['site', true], ['index.html', false]])

    invoke.mockClear()
    invoke.mockResolvedValue(undefined)
    for (const s of steps) await s.run()
    expect(invoke.mock.calls).toEqual([
      ['sftp_mkdir', { tabId: 't1', path: '/var/www/site' }],
      ['sftp_upload', { tabId: 't1', localPath: 'C:\\x\\site\\index.html', remotePath: '/var/www/site/index.html' }],
    ])
  })
})

describe('planDownload', () => {
  it('walks remote folders and skips ..', async () => {
    invoke.mockImplementation(async (cmd: string, args: { path: string }) => {
      if (cmd === 'ftp_list_dir' && args.path === '/pub') {
        return [{ ...entry('/', true), name: '..' }, entry('/pub/a.txt', false, 5)]
      }
      return undefined
    })
    const steps = await planDownload(remoteFs('ftp', 't2'), [entry('/pub', true), entry('/b.bin', false, 7)], 'D:\\dl')
    expect(steps.map(s => [s.name, s.isDir])).toEqual([['pub', true], ['a.txt', false], ['b.bin', false]])

    invoke.mockClear()
    for (const s of steps) await s.run()
    expect(invoke.mock.calls).toEqual([
      ['local_mkdir', { path: 'D:\\dl\\pub' }],
      ['ftp_download', { tabId: 't2', remotePath: '/pub/a.txt', localPath: 'D:\\dl\\pub\\a.txt' }],
      ['ftp_download', { tabId: 't2', remotePath: '/b.bin', localPath: 'D:\\dl\\b.bin' }],
    ])
  })
})
