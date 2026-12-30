import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { cancelJob, enqueue, hasJobs, toggleQueue } from './transfers'
import { remoteFs } from '@/utils/remoteFs'

beforeEach(() => setActivePinia(createPinia()))
const fs = remoteFs('sftp', 'a')
const step = (run: () => Promise<unknown>) => ({ name: 'file', size: 2, isDir: false, run })

it('serializes each connection, allowing parallel work on other connections', async () => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  const run = vi.fn(async () => {})
  enqueue(fs, 'upload', 'first', '/', async () => [step(() => wait)])
  enqueue(fs, 'upload', 'second', '/', async () => [step(run)])
  enqueue(remoteFs('ftp', 'b'), 'download', 'other', '/', async () => [step(run)])
  await vi.waitFor(() => expect(hasJobs('b')).toBe(false))
  expect(run).toHaveBeenCalledOnce()
  release()
  await vi.waitFor(() => expect(hasJobs('a')).toBe(false))
  expect(run).toHaveBeenCalledTimes(2)
})

it('removes waiting jobs and continues after errors', async () => {
  const run = vi.fn(async () => {})
  toggleQueue('a')
  const job = enqueue(fs, 'upload', 'first', '/', async () => [step(run)])
  enqueue(fs, 'upload', 'bad', '/', async () => { throw new Error('test') })
  enqueue(fs, 'upload', 'last', '/', async () => [step(run)])
  cancelJob(job)
  expect(run).not.toHaveBeenCalled()
  toggleQueue('a')
  await vi.waitFor(() => expect(hasJobs('a')).toBe(false))
  expect(run).toHaveBeenCalledOnce()
})
