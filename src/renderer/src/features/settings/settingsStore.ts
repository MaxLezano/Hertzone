import { useSyncExternalStore } from 'react'

export type ThemeId = 'medianoche' | 'carbon' | 'aurora' | 'papel'
export type ScreenQuality = 'fluido' | 'nitido' | 'maximo'

export type Settings = {
  theme: ThemeId
  accent: string
  fontScale: number
  reduceMotion: boolean
  audioInputId: string
  audioOutputId: string
  videoInputId: string
  echoCancellation: boolean
  noiseSuppression: boolean
  autoGainControl: boolean
  sounds: boolean
  soundVolume: number
  /** Escuchar la botonera de la estación en las llamadas. */
  soundboard: boolean
  soundboardVolume: number
  /** Escuchar juntos: volumen local (0-100), silenciado para mí y si se ve el video. */
  /** Volumen de la música para mí (0 a 100). Nombre nuevo para que todos arranquen en 100. */
  musicVolume: number
  listenMuted: boolean
  /** Música apagada para mí (no la escucho ni veo el reproductor). */
  listenHidden: boolean
  /** Reproductor minimizado: sólo queda la fila con el volumen. */
  listenMinimized: boolean
  /** Tarjetas de los participantes en la llamada (false = sólo pantallas y cámaras). */
  stageParticipants: boolean
  /** Llamada ampliada: sin la columna de gente ni la tira de canales. */
  callWide: boolean
  screenQuality: ScreenQuality
  shareSystemAudio: boolean
  globalShortcuts: boolean
  /** Tecla virtual de Windows para pulsar para hablar (V por defecto). */
  pttKey: number
  /** Ya hizo la prueba de micrófono y salida antes de su primera llamada. */
  audioChecked: boolean
  /** Al cerrar la ventana, Hertzone sigue abierta en la bandeja (se sale desde su menú). */
  closeToTray: boolean
}

export const ACCENTS = [
  { id: 'senal', name: 'Brasa', color: '#FF8A2A', ink: '#1A0D02' },
  { id: 'marea', name: 'Marea', color: '#2EC4B6', ink: '#04201D' },
  { id: 'lima', name: 'Lima', color: '#A3E635', ink: '#142004' },
  { id: 'coral', name: 'Coral', color: '#FF5E7E', ink: '#25060D' },
  { id: 'cielo', name: 'Cielo', color: '#4EA8FF', ink: '#04172B' },
  { id: 'lavanda', name: 'Lavanda', color: '#B18CFF', ink: '#170A33' }
] as const

export const THEMES: { id: ThemeId; name: string; preview: [string, string, string] }[] = [
  { id: 'medianoche', name: 'Brasa', preview: ['#0C0B0A', '#1A1817', '#2C2926'] },
  { id: 'carbon', name: 'Carbón', preview: ['#0C0C0D', '#161617', '#222224'] },
  { id: 'aurora', name: 'Aurora', preview: ['#0E0B1A', '#181329', '#241D3A'] },
  { id: 'papel', name: 'Papel', preview: ['#EFEAE3', '#FFFDFA', '#E4DDD3'] }
]

const DEFAULTS: Settings = {
  theme: 'medianoche',
  accent: ACCENTS[0].color,
  fontScale: 1,
  reduceMotion: false,
  audioInputId: '',
  audioOutputId: '',
  videoInputId: '',
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  sounds: true,
  soundVolume: 0.6,
  soundboard: true,
  soundboardVolume: 0.7,
  musicVolume: 100,
  listenMuted: false,
  listenHidden: false,
  listenMinimized: false,
  stageParticipants: true,
  callWide: false,
  screenQuality: 'nitido',
  shareSystemAudio: true,
  globalShortcuts: true,
  pttKey: 0x56,
  audioChecked: false,
  closeToTray: true
}

const KEY = 'hertzone.settings.v1'

function load(): Settings {
  try {
    const saved = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) }
    // Acento anterior a la paleta actual.
    if (saved.accent === '#FF8A3D' || saved.accent === '#FF9A3C') saved.accent = ACCENTS[0].color
    return saved
  } catch {
    return DEFAULTS
  }
}

let state = load()
const listeners = new Set<() => void>()

export const settingsStore = {
  get: () => state,
  set(patch: Partial<Settings>) {
    state = { ...state, ...patch }
    localStorage.setItem(KEY, JSON.stringify(state))
    listeners.forEach((l) => l())
  },
  reset() {
    this.set(DEFAULTS)
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get)
}

export const accentInk = (color: string) => ACCENTS.find((a) => a.color === color)?.ink ?? '#0B0B0B'

/** Aplica tema, acento, escala de fuente y movimiento reducido al documento. */
export function applySettingsToDocument(s: Settings) {
  const root = document.documentElement
  root.dataset.theme = s.theme
  root.dataset.reduceMotion = String(s.reduceMotion)
  root.style.setProperty('--accent', s.accent)
  root.style.setProperty('--accent-ink', accentInk(s.accent))
  root.style.fontSize = `${16 * s.fontScale}px`
}
