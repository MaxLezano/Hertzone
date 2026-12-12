import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { messagesApi, type Message } from './messagesApi'

/** Mensajes de un canal de texto: últimos 50, más antiguos a pedido y en vivo por Realtime. */
export function useMessages(channelId: string) {
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const current = useRef(channelId)
  current.current = channelId

  const merge = (list: Message[], incoming: Message[]) => {
    const byId = new Map(list.map((m) => [m.id, m]))
    for (const m of incoming) byId.set(m.id, m)
    return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  const load = useCallback(async () => {
    const requested = channelId
    try {
      const rows = await messagesApi.page(requested)
      if (current.current !== requested) return
      setMessages((list) => merge(list ?? [], rows))
      setHasMore(rows.length >= messagesApi.pageSize)
      setError(null)
    } catch (e) {
      if (current.current === requested) setError(errorMessage(e))
    }
  }, [channelId])

  useEffect(() => {
    setMessages(null)
    setError(null)
    setHasMore(true)
    void load()
    const ch = supabase
      .channel(`messages-${channelId}-${uid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
        const m = payload.new as Message
        setMessages((list) => (list ? merge(list, [m]) : list))
      })
      // Los borrados sólo traen el id (RLS): se quita si está en la lista.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const id = (payload.old as { id?: string }).id
        if (id) setMessages((list) => list?.filter((m) => m.id !== id) ?? list)
      })
      .subscribe((status) => {
        // Al reconectar, recuperar lo que llegó mientras tanto.
        if (status === 'SUBSCRIBED') void load()
      })
    return () => void supabase.removeChannel(ch)
  }, [channelId, load])

  const loadOlder = useCallback(async () => {
    const oldest = messages?.[0]
    if (!oldest || loadingOlder || !hasMore) return
    setLoadingOlder(true)
    const requested = channelId
    try {
      const rows = await messagesApi.page(requested, oldest.created_at)
      if (current.current !== requested) return
      setMessages((list) => merge(list ?? [], rows))
      setHasMore(rows.length >= messagesApi.pageSize)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoadingOlder(false)
    }
  }, [messages, loadingOlder, hasMore, channelId])

  /** Agrega o reemplaza un mensaje localmente (el propio, sin esperar a Realtime). */
  const upsertLocal = useCallback((m: Message, replaceId?: string) => {
    setMessages((list) => merge((list ?? []).filter((x) => x.id !== replaceId), [m]))
  }, [])
  const removeLocal = useCallback((id: string) => setMessages((list) => list?.filter((m) => m.id !== id) ?? list), [])

  return { messages, error, hasMore, loadingOlder, loadOlder, upsertLocal, removeLocal, reload: load }
}
