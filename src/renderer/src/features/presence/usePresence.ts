import { useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/shared/supabase'
import { fetchTicket, verifyTicket } from './presenceTicket'

export type Me = { userId: string; name: string; avatarUrl: string | null }
export type PresenceUser = Me & { channelId: string | null }
/** Lo que se publica: incluye el ticket firmado que prueba quién soy. */
type PresencePayload = PresenceUser & { ticket: string | null }
type VoiceSpot = { serverId: string; channelId: string } | null

/** Espera antes de cerrar un canal que dejó de usarse: si se vuelve a necesitar, se reutiliza. */
const RELEASE_DELAY_MS = 4000

/**
 * Gestor único de presencia: un canal privado "server:<id>" por cada servidor que se ve
 * o en el que estoy en llamada. Nunca destruye un canal que todavía está en uso.
 */
export function usePresence(serverIds: (string | null | undefined)[], me: Me, voice: VoiceSpot) {
  const [users, setUsers] = useState<Record<string, PresenceUser[]>>({})
  const [retry, setRetry] = useState(0)
  const channels = useRef(new Map<string, RealtimeChannel>())
  const joined = useRef(new Set<string>())
  const releaseTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const [ticket, setTicket] = useState<string | null>(null)
  const payloadFor = (sid: string): PresencePayload => ({
    ...me,
    channelId: voice?.serverId === sid ? voice.channelId : null,
    ticket
  })
  const payloadRef = useRef(payloadFor)
  payloadRef.current = payloadFor

  // Ticket propio: se pide al arrancar y se renueva una hora antes de que venza (reintenta si falla).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let alive = true
    const get = () =>
      void fetchTicket()
        .then((t) => {
          if (!alive) return
          setTicket(t.ticket)
          timer = setTimeout(get, Math.max(60_000, t.exp * 1000 - Date.now() - 3_600_000))
        })
        .catch(() => alive && (timer = setTimeout(get, 30_000)))
    get()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [me.userId])

  /** Orden de las sincronizaciones por estación: la verificación es asíncrona y no debe pisar una más nueva. */
  const syncSeq = useRef(new Map<string, number>())

  const wantedKey = [...new Set(serverIds.filter((x): x is string => !!x))].sort().join(',')

  useEffect(() => {
    const wanted = new Set(wantedKey ? wantedKey.split(',') : [])

    for (const sid of wanted) {
      const timer = releaseTimers.current.get(sid)
      if (timer) {
        clearTimeout(timer)
        releaseTimers.current.delete(sid)
      }
      if (channels.current.has(sid)) continue
      const ch = supabase.channel(`server:${sid}`, { config: { private: true, presence: { key: me.userId } } })
      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState<PresencePayload>()
        const seq = (syncSeq.current.get(sid) ?? 0) + 1
        syncSeq.current.set(sid, seq)
        // Sólo cuenta quien publica bajo su propia clave un ticket firmado para ese mismo id.
        const entries = Object.entries(state).map(([key, metas]) => ({ key, meta: metas[metas.length - 1] }))
        void Promise.all(
          entries.map(async ({ key, meta }) => (key === meta?.userId && (await verifyTicket(meta.ticket, key)) ? meta : null))
        ).then((list) => {
          if (syncSeq.current.get(sid) !== seq) return
          const ok: PresenceUser[] = list.flatMap((x) =>
            x ? [{ userId: x.userId, name: x.name, avatarUrl: x.avatarUrl, channelId: x.channelId }] : []
          )
          setUsers((u) => ({ ...u, [sid]: ok }))
        })
      }).subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          joined.current.add(sid)
          setUsers((u) => ({ ...u, [sid]: u[sid] ?? [] }))
          void ch.track(payloadRef.current(sid))
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Reintento: soltar el canal para que el próximo render lo recree.
          joined.current.delete(sid)
          setTimeout(() => {
            if (channels.current.get(sid) !== ch) return
            channels.current.delete(sid)
            void supabase.removeChannel(ch)
            setRetry((n) => n + 1)
          }, 3000)
        }
      })
      channels.current.set(sid, ch)
    }

    for (const [sid, ch] of channels.current) {
      if (wanted.has(sid) || releaseTimers.current.has(sid)) continue
      releaseTimers.current.set(
        sid,
        setTimeout(() => {
          releaseTimers.current.delete(sid)
          channels.current.delete(sid)
          joined.current.delete(sid)
          void supabase.removeChannel(ch)
          setUsers((u) => {
            const next = { ...u }
            delete next[sid]
            return next
          })
        }, RELEASE_DELAY_MS)
      )
    }
  }, [wantedKey, me.userId, retry])

  // Publicar cambios (en qué canal de voz estoy, nombre, avatar) en todos los servidores abiertos.
  useEffect(() => {
    for (const [sid, ch] of channels.current) {
      if (joined.current.has(sid)) void ch.track(payloadRef.current(sid))
    }
  }, [voice?.serverId, voice?.channelId, me.name, me.avatarUrl, ticket])

  useEffect(
    () => () => {
      releaseTimers.current.forEach(clearTimeout)
      channels.current.forEach((ch) => void supabase.removeChannel(ch))
      channels.current.clear()
    },
    []
  )

  /** `undefined` mientras el canal de presencia de ese servidor todavía no se sincronizó. */
  return users
}
