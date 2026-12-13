import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { listenApi, type ListenState, type QueueItem } from './listenApi'

/** Cola y estado compartidos de un canal de voz, al día por Realtime y con el reloj del servidor. */
export function useListen(channelId: string | null) {
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [state, setState] = useState<ListenState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offset = useRef(0)

  const reload = useCallback(async () => {
    if (!channelId) return
    try {
      const [q, s] = await Promise.all([listenApi.queue(channelId), listenApi.state(channelId)])
      setQueue(q)
      setState(s)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoaded(true)
    }
  }, [channelId])

  useEffect(() => {
    setQueue([])
    setState(null)
    setLoaded(false)
    if (!channelId) return
    void reload()
    const sync = () => void listenApi.clockOffset().then((o) => (offset.current = o)).catch(() => undefined)
    sync()
    const clock = setInterval(sync, 5 * 60_000)
    // Con RLS los DELETE llegan sólo con el id y sin filtro: ante cualquier cambio se vuelve a consultar.
    const channel = supabase
      .channel(`listen-${channelId}-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'listen_state', filter: `channel_id=eq.${channelId}` }, () => void reload())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'listen_queue', filter: `channel_id=eq.${channelId}` }, () => void reload())
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'listen_queue' }, () => void reload())
      .subscribe((status) => status === 'SUBSCRIBED' && void reload())
    return () => {
      clearInterval(clock)
      void supabase.removeChannel(channel)
    }
  }, [channelId, reload])

  const current = state?.current_id ? (queue.find((q) => q.id === state.current_id) ?? null) : null
  const upcoming = queue.filter((q) => q.id !== state?.current_id)

  /** Segundo en el que debería estar el video ahora mismo. */
  const position = useCallback((): number => {
    if (!state) return 0
    if (!state.playing) return state.offset_sec
    const serverNow = Date.now() + offset.current
    return Math.max(0, state.offset_sec + (serverNow - new Date(state.anchor_at).getTime()) / 1000)
  }, [state])

  return { queue, upcoming, current, state, loaded, error, reload, position }
}
