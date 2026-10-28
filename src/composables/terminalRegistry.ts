/**
 * Terminal tabs register how to send input to them, so other parts of the UI
 * (macros) can type into a terminal without reaching into its component.
 */
type Sender = (text: string) => void

const senders = new Map<string, Sender>()

export function registerTerminal(tabId: string, send: Sender): () => void {
  senders.set(tabId, send)
  return () => {
    if (senders.get(tabId) === send) senders.delete(tabId)
  }
}

/** Returns false when the tab has no live terminal. */
export function sendToTerminal(tabId: string, text: string): boolean {
  const send = senders.get(tabId)
  if (!send) return false
  send(text)
  return true
}

export function hasTerminal(tabId: string): boolean {
  return senders.has(tabId)
}
