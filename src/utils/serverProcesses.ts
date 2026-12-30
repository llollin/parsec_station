import { shellQuote } from './path'

// Use comm instead of args: command lines can contain passwords and tokens.
// Field 22 of /proc/PID/stat is the start time in ticks. The name in
// parentheses may itself contain spaces or parentheses.
const rows = `
$1 ~ /^[0-9]+$/ {
  file = "/proc/" $1 "/stat"
  start = "-"
  if ((getline line < file) > 0) {
    sub(/^.*[)] /, "", line)
    if (split(line, fields, " ") >= 20) start = fields[20]
  }
  close(file)
  bytes += length($0) + length(start) + 2
  if (bytes > 240000) {print "TRUNCATED"; exit}
  print start, $0
}`
export const PROCESS_COMMAND = `export LC_ALL=C; ps -eww -o pid=,user:24=,pcpu=,rss=,stat=,comm= | awk ${shellQuote(rows)}`

export interface ServerProcess {
  pid: number
  user: string
  cpu: number
  rss: number
  state: string
  name: string
  start: string
}

export function parseProcesses(out: string) {
  const processes: ServerProcess[] = []
  for (const line of out.split('\n')) {
    const m = line.match(/^(\d+|-)\s+(\d+)\s+(\S+)\s+(\d+(?:\.\d+)?)\s+(\d+)\s+(\S+)\s+(.+)$/)
    if (!m) continue
    processes.push({ start: m[1], pid: +m[2], user: m[3], cpu: +m[4], rss: +m[5], state: m[6], name: m[7] })
  }
  return { processes, truncated: out.includes('\nTRUNCATED') }
}

export type SortField = Exclude<keyof ServerProcess, 'start'>

export function filterProcesses(list: ServerProcess[], query: string, field: SortField, descending: boolean) {
  const q = query.trim().toLowerCase()
  return list.filter(p => !q || `${p.pid} ${p.user} ${p.name}`.toLowerCase().includes(q))
    .sort((a, b) => {
      const x = a[field], y = b[field]
      const diff = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
      return (descending ? -diff : diff) || a.pid - b.pid
    })
}

export function canTerminate({ pid, start }: ServerProcess) {
  return Number.isSafeInteger(pid) && pid > 1 && pid <= 4194304 && /^\d{1,20}$/.test(start)
}

/** Recheck start ticks just before signaling. Only decimal fields reach the shell. */
export function terminateCommand(process: ServerProcess): string | null {
  if (!canTerminate(process)) return null
  const { pid, start } = process
  const script = `actual=$(awk '{sub(/^.*[)] /,""); print $20}' /proc/${pid}/stat 2>/dev/null)
if [ "$actual" != "${start}" ]; then echo stale
elif kill -TERM ${pid} 2>/dev/null; then echo sent
else echo denied; fi`
  return 'sh -c ' + shellQuote(script)
}
