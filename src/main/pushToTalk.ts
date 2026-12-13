import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, type WebContents } from 'electron'

/**
 * Pulsar para hablar global: hz-keys.exe (native/keys) escucha la tecla elegida con ganchos de
 * bajo nivel de Windows, así funciona aunque el foco esté en un juego. Se lanza sólo mientras
 * hace falta (en una llamada con pulsar para hablar o al elegir la tecla) y nunca bloquea la tecla.
 */
let helper: ChildProcessWithoutNullStreams | null = null
let target: WebContents | null = null
let watchedVk = 0
let pendingCapture: ((vk: number | null) => void) | null = null
let buffer = ''

const helperPath = () =>
  app.isPackaged ? join(process.resourcesPath, 'hz-keys.exe') : join(__dirname, '../../resources/hz-keys.exe')

export const pushToTalkAvailable = (): boolean => process.platform === 'win32' && existsSync(helperPath())

function ensureHelper(): ChildProcessWithoutNullStreams | null {
  if (helper) return helper
  if (!pushToTalkAvailable()) return null
  const child = spawn(helperPath(), [], { windowsHide: true })
  helper = child
  buffer = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      handleLine(line)
    }
  })
  child.stderr.on('data', (d: Buffer) => console.log(String(d).trim()))
  const gone = () => {
    if (helper !== child) return
    helper = null
    finishCapture(null)
    if (target && !target.isDestroyed()) target.send('ptt:state', 'up')
  }
  child.on('exit', gone)
  child.on('error', gone)
  return child
}

function handleLine(line: string): void {
  if (line === 'down' || line === 'up') {
    if (target && !target.isDestroyed()) target.send('ptt:state', line)
  } else if (line.startsWith('key ')) {
    finishCapture(Number(line.slice(4)) || null)
  } else if (line === 'cancel') {
    finishCapture(null)
  }
}

function finishCapture(vk: number | null): void {
  const done = pendingCapture
  pendingCapture = null
  done?.(vk)
  // Si sólo se lanzó para capturar, se apaga.
  if (!watchedVk) stopHelper()
}

function stopHelper(): void {
  const child = helper
  helper = null
  if (!child) return
  child.stdin.end() // sale solo al cerrarse su stdin
  setTimeout(() => child.exitCode === null && !child.killed && child.kill(), 1000)
}

/** Vigila esa tecla virtual (0 = dejar de vigilar). Devuelve false si el helper no está disponible. */
export function watchPushToTalk(sender: WebContents, vk: number): boolean {
  target = sender
  watchedVk = Number.isInteger(vk) && vk > 0 && vk < 256 ? vk : 0
  if (!watchedVk) {
    if (pendingCapture) helper?.stdin.write('watch 0\n')
    else stopHelper()
    return true
  }
  const child = ensureHelper()
  if (!child) return false
  child.stdin.write(`watch ${watchedVk}\n`)
  return true
}

/** Espera la próxima tecla o botón del mouse que se apriete (Escape cancela). */
export function capturePushToTalkKey(sender: WebContents): Promise<number | null> {
  target = sender
  // Una captura anterior sin terminar se resuelve vacía (sin apagar el helper).
  const previous = pendingCapture
  pendingCapture = null
  previous?.(null)
  const child = ensureHelper()
  if (!child) return Promise.resolve(null)
  return new Promise((resolve) => {
    pendingCapture = resolve
    child.stdin.write('capture\n')
  })
}

export function stopPushToTalk(): void {
  watchedVk = 0
  finishCapture(null)
  stopHelper()
}
