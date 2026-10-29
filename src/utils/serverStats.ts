/**
 * Server load for the status bar, read from Linux /proc over the tab's SSH
 * connection. Parsing is kept pure so it can be tested without a server.
 */

import { t } from '@/i18n'

const SEP = '@@'

/** Plain POSIX-ish shell: works with bash, dash, zsh and fish login shells. */
export const MONITOR_COMMAND = [
  'export LC_ALL=C',
  'head -1 /proc/stat', `echo ${SEP}`,
  "grep -E '^(MemTotal|MemAvailable):' /proc/meminfo", `echo ${SEP}`,
  'cat /proc/net/dev', `echo ${SEP}`,
  'cat /proc/uptime', `echo ${SEP}`,
  'who 2>/dev/null | wc -l', `echo ${SEP}`,
  'df -Pk / | tail -1',
].join('; ')

export interface RawSample {
  at: number
  cpuTotal: number
  cpuIdle: number
  memTotalKb: number
  memAvailKb: number
  rxBytes: number
  txBytes: number
  uptimeSec: number
  users: number
  diskPct: number
}

export interface ServerStats {
  /** null until two samples exist */
  cpuPct: number | null
  memUsedGb: number
  memTotalGb: number
  rxMbps: number | null
  txMbps: number | null
  uptimeSec: number
  users: number
  diskPct: number
}

// Bridges, veth pairs and tunnels mirror traffic of the physical NICs
const VIRTUAL_IFACE = /^(lo|veth|br-|docker|virbr|vnet|tun|tap|cni|flannel|cali|kube|vxlan|wg)/

/** Returns null when the output doesn't look like Linux (unsupported server). */
export function parseSample(output: string, at: number): RawSample | null {
  const parts = output.split(SEP).map(p => p.trim())
  if (parts.length < 6) return null
  const [stat, mem, net, uptime, users, df] = parts

  const cpu = stat.split(/\s+/)
  if (cpu[0] !== 'cpu') return null
  const ticks = cpu.slice(1).map(Number).filter(n => !Number.isNaN(n))
  if (ticks.length < 4) return null
  // user nice system idle iowait irq softirq steal — guest time is already in user
  const cpuTotal = ticks.slice(0, 8).reduce((a, b) => a + b, 0)
  const cpuIdle = ticks[3] + (ticks[4] ?? 0)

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
    if (m[1] === 'lo') continue
    rxAll += rx; txAll += tx
    if (!VIRTUAL_IFACE.test(m[1])) { rxPhys += rx; txPhys += tx; physical++ }
  }

  const diskPct = Number(df.match(/(\d+)%/)?.[1] ?? NaN)

  return {
    at,
    cpuTotal,
    cpuIdle,
    memTotalKb,
    memAvailKb,
    rxBytes: physical ? rxPhys : rxAll,
    txBytes: physical ? txPhys : txAll,
    uptimeSec: Number(uptime.split(/\s+/)[0]) || 0,
    users: Number(users) || 0,
    diskPct: Number.isNaN(diskPct) ? 0 : diskPct,
  }
}

export function computeStats(prev: RawSample | null, cur: RawSample): ServerStats {
  const stats: ServerStats = {
    cpuPct: null,
    memUsedGb: (cur.memTotalKb - cur.memAvailKb) / 1024 / 1024,
    memTotalGb: cur.memTotalKb / 1024 / 1024,
    rxMbps: null,
    txMbps: null,
    uptimeSec: cur.uptimeSec,
    users: cur.users,
    diskPct: cur.diskPct,
  }
  if (prev) {
    const total = cur.cpuTotal - prev.cpuTotal
    const idle = cur.cpuIdle - prev.cpuIdle
    if (total > 0) stats.cpuPct = Math.max(0, Math.min(100, (1 - idle / total) * 100))
    const secs = (cur.at - prev.at) / 1000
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
