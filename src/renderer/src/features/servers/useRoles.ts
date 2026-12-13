import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/shared/supabase'
import { uid, unwrap } from '@/shared/errors'
import type { ChannelColor } from '@/features/channels/channelMeta'
import { ROLE_COLUMNS, type PermKey, type StationRole } from './roles'

export const rolesApi = {
  list: async (serverId: string) =>
    unwrap(await supabase.from('station_roles').select(ROLE_COLUMNS).eq('server_id', serverId).order('position', { ascending: false })) as StationRole[],
  create: async (serverId: string, name: string, color: ChannelColor, perms: PermKey[]) =>
    unwrap(await supabase.rpc('create_role', { p_server_id: serverId, p_name: name, p_color: color, p_perms: perms })) as string,
  update: async (roleId: string, name: string, color: ChannelColor, perms: PermKey[]) => {
    unwrap(await supabase.rpc('update_role', { p_role_id: roleId, p_name: name, p_color: color, p_perms: perms }))
  },
  remove: async (roleId: string) => {
    unwrap(await supabase.rpc('delete_role', { p_role_id: roleId }))
  },
  /** Roles que puedo tocar, del más bajo al más alto. */
  reorder: async (serverId: string, idsLowToHigh: string[]) => {
    unwrap(await supabase.rpc('reorder_roles', { p_server_id: serverId, p_ids: idsLowToHigh }))
  }
}

/** Roles de la estación, al día con Realtime. `null` mientras cargan. */
export function useRoles(serverId: string | null) {
  const [roles, setRoles] = useState<StationRole[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const current = useRef(serverId)
  current.current = serverId

  const reload = useCallback(async () => {
    const requested = serverId
    if (!requested) return setRoles(null)
    try {
      const list = await rolesApi.list(requested)
      if (current.current !== requested) return
      setRoles(list)
      setError(null)
    } catch (e) {
      if (current.current !== requested) return
      setRoles([])
      setError(e)
    }
  }, [serverId])

  useEffect(() => {
    setRoles(null)
    if (!serverId) return
    void reload()
    // Con RLS, los DELETE llegan sólo con el id: ante cualquier cambio se recarga la lista.
    const ch = supabase
      .channel(`roles-${serverId}-${uid()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'station_roles' }, () => void reload())
      .subscribe()
    return () => void supabase.removeChannel(ch)
  }, [serverId, reload])

  return { roles, error, reload }
}
