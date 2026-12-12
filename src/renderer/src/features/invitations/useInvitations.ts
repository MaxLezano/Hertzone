import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { uid, unwrap } from '@/shared/errors'

export type Invitation = {
  id: string
  server_id: string
  server_name: string
  invited_by_name: string | null
  created_at: string
}

export function useInvitations(email: string, onError: (msg: string) => void) {
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    const { data, error } = await supabase.rpc('my_invitations')
    if (error) onError(`No se pudieron cargar las invitaciones: ${error.message}`)
    else setInvitations((data ?? []) as Invitation[])
    setLoaded(true)
  }, [onError])

  useEffect(() => {
    void reload()
    const channel = supabase
      .channel(`invitations-${uid()}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'invitations', filter: `invited_email=eq.${email.toLowerCase()}` },
        () => void reload()
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'invitations' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(channel)
  }, [email, reload])

  /** Devuelve el id del servidor. */
  const respond = async (id: string, accept: boolean): Promise<string> => {
    const serverId = unwrap(await supabase.rpc('respond_invitation', { p_invitation_id: id, p_accept: accept })) as string
    await reload()
    return serverId
  }

  return { invitations, loaded, respond }
}
