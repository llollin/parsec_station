import { describe, expect, it } from 'vitest'
import { filterProcesses, parseProcesses, terminateCommand } from './serverProcesses'

const output = [
  '101   1 root       0.1  8204 Ss systemd',
  '122  21 www-data   1.5  3000 S nginx worker',
  '233 103 Alice     12.0  1024 R+ node',
  '-   115 bob        0.0     0 Z old',
  'TRUNCATED',
].join('\n')
const { processes } = parseProcesses(output)

describe('process list', () => {
  it('keeps names with spaces and reports truncated output', () => {
    expect(processes).toHaveLength(4)
    expect(processes[1]).toEqual({ pid: 21, user: 'www-data', cpu: 1.5, rss: 3000, state: 'S', name: 'nginx worker', start: '122' })
    expect(parseProcesses(output).truncated).toBe(true)
    expect(parseProcesses('ps: permission denied').processes).toEqual([])
  })

  it('searches by name, user and PID and sorts numeric fields without reordering the source', () => {
    expect(filterProcesses(processes, 'WORK', 'user', false)).toEqual([processes[1]])
    expect(filterProcesses(processes, 'alice', 'name', true)).toEqual([processes[2]])
    expect(filterProcesses(processes, '103', 'pid', false)).toEqual([processes[2]])
    expect(filterProcesses(processes, '', 'cpu', true).map(p => p.pid)).toEqual([103, 21, 1, 115])
    expect(filterProcesses(processes, '', 'rss', false).map(p => p.pid)).toEqual([115, 103, 21, 1])
    expect(processes[0].pid).toBe(1)
  })

  it('requires a valid PID and start ticks, and only interpolates numbers into the command', () => {
    for (const pid of [-1, 0, 1, 2.5, Infinity, 12345678]) {
      expect(terminateCommand({ ...processes[1], pid })).toBeNull()
    }
    expect(terminateCommand(processes[3])).toBeNull()
    expect(terminateCommand({ ...processes[1], start: '1; echo' })).toBeNull()
    const command = terminateCommand(processes[1])!
    expect(command).toContain('/proc/21/stat')
    expect(command).toContain('!= "122"')
    expect(command).toContain('kill -TERM 21 ')
    expect(command).not.toContain('nginx')
    expect(command).not.toContain('www-data')
  })
})
