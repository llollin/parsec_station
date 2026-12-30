/**
 * Server load for the status bar, read from Linux /proc over the tab's SSH
 * connection. Parsing is kept pure so it can be tested without a server.
 */

import { t } from '@/i18n'

const SEP = '@@'

// Count whole devices, not their partitions or stacked device-mapper layers.
const ioCommand = `awk '$3 ~ /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+|dasd[a-z]+|pmem[0-9]+)$/ {r+=$6; w+=$10; n++} END {if(n) printf "%.0f %.0f\\n",r,w}' /proc/diskstats`

function command(details: boolean) {
  const sections = [
    details ? "grep '^cpu' /proc/stat" : 'head -1 /proc/stat',
    "grep -E '^(MemTotal|MemAvailable):' /proc/meminfo",
    'cat /proc/net/dev',
    'cat /proc/uptime',
    'who 2>/dev/null | wc -l',
    details ? "df -Plk 2>/dev/null | awk 'NR>1 && ($1 ~ /^\\// || $6 == \"/\")'" : 'df -Pk / | tail -1',
    ioCommand,
  ]
  if (details) sections.push("grep '^PRETTY_NAME=' /etc/os-release", 'uname -sr', 'uname -m')
  return 'export LC_ALL=C; ' + sections.join(`; echo ${SEP}; `) + '; true'
}

export const MONITOR_COMMAND = command(false)
export const DETAIL_COMMAND = command(true)

interface CpuTicks { total: number; idle: number }
interface Volume { device: string; mount: string; totalKb: number; usedKb: number; pct: number }
interface Details {
  os: string
  kernel: string
  arch: string
  volumes: Volume[]
}

function cpuTicks(line: string): CpuTicks | null {
  const ticks = line.trim().split(/\s+/).slice(1, 9).map(Number)
  if (ticks.length < 4 || !ticks.every(Number.isFinite)) return null
  return { total: ticks.reduce((a, b) => a + b, 0), idle: ticks[3] + (ticks[4] ?? 0) }
}

function utilization(prev: CpuTicks | undefined, cur: CpuTicks) {
  if (!prev || cur.total <= prev.total || cur.idle < prev.idle) return null
  const busy = 1 - (cur.idle - prev.idle) / (cur.total - prev.total)
  return Math.max(0, Math.min(100, busy * 100))
}

function volumes(df: string): Volume[] {
  return df.split('\n').flatMap(line => {
    const m = line.match(/^(.+?)\s+(\d+)\s+(\d+)\s+-?\d+\s+(\d+)%\s+(.+)$/)
    if (!m) return []
    return [{ device: m[1], totalKb: +m[2], usedKb: +m[3], pct: +m[4], mount: m[5] }]
  })
}

export interface RawSample {
  at: number
  cpu: CpuTicks
  cores: Map<number, CpuTicks>
  sectors: number[] | null
  details: Details | null
  memTotalKb: number
  memAvailKb: number
  rxBytes: number
  txBytes: number
  uptimeSec: number
  users: number
  diskPct: number | null
}

export interface ServerStats {
  at: number
  cores: { id: number; pct: number | null }[]
  details: Details | null
  readMiB: number | null
  writeMiB: number | null
  /** null until two samples exist */
  cpuPct: number | null
  memUsedGb: number
  memTotalGb: number
  rxMbps: number | null
  txMbps: number | null
  uptimeSec: number
  users: number
  diskPct: number | null
}

// Bridges, veth pairs and tunnels mirror traffic of the physical NICs
const VIRTUAL_IFACE = /^(lo|veth|br-|docker|virbr|vnet|tun|tap|cni|flannel|cali|kube|vxlan|wg)/

