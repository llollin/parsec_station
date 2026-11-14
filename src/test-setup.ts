import { setLocale } from '@/i18n'

setLocale('en')

// Tests run in node, which has no local storage: a tiny stand-in for the
// WebView's one (the stores and sessionFolders keep their data there)
if (!('localStorage' in globalThis)) {
  const data = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => { data.set(key, String(value)) },
      removeItem: (key: string) => { data.delete(key) },
      clear: () => { data.clear() },
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() { return data.size },
    },
    configurable: true,
  })
}
