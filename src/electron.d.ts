import type { SessionGroup } from '@/types'

interface ParsecSsh {
  connect:    (tabId: string, config: SshConnectConfig) => Promise<string>
  sendInput:  (tabId: string, data: string) => void
  resize:     (tabId: string, cols: number, rows: number) => void
  disconnect: (tabId: string) => void
  onData:     (tabId: string, cb: (data: string) => void) => void
  offData:    (tabId: string) => void
  onClose:    (tabId: string, cb: () => void) => void
  offClose:   (tabId: string) => void
}

interface SshConnectConfig {
  host: string
  port: number
  username?: string
  password?: string
  keyPath?: string
  authMode?: 'password' | 'key'
  cols: number
  rows: number
}

interface ParsecSessions {
  load: () => Promise<SessionGroup[] | null>
  save: (data: SessionGroup[]) => Promise<void>
}

interface ParsecDialog {
  openFile: (opts?: {
    title?: string
    filters?: { name: string; extensions: string[] }[]
  }) => Promise<string | null>
}

interface Parsec {
  platform: string
  minimize: () => void
  maximize: () => void
  close:    () => void
  ssh:      ParsecSsh
  sessions: ParsecSessions
  dialog:   ParsecDialog
}

declare global {
  interface Window {
    parsec?: Parsec
  }
}

export {}
