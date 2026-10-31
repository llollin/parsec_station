import { invoke } from '@tauri-apps/api/core'
import { useTabsStore } from '@/stores/tabs'
import { notify } from '@/utils/dialogs'
import { backendError } from '@/utils/backendError'

export interface LocalShell { label: string; command: string }

let cached: Promise<LocalShell[]> | null = null

/** Shells installed on this machine, the preferred one first (looked up once). */
export function localShells(): Promise<LocalShell[]> {
  if (!('__TAURI_INTERNALS__' in window)) return Promise.resolve([])
  cached ??= invoke<LocalShell[]>('local_shells').catch((e) => {
    cached = null
    throw e
  })
  return cached
}

/** MobaXterm's "Start local terminal": a tab with the preferred shell, nothing saved. */
export async function openLocalTerminal() {
  try {
    const [shell] = await localShells()
    if (!shell) return
    useTabsStore().openQuick({ name: shell.label, type: 'local', host: shell.command, port: 0 })
  } catch (e) {
    notify(backendError(e))
  }
}
