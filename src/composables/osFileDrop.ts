import { ref } from 'vue'

/**
 * Files dragged in from the OS (Explorer, Finder). Tauri's native drag & drop
 * delivers real paths — folders included — with the pointer position; the
 * element under the pointer marked with `data-os-drop="<id>"` gets them.
 * (Drags inside the window don't use HTML5 drag & drop: with native drops on,
 * WebView2 doesn't deliver those.)
 */
type DropHandler = (paths: string[], target: Element) => void

const handlers = new Map<string, DropHandler>()

/** Drop target under the pointer during a drag from the OS, and the element hit */
export const osDropHover = ref<{ id: string; el: Element } | null>(null)

let started = false

function targetAt(x: number, y: number) {
  const el = document.elementFromPoint(x / devicePixelRatio, y / devicePixelRatio)
  const zone = el?.closest<HTMLElement>('[data-os-drop]')
  const id = zone?.dataset.osDrop
  return el && id && handlers.has(id) ? { id, el } : null
}

async function start() {
  if (started || !('__TAURI_INTERNALS__' in window)) return
  started = true
  const { getCurrentWebview } = await import('@tauri-apps/api/webview')
  await getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === 'enter' || payload.type === 'over') {
      osDropHover.value = targetAt(payload.position.x, payload.position.y)
    } else if (payload.type === 'drop') {
      const target = targetAt(payload.position.x, payload.position.y)
      osDropHover.value = null
      if (target && payload.paths.length) handlers.get(target.id)?.(payload.paths, target.el)
    } else {
      osDropHover.value = null
    }
  })
}

/** Makes elements with `data-os-drop="<id>"` accept files from the OS. Returns the unregister function. */
export function registerOsDrop(id: string, handler: DropHandler): () => void {
  void start()
  handlers.set(id, handler)
  return () => { if (handlers.get(id) === handler) handlers.delete(id) }
}
