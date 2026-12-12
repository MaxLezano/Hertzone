import { contextBridge, ipcRenderer } from 'electron'
import type { UpdateState } from '../main/updater'

export type ScreenSource = { id: string; name: string; kind: 'screen' | 'window'; thumbnail: string; icon: string | null }
export type { UpdateState }
export type ShortcutAction = 'toggle-mute' | 'toggle-deafen'

const listen = <T>(channel: string, cb: (value: T) => void): (() => void) => {
  const listener = (_e: unknown, value: T) => cb(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  /** Audio de la PC sin el de Hertzone (PCM s16le, 48 kHz, estéreo). */
  sysAudio: {
    start: (): Promise<void> => ipcRenderer.invoke('sysaudio:start'),
    stop: (): Promise<void> => ipcRenderer.invoke('sysaudio:stop'),
    onData: (cb: (chunk: Uint8Array) => void) => listen('sysaudio:data', cb),
    onEnded: (cb: (reason: string) => void) => listen('sysaudio:ended', cb)
  },
  window: {
    minimize: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: (): Promise<boolean> => ipcRenderer.invoke('window:toggle-maximize'),
    close: (): Promise<void> => ipcRenderer.invoke('window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
    flash: (): Promise<void> => ipcRenderer.invoke('window:flash'),
    onMaximized: (cb: (maximized: boolean) => void) => listen('window:maximized', cb)
  },
  auth: {
    redirectUrl: (): Promise<string> => ipcRenderer.invoke('auth:redirect-url'),
    /** Abre el navegador y resuelve con el código OAuth cuando vuelve al callback local. */
    open: (url: string): Promise<string> => ipcRenderer.invoke('auth:open', url)
  },
  deepLink: {
    takePending: (): Promise<string | null> => ipcRenderer.invoke('deeplink:take-pending'),
    consumed: (): Promise<void> => ipcRenderer.invoke('deeplink:consumed'),
    onLink: (cb: (url: string) => void) => listen('deeplink', cb)
  },
  screen: {
    listSources: (): Promise<ScreenSource[]> => ipcRenderer.invoke('screen:list-sources'),
    selectSource: (id: string): Promise<void> => ipcRenderer.invoke('screen:select-source', id)
  },
  update: {
    version: (): Promise<string> => ipcRenderer.invoke('app:version'),
    getState: (): Promise<UpdateState> => ipcRenderer.invoke('update:get-state'),
    check: (): Promise<void> => ipcRenderer.invoke('update:check'),
    /** Cierra Hertzone, instala en silencio y la vuelve a abrir. */
    install: (): Promise<void> => ipcRenderer.invoke('update:install'),
    onState: (cb: (state: UpdateState) => void) => listen('update:state', cb)
  },
  shortcuts: {
    setEnabled: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke('shortcuts:set-enabled', enabled),
    onShortcut: (cb: (action: ShortcutAction) => void) => listen('shortcut', cb)
  }
}

export type HertzoneApi = typeof api

contextBridge.exposeInMainWorld('hertzone', api)
