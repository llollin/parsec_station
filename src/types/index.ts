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

/** Serial line settings. The device (COM3, /dev/ttyUSB0) is stored in `host`, the baud rate in `port`. */
export interface SerialOptions {
  dataBits?: 5 | 6 | 7 | 8
  parity?: 'none' | 'odd' | 'even'
  stopBits?: 1 | 2
  flowControl?: 'none' | 'software' | 'hardware'
}

export const SERIAL_BAUD_RATES = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]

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
  serialOptions?: SerialOptions
}

export interface SessionGroup {
  id: string
  name: string
  expanded: boolean
  sessions: Session[]
  children?: SessionGroup[]
  /** Display-only group built by the sidebar (e.g. grouping by type); never stored */
  virtual?: boolean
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
  serialOptions?: SerialOptions
}

export const SESSION_DEFAULTS: Record<SessionType, number> = {
  ssh:    22,
  sftp:   22,
  ftp:    21,
  rdp:    3389,
  vnc:    5900,
  telnet: 23,
  serial: 115200, // baud rate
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
