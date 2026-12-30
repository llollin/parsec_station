export type Axis = 'x' | 'y'
export type Pane = string | Split
export interface Split { axis: Axis; ratio: number; first: Pane; second: Pane }
export interface Group { root: Pane; focus: string }

export function leaves(node: Pane): string[] {
  return typeof node === 'string' ? [node] : [...leaves(node.first), ...leaves(node.second)]
}

export function replacePane(node: Pane, id: string, replacement: Pane | null): Pane | null {
  if (typeof node === 'string') return node === id ? replacement : node
  const first = replacePane(node.first, id, replacement)
  const second = replacePane(node.second, id, replacement)
  if (!first || !second) return first ?? second
  return { ...node, first, second }
}

export function clampRatio(value: number) {
  return Number.isFinite(value) ? Math.min(.9, Math.max(.1, value)) : .5
}

/** Ignore duplicate references and collapse branches whose sessions disappeared. */
export function restoreGroups(saved: unknown, available: Set<string>): Group[] {
  function read(value: unknown, depth = 0): Pane | null {
    if (typeof value === 'string') return available.delete(value) ? value : null
    if (!value || typeof value !== 'object' || depth > 64) return null
    const { axis, ratio, first, second } = value as Split
    if (axis !== 'x' && axis !== 'y') return null
    const a = read(first, depth + 1)
    const b = read(second, depth + 1)
    return a && b ? { axis, ratio: clampRatio(ratio), first: a, second: b } : a ?? b
  }
  const groups: Group[] = []
  if (Array.isArray(saved)) for (const item of saved) {
    const root = read(item?.root)
    if (!root || typeof root === 'string') continue
    const ids = leaves(root)
    groups.push({ root, focus: ids.includes(item.focus) ? item.focus : ids[0] })
  }
  return groups
}

export interface Rect { left: number; top: number; width: number; height: number }
export interface Divider { node: Split; bounds: Rect; key: string }

/** Keep all views in a flat keyed list. Moving a divider must never remount a connection. */
export function layout(groups: Group[], tiled: boolean) {
  const panes = new Map<string, Rect>()
  const dividers: Divider[] = []
  function place(node: Pane, bounds: Rect, key: string) {
    if (typeof node === 'string') {
      panes.set(node, bounds)
      return
    }
    const size = node.axis === 'x' ? 'width' : 'height'
    const start = node.axis === 'x' ? 'left' : 'top'
    const length = bounds[size] * node.ratio
    dividers.push({ node, bounds, key })
    place(node.first, { ...bounds, [size]: length }, key + 'a')
    place(node.second, { ...bounds, [start]: bounds[start] + length, [size]: bounds[size] - length }, key + 'b')
  }
  const cols = tiled ? Math.ceil(Math.sqrt(groups.length)) : 1
  const rows = tiled ? Math.ceil(groups.length / cols) : 1
  groups.forEach(({ root }, i) => place(root, {
    left: tiled ? (i % cols) / cols : 0, top: tiled ? Math.floor(i / cols) / rows : 0,
    width: 1 / cols, height: 1 / rows,
  }, String(i)))
  return { panes, dividers }
}
