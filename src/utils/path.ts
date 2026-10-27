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
