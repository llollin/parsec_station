import { expect, it, vi } from 'vitest'
import type { FileEntry } from '@/components/sftp/FilePanel.vue'
import { compareFolders, syncSteps } from './folderSync'
import { remoteFs } from './remoteFs'

const file = (name: string, attrs: Partial<FileEntry> = {}): FileEntry => ({
  name, path: name, size: 12, isDir: false, isSymlink: false, modified: 90, permissions: null, ...attrs,
})

it('plans selected nested files once and ignores destination-only files', async () => {
  const fs = { ...remoteFs('sftp', 'a'), list: async () => [file('unrelated')], mkdir: vi.fn(), upload: vi.fn() }
  const local = async (path: string) => path === '/src' ? [file('sub', { isDir: true })] : [file('a'), file('b')]
  const rows = await compareFolders(fs, '/src', '/dest', 'upload', undefined, local)
  expect(rows.map(r => r.relative)).toEqual(['sub/a', 'sub/b'])
  const steps = syncSteps(fs, 'upload', rows, rows)
  expect(steps).toHaveLength(3)
  for (const step of steps) await step.run()
  expect(fs.mkdir).toHaveBeenCalledWith('/dest/sub')
  expect(fs.upload).toHaveBeenCalledWith('/src/sub/b', '/dest/sub/b')
})

it('distinguishes known, unknown and conflicting metadata and blocks path escapes', async () => {
  const fs = { ...remoteFs('ftp', 'a'), list: async () => [
    file('..'), file('same'), file('other', { modified: null }), file('changed', { size: 20 }),
    file('../escape'), file('link', { isSymlink: true }), file('a'), file('A'), file('conflict'),
  ] }
  const local = async () => [file('same'), file('other'), file('changed'), file('conflict', { isDir: true })]
  const rows = await compareFolders(fs, '/src', '/', 'download', undefined, local)
  expect(rows.map(r => r.action)).toEqual(['unknown', 'replace', 'skip', 'skip', 'skip', 'skip', 'skip'])
  expect(() => syncSteps(fs, 'download', rows, rows)).toThrow()
})

it('rejects a stale preview before writing any file', async () => {
  const fs = { ...remoteFs('sftp', 'a'), list: async () => [file('new')] }
  const rows = await compareFolders(fs, '/src', '/', 'download', undefined, async () => [])
  const fresh = await compareFolders(fs, '/src', '/', 'download', undefined, async () => [file('new', { size: 2 })])
  expect(() => syncSteps(fs, 'download', rows, fresh)).toThrow()
})

it('keeps the existing destination untouched when a replacement is cancelled', async () => {
  const fs = { ...remoteFs('sftp', 'a'), list: async () => [file('demo')],
    upload: vi.fn(async () => {}), rename: vi.fn(), remove: vi.fn(async () => {}) }
  const rows = await compareFolders(fs, '/src', '/dest', 'upload', undefined, async () => [file('demo', { size: 20 })])
  const [step] = syncSteps(fs, 'upload', rows, rows, () => true)
  await expect(step.run()).rejects.toThrow('Cancelled')
  expect(fs.rename).not.toHaveBeenCalled()
  expect(fs.upload).toHaveBeenCalledWith('/src/demo', expect.stringMatching(/^\/dest\/\.parsec-/))
  expect(fs.remove).not.toHaveBeenCalledWith('/dest/demo', false)
})

it('restores the original after a failed remote swap', async () => {
  const fs = { ...remoteFs('ftp', 'a'), list: async () => [file('original')],
    upload: vi.fn(async () => {}), remove: vi.fn(async () => {}),
    rename: vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('rename failed')).mockResolvedValueOnce(null) }
  const rows = await compareFolders(fs, '/src', '/dest', 'upload', undefined, async () => [file('original', { size: 32 })])
  const [step] = syncSteps(fs, 'upload', rows, rows)
  await expect(step.run()).rejects.toThrow('rename failed')
  const backup = fs.rename.mock.calls[0][1]
  expect(fs.rename).toHaveBeenLastCalledWith(backup, '/dest/original')
  expect(fs.remove).not.toHaveBeenCalledWith(backup, false)
})
