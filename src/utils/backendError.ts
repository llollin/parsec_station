import { t } from '@/i18n'
import type { MessageSchema } from '@/i18n/en'

/**
 * The Rust backend reports errors as English text, often with an OS or library
 * error appended ("Failed to connect to host:22: <os error>"). This table turns
 * the messages the user actually sees into the interface language; anything
 * not listed is shown as is.
 *
 * `prefix` is the literal start of the Rust format string — backendError.test.ts
 * checks that every prefix still exists in src-tauri, so a reworded Rust message
 * fails the tests instead of silently staying English.
 */
interface Pattern {
  prefix: string
  re: RegExp
  key: `backend.${keyof MessageSchema['backend']}`
  /** Names for the regex groups, in order */
  params?: string[]
}

export const BACKEND_PATTERNS: Pattern[] = [
  { prefix: 'Connection lost', re: /^Connection lost$/, key: 'backend.connectionLost' },
  { prefix: 'Connection lost: ', re: /^Connection lost: (.*)$/s, key: 'backend.connectionLostWith', params: ['error'] },
  { prefix: 'Connection to ', re: /^Connection to (.+) timed out$/s, key: 'backend.connectTimeout', params: ['addr'] },
  { prefix: 'Failed to connect to ', re: /^Failed to connect to ([^\s]+): (.*)$/s, key: 'backend.connectFailed', params: ['addr', 'error'] },
  { prefix: 'Cannot reach ', re: /^Cannot reach ([^\s]+) — (.*)$/s, key: 'backend.connectFailed', params: ['addr', 'error'] },
  { prefix: 'Connection not found', re: /^Connection not found$/, key: 'backend.connectionNotFound' },
  { prefix: 'Session ended (exit code ', re: /^Session ended \(exit code (-?\d+)\)$/, key: 'backend.sessionEnded', params: ['code'] },
  { prefix: 'Host key for ', re: /^Host key for (.+) was not accepted$/s, key: 'backend.hostKeyRejected', params: ['addr'] },
  { prefix: 'Authentication failed', re: /^Authentication failed$/, key: 'backend.authFailed' },
  { prefix: 'Public key authentication failed', re: /^Public key authentication failed$/, key: 'backend.keyAuthFailed' },
  { prefix: 'Authentication cancelled', re: /^Authentication cancelled$/, key: 'backend.authCancelled' },
  { prefix: 'No private key file specified', re: /^No private key file specified$/, key: 'backend.noKeyFile' },
  { prefix: 'Failed to read key ', re: /^Failed to read key (.+?): (.*)$/s, key: 'backend.keyReadFailed', params: ['path', 'error'] },
  { prefix: 'Failed to load key ', re: /^Failed to load key (.+?): (.*)$/s, key: 'backend.keyLoadFailed', params: ['path', 'error'] },
  { prefix: 'Passphrase for key \'', re: /^Passphrase for key '(.*)':$/s, key: 'backend.passphrasePrompt', params: ['file'] },
  { prefix: 'Wrong passphrase. Passphrase for key \'', re: /^Wrong passphrase\. Passphrase for key '(.*)':$/s, key: 'backend.passphraseRetry', params: ['file'] },
  { prefix: 'Password for ', re: /^Password for (.+):$/s, key: 'backend.passwordPrompt', params: ['addr'] },
  { prefix: 'Wrong password. Password for ', re: /^Wrong password\. Password for (.+):$/s, key: 'backend.passwordRetry', params: ['addr'] },
  { prefix: 'Password not entered', re: /^Password not entered$/, key: 'backend.passwordMissing' },
  { prefix: 'Key passphrase not entered', re: /^Key passphrase not entered$/, key: 'backend.passphraseMissing' },
  { prefix: 'Wrong passphrase for key ', re: /^Wrong passphrase for key (.*)$/s, key: 'backend.passphraseWrong', params: ['file'] },
  { prefix: 'Refusing to delete \'', re: /^Refusing to delete '(.*)'$/s, key: 'backend.refuseDelete', params: ['path'] },
  { prefix: 'Cannot determine home directory', re: /^Cannot determine home directory$/, key: 'backend.noHomeDir' },
  { prefix: 'Can\'t open folder ', re: /^Can't open folder (.+?): (.*)$/s, key: 'backend.folderFailed', params: ['path', 'error'] },
  { prefix: 'Server refused the upload of ', re: /^Server refused the upload of (.+?): (.*)$/s, key: 'backend.uploadRefused', params: ['name', 'error'] },
  { prefix: 'File is too large (', re: /^File is too large \((\d+) MB\)$/, key: 'backend.fileTooLarge', params: ['n'] },
  { prefix: 'TLS negotiation failed: ', re: /^TLS negotiation failed: (.*)$/s, key: 'backend.tlsFailed', params: ['error'] },
  { prefix: 'TLS handshake failed: ', re: /^TLS handshake failed: (.*)$/s, key: 'backend.tlsFailed', params: ['error'] },
  { prefix: 'Cannot read the server certificate key', re: /^Cannot read the server certificate key$/, key: 'backend.certKeyUnreadable' },
  { prefix: 'Clipboard sharing is not supported on this platform yet', re: /^Clipboard sharing is not supported on this platform yet$/, key: 'backend.clipboardUnsupported' },
  { prefix: 'xfreerdp not found: ', re: /^xfreerdp not found: (.*)$/s, key: 'backend.xfreerdpMissing', params: ['error'] },
  { prefix: 'Failed to open ', re: /^Failed to open (.+?): (.*)$/s, key: 'backend.openFailed', params: ['path', 'error'] },
  { prefix: 'No serial port selected', re: /^No serial port selected$/, key: 'backend.noSerialPort' },
  { prefix: 'Can\'t listen on ', re: /^Can't listen on ([^\s]+): (.*)$/s, key: 'backend.listenFailed', params: ['addr', 'error'] },
  { prefix: 'Server refused to listen on ', re: /^Server refused to listen on ([^\s]+): (.*)$/s, key: 'backend.remoteListenFailed', params: ['addr', 'error'] },
  { prefix: 'Server can\'t reach ', re: /^Server can't reach ([^\s]+): (.*)$/s, key: 'backend.remoteConnectFailed', params: ['addr', 'error'] },
  { prefix: 'Destination host and port are required', re: /^Destination host and port are required$/, key: 'backend.destRequired' },
  { prefix: 'Destination port is required', re: /^Destination port is required$/, key: 'backend.destPortRequired' },
]

/** Translates one backend message; unknown text comes back unchanged. */
export function translateBackendMessage(message: string): string {
  // Prompts for a jump host come as "[jump host x] Password for …:"
  const [, tag = '', text] = /^(\[[^\]]*\] )?([\s\S]*)$/.exec(message.trim())!
  for (const p of BACKEND_PATTERNS) {
    const m = p.re.exec(text)
    if (!m) continue
    const named: Record<string, string> = {}
    p.params?.forEach((name, i) => { named[name] = m[i + 1] })
    return tag + t(p.key, named)
  }
  return message
}

/** Text of an error thrown by invoke() (a string) or by JS code (an Error). */
export function backendError(err: unknown): string {
  const text = typeof err === 'string'
    ? err
    : err instanceof Error ? err.message : err == null ? '' : String(err)
  return translateBackendMessage(text)
}
