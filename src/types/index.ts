export type SessionType   = 'ssh' | 'rdp' | 'vnc' | 'sftp' | 'ftp' | 'telnet' | 'serial'
export type SessionStatus = 'idle' | 'connecting' | 'connected' | 'error'
export type AuthMode      = 'password' | 'key'

export interface RdpOptions {
  domain?: string
  fullScreen?: boolean
  colorDepth?: number
  adminSession?: boolean
  ignoreCertificate?: boolean
  redirectClipboard?: boolean
  redirectDrives?: boolean
  redirectPrinters?: boolean
  redirectAudio?: boolean
  gatewayHost?: string
  gatewayPort?: number
  gatewayUsername?: string
  gatewayPassword?: string
}

export interface Session {
  id: string
  name: string
  type: SessionType
  host: string
  port: number
  username?: string
  password?: string
  keyPath?: string
  authMode?: AuthMode
  group?: string
  description?: string
  isFavorite?: boolean
  lastConnected?: string
  status: SessionStatus
  tags?: string[]
  rdpOptions?: RdpOptions
}

export interface SessionGroup {
  id: string
  name: string
  expanded: boolean
  sessions: Session[]
  children?: SessionGroup[]
}

export interface Tab {
  id: string
  sessionId: string
  title: string
  type: SessionType
  host: string
  port: number
  username?: string
  password?: string
  keyPath?: string
  authMode?: AuthMode
  status: SessionStatus
  isActive: boolean
  rdpOptions?: RdpOptions
}

export const SESSION_DEFAULTS: Record<SessionType, number> = {
  ssh:    22,
  sftp:   22,
  ftp:    21,
  rdp:    3389,
  vnc:    5900,
  telnet: 23,
  serial: 0,
}

export const SESSION_LABELS: Record<SessionType, string> = {
  ssh:    'SSH',
  sftp:   'SFTP',
  ftp:    'FTP',
  rdp:    'RDP',
  vnc:    'VNC',
  telnet: 'Telnet',
  serial: 'Serial',
}
