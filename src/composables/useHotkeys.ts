import { onMounted, onUnmounted } from 'vue'
import { useTabsStore } from '@/stores/tabs'
import { useUiStore } from '@/stores/ui'

/**
 * App-wide keyboard shortcuts.
 *
 * Ctrl+T / Ctrl+W / Ctrl+B are readline commands in a shell (transpose, delete
 * word, cursor back), so inside a terminal or a text field only the Ctrl+Shift
 * variants work — like in Windows Terminal. Elsewhere both forms do.
 */
export const HOTKEYS = [
  { keys: ['Ctrl', 'Shift', 'T'],   label: 'New session'        },
  { keys: ['Ctrl', 'Shift', 'W'],   label: 'Close active tab'   },
  { keys: ['Ctrl', 'Tab'],          label: 'Next tab'           },
  { keys: ['Ctrl', 'Shift', 'Tab'], label: 'Previous tab'       },
  { keys: ['Ctrl', 'Shift', 'F'],   label: 'Find in terminal'   },
  { keys: ['Ctrl', 'Shift', 'B'],   label: 'Toggle sidebar'     },
  { keys: ['F11'],                  label: 'Fullscreen'         },
  { keys: ['Ctrl', ','],            label: 'Settings'           },
]

const isTauri = '__TAURI_INTERNALS__' in window

async function toggleFullscreen() {
  if (isTauri) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window')
    const win = getCurrentWindow()
    await win.setFullscreen(!(await win.isFullscreen()))
  } else if (document.fullscreenElement) {
    await document.exitFullscreen()
  } else {
    await document.documentElement.requestFullscreen()
  }
}

/** Focus is somewhere keys mean text editing: the terminal or a form field. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.closest('.xterm, .rdp-screen')) return true
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function useHotkeys() {
  const tabs = useTabsStore()
  const ui   = useUiStore()

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'F11' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      toggleFullscreen().catch(console.warn)
      return
    }
    if (!e.ctrlKey || e.altKey || e.metaKey) return

    // Ctrl+Tab never means anything to a shell, so it works everywhere
    if (e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      tabs.activateRelative(e.shiftKey ? -1 : 1)
      return
    }

    // Ctrl+, isn't a shell key, so it works everywhere too
    if (e.code === 'Comma' && !e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      ui.showSettings = true
      return
    }

    if (!e.shiftKey && isTypingTarget(e.target)) return
    if (ui.showNewSession || ui.showSettings) return // a modal dialog owns the keyboard

    // e.code is the physical key: e.key would be 'и' for Ctrl+B in a Russian layout
    const action: Record<string, () => void> = {
      KeyT: () => ui.openNewSession(),
      KeyW: () => { if (tabs.activeTab) tabs.close(tabs.activeTab.id) },
      KeyB: () => ui.toggleSidebar(),
    }
    const run = action[e.code]
    if (!run) return
    e.preventDefault()
    e.stopPropagation()
    run()
  }

  // Capture phase: the terminal view stops keydown propagation
  onMounted(() => window.addEventListener('keydown', onKeyDown, true))
  onUnmounted(() => window.removeEventListener('keydown', onKeyDown, true))
}
