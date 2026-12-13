// Acciones de moderación que además deben cortar la voz en LiveKit.
// La autorización la hace Postgres (RLS / RPCs con el JWT del que llama); luego se actúa en LiveKit.
// Secrets: LIVEKIT_URL (https://...), LIVEKIT_API_KEY, LIVEKIT_API_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2'
import { RoomServiceClient } from 'npm:livekit-server-sdk@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Body =
  | { action: 'kick' | 'ban'; serverId: string; userId: string }
  | { action: 'delete-channel'; channelId: string }
  | { action: 'delete-server'; serverId: string }
  | { action: 'move'; serverId: string; userId: string; channelId: string }
  | { action: 'disconnect'; serverId: string; userId: string }

const livekit = () =>
  new RoomServiceClient(
    Deno.env.get('LIVEKIT_URL')!.replace(/^wss:/, 'https:'),
    Deno.env.get('LIVEKIT_API_KEY')!,
    Deno.env.get('LIVEKIT_API_SECRET')!
  )

const ignore = async (p: Promise<unknown>) => {
  try {
    await p
  } catch {
    // la sala o el participante ya no existen: nada que cortar
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'No autenticado' }, 401)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }
  })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return json({ error: 'No autenticado' }, 401)

  const body = (await req.json().catch(() => null)) as Body | null
  if (!body?.action) return json({ error: 'Acción requerida' }, 400)

  const channelIdsOf = async (serverId: string) => {
    const { data } = await db.from('channels').select('id').eq('server_id', serverId)
    return (data ?? []).map((c) => c.id as string)
  }

  switch (body.action) {
    case 'kick':
    case 'ban': {
      const rooms = await channelIdsOf(body.serverId)
      if (body.action === 'ban') {
        const { error } = await db.rpc('ban_member', { p_server_id: body.serverId, p_user_id: body.userId })
        if (error) return json({ error: error.message }, 403)
      } else {
        const { data, error } = await db
          .from('server_members')
          .delete()
          .eq('server_id', body.serverId)
          .eq('user_id', body.userId)
          .select('user_id')
        if (error || !data?.length) return json({ error: error?.message ?? 'No se pudo expulsar' }, 403)
      }
      const lk = livekit()
      await Promise.all(rooms.map((room) => ignore(lk.removeParticipant(room, body.userId))))
      return json({ ok: true })
    }
    case 'delete-channel': {
      const { data, error } = await db.from('channels').delete().eq('id', body.channelId).select('id')
      if (error || !data?.length) return json({ error: error?.message ?? 'No se pudo borrar el canal' }, 403)
      await ignore(livekit().deleteRoom(body.channelId))
      return json({ ok: true })
    }
    case 'delete-server': {
      const rooms = await channelIdsOf(body.serverId)
      const { data, error } = await db.from('servers').delete().eq('id', body.serverId).select('id')
      if (error || !data?.length) return json({ error: error?.message ?? 'No se pudo borrar el servidor' }, 403)
      const lk = livekit()
      await Promise.all(rooms.map((room) => ignore(lk.deleteRoom(room))))
      return json({ ok: true })
    }
    case 'move':
    case 'disconnect': {
      const perm = body.action === 'move' ? 'move_members' : 'disconnect_members'
      const { data: allowed } = await db.rpc('can_act_with', { p_server_id: body.serverId, p_user_id: body.userId, p_perm: perm })
      if (!allowed) {
        return json({ error: body.action === 'move' ? 'No tenés permiso para mover a esa persona' : 'No tenés permiso para desconectar a esa persona' }, 403)
      }
      const { data: chans } = await db.from('channels').select('id, type').eq('server_id', body.serverId)
      const voice = (chans ?? []).filter((c) => c.type !== 'texto').map((c) => c.id as string)
      const lk = livekit()
      if (body.action === 'disconnect') {
        await Promise.all(voice.map((room) => ignore(lk.removeParticipant(room, body.userId))))
        return json({ ok: true })
      }
      if (!voice.includes(body.channelId)) return json({ error: 'Canal de voz no encontrado' }, 404)
      // El cliente del movido se reconecta solo al recibir este aviso (sólo acepta los que manda el servidor).
      const payload = new TextEncoder().encode(JSON.stringify({ type: 'hz-move', channelId: body.channelId, by: user.id }))
      await Promise.all(
        voice
          .filter((room) => room !== body.channelId)
          .map((room) => ignore(lk.sendData(room, payload, 0, { destinationIdentities: [body.userId], topic: 'hz-move' })))
      )
      return json({ ok: true })
    }
    default:
      return json({ error: 'Acción desconocida' }, 400)
  }
})
