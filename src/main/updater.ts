import { app, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'

/** Estado de la autoactualización que ve el renderer. */
export type UpdateState =
  | { status: 'disabled' }
  | { status: 'idle'; checkedAt: number | null }
  | { status: 'checking' }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; message: string }

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
const FIRST_CHECK_DELAY_MS = 15 * 1000

let state: UpdateState = { status: 'disabled' }
let getWindow: () => BrowserWindow | null = () => null
let checking: Promise<void> | null = null

function setState(next: UpdateState): void {
  state = next
  getWindow()?.webContents.send('update:state', state)
}

export const getUpdateState = (): UpdateState => state

/** Sólo en la versión empaquetada: busca en GitHub Releases, descarga sola y avisa cuando está lista. */
export function startUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  if (!app.isPackaged) return

  const { autoUpdater } = electronUpdater
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = null

  autoUpdater.on('update-available', (info) => setState({ status: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => {
    if (state.status === 'downloading') setState({ ...state, percent: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info) => setState({ status: 'ready', version: info.version }))
  autoUpdater.on('update-not-available', () => setState({ status: 'idle', checkedAt: Date.now() }))
  autoUpdater.on('error', (err) => {
    // Una actualización ya descargada sigue siendo válida aunque falle un chequeo posterior.
    if (state.status === 'ready') return
    setState({ status: 'error', message: friendlyError(err) })
  })

  setState({ status: 'idle', checkedAt: null })
  setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY_MS)
  setInterval(() => void checkForUpdates(), CHECK_EVERY_MS)
}

export function checkForUpdates(): Promise<void> {
  if (!app.isPackaged) return Promise.resolve()
  // No interrumpir una descarga en curso ni pisar una actualización lista.
  if (state.status === 'downloading' || state.status === 'ready') return Promise.resolve()
  if (checking) return checking
  setState({ status: 'checking' })
  checking = electronUpdater.autoUpdater
    .checkForUpdates()
    .then(() => undefined)
    .catch((err: unknown) => setState({ status: 'error', message: friendlyError(err) }))
    .finally(() => {
      checking = null
    })
  return checking
}

export function installUpdate(): void {
  if (state.status !== 'ready') return
  // Instalación silenciosa en la misma carpeta y la app vuelve a abrirse sola.
  setImmediate(() => electronUpdater.autoUpdater.quitAndInstall(true, true))
}

function friendlyError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  const code = (err as { code?: unknown } | null)?.code
  if (code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' || code === 'ERR_XML_MISSED_ELEMENT' || code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' || code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') {
    return 'Todavía no hay versiones publicadas.'
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR_/i.test(text)) return 'Sin conexión con el servidor de actualizaciones.'
  if (/signature|publisher/i.test(text)) return 'La actualización no tiene una firma válida y se descartó.'
  return 'No se pudo buscar actualizaciones.'
}
