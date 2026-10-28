/**
 * The event comes from a place where keys edit text — an input, textarea,
 * select or contenteditable element. Keyboard shortcuts of a surrounding
 * component (Delete = delete files, Ctrl+A = select all files, Backspace = go
 * up a folder…) must not fire there.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}
