import { describe, it, expect } from 'vitest'
import { parseSample, computeStats, formatUptime, MONITOR_COMMAND } from './serverStats'

function output(cpu: number[], rxEth: number, txEth: number, docker: number): string {
  return `cpu  ${cpu.join(' ')}
@@
MemTotal:       16369148 kB
MemAvailable:   13275200 kB
@@
Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 99999999     100    0    0    0     0          0         0 99999999     100    0    0    0     0       0          0
  eth0: ${rxEth}   5000    0    0    0     0          0         0 ${txEth}   4000    0    0    0     0       0          0
docker0: ${docker}  10    0    0    0     0          0         0 ${docker}  10    0    0    0     0       0          0
br-05aae4129ecd: ${docker} 10 0 0 0 0 0 0 ${docker} 10 0 0 0 0 0 0
vethabc123: ${docker} 10 0 0 0 0 0 0 ${docker} 10 0 0 0 0 0 0
@@
3715200.52 7000000.00
@@
1
@@
/dev/vda1        161080268 74098924  80409256      46% /`
}

describe('server stats', () => {
  const first = parseSample(output([1000, 0, 500, 8000, 500, 0, 0, 0], 1_000_000, 2_000_000, 50_000_000), 0)!
  const second = parseSample(output([1500, 0, 600, 10300, 600, 0, 0, 0], 1_750_000, 2_375_000, 90_000_000), 3000)!

  it('parses a Linux sample, counting only physical network interfaces', () => {
    expect(first).not.toBeNull()
    expect(first.rxBytes).toBe(1_000_000)
    expect(first.users).toBe(1)
    expect(first.diskPct).toBe(46)
  })

  it('computes CPU, memory and network rates from two samples', () => {
    const s = computeStats(first, second)
    expect(Math.round(s.cpuPct!)).toBe(20) // +600 busy of +3000 ticks
    expect(s.rxMbps!.toFixed(2)).toBe('2.00') // 750 000 B * 8 / 3 s
    expect(s.txMbps!.toFixed(2)).toBe('1.00')
    expect(s.memTotalGb.toFixed(2)).toBe('15.61')
    expect(s.memUsedGb.toFixed(2)).toBe('2.95')
  })

  it('has no rates for the first sample and ignores counter resets', () => {
    expect(computeStats(null, first).cpuPct).toBeNull()
    const reset = { ...second, rxBytes: 10 }
    expect(computeStats(first, reset).rxMbps).toBeNull()
  })

  it('rejects output that is not Linux', () => {
    expect(parseSample('Darwin kernel...', 0)).toBeNull()
  })

  it('formats uptime', () => {
    expect(formatUptime(3715200)).toBe('43 days')
    expect(formatUptime(86400)).toBe('1 day')
    expect(formatUptime(7200)).toBe('2 h')
    expect(formatUptime(30)).toBe('1 min')
  })

  it('uses no bash-only shell syntax', () => {
    expect(MONITOR_COMMAND).not.toContain('$(')
    expect(MONITOR_COMMAND).not.toContain('[[')
  })
})
