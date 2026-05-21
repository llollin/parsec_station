const { app, BrowserWindow, ipcMain, dialog, session } = require('electron')
const path = require('path')
const fs = require('fs')

const VITE_DEV_SERVER_URL = 'http://localhost:5173'

let mainWindow = null

// ssh2 is optional — gracefully absent if not installed
let SshClient = null
try { SshClient = require('ssh2').Client } catch {}

// Active SSH connections: tabId -> { client, stream }
const sshConnections = new Map()

// ─── Window ────────────────────────────────────────────────────────────────

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // app.isPackaged is false during development (electron . directly),
  // true only when built with electron-builder — no NODE_ENV needed
  if (!app.isPackaged) {
    mainWindow.loadURL(VITE_DEV_SERVER_URL)
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

ipcMain.on('win:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.on('win:maximize', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win) return
  win.isMaximized() ? win.unmaximize() : win.maximize()
})
ipcMain.on('win:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())

// ─── SSH ───────────────────────────────────────────────────────────────────

ipcMain.handle('ssh:connect', async (event, { tabId, config }) => {
  if (!SshClient) throw new Error('ssh2 module not available')

  // Close any existing connection for this tab
  const existing = sshConnections.get(tabId)
  if (existing) {
    try { existing.client.end() } catch {}
    sshConnections.delete(tabId)
  }

  return new Promise((resolve, reject) => {
    const conn = new SshClient()

    conn.on('ready', () => {
      const shellOpts = {
        term: 'xterm-256color',
        cols: config.cols || 80,
        rows: config.rows || 24,
      }

      conn.shell(shellOpts, (err, stream) => {
        if (err) { conn.end(); reject(err.message); return }

        sshConnections.set(tabId, { client: conn, stream })

        const send = (channel, payload) => {
          try { event.sender.send(channel, payload) } catch {}
        }

        stream.on('data', (data) => send(`ssh:data:${tabId}`, data.toString('utf8')))
        stream.stderr?.on('data', (data) => send(`ssh:data:${tabId}`, data.toString('utf8')))
        stream.on('close', () => {
          sshConnections.delete(tabId)
          send(`ssh:closed:${tabId}`)
        })

        resolve('connected')
      })
    })

    conn.on('error', (err) => reject(err.message))

    const cfg = {
      host: config.host,
      port: config.port || 22,
      username: config.username || 'root',
      readyTimeout: 12000,
    }

    if (config.authMode === 'key' && config.keyPath) {
      try {
        cfg.privateKey = fs.readFileSync(config.keyPath)
      } catch {
        reject(`Cannot read key file: ${config.keyPath}`)
        return
      }
    } else if (config.password) {
      cfg.password = config.password
    } else {
      // Try SSH agent as fallback
      if (process.env.SSH_AUTH_SOCK) cfg.agent = process.env.SSH_AUTH_SOCK
    }

    conn.connect(cfg)
  })
})

ipcMain.on('ssh:input', (_e, { tabId, data }) => {
  sshConnections.get(tabId)?.stream?.write(data)
})

ipcMain.on('ssh:resize', (_e, { tabId, cols, rows }) => {
  sshConnections.get(tabId)?.stream?.setWindow(rows, cols)
})

ipcMain.on('ssh:disconnect', (_e, { tabId }) => {
  const c = sshConnections.get(tabId)
  if (c) {
    try { c.client.end() } catch {}
    sshConnections.delete(tabId)
  }
})

// ─── Session persistence ───────────────────────────────────────────────────

const getSessionsPath = () => path.join(app.getPath('userData'), 'sessions.json')

ipcMain.handle('sessions:load', async () => {
  try {
    return JSON.parse(fs.readFileSync(getSessionsPath(), 'utf8'))
  } catch {
    return null
  }
})

ipcMain.handle('sessions:save', async (_e, data) => {
  try {
    fs.writeFileSync(getSessionsPath(), JSON.stringify(data, null, 2))
  } catch (e) {
    console.error('sessions:save failed:', e)
  }
})

// ─── File dialog ───────────────────────────────────────────────────────────

ipcMain.handle('dialog:open-file', async (event, { title, filters } = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
  const result = await dialog.showOpenDialog(win, {
    title: title ?? 'Select File',
    filters: filters ?? [],
    properties: ['openFile'],
  })
  return result.canceled ? null : result.filePaths[0]
})

// ─── App lifecycle ─────────────────────────────────────────────────────────

app.whenReady().then(() => {
  // Content Security Policy — set before the window loads
  const devCsp = [
    "default-src 'self'",
    // 'unsafe-eval' required for Vite HMR runtime in dev mode
    "script-src 'self' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    // WebSocket for Vite HMR
    "connect-src 'self' ws://localhost:5173 http://localhost:5173",
  ].join('; ')

  const prodCsp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [app.isPackaged ? prodCsp : devCsp],
      },
    })
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  for (const c of sshConnections.values()) {
    try { c.client.end() } catch {}
  }
  sshConnections.clear()
  if (process.platform !== 'darwin') app.quit()
})
