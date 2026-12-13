import { useEffect, useState } from 'react'
import { ConnectionQuality, RoomEvent, type Participant, type Room, type Track } from 'livekit-client'

/** Atributo del participante donde cada uno publica su latencia (ms) con el servidor de voz. */
export const PING_ATTR = 'ping'

const INTERVAL_MS = 4000
/** Publicar aunque no cambie, para que el dato no quede viejo. */
const REFRESH_MS = 30000

/** Tiempo de ida y vuelta del par ICE activo (o del RTCP del emisor), en ms. */
function rttFrom(report: RTCStatsReport): number | null {
  let selected: number | null = null
  let nominated: number | null = null
  let rtcp: number | null = null
  report.forEach((s) => {
    if (s.type === 'transport' && s.selectedCandidatePairId) {
      const pair = report.get(s.selectedCandidatePairId)
      if (typeof pair?.currentRoundTripTime === 'number') selected = pair.currentRoundTripTime
    } else if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded' && typeof s.currentRoundTripTime === 'number') {
      nominated = s.currentRoundTripTime
    } else if (s.type === 'remote-inbound-rtp' && typeof s.roundTripTime === 'number') {
      rtcp = s.roundTripTime
    }
  })
  const seconds = selected ?? nominated ?? rtcp
  return seconds === null ? null : Math.round(seconds * 1000)
}

/**
 * Mide la latencia con el servidor de LiveKit a partir de las estadísticas WebRTC.
 * Usa primero una pista propia (conexión de envío) y, si no hay, una recibida.
 */
export async function measureRtt(room: Room): Promise<number | null> {
  const tracks: Track[] = []
  room.localParticipant.trackPublications.forEach((p) => p.track && tracks.push(p.track))
  room.remoteParticipants.forEach((rp) => rp.trackPublications.forEach((p) => p.track && tracks.push(p.track)))
  for (const track of tracks) {
    try {
      const report = await track.getRTCStatsReport()
      const rtt = report ? rttFrom(report) : null
      if (rtt !== null) return rtt
    } catch {
      // pista que se está cerrando: probamos con la siguiente
    }
  }
  return null
}

/** Mide cada pocos segundos y publica el valor cuando cambia de forma apreciable. */
export function startPingReporter(room: Room): () => void {
  let last: number | null = null
  let lastAt = 0
  let stopped = false
  const tick = async () => {
    const rtt = await measureRtt(room)
    if (stopped || rtt === null || room.state !== 'connected') return
    const changed = last === null || Math.abs(rtt - last) >= Math.max(8, last * 0.15)
    if (!changed && Date.now() - lastAt < REFRESH_MS) return
    last = rtt
    lastAt = Date.now()
    await room.localParticipant.setAttributes({ [PING_ATTR]: String(rtt) }).catch(() => undefined)
  }
  const first = setTimeout(() => void tick(), 1500)
  const timer = setInterval(() => void tick(), INTERVAL_MS)
  return () => {
    stopped = true
    clearTimeout(first)
    clearInterval(timer)
  }
}

export const pingOf = (p: Participant): number | null => {
  const n = Number(p.attributes?.[PING_ATTR])
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Nivel de 0 a 3 combinando la latencia con la calidad que informa LiveKit (pérdida, jitter). */
export function signalLevel(ping: number | null, quality?: ConnectionQuality): number {
  if (quality === ConnectionQuality.Lost) return 0
  const byQuality =
    quality === ConnectionQuality.Excellent ? 3 : quality === ConnectionQuality.Good ? 2 : quality === ConnectionQuality.Poor ? 1 : 3
  const byPing = ping === null ? 3 : ping <= 80 ? 3 : ping <= 160 ? 2 : 1
  const level = Math.min(byQuality, byPing)
  return ping === null && (quality === undefined || quality === ConnectionQuality.Unknown) ? 0 : level
}

export const SIGNAL_LABEL = ['Sin datos', 'Conexión débil', 'Conexión aceptable', 'Conexión buena']

/** Latencia de cada participante de la llamada, por identidad (id de usuario). */
export function useRoomPings(room: Room | undefined): Map<string, number> {
  const [pings, setPings] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    if (!room) return setPings(new Map())
    const read = () => {
      const m = new Map<string, number>()
      const all: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()]
      for (const p of all) {
        const ms = pingOf(p)
        if (ms !== null) m.set(p.identity, ms)
      }
      setPings((prev) => (prev.size === m.size && [...m].every(([k, v]) => prev.get(k) === v) ? prev : m))
    }
    read()
    room
      .on(RoomEvent.ParticipantAttributesChanged, read)
      .on(RoomEvent.ParticipantConnected, read)
      .on(RoomEvent.ParticipantDisconnected, read)
      .on(RoomEvent.Connected, read)
    return () => {
      room
        .off(RoomEvent.ParticipantAttributesChanged, read)
        .off(RoomEvent.ParticipantConnected, read)
        .off(RoomEvent.ParticipantDisconnected, read)
        .off(RoomEvent.Connected, read)
    }
  }, [room])
  return pings
}
