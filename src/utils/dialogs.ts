import { t } from '@/i18n'

const isTauri = '__TAURI_INTERNALS__' in window

/**
 * Asks the user to confirm. Use this instead of window.confirm(): under Tauri 2
 * that one returns a Promise, which is truthy — `if (!confirm(...)) return`
 * would never stop anything.
 */
export async function confirmDialog(
  message: string,
  opts: { title?: string; okLabel?: string } = {},
): Promise<boolean> {
  if (!isTauri) return window.confirm(message)
  const { ask } = await import('@tauri-apps/plugin-dialog')
  return ask(message, {
    title: opts.title ?? 'Parsec',
    kind: 'warning',
    okLabel: opts.okLabel ?? t('common.ok'),
    cancelLabel: t('common.cancel'),
  })
}

/** Shows a message box (errors by default). */
export async function notify(text: string, kind: 'error' | 'info' | 'warning' = 'error'): Promise<void> {
  if (!isTauri) {
    window.alert(text)
    return
  }
  const { message } = await import('@tauri-apps/plugin-dialog')
  await message(text, { title: 'Parsec', kind })
}
