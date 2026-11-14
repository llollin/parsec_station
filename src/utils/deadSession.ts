/**
 * Tells apart a file-listing error caused by a gone connection (the tab was
 * reconnected, the channel dropped) from one caused by the folder itself
 * (deleted, no permission). Only the first kind justifies reopening a session.
 */

const DEAD_SESSION = /session not found|connection not found|connection lost|broken pipe|not connected|closed|EOF/i

export function isDeadSession(err: unknown): boolean {
  const text = typeof err === 'string'
    ? err
    : err instanceof Error ? err.message : err == null ? '' : String(err)
  return DEAD_SESSION.test(text)
}
