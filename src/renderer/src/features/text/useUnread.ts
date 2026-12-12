import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { uid, unwrap } from '@/shared/errors'
import type { Message } from './messagesApi'

export type UnreadEntry = { serverId: string; lastReadAt: string; unread: number; mentions: number }
export type UnreadCount = { unread: number; mentions: number }
type Row = { channel_id: string; server_id: string; last_read_at: string; unread: number; mentions: number }

const NONE: UnreadCount = { unread: 0, mentions: 0 }

type Options = {
  userId: string
  /** Canal de texto visible en este momento (se marca leído solo). */
  activeId: string | null
  /** Cambia cuando cambian mis estaciones, para recargar el resumen. */
  serversKey: string
  onMention: (m: Message) => void
}

/**
 * No leídos y menciones de todos los canales de texto de mis estaciones.
 * Carga el resumen de la base y después suma en vivo con Realtime (RLS filtra lo que no me toca).
 */
export function useUnread({ userId, activeId, serversKey, onMention }: Options) {
  const [entries, setEntries] = useState<Record<string, UnreadEntry>>({})
  /** Hasta dónde había leído en el canal activo al abrirlo (para la línea de "Nuevos"). */
  const [since, setSince] = useState<{ channelId: string; at: string } | null>(null)
  const active = useRef(activeId)
  active.current = activeId
  const mention = useRef(onMention)
  mention.current = onMention
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const marking = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const visible = () => document.visibilityState === 'visible' && document.hasFocus()

  const refresh = useCallback(async () => {
    try {
      const rows = unwrap(await supabase.rpc('unread_summary')) as Row[]
      const next: Record<string, UnreadEntry> = {}
      for (const r of rows) {
        const isActive = r.channel_id === active.current && visible()
        next[r.channel_id] = {
          serverId: r.server_id,
          lastReadAt: r.last_read_at,
          unread: isActive ? 0 : r.unread,
          mentions: isActive ? 0 : r.mentions
        }
      }
      setEntries(next)
    } catch {
      // Sin resumen (por ejemplo, migración pendiente): no se muestran contadores.
    }
  }, [])

  /** Marca leído al instante en pantalla y agrupa las llamadas a la base. */
  const markRead = useCallback((channelId: string) => {
    setEntries((e) => {
      const cur = e[channelId]
      if (!cur || (cur.unread === 0 && cur.mentions === 0)) return e
      return { ...e, [channelId]: { ...cur, unread: 0, mentions: 0 } }
    })
    if (marking.current.has(channelId)) return
    marking.current.set(
      channelId,
      setTimeout(() => {
        marking.current.delete(channelId)
        void supabase.rpc('mark_channel_read', { p_channel_id: channelId }).then(({ data }) => {
          if (typeof data !== 'string') return
          setEntries((e) => (e[channelId] ? { ...e, [channelId]: { ...e[channelId], lastReadAt: data } } : e))
        })
      }, 600)
    )
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, serversKey])

  useEffect(() => {
    let deleteTimer: ReturnType<typeof setTimeout> | undefined
    const ch = supabase
      .channel(`unread-${uid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const m = payload.new as Message
        if (m.author_id === userId) return
        const mentioned = m.mention_all || (m.mentions ?? []).includes(userId)
        if (m.channel_id === active.current && visible()) {
          markRead(m.channel_id)
          return
        }
        setEntries((e) => {
          const cur = e[m.channel_id] ?? { serverId: m.server_id, lastReadAt: m.created_at, unread: 0, mentions: 0 }
          return { ...e, [m.channel_id]: { ...cur, unread: cur.unread + 1, mentions: cur.mentions + (mentioned ? 1 : 0) } }
        })
        if (mentioned) mention.current(m)
      })
      // Un borrado puede bajar un contador: se recalcula todo, agrupado.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, () => {
        clearTimeout(deleteTimer)
        deleteTimer = setTimeout(() => void refresh(), 1000)
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refresh()
      })
    return () => {
      clearTimeout(deleteTimer)
      void supabase.removeChannel(ch)
    }
  }, [userId, refresh, markRead])

  // Al abrir un canal: guardar dónde había quedado y marcarlo leído.
  useEffect(() => {
    if (!activeId) return setSince(null)
    const cur = entriesRef.current[activeId]
    setSince(cur && cur.unread > 0 ? { channelId: activeId, at: cur.lastReadAt } : null)
    markRead(activeId)
  }, [activeId, markRead])

  // Al volver a la ventana con un canal abierto, lo que llegó mientras tanto queda leído.
  useEffect(() => {
    const onFocus = () => active.current && markRead(active.current)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [markRead])

  useEffect(() => {
    const timers = marking.current
    return () => timers.forEach(clearTimeout)
  }, [])

  const byServer = useMemo(() => {
    const out: Record<string, UnreadCount> = {}
    for (const e of Object.values(entries)) {
      const s = (out[e.serverId] ??= { unread: 0, mentions: 0 })
      s.unread += e.unread
      s.mentions += e.mentions
    }
    return out
  }, [entries])

  const forChannel = useCallback((id: string): UnreadCount => entries[id] ?? NONE, [entries])

  return { forChannel, byServer, since: since?.channelId === activeId ? since.at : null, markRead }
}
