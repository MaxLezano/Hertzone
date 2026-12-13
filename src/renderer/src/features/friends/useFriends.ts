import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { errorMessage, uid } from '@/shared/errors'
import { friendsApi, type Friend } from './friendsApi'

export type FriendState = 'friend' | 'sent' | 'received'

export function useFriends(userId: string) {
  const [all, setAll] = useState<Friend[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setAll(await friendsApi.list())
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
    // Con RLS los DELETE llegan sólo con el id: ante cualquier cambio se vuelve a consultar.
    const channel = supabase
      .channel(`friends-${userId}-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [userId, reload])

  const friends = useMemo(() => all.filter((f) => f.status === 'accepted'), [all])
  const incoming = useMemo(() => all.filter((f) => f.status === 'pending' && f.incoming), [all])
  const outgoing = useMemo(() => all.filter((f) => f.status === 'pending' && !f.incoming), [all])
  const stateOf = useMemo(() => {
    const m = new Map<string, FriendState>()
    for (const f of all) m.set(f.user_id, f.status === 'accepted' ? 'friend' : f.incoming ? 'received' : 'sent')
    return m
  }, [all])

  return { friends, incoming, outgoing, stateOf, loaded, error, reload }
}

export type FriendsData = ReturnType<typeof useFriends>
