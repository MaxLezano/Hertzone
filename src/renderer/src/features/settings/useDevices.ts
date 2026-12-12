import { useEffect, useState } from 'react'

/** Lista de dispositivos de un tipo; pide permiso una vez para obtener los nombres. */
export function useDevices(kind: MediaDeviceKind) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const all = await navigator.mediaDevices.enumerateDevices()
      if (!cancelled) setDevices(all.filter((d) => d.kind === kind && d.deviceId !== 'communications'))
    }
    const ensureLabels = async () => {
      const all = await navigator.mediaDevices.enumerateDevices()
      if (all.some((d) => d.kind === kind && !d.label) && kind !== 'audiooutput') {
        const stream = await navigator.mediaDevices
          .getUserMedia(kind === 'videoinput' ? { video: true } : { audio: true })
          .catch(() => null)
        stream?.getTracks().forEach((t) => t.stop())
      }
      await load()
    }
    void ensureLabels()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => {
      cancelled = true
      navigator.mediaDevices.removeEventListener('devicechange', load)
    }
  }, [kind])

  return devices
}
