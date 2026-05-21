const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('parsec', {
  platform: process.platform,

  // Window controls
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close:    () => ipcRenderer.send('win:close'),

  // SSH
  ssh: {
    connect:    (tabId, config) => ipcRenderer.invoke('ssh:connect', { tabId, config }),
    sendInput:  (tabId, data)   => ipcRenderer.send('ssh:input', { tabId, data }),
    resize:     (tabId, cols, rows) => ipcRenderer.send('ssh:resize', { tabId, cols, rows }),
    disconnect: (tabId) => ipcRenderer.send('ssh:disconnect', { tabId }),

    // Subscribe to data from the shell; call returned fn to unsubscribe
    onData: (tabId, cb) => {
      const channel = `ssh:data:${tabId}`
      const listener = (_, data) => cb(data)
      ipcRenderer.on(channel, listener)
      // Return a plain serializable token — cleanup is via offData(tabId)
    },
    offData: (tabId) => {
      ipcRenderer.removeAllListeners(`ssh:data:${tabId}`)
    },

    onClose: (tabId, cb) => {
      const channel = `ssh:closed:${tabId}`
      const listener = () => cb()
      ipcRenderer.once(channel, listener)
    },
    offClose: (tabId) => {
      ipcRenderer.removeAllListeners(`ssh:closed:${tabId}`)
    },
  },

  // Session file persistence
  sessions: {
    load: () => ipcRenderer.invoke('sessions:load'),
    save: (data) => ipcRenderer.invoke('sessions:save', data),
  },

  // Native file dialog
  dialog: {
    openFile: (opts) => ipcRenderer.invoke('dialog:open-file', opts ?? {}),
  },
})
