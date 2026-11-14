/**
 * Joins a directory and a file name with the directory's own separator —
 * `\` for Windows local paths, `/` for everything else.
 */
export function joinPath(base: string, name: string): string {
  const sep = base.includes('\\') ? '\\' : '/'
  let end = base.length
  while (end > 0 && base[end - 1] === sep) end--
  return base.slice(0, end) + sep + name
}

/**
 * A path wrapped in single quotes for a POSIX shell, so `cd` gets it as one
 * word: `it's` → `'it'\''s'`.
 */
export function shellQuote(path: string): string {
  return `'${path.replace(/'/g, `'\\''`)}'`
}

/**
 * Parent folder, or null at a root. Remote `/root` → `/`, Windows `C:\Users`
 * → `C:\` (not `C:`, which means "the current folder on drive C").
 */
export function parentOf(path: string): string | null {
  const sep = path.includes('\\') || /^[a-z]:$/i.test(path) ? '\\' : '/'
  const trimmed = path.replace(/[\\/]+$/, '')
  if (/^[a-z]:$/i.test(trimmed) || trimmed === '') return null
  const i = trimmed.lastIndexOf(sep)
  if (i === -1) return null
  const parent = trimmed.slice(0, i)
  if (sep === '/') return parent || '/'
  return /^[a-z]:$/i.test(parent) ? parent + '\\' : parent
}
