import { expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }))

it('requires a successful download and a clean editor before installing an update', async () => {
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
  vi.useFakeTimers()
  try {
    setActivePinia(createPinia())
    const { documentDirty, documentSaving } = await import('@/composables/remoteDocument')
    const { check } = await import('@tauri-apps/plugin-updater')
    const { relaunch } = await import('@tauri-apps/plugin-process')
    const install = vi.fn()
    const download = vi.fn().mockRejectedValueOnce('invalid signature').mockResolvedValue(undefined)
    vi.mocked(check).mockResolvedValue({ version: '0.3.0', download, install } as unknown as import('@tauri-apps/plugin-updater').Update)
    const updater = (await import('./updater')).useUpdaterStore()
    await updater.checkNow()
    expect(updater.version).toBe('0.3.0')
    await updater.download()
    expect(updater.status).toBe('available')
    await updater.install()
    expect(install).not.toHaveBeenCalled()
    await updater.download()
    expect(updater.status).toBe('ready')
    documentDirty.value = true
    await updater.install()
    documentDirty.value = false
    documentSaving.value = true
    await updater.install()
    expect(install).not.toHaveBeenCalled()
    documentSaving.value = false
    await updater.install()
    expect(install).toHaveBeenCalledOnce()
    expect(relaunch).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
