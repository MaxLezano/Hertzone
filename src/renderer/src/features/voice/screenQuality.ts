import { VideoPreset, type TrackPublishOptions } from 'livekit-client'
import type { ScreenQuality } from '@/features/settings/settingsStore'

type Quality = {
  label: string
  detail: string
  /** Para qué conviene (se muestra debajo de la resolución). */
  use: string
  maxHeight: number
  fps: number
  /** Bits por píxel y cuadro: define el bitrate según la resolución real del monitor. */
  bpp: number
  hint: 'detail' | 'motion'
}

export const SCREEN_QUALITY: Record<ScreenQuality, Quality> = {
  fluido: { label: 'Fluido', detail: '720p · 30 fps', use: 'Para conexiones lentas', maxHeight: 720, fps: 30, bpp: 0.07, hint: 'motion' },
  nitido: { label: 'Nítido', detail: '1080p · 30 fps', use: 'Ideal para texto y código', maxHeight: 1080, fps: 30, bpp: 0.08, hint: 'detail' },
  maximo: { label: 'Máximo', detail: 'Hasta 1440p · 60 fps', use: 'Ideal para juegos', maxHeight: 1440, fps: 60, bpp: 0.06, hint: 'motion' }
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/**
 * Captura y codificación de la pantalla.
 * - Respeta la proporción real del monitor (16:9, 21:9, 32:9…): pedir 1920x1080 fijo en un
 *   ultrapanorámico achica la imagen y se ve borrosa.
 * - El bitrate sale de la resolución y los cuadros reales (no uno fijo para todo).
 * - Además de la imagen completa se manda una capa a la mitad de resolución: si a alguien no
 *   le alcanza la conexión, el servidor le pasa esa en vez de cortarle el video a saltos.
 * - En movimiento (juegos) se cuida la fluidez y, si falta ancho de banda o procesador, baja
 *   la resolución; en texto se cuida la nitidez y, si falta, bajan los cuadros.
 * Codec VP8: en las pruebas, con codificación por software (lo normal en Electron en Windows),
 * fue el que sostuvo 1080p a más cuadros; VP9 y AV1 rindieron bastante menos.
 */
export function captureSettings(quality: ScreenQuality) {
  const q = SCREEN_QUALITY[quality]
  const dpr = window.devicePixelRatio || 1
  const nativeW = Math.round(window.screen.width * dpr)
  const nativeH = Math.round(window.screen.height * dpr)
  const height = Math.min(q.maxHeight, nativeH)
  const width = even((height * nativeW) / nativeH)
  const bitrate = Math.round(Math.min(14_000_000, Math.max(1_500_000, width * height * q.fps * q.bpp)))
  const low = new VideoPreset(even(width / 2), even(height / 2), Math.max(500_000, Math.round(bitrate / 4)), Math.min(30, q.fps))
  const publish: TrackPublishOptions = {
    videoCodec: 'vp8',
    screenShareEncoding: { maxBitrate: bitrate, maxFramerate: q.fps, priority: 'high' },
    screenShareSimulcastLayers: [low],
    degradationPreference: q.hint === 'motion' ? 'maintain-framerate' : 'maintain-resolution'
  }
  return {
    resolution: { width, height, frameRate: q.fps },
    contentHint: q.hint,
    publish
  }
}
