import type { Tab } from '@/types'
import { useSessionsStore } from '@/stores/sessions'
import { useSettingsStore } from '@/stores/settings'
import { t } from '@/i18n'

/**
 * Builds the `config` argument of `ssh_connect` / `sftp_connect` for a tab:
 * credentials, the resolved jump host, keepalive and (for terminals) forwards.
 */
export function buildSshConfig(tab: Tab, opts: { cols?: number; rows?: number; forwards?: boolean } = {}) {
  const sessions = useSessionsStore()
  const { settings } = useSettingsStore()

  const jumpSession = tab.jumpSessionId
    ? sessions.allSessions.find(s => s.id === tab.jumpSessionId && s.id !== tab.sessionId)
    : undefined
  // Never fall back to a direct connection silently: the host may only be
  // reachable (or only meant to be reached) through the jump host
  if (tab.jumpSessionId && !jumpSession) {
    throw new Error(t('ssh.jumpMissing'))
  }

  return {
    host:     tab.host,
    port:     tab.port,
    username: tab.username,
    password: tab.password,
    keyPath:  tab.keyPath,
    authMode: tab.authMode,
    cols:     opts.cols ?? 80,
    rows:     opts.rows ?? 24,
    keepaliveSecs: settings.keepaliveSecs,
    forwards: opts.forwards ? (tab.forwards ?? []) : [],
    // Only the terminal's shell asks for X11 (opts.forwards marks the terminal)
    x11Display: opts.forwards && tab.x11Forwarding ? settings.x11Display : undefined,
    jump: jumpSession
      ? {
          host:     jumpSession.host,
          port:     jumpSession.port,
          username: jumpSession.username,
          password: jumpSession.password,
          keyPath:  jumpSession.keyPath,
          authMode: jumpSession.authMode,
        }
      : undefined,
  }
}
