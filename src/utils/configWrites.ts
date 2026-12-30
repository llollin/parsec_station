import { invoke } from '@tauri-apps/api/core'

// Drain earlier debounced writes before replacing either configuration file.
let pending = Promise.resolve()
export let restoring = false

export function persist(command: string, args: Record<string, unknown>) {
  if (restoring) return
  pending = pending.then(() => invoke<void>(command, args)).catch(console.warn)
}

export async function exclusiveRestore(action: () => Promise<void>) {
  if (restoring) throw new Error('Already restoring')
  restoring = true
  try {
    await pending
    await action()
    // Keep writes paused until the WebView reloads.
  } catch (error) {
    restoring = false
    throw error
  }
}
