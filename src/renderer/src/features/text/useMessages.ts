import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { messagesApi, type Message, type Reaction, type ReactionKind } from './messagesApi'

type ReactionRow = Reaction & { message_id: string }

const sameReaction = (a: Reaction, b: Reaction) => a.user_id === b.user_id && a.kind === b.kind

/**
 * Mensajes de un canal de texto: últimos 50, más antiguos a pedido y en vivo por Realtime
 * (nuevos, editados, borrados y reacciones). También trae los mensajes citados que no están cargados.
 */
export function useMessages(channelId: string, userId: string) {
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  /** Citados fuera de la lista cargada (null: ya no existe). */
  const [quoted, setQuoted] = useState<Record<string, Message | null>>({})
  const current = useRef(channelId)
  current.current = channelId
  const requestedQuotes = useRef(new Set<string>())

  /** Une por id; lo que llega de la base sin reacciones conserva las que ya había. */
  const merge = (list: Message[], incoming: Message[]) => {
    const byId = new Map(list.map((m) => [m.id, m]))
    for (const m of incoming) {
      const prev = byId.get(m.id)
      byId.set(m.id, { ...m, reactions: m.reactions ?? prev?.reactions ?? [] })
    }
    return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at))
  }

  const patchReactions = (messageId: string, fn: (r: Reaction[]) => Reaction[]) =>
    setMessages((list) => list?.map((m) => (m.id === messageId ? { ...m, reactions: fn(m.reactions) } : m)) ?? list)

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
    setQuoted({})
    requestedQuotes.current = new Set()
    void load()
    const ch = supabase
      .channel(`messages-${channelId}-${uid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
        const m = { ...(payload.new as Message), reactions: [] }
        setMessages((list) => (list ? merge(list, [m]) : list))
      })
      // Ediciones (y respuestas cuyo original se borró): se reemplaza el cuerpo, se conservan las reacciones.
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` }, (payload) => {
        const { reactions: _, ...m } = payload.new as Message
        setMessages((list) => (list ? merge(list, [m as Message]) : list))
      })
      // Los borrados sólo traen el id (RLS): se quita si está en la lista.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, (payload) => {
        const id = (payload.old as { id?: string }).id
        if (id) setMessages((list) => list?.filter((m) => m.id !== id) ?? list)
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions', filter: `channel_id=eq.${channelId}` }, (payload) => {
        const r = payload.new as ReactionRow
        const reaction: Reaction = { user_id: r.user_id, kind: r.kind }
        patchReactions(r.message_id, (list) => (list.some((x) => sameReaction(x, reaction)) ? list : [...list, reaction]))
      })
      // Igual que los mensajes: el borrado trae sólo la clave (mensaje, persona, tipo).
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'message_reactions' }, (payload) => {
        const r = payload.old as Partial<ReactionRow>
        if (r.message_id && r.user_id && r.kind) {
          const reaction = { user_id: r.user_id, kind: r.kind }
          patchReactions(r.message_id, (list) => list.filter((x) => !sameReaction(x, reaction)))
        }
      })
      .subscribe((status) => {
        // Al reconectar, recuperar lo que llegó mientras tanto.
        if (status === 'SUBSCRIBED') void load()
      })
    return () => void supabase.removeChannel(ch)
  }, [channelId, load])

  // Citados que no están en la lista: se piden una sola vez, agrupados.
  useEffect(() => {
    if (!messages) return
    const loaded = new Set(messages.map((m) => m.id))
    const missing = [
      ...new Set(messages.map((m) => m.reply_to).filter((id): id is string => !!id && !loaded.has(id) && !requestedQuotes.current.has(id)))
    ]
    if (!missing.length) return
    missing.forEach((id) => requestedQuotes.current.add(id))
    const requested = channelId
    void messagesApi
      .byIds(missing)
      .then((rows) => {
        if (current.current !== requested) return
        const found = new Map(rows.map((m) => [m.id, m]))
        setQuoted((q) => ({ ...q, ...Object.fromEntries(missing.map((id) => [id, found.get(id) ?? null])) }))
      })
      .catch(() => missing.forEach((id) => requestedQuotes.current.delete(id)))
  }, [messages, channelId])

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

  /** Pone o saca una reacción propia: se ve al instante y se deshace si la base la rechaza. */
  const toggleReaction = useCallback(
    async (messageId: string, kind: ReactionKind, on: boolean) => {
      const mine: Reaction = { user_id: userId, kind }
      const add = (list: Reaction[]) => (list.some((x) => sameReaction(x, mine)) ? list : [...list, mine])
      const drop = (list: Reaction[]) => list.filter((x) => !sameReaction(x, mine))
      patchReactions(messageId, on ? add : drop)
      try {
        if (on) await messagesApi.react(messageId, kind)
        else await messagesApi.unreact(messageId, userId, kind)
      } catch (e) {
        // Ya estaba puesta (doble clic o dos ventanas): no es un error.
        if (on && /duplicate key/i.test(String((e as Error).message))) return
        patchReactions(messageId, on ? drop : add)
        throw e
      }
    },
    [userId]
  )

  /** Mensaje citado: de la lista cargada o de los pedidos aparte. undefined mientras carga. */
  const findQuoted = useCallback(
    (id: string): Message | null | undefined => messages?.find((m) => m.id === id) ?? quoted[id],
    [messages, quoted]
  )

  return { messages, error, hasMore, loadingOlder, loadOlder, upsertLocal, removeLocal, toggleReaction, findQuoted, reload: load }
}
