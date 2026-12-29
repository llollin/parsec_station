export type SessionType   = 'ssh' | 'rdp' | 'vnc' | 'sftp' | 'ftp' | 'telnet' | 'serial' | 'local'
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
  /** Open in mstsc / xfreerdp instead of the built-in viewer */
  externalClient?: boolean
}

/** Serial line settings. The device (COM3, /dev/ttyUSB0) is stored in `host`, the baud rate in `port`. */
export interface SerialOptions {
  dataBits?: 5 | 6 | 7 | 8
  parity?: 'none' | 'odd' | 'even'
  stopBits?: 1 | 2
  flowControl?: 'none' | 'software' | 'hardware'
}

export const SERIAL_BAUD_RATES = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600]

/** SSH port forward: L = local port → server side, R = server port → this machine, D = SOCKS5 proxy. */
export interface PortForward {
  kind: 'local' | 'remote' | 'dynamic'
  bindHost?: string
  bindPort: number
  destHost?: string
  destPort?: number
}

/** Local shell. Its command line (`powershell.exe -NoLogo`, `wsl.exe -d Ubuntu`) is stored in `host`. */
export interface LocalOptions {
  /** Starting folder; empty = the user's home */
  cwd?: string
}

export interface FtpOptions {
  /** Explicit FTPS (AUTH TLS) */
  tls?: boolean
  /** Accept self-signed / untrusted server certificates */
  acceptInvalidCerts?: boolean
}

export interface Session {
  icon?: string
  color?: string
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
  /** SSH/SFTP: connect through this saved SSH session (ProxyJump) */
  jumpSessionId?: string
  /** SSH: port forwards opened with the connection */
  forwards?: PortForward[]
  ftpOptions?: FtpOptions
  localOptions?: LocalOptions
  /** SSH: show X11 programs of the server on the local X server */
  x11Forwarding?: boolean
}

export interface SessionGroup {
  icon?: string
  color?: string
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
  jumpSessionId?: string
  forwards?: PortForward[]
  ftpOptions?: FtpOptions
  localOptions?: LocalOptions
  x11Forwarding?: boolean
}

export const SESSION_DEFAULTS: Record<SessionType, number> = {
  ssh:    22,
  sftp:   22,
  ftp:    21,
  rdp:    3389,
  vnc:    5900,
  telnet: 23,
  serial: 115200, // baud rate
  local:  0,
}

export const SESSION_LABELS: Record<SessionType, string> = {
  ssh:    'SSH',
  sftp:   'SFTP',
  ftp:    'FTP',
  rdp:    'RDP',
  vnc:    'VNC',
  telnet: 'Telnet',
  serial: 'Serial',
  local:  'Shell',
}
