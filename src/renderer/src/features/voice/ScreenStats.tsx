import { useEffect, useState, type RefObject } from 'react'
import { LocalVideoTrack, RemoteVideoTrack, type Track } from 'livekit-client'

type Stats = { height: number; fps: number; mbps: number | null; limit: string | null }

const LIMITS: Record<string, string> = {
  bandwidth: 'Tu conexión no alcanza para enviar más calidad.',
  cpu: 'Tu procesador no da abasto: probá con "Fluido" o cerrá programas.',
  other: 'La calidad de envío está limitada.'
}

const PERIOD_MS = 2000

/**
 * Calidad real de una pantalla compartida, medida en el video que se ve en la tarjeta:
 * resolución y cuadros por segundo dibujados (no los pedidos). Para las pantallas de los demás
 * suma los Mbps que llegan; para la propia, los que salen y si la limita la conexión o el
 * procesador (sólo si alguien la está mirando: sin espectadores no se envía nada).
 */
export function ScreenStats({ track, tile }: { track: Track | undefined; tile: RefObject<HTMLElement | null> }) {
  const [stats, setStats] = useState<Stats | null>(null)

  useEffect(() => {
    setStats(null)
    if (!(track instanceof RemoteVideoTrack) && !(track instanceof LocalVideoTrack)) return
    let alive = true
    let frames = 0
    let video: HTMLVideoElement | null = null
    let handle = 0

    // Cuenta los cuadros que el video realmente dibuja.
    const onFrame = () => {
      frames++
      if (video && alive) handle = video.requestVideoFrameCallback(onFrame)
    }
    const watch = () => {
      const v = tile.current?.querySelector('video') ?? null
      if (v === video) return
      if (video) video.cancelVideoFrameCallback(handle)
      video = v
      if (video) handle = video.requestVideoFrameCallback(onFrame)
    }

    let prevBytes: { bytes: number; at: number } | null = null
    let last = performance.now()
    const read = async () => {
      watch()
      const at = performance.now()
      const fps = Math.round((frames * 1000) / Math.max(1, at - last))
      frames = 0
      last = at
      let bytes: number | null = null
      let limit: string | null = null
      if (track instanceof RemoteVideoTrack) {
        bytes = (await track.getReceiverStats())?.bytesReceived ?? null
      } else {
        const layers = await track.getSenderStats()
        const sending = layers.filter((l) => (l.framesPerSecond ?? 0) > 0)
        if (sending.length) {
          bytes = layers.reduce((n, l) => n + (l.bytesSent ?? 0), 0)
          const top = sending.reduce((a, b) => ((b.frameHeight ?? 0) > (a.frameHeight ?? 0) ? b : a))
          const r = top.qualityLimitationReason
          limit = r && r !== 'none' ? (LIMITS[r] ?? LIMITS.other) : null
        }
      }
      let mbps: number | null = null
      if (bytes !== null) {
        if (prevBytes && at > prevBytes.at) mbps = Math.max(0, ((bytes - prevBytes.bytes) * 8) / ((at - prevBytes.at) / 1000) / 1e6)
        prevBytes = { bytes, at }
      } else prevBytes = null
      if (alive) setStats({ height: video?.videoHeight ?? 0, fps, mbps, limit })
    }

    watch()
    const t = setInterval(() => void read().catch(() => undefined), PERIOD_MS)
    return () => {
      alive = false
      clearInterval(t)
      if (video) video.cancelVideoFrameCallback(handle)
    }
  }, [track, tile])

  if (!stats || !stats.height) return null
  const local = track instanceof LocalVideoTrack
  const sendNote = local && stats.mbps === null ? ' Nadie la está mirando todavía: no se envía nada.' : ''
  const tip =
    `${local ? 'Tu pantalla se ve' : 'Se ve'} a ${stats.height}p y ${stats.fps} cuadros por segundo` +
    (stats.mbps !== null ? `, ${stats.mbps.toFixed(1)} Mbps ${local ? 'enviados' : 'recibidos'}.` : '.') +
    (stats.limit ? ` ${stats.limit}` : '') +
    sendNote
  return (
    <span className={`chip screen-stats ${stats.limit ? 'limited' : ''}`} data-tip={tip} aria-label={tip} role="img">
      {stats.height}p · {stats.fps} fps{stats.mbps !== null ? ` · ${stats.mbps.toFixed(1)} Mbps` : ''}
    </span>
  )
}
