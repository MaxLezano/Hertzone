// Genera un token de LiveKit para un miembro del servidor del canal.
// Aplica las reglas del canal: límite de personas y "sólo escuchar" / "escenario".
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET
import { createClient } from 'npm:@supabase/supabase-js@2'
import { AccessToken, RoomServiceClient, TrackSource } from 'npm:livekit-server-sdk@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'No autenticado' }, 401)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }
  })

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'No autenticado' }, 401)

  const { roomId } = await req.json().catch(() => ({}))
  if (typeof roomId !== 'string') return json({ error: 'roomId requerido' }, 400)

  // RLS garantiza que sólo los miembros del servidor vean el canal.
  const { data: channel } = await supabase
    .from('channels')
    // '*' para que funcione aunque falten columnas nuevas (migraciones sin correr).
    .select('*, servers(owner_id)')
    .eq('id', roomId)
    .maybeSingle()
  if (!channel) return json({ error: 'No sos miembro de la estación de este canal' }, 403)
  if (channel.type === 'texto') return json({ error: 'Ese canal es de texto' }, 400)

  const apiKey = Deno.env.get('LIVEKIT_API_KEY')!
  const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')!

  if (channel.user_limit) {
    try {
      const rooms = new RoomServiceClient(Deno.env.get('LIVEKIT_URL')!.replace(/^wss:/, 'https:'), apiKey, apiSecret)
      const participants = await rooms.listParticipants(channel.id)
      const others = participants.filter((p) => p.identity !== user.id)
      if (others.length >= channel.user_limit) {
        return json({ error: `Canal lleno (${channel.user_limit}/${channel.user_limit})` }, 409)
      }
    } catch {
      // la sala todavía no existe: está vacía
    }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, avatar_url')
    .eq('id', user.id)
    .maybeSingle()

  const ownerId = (channel.servers as { owner_id?: string } | null)?.owner_id
  const { data: membership } = await supabase
    .from('server_members')
    .select('role')
    .eq('server_id', channel.server_id)
    .eq('user_id', user.id)
    .maybeSingle()
  // Dueño, admins y moderadores pueden hablar en canales de escucha y escenario.
  const isOwner = ownerId === user.id || ['owner', 'admin', 'mod'].includes(membership?.role ?? '')
  // Silencio total: nadie publica ni recibe audio (canal AFK).
  const silent = channel.voice_mode === 'silencio'
  const listenOnly = silent || ((channel.voice_mode === 'escucha' || channel.kind === 'escenario') && !isOwner)
  // Fuentes permitidas según las reglas del canal (las aplica LiveKit, no el cliente).
  const sources = listenOnly
    ? []
    : [
        TrackSource.MICROPHONE,
        ...(channel.allow_camera === false ? [] : [TrackSource.CAMERA]),
        ...(channel.allow_screen === false ? [] : [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO])
      ]

  const token = new AccessToken(apiKey, apiSecret, {
    identity: user.id,
    name: profile?.display_name ?? 'Usuario',
    metadata: JSON.stringify({ avatarUrl: profile?.avatar_url ?? null }),
    ttl: '15m' // las sesiones activas las renueva LiveKit; un token filtrado caduca rápido
  })
  token.addGrant({
    room: channel.id,
    roomJoin: true,
    canPublish: !listenOnly,
    canPublishSources: sources,
    canSubscribe: !silent,
    canPublishData: true,
    canUpdateOwnMetadata: true
  })

  return json({
    token: await token.toJwt(),
    listenOnly,
    silent,
    allowCamera: !listenOnly && channel.allow_camera !== false,
    allowScreen: !listenOnly && channel.allow_screen !== false
  })
})
