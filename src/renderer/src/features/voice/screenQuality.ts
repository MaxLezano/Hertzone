import type { ScreenQuality } from '@/features/settings/settingsStore'

type Quality = { label: string; detail: string; maxHeight: number; fps: number; bitrate: number; hint: 'detail' | 'motion' }

export const SCREEN_QUALITY: Record<ScreenQuality, Quality> = {
  fluido: { label: 'Fluido', detail: '720p · 30 fps', maxHeight: 720, fps: 30, bitrate: 2_500_000, hint: 'motion' },
  nitido: { label: 'Nítido', detail: '1080p · 30 fps', maxHeight: 1080, fps: 30, bitrate: 4_500_000, hint: 'detail' },
  maximo: { label: 'Máximo', detail: 'Nativa · 60 fps', maxHeight: 1440, fps: 60, bitrate: 8_000_000, hint: 'motion' }
}

/**
 * Resolución de captura respetando la proporción real del monitor (16:9, 21:9, 32:9…).
 * Pedir 1920x1080 fijo en un ultrapanorámico achica la imagen y luego se ve borrosa.
 */
export function captureSettings(quality: ScreenQuality) {
  const q = SCREEN_QUALITY[quality]
  const dpr = window.devicePixelRatio || 1
  const nativeW = Math.round(window.screen.width * dpr)
  const nativeH = Math.round(window.screen.height * dpr)
  const height = Math.min(q.maxHeight, nativeH)
  const width = Math.round((height * nativeW) / nativeH / 2) * 2
  return {
    resolution: { width, height, frameRate: q.fps },
    contentHint: q.hint,
    encoding: { maxBitrate: q.bitrate, maxFramerate: q.fps }
  }
}
