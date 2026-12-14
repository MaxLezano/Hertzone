import { useSyncExternalStore } from 'react'
import { settingsStore } from '@/features/settings/settingsStore'
import { soundApi } from './soundApi'

/** Topic de LiveKit con el que se disparan los sonidos de la botonera. */
export const SOUND_TOPIC = 'hz-sound'
/** Espera mínima entre dos sonidos de la misma persona. */
export const SOUND_COOLDOWN_MS = 1500
const MAX_PLAYING = 3

let ac: AudioContext | null = null
let sinkId = ''
const buffers = new Map<string, Promise<AudioBuffer>>()
const playing: AudioBufferSourceNode[] = []

function context(): AudioContext {
  if (!ac) ac = new AudioContext()
  const wanted = settingsStore.get().audioOutputId
  const withSink = ac as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  if (wanted !== sinkId && withSink.setSinkId) {
    sinkId = wanted
    void withSink.setSinkId(wanted === 'default' ? '' : wanted).catch(() => undefined)
  }
  return ac
}

export function loadClip(path: string): Promise<AudioBuffer> {
  let p = buffers.get(path)
  if (!p) {
    p = soundApi.download(path).then((data) => context().decodeAudioData(data))
    p.catch(() => buffers.delete(path))
    buffers.set(path, p)
  }
  return p
}

/** Reproduce un clip. `gain` multiplica el volumen de la botonera (por ejemplo, el volumen de quien lo mandó). */
export async function playClip(path: string, { gain = 1, preview = false } = {}): Promise<AudioBufferSourceNode | null> {
  const s = settingsStore.get()
  if (!preview && !s.soundboard) return null
  const buffer = await loadClip(path)
  const a = context()
  if (a.state === 'suspended') await a.resume()
  const src = a.createBufferSource()
  src.buffer = buffer
  const g = a.createGain()
  g.gain.value = Math.max(0, Math.min(1, s.soundboardVolume * gain))
  src.connect(g).connect(a.destination)
  playing.push(src)
  while (playing.length > MAX_PLAYING) playing.shift()?.stop()
  src.onended = () => {
    const i = playing.indexOf(src)
    if (i >= 0) playing.splice(i, 1)
  }
  src.start()
  return src
}

export const stopAllClips = () => playing.splice(0).forEach((s) => s.stop())

// ─── Quién mandó el último sonido (para mostrarlo en su tarjeta) ─────────────

type Recent = { name: string; at: number }
let recent = new Map<string, Recent>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

// ─── Un sonido por vez en la llamada ─────────────────────────────────────────

/** Sonido que está sonando ahora en la llamada (de cualquiera), con su id y hasta cuándo suena. */
export type NowPlaying = { id: string; name: string; identity: string; at: number; until: number }
let now: NowPlaying | null = null
let nowTimer: ReturnType<typeof setTimeout> | null = null

/** Margen para la demora de la red: lo que llega justo al terminar el anterior no se descarta. */
const OVERLAP_SLACK_MS = 250

/** ¿Hay un sonido sonando? Mientras tanto no se manda ni se reproduce otro. */
export const soundBusy = () => !!now && Date.now() < now.until - OVERLAP_SLACK_MS

export function useNowPlaying(): NowPlaying | null {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => now
  )
}

export function markSoundFrom(identity: string, name: string, durationMs: number, id = '') {
  const at = Date.now()
  recent = new Map(recent).set(identity, { name, at })
  now = { id, name, identity, at, until: at + durationMs }
  if (nowTimer) clearTimeout(nowTimer)
  nowTimer = setTimeout(() => {
    now = null
    emit()
  }, durationMs)
  emit()
  setTimeout(() => {
    if (recent.get(identity)?.at !== at) return
    recent = new Map(recent)
    recent.delete(identity)
    emit()
  }, Math.max(1800, durationMs))
}

export function useRecentSound(identity: string): string | null {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => recent.get(identity)?.name ?? null
  )
}
