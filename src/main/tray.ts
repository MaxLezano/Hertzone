import { app, Menu, nativeImage, Tray, type BrowserWindow } from 'electron'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Ícono en la bandeja de Windows. Con "Seguir abierta en la bandeja" activado, cerrar la ventana
 * sólo la oculta (la llamada sigue); para salir de verdad se usa "Salir de Hertzone" del menú.
 */

export type CallState = { inCall: boolean; muted: boolean; deafened: boolean }
export type TrayAction = 'open-settings' | 'toggle-mute' | 'toggle-deafen'

let tray: Tray | null = null
let closeToTray = true
let quitting = false
let call: CallState = { inCall: false, muted: false, deafened: false }
let getWindow: () => BrowserWindow | null = () => null
let send: (action: TrayAction) => void = () => undefined

const iconPath = (): string => {
  const base = app.isPackaged ? process.resourcesPath : join(__dirname, '../../build')
  const ico = join(base, 'icon.ico')
  return existsSync(ico) ? ico : join(base, 'icon.png')
}

/** Aviso de la primera vez que se oculta en la bandeja (una sola vez por instalación). */
const hintFile = (): string => join(app.getPath('userData'), 'tray-hint-shown')

export function showWindow(): void {
  const win = getWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

export function quitApp(): void {
  quitting = true
  app.quit()
}

export function setCloseToTray(enabled: boolean): void {
  closeToTray = enabled
}

export function setCallState(next: CallState): void {
  call = next
  if (!tray) return
  tray.setToolTip(call.inCall ? 'Hertzone: en llamada' : 'Hertzone')
  rebuildMenu()
}

function rebuildMenu(): void {
  if (!tray) return
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: 'Abrir Hertzone', click: showWindow },
    {
      label: 'Ajustes',
      click: () => {
        showWindow()
        send('open-settings')
      }
    }
  ]
  if (call.inCall) {
    items.push(
      { type: 'separator' },
      { label: 'Silenciar micrófono', type: 'checkbox', checked: call.muted, click: () => send('toggle-mute') },
      { label: 'Ensordecer', type: 'checkbox', checked: call.deafened, click: () => send('toggle-deafen') }
    )
  }
  items.push({ type: 'separator' }, { label: 'Salir de Hertzone', click: quitApp })
  tray.setContextMenu(Menu.buildFromTemplate(items))
}

export function createTray(window: () => BrowserWindow | null, onAction: (action: TrayAction) => void): void {
  getWindow = window
  send = onAction
  tray = new Tray(nativeImage.createFromPath(iconPath()))
  tray.setToolTip('Hertzone')
  tray.on('click', showWindow)
  tray.on('double-click', showWindow)
  rebuildMenu()

  // Antes de salir (menú, actualizador, app.quit) la ventana tiene que poder cerrarse de verdad.
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('will-quit', () => {
    tray?.destroy()
    tray = null
  })
}

/** Engancha el cierre de la ventana: con la opción activa se oculta en lugar de cerrarse. */
export function attachCloseToTray(win: BrowserWindow): void {
  // Al apagar o cerrar sesión en Windows no hay que frenar el cierre.
  win.on('query-session-end', () => {
    quitting = true
  })
  win.on('close', (e) => {
    if (quitting || !closeToTray || !tray) return
    e.preventDefault()
    win.hide()
    if (!existsSync(hintFile())) {
      try {
        writeFileSync(hintFile(), '1')
      } catch {
        // Sin el archivo el aviso vuelve a aparecer la próxima vez; no es grave.
      }
      tray.displayBalloon({
        iconType: 'info',
        title: 'Hertzone sigue abierta',
        content: 'Quedó en la bandeja. Para salir, hacé clic derecho en el ícono y elegí "Salir de Hertzone". Podés cambiarlo en Ajustes > Aplicación.'
      })
    }
  })
}
