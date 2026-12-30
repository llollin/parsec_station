import type { Tab } from '@/types'

export function bookmarkKey(tab: Tab) {
  return JSON.stringify([tab.type === 'ssh' ? 'sftp' : tab.type, tab.host, tab.port, tab.username ?? ''])
}

export function breadcrumbs(path: string) {
  const root = path.match(/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\?|\/)/)?.[0] ?? ''
  const parts = root ? [{ name: root, path: root }] : []
  const sep = root.includes('\\') ? '\\' : '/'
  let end = root.length
  for (const name of path.slice(end).split(sep)) {
    if (name) parts.push({ name, path: path.slice(0, end + name.length) })
    end += name.length + 1
  }
  return parts
}

export class FolderHistory {
  paths: string[] = []
  index = -1
  pending = -1

  visit(path: string) {
    if (this.paths[this.pending] === path) this.index = this.pending
    else if (this.paths[this.index] !== path) {
      this.paths.splice(this.index + 1, Infinity, path)
      if (this.paths.length > 100) this.paths.shift()
      this.index = this.paths.length - 1
    }
    this.pending = -1
  }

  move(delta: number) {
    const next = this.index + delta
    if (!this.paths[next]) return
    this.pending = next
    return this.paths[next]
  }
}
