import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { app, type WebContents } from 'electron'

/**
 * Audio de la PC para compartir pantalla, SIN el audio de Hertzone (voces de la llamada).
 * Usa hz-loopback.exe (native/loopback), que captura todo el sistema excluyendo nuestro
 * árbol de procesos con la API de process loopback de Windows 10 2004+.
 */
let helper: ChildProcessWithoutNullStreams | null = null

const helperPath = () =>
  app.isPackaged ? join(process.resourcesPath, 'hz-loopback.exe') : join(__dirname, '../../resources/hz-loopback.exe')

export function startSystemAudio(target: WebContents): void {
  stopSystemAudio()
  if (process.platform !== 'win32') throw new Error('El audio de la PC sólo está disponible en Windows.')
  const build = Number(release().split('.')[2] ?? 0)
  if (build < 19041) throw new Error('Compartir el audio de la PC requiere Windows 10 versión 2004 o más nueva.')
  const exe = helperPath()
  if (!existsSync(exe)) throw new Error('Falta el componente de audio (hz-loopback.exe). Ejecuta npm run native.')

  const child = spawn(exe, [String(process.pid)], { windowsHide: true })
  helper = child
  child.stdout.on('data', (chunk: Buffer) => {
    if (!target.isDestroyed()) target.send('sysaudio:data', chunk)
  })
  child.stderr.on('data', (d: Buffer) => console.log(String(d).trim()))
  child.on('exit', (code) => {
    if (helper === child) helper = null
    if (code && !target.isDestroyed()) target.send('sysaudio:ended', `El audio de la PC se detuvo (código ${code}).`)
  })
  child.on('error', (e) => {
    if (helper === child) helper = null
    if (!target.isDestroyed()) target.send('sysaudio:ended', e.message)
  })
}

export function stopSystemAudio(): void {
  const child = helper
  helper = null
  if (!child) return
  child.stdin.end() // el helper sale solo al cerrarse su stdin
  setTimeout(() => !child.killed && child.exitCode === null && child.kill(), 1000)
}
