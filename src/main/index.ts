import { app, BrowserWindow, desktopCapturer, globalShortcut, ipcMain, session, shell, type IpcMainInvokeEvent } from 'electron'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { startOAuthCallbackServer, OAUTH_REDIRECT_URL } from './oauth'
import { startSystemAudio, stopSystemAudio } from './systemAudio'
import { capturePushToTalkKey, pushToTalkAvailable, stopPushToTalk, watchPushToTalk } from './pushToTalk'
import { checkForUpdates, getUpdateState, installUpdate, startUpdater } from './updater'
import { attachCloseToTray, createTray, setCallState, setCloseToTray } from './tray'

const PROTOCOL = 'hertzone'
const DEV_URL = process.env.ELECTRON_RENDERER_URL

let mainWindow: BrowserWindow | null = null
let selectedScreenSourceId: string | null = null
let pendingDeepLink: string | null = null

// ─── Instancia única + links hertzone:// ─────────────────────────────────────

const findDeepLink = (argv: string[]): string | null => argv.find((a) => a.startsWith(`${PROTOCOL}://`)) ?? null

function handleDeepLink(url: string | null): void {
  if (!url) return
  pendingDeepLink = url
  mainWindow?.webContents.send('deeplink', url)
}

function focusWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  bootstrap()
}

function bootstrap(): void {
  // En desarrollo no registramos el protocolo para no pisar la versión instalada
  // (salvo que se pida explícitamente con HERTZONE_DEV_PROTOCOL=1).
  if (app.isPackaged) {
    app.setAsDefaultProtocolClient(PROTOCOL)
  } else if (process.env.HERTZONE_DEV_PROTOCOL === '1' && process.argv[1]) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1])])
  }
  handleDeepLink(findDeepLink(process.argv))

  app.on('second-instance', (_e, argv) => {
    handleDeepLink(findDeepLink(argv))
    focusWindow()
  })

  registerIpc()
  void app.whenReady().then(() => {
    hardenSession()
    registerScreenShare()
    createWindow()
    createTray(
      () => mainWindow,
      (action) => {
        if (action === 'open-settings') mainWindow?.webContents.send('tray:open-settings')
        else mainWindow?.webContents.send('shortcut', action)
      }
    )
    startUpdater(() => mainWindow)
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    stopSystemAudio()
    stopPushToTalk()
  })
  app.on('window-all-closed', () => app.quit())
}

// ─── Ventana ────────────────────────────────────────────────────────────────

// Sólo nuestra página cuenta como propia. Aceptar cualquier file:// dejaba que un .html soltado en
// la ventana (o al que se navegara) usara el preload, los permisos y el localStorage con la sesión.
const APP_FILE_URL = pathToFileURL(join(__dirname, '../renderer/index.html')).href
const withoutHashOrQuery = (url: string): string => url.split('#')[0].split('?')[0]
const isAppUrl = (url: string): boolean =>
  DEV_URL ? url.startsWith(DEV_URL) : withoutHashOrQuery(url) === APP_FILE_URL

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    title: 'Hertzone',
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../build/icon.png'),
    backgroundColor: '#0C0B0A',
    autoHideMenuBar: true,
    // Sin barra de título de Windows: la app dibuja la suya (se conservan bordes, ajuste y Aero Snap).
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      // Es una app de llamadas: detrás de otra ventana (un juego, el navegador) tiene que seguir
      // midiendo, sincronizando la música y mostrando las pantallas al mismo ritmo.
      backgroundThrottling: false
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  attachCloseToTray(mainWindow)
  const sendMaximized = () => mainWindow?.webContents.send('window:maximized', mainWindow.isMaximized())
  mainWindow.on('maximize', sendMaximized)
  mainWindow.on('unmaximize', sendMaximized)
  mainWindow.on('focus', () => mainWindow?.flashFrame(false))

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!isAppUrl(url)) e.preventDefault()
  })

  if (DEV_URL) void mainWindow.loadURL(DEV_URL)
  else void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}

