import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { serverApi, type Server } from './serverApi'

export function useServers(userId: string) {
  const [servers, setServers] = useState<Server[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setServers(await serverApi.list())
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
    // Los DELETE no se pueden filtrar ni pasan por RLS: ante cualquier cambio, volvemos a consultar.
    const channel = supabase
      .channel(`my-servers-${userId}-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'servers' }, () => void reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'server_members' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [userId, reload])

  return { servers, loaded, error, reload }
}
