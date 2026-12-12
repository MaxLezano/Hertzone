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
  screenQuality: ScreenQuality
  shareSystemAudio: boolean
  globalShortcuts: boolean
}

export const ACCENTS = [
  { id: 'senal', name: 'Señal', color: '#FF9A3C', ink: '#1A0E03' },
  { id: 'marea', name: 'Marea', color: '#2EC4B6', ink: '#04201D' },
  { id: 'lima', name: 'Lima', color: '#A3E635', ink: '#142004' },
  { id: 'coral', name: 'Coral', color: '#FF5E7E', ink: '#25060D' },
  { id: 'cielo', name: 'Cielo', color: '#4EA8FF', ink: '#04172B' },
  { id: 'lavanda', name: 'Lavanda', color: '#B18CFF', ink: '#170A33' }
] as const

export const THEMES: { id: ThemeId; name: string; preview: [string, string, string] }[] = [
  { id: 'medianoche', name: 'Medianoche', preview: ['#0B1017', '#141B25', '#1E2733'] },
  { id: 'carbon', name: 'Carbón', preview: ['#0C0C0D', '#161617', '#222224'] },
  { id: 'aurora', name: 'Aurora', preview: ['#0E0B1A', '#181329', '#241D3A'] },
  { id: 'papel', name: 'Papel', preview: ['#EEF0F3', '#FFFFFF', '#E3E7EC'] }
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
  screenQuality: 'nitido',
  shareSystemAudio: true,
  globalShortcuts: true
}

const KEY = 'hertzone.settings.v1'

function load(): Settings {
  try {
    const saved = { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) }
    // Acento anterior a la paleta actual.
    if (saved.accent === '#FF8A3D') saved.accent = ACCENTS[0].color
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
