import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { uid } from '@/shared/errors'
import { serverApi, type Member } from './serverApi'

/** Miembros del servidor, recargados ante cambios de membresía. */
export function useMembers(serverId: string | null) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const current = useRef(serverId)
  current.current = serverId

  const reload = useCallback(async () => {
    const requested = serverId
    if (!requested) return setMembers(null)
    try {
      const list = await serverApi.members(requested)
      if (current.current === requested) setMembers(list)
    } catch {
      if (current.current === requested) setMembers([])
    }
  }, [serverId])

  useEffect(() => {
    setMembers(null)
    if (!serverId) return
    void reload()
    const ch = supabase
      .channel(`members-${serverId}-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'server_members' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(ch)
  }, [serverId, reload])

  return { members, reload }
}
