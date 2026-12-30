import { reactive, shallowReactive, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { useUiStore } from '@/stores/ui'
import { t } from '@/i18n'
import { backendError } from '@/utils/backendError'
import type { RemoteFs, TransferStep } from '@/utils/remoteFs'

export type Direction = 'upload' | 'download'
type Plan = (cancelled: () => boolean) => Promise<TransferStep[]>
interface Job {
  id: number
  fs: RemoteFs
  direction: Direction
  destination: string
  plan: Plan
  name: string
  running: boolean
  cancelled: boolean
  index: number
  count: number
  percent: number
}

let serial = 0
export const jobs = shallowReactive<Job[]>([])
export const paused = reactive(new Set<string>())
export const hasJobs = (id: string) => jobs.some(j => j.fs.tabId === id)

export function enqueue(fs: RemoteFs, direction: Direction, name: string, destination: string, plan: Plan) {
  const job = reactive<Job>({ id: ++serial, fs, direction, name, destination, plan,
    running: false, cancelled: false, index: 0, count: 0, percent: 0 })
  jobs.push(job)
  void pump(fs.tabId)
  return job
}

export function toggleQueue(id: string) {
  if (!paused.delete(id)) paused.add(id)
  else void pump(id)
}

export function cancelJob(job: Job) {
  if (job.cancelled || !jobs.includes(job)) return
  job.cancelled = true
  if (job.running) {
    if (job.index && '__TAURI_INTERNALS__' in globalThis) {
      void invoke('transfer_cancel', { tabId: job.fs.tabId }).catch(console.warn)
    }
  } else remove(job)
}

export function cancelQueue(id: string) {
  jobs.filter(job => job.fs.tabId === id).forEach(cancelJob)
}

export async function stopTransfers(id: string) {
  cancelQueue(id)
  if (!hasJobs(id)) return
  await new Promise<void>(resolve => {
    const stop = watch(() => hasJobs(id), active => {
      if (!active) { stop(); resolve() }
    })
  })
}

function remove(job: Job) {
  const index = jobs.indexOf(job)
  if (index >= 0) jobs.splice(index, 1)
  if (!hasJobs(job.fs.tabId)) paused.delete(job.fs.tabId)
}

// One worker per backend connection. Its progress and cancellation use the same id.
async function pump(id: string) {
  const job = jobs.find(j => j.fs.tabId === id)
  if (!job || job.running || paused.has(id)) return
  job.running = true
  let unlisten: UnlistenFn | undefined
  try {
    const steps = await job.plan(() => job.cancelled)
    if (job.cancelled) return
    if ('__TAURI_INTERNALS__' in globalThis) {
      unlisten = await listen<{ transferred: number; total: number }>(job.fs.proto + '_progress_' + id, ({ payload }) => {
        if (payload.total) job.percent = Math.min(100, Math.round(payload.transferred * 100 / payload.total))
      })
    }
    job.count = steps.filter(s => !s.isDir).length
    for (const step of steps) {
      if (job.cancelled) return
      job.name = step.name
      job.percent = 0
      if (!step.isDir) job.index++
      await step.run()
    }
    if (!job.cancelled) useUiStore().toast(t('manager.done') + ' · ' + job.destination, 'success')
  } catch (e) {
    if (String(e) !== 'Cancelled' && !(e instanceof Error && e.message === 'Cancelled')) {
      const key = job.direction === 'upload' ? 'transfer.uploadFailed' : 'transfer.downloadFailed'
      useUiStore().toast(job.name + ' · ' + t(key, { error: backendError(e) }), 'error')
    }
  } finally {
    unlisten?.()
    remove(job)
    void pump(id)
  }
}
