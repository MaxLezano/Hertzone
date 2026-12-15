import { useSyncExternalStore } from 'react'
import { Track, type RemoteTrackPublication } from 'livekit-client'

/**
 * Pantallas ajenas que cada uno eligió ver. Como en las transmisiones de otras apps, una pantalla
 * compartida no se recibe hasta tocar "Ver": así no gasta bajada ni tráfico del servidor de voz
 * para quien no la mira. Se identifica por el sid de la publicación (si la vuelve a compartir,
 * hay que tocar "Ver" de nuevo).
 */
const watching = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const screenWatch = {
  watch(pub: RemoteTrackPublication) {
    watching.add(pub.trackSid)
    emit()
    pub.setSubscribed(true)
  },
  stop(pub: RemoteTrackPublication) {
    watching.delete(pub.trackSid)
    emit()
    pub.setSubscribed(false)
  },
  clear() {
    watching.clear()
    emit()
  },
  /** Corta la suscripción automática a una pantalla que nadie pidió ver. */
  gate(pub: RemoteTrackPublication) {
    if (pub.source === Track.Source.ScreenShare && !watching.has(pub.trackSid) && pub.isDesired) pub.setSubscribed(false)
  }
}

export function useWatchingScreen(sid: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => !!sid && watching.has(sid))
}