function hardenSession(): void {
  const allowed = new Set(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen', 'speaker-selection'])
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
    callback(isAppUrl(wc.getURL()) && allowed.has(permission))
  })
  session.defaultSession.setPermissionCheckHandler((wc, permission) => {
    return !!wc && isAppUrl(wc.getURL()) && allowed.has(permission)
  })
  // Los videos de YouTube embebidos exigen un Referer que identifique a la app (desde file:// no hay).
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube-nocookie.com/*', 'https://www.youtube.com/embed/*'] },
    (details, callback) => {
      const headers = details.requestHeaders
      if (!headers.Referer || headers.Referer.startsWith('file:')) headers.Referer = 'https://com.hertzone.app/'
      callback({ requestHeaders: headers })
    }
  )
}

// ─── IPC (sólo desde nuestra propia página) ─────────────────────────────────

function handle<A extends unknown[], R>(channel: string, fn: (...args: A) => R): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    const origin = event.senderFrame?.url ?? ''
    if (!isAppUrl(origin)) throw new Error('Origen no permitido')
    return fn(...([...args, event] as unknown as A))
  })
}

function registerIpc(): void {
  handle('auth:redirect-url', () => OAUTH_REDIRECT_URL)
  handle('sysaudio:start', (...args: unknown[]) => {
    const event = args[args.length - 1] as IpcMainInvokeEvent
    startSystemAudio(event.sender)
  })
  handle('sysaudio:stop', () => stopSystemAudio())
  handle('window:minimize', () => mainWindow?.minimize())
  handle('window:toggle-maximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })
  handle('window:close', () => mainWindow?.close())
  handle('window:set-close-to-tray', (enabled: boolean) => setCloseToTray(enabled !== false))
  handle('tray:call-state', (value: { inCall?: unknown; muted?: unknown; deafened?: unknown }) =>
    setCallState({ inCall: value?.inCall === true, muted: value?.muted === true, deafened: value?.deafened === true })
  )
  handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false)
  // Aviso en la barra de tareas (menciones) sólo si la ventana no está al frente.
  handle('window:flash', () => {
    if (mainWindow && !mainWindow.isFocused()) mainWindow.flashFrame(true)
  })
  handle('auth:open', async (url: string) => {
    if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('URL de login inválida')
    const { ready, code } = startOAuthCallbackServer()
    await ready
    await shell.openExternal(url)
    const value = await code
    focusWindow()
    return value
  })

  handle('app:version', () => app.getVersion())
  handle('update:get-state', () => getUpdateState())
  handle('update:check', () => checkForUpdates())
  handle('update:install', () => installUpdate())

  handle('deeplink:take-pending', () => {
    const url = pendingDeepLink
    pendingDeepLink = null
    return url
  })
  handle('deeplink:consumed', () => {
    pendingDeepLink = null
  })

  handle('screen:list-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 480, height: 270 },
      fetchWindowIcons: true
    })
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.id.startsWith('screen:') ? ('screen' as const) : ('window' as const),
      thumbnail: s.thumbnail.toDataURL(),
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null
    }))
  })
  handle('screen:select-source', (id: string) => {
    selectedScreenSourceId = typeof id === 'string' ? id : null
  })

  handle('ptt:available', () => pushToTalkAvailable())
  handle('ptt:watch', (...args: unknown[]) => {
    const event = args[args.length - 1] as IpcMainInvokeEvent
    return watchPushToTalk(event.sender, typeof args[0] === 'number' ? args[0] : 0)
  })
  handle('ptt:capture', (...args: unknown[]) => {
    const event = args[args.length - 1] as IpcMainInvokeEvent
    return capturePushToTalkKey(event.sender)
  })

  handle('shortcuts:set-enabled', (enabled: boolean) => {
    globalShortcut.unregisterAll()
    if (!enabled) return false
    const send = (action: string) => () => mainWindow?.webContents.send('shortcut', action)
    const okMute = globalShortcut.register('CommandOrControl+Shift+M', send('toggle-mute'))
    const okDeafen = globalShortcut.register('CommandOrControl+Shift+D', send('toggle-deafen'))
    return okMute && okDeafen
  })
}

// ─── Compartir pantalla ─────────────────────────────────────────────────────

function registerScreenShare(): void {
  // getDisplayMedia() en el renderer llega aquí; usamos la fuente elegida en el selector propio.
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] })
    const source = sources.find((s) => s.id === selectedScreenSourceId)
    selectedScreenSourceId = null
    if (!source) return callback({})
    // Sin audio acá: el loopback de Chromium incluye las voces de la llamada.
    // El audio de la PC va por hz-loopback (ver systemAudio.ts), que excluye a Hertzone.
    callback({ video: source })
  })
}