/** Returns null when the output doesn't look like Linux (unsupported server). */
export function parseSample(output: string, at: number): RawSample | null {
  const parts = output.split(SEP).map(p => p.trim())
  if (parts.length < 6) return null
  const [stat, mem, net, uptime, users, df, io = '', os = '', kernel = '', arch = ''] = parts
  const [total, ...lines] = stat.split('\n')
  const cpu = cpuTicks(total)
  if (!cpu || !/^cpu\s/.test(total)) return null
  const cores = new Map<number, CpuTicks>()
  for (const line of lines) {
    const match = line.match(/^cpu(\d+)\s/)
    const ticks = cpuTicks(line)
    if (match && ticks) cores.set(+match[1], ticks)
  }

  const memValue = (key: string) => Number(mem.match(new RegExp(`${key}:\\s+(\\d+)`))?.[1] ?? NaN)
  const memTotalKb = memValue('MemTotal')
  const memAvailKb = memValue('MemAvailable')
  if (!(memTotalKb > 0) || Number.isNaN(memAvailKb)) return null

  let rxAll = 0, txAll = 0, rxPhys = 0, txPhys = 0, physical = 0
  for (const line of net.split('\n')) {
    const m = line.match(/^\s*([^:\s]+):\s*(.*)$/)
    if (!m) continue
    const f = m[2].trim().split(/\s+/).map(Number)
    if (f.length < 9) continue
    const [rx, tx] = [f[0], f[8]]
    if (m[1] === 'lo' || !Number.isFinite(rx) || !Number.isFinite(tx)) continue
    rxAll += rx; txAll += tx
    if (!VIRTUAL_IFACE.test(m[1])) { rxPhys += rx; txPhys += tx; physical++ }
  }

  const mounts = volumes(df)

  return {
    at,
    cpu, cores,
    sectors: /^\d+\s+\d+$/.test(io) ? io.split(/\s+/).map(Number) : null,
    details: parts.length >= 10 ? {
      os: os.replace(/^PRETTY_NAME=["']?|["']$/g, ''), kernel, arch, volumes: mounts,
    } : null,
    memTotalKb,
    memAvailKb,
    rxBytes: physical ? rxPhys : rxAll,
    txBytes: physical ? txPhys : txAll,
    uptimeSec: Number(uptime.split(/\s+/)[0]) || 0,
    users: Number(users) || 0,
    diskPct: mounts.find(m => m.mount === '/')?.pct ?? null,
  }
}

export function computeStats(prev: RawSample | null, cur: RawSample): ServerStats {
  if (prev && prev.uptimeSec > cur.uptimeSec) prev = null
  const stats: ServerStats = {
    at: cur.at,
    details: cur.details,
    cores: Array.from(cur.cores, ([id, ticks]) => ({ id, pct: utilization(prev?.cores.get(id), ticks) })),
    cpuPct: utilization(prev?.cpu, cur.cpu),
    readMiB: null,
    writeMiB: null,
    memUsedGb: (cur.memTotalKb - cur.memAvailKb) / 1024 / 1024,
    memTotalGb: cur.memTotalKb / 1024 / 1024,
    rxMbps: null,
    txMbps: null,
    uptimeSec: cur.uptimeSec,
    users: cur.users,
    diskPct: cur.diskPct,
  }
  if (prev) {
    const secs = (cur.at - prev.at) / 1000
    if (secs > 0 && cur.sectors && prev.sectors) {
      // Linux diskstats uses 512-byte sectors irrespective of logical block size.
      const read = cur.sectors[0] - prev.sectors[0]
      const write = cur.sectors[1] - prev.sectors[1]
      if (read >= 0) stats.readMiB = read / 2048 / secs
      if (write >= 0) stats.writeMiB = write / 2048 / secs
    }
    // Counters reset on reboot / interface restart — skip negative deltas
    if (secs > 0 && cur.rxBytes >= prev.rxBytes && cur.txBytes >= prev.txBytes) {
      stats.rxMbps = ((cur.rxBytes - prev.rxBytes) * 8) / secs / 1e6
      stats.txMbps = ((cur.txBytes - prev.txBytes) * 8) / secs / 1e6
    }
  }
  return stats
}

export function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400)
  if (days >= 1) return t('units.days', days)
  const hours = Math.floor(sec / 3600)
  if (hours >= 1) return t('units.hours', { n: hours })
  return t('units.minutes', { n: Math.max(1, Math.floor(sec / 60)) })
}
