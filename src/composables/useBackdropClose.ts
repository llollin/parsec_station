/**
 * Listeners for a modal's backdrop (`v-on="backdrop"`): closes only on a click
 * that both started and ended on the backdrop itself.
 *
 * With plain `@click.self`, selecting text in a field and releasing the mouse
 * outside the dialog closes it — the browser fires that click on the backdrop,
 * the common ancestor of the press and the release.
 */
export function useBackdropClose(close: () => void) {
  let pressedOnBackdrop = false
  return {
    mousedown: (e: MouseEvent) => {
      pressedOnBackdrop = e.target === e.currentTarget
    },
    click: (e: MouseEvent) => {
      if (pressedOnBackdrop && e.target === e.currentTarget) close()
      pressedOnBackdrop = false
    },
  }
}
