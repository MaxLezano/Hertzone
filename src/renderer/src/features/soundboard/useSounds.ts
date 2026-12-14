import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { soundApi, type StationSound } from './soundApi'

/** Sonidos de una estación, al día por Realtime. */
export function useSounds(serverId: string | null) {
  const [sounds, setSounds] = useState<StationSound[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!serverId) return
    try {
      setSounds(await soundApi.list(serverId))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoaded(true)
    }
  }, [serverId])

  useEffect(() => {
    setSounds([])
    setLoaded(false)
    if (!serverId) return
    void reload()
    // Con RLS los DELETE llegan sólo con el id y sin filtro: ante cualquier cambio se vuelve a consultar.
    const channel = supabase
      .channel(`sounds-${serverId}-${uid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'station_sounds', filter: `server_id=eq.${serverId}` }, () => void reload())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'station_sounds' }, () => void reload())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'station_sounds', filter: `server_id=eq.${serverId}` }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [serverId, reload])

  return { sounds, loaded, error, reload }
}
