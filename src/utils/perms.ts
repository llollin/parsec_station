/** `rwxr-xr-x` for the permission bits of a Unix mode (type bits ignored). */
export function permString(mode: number): string {
  const bits = 'rwxrwxrwx'
  let out = ''
  for (let i = 0; i < 9; i++) out += mode & (0o400 >> i) ? bits[i] : '-'
  return out
}

/** "755" → 0o755; null for anything that isn't 3–4 octal digits */
export function parseOctal(text: string): number | null {
  return /^[0-7]{3,4}$/.test(text.trim()) ? parseInt(text.trim(), 8) : null
}

export function toOctal(mode: number): string {
  return (mode & 0o7777).toString(8).padStart(3, '0')
}
