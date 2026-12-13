import { supabase } from '@/shared/supabase'
import { functionErrorMessage, unwrap } from '@/shared/errors'

export type Server = { id: string; name: string; owner_id: string; is_public: boolean; invite_code: string; icon_path: string | null }
export type FriendInviteState = { user_id: string; display_name: string; avatar_url: string | null; state: 'member' | 'invited' | 'none' }
export type Role = 'owner' | 'admin' | 'mod' | 'member'
/** `role` sólo marca al dueño ('owner'); el rol real es `role_id` (null = el de por defecto). */
export type Member = { user_id: string; role: Role; role_id: string | null; display_name: string; avatar_url: string | null }
export type Ban = { user_id: string; email: string; banned_at: string }
export type PendingInvite = { id: string; invited_email: string; created_at: string }
export type ServerPreview = { server_id: string; name: string; member_count: number; already_member: boolean }

const ICON_BUCKET = 'station-icons'
/** URL pública del icono de una estación (o null si usa la inicial). */
export const stationIconUrl = (path: string | null | undefined) =>
  path ? supabase.storage.from(ICON_BUCKET).getPublicUrl(path).data.publicUrl : null

/** Recorta al centro en un cuadrado de 256 px y lo pasa a WebP. */
async function squareIcon(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Elegí una imagen (PNG, JPG, WebP o GIF).')
  if (file.size > 15 * 1024 * 1024) throw new Error('La imagen es demasiado grande (máximo 15 MB).')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo leer la imagen.')
  })
  const side = Math.min(bitmap.width, bitmap.height)
  const size = Math.min(256, side)
  const canvas = new OffscreenCanvas(size, size)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la imagen.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
}

export const inviteLink = (code: string) => `hertzone://join/${code}`

/** Acepta un link hertzone://join/CODIGO o el código pelado. */
export const parseInviteCode = (input: string): string => {
  const match = input.match(/join\/([a-z0-9]+)/i)
  return (match ? match[1] : input).trim()
}

async function moderate(body: Record<string, string>) {
  const { error } = await supabase.functions.invoke('moderation', { body })
  if (error) throw new Error(await functionErrorMessage(error))
}

export const serverApi = {
  list: async () =>
    unwrap(await supabase.from('servers').select('id,name,owner_id,is_public,invite_code,icon_path').order('created_at')) as Server[],
  create: async (name: string) => unwrap(await supabase.rpc('create_server', { p_name: name })) as string,
  preview: async (code: string): Promise<ServerPreview | null> => {
    const rows = unwrap(await supabase.rpc('server_preview_by_code', { p_code: parseInviteCode(code) })) as ServerPreview[]
    return rows[0] ?? null
  },
  joinByCode: async (code: string) =>
    unwrap(await supabase.rpc('join_server_by_code', { p_code: parseInviteCode(code) })) as string,
  invite: async (serverId: string, email: string) => {
    unwrap(await supabase.rpc('invite_to_server', { p_server_id: serverId, p_email: email }))
  },
  pendingInvites: async (serverId: string) =>
    unwrap(
      await supabase
        .from('invitations')
        .select('id,invited_email,created_at')
        .eq('server_id', serverId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
    ) as PendingInvite[],
  rename: async (serverId: string, name: string) => {
    unwrap(await supabase.from('servers').update({ name: name.trim() }).eq('id', serverId))
  },
  setPublic: async (serverId: string, isPublic: boolean) => {
    unwrap(await supabase.from('servers').update({ is_public: isPublic }).eq('id', serverId))
  },
  /** Sube la imagen nueva, la asigna y borra la anterior. */
  setIcon: async (server: Server, file: File) => {
    const blob = await squareIcon(file)
    const path = `${server.id}/${crypto.randomUUID()}.webp`
    unwrap(await supabase.storage.from(ICON_BUCKET).upload(path, blob, { contentType: 'image/webp', cacheControl: '31536000' }))
    unwrap(await supabase.from('servers').update({ icon_path: path }).eq('id', server.id))
    if (server.icon_path) await supabase.storage.from(ICON_BUCKET).remove([server.icon_path])
  },
  removeIcon: async (server: Server) => {
    unwrap(await supabase.from('servers').update({ icon_path: null }).eq('id', server.id))
    if (server.icon_path) await supabase.storage.from(ICON_BUCKET).remove([server.icon_path])
  },
  friendsFor: async (serverId: string) =>
    unwrap(await supabase.rpc('friends_for_server', { p_server_id: serverId })) as FriendInviteState[],
  inviteFriend: async (serverId: string, userId: string) => {
    unwrap(await supabase.rpc('invite_friend_to_server', { p_server_id: serverId, p_user_id: userId }))
  },
  regenerateCode: async (serverId: string) =>
    unwrap(await supabase.rpc('regenerate_invite_code', { p_server_id: serverId })) as string,
  members: async (serverId: string): Promise<Member[]> => {
    const rows = unwrap(
      await supabase
        .from('server_members')
        .select('user_id, role, role_id, profiles(display_name, avatar_url)')
        .eq('server_id', serverId)
        .order('joined_at')
    ) as unknown as { user_id: string; role: Member['role']; role_id: string | null; profiles: { display_name: string; avatar_url: string | null } | null }[]
    return rows.map((r) => ({
      user_id: r.user_id,
      role: r.role,
      role_id: r.role_id,
      display_name: r.profiles?.display_name ?? 'Usuario',
      avatar_url: r.profiles?.avatar_url ?? null
    }))
  },
  bans: async (serverId: string) =>
    unwrap(await supabase.from('server_bans').select('user_id,email,banned_at').eq('server_id', serverId)) as Ban[],
  unban: async (serverId: string, userId: string) => {
    unwrap(await supabase.rpc('unban_member', { p_server_id: serverId, p_user_id: userId }))
  },
  leave: async (serverId: string, userId: string) => {
    unwrap(await supabase.from('server_members').delete().eq('server_id', serverId).eq('user_id', userId))
  },
  kick: (serverId: string, userId: string) => moderate({ action: 'kick', serverId, userId }),
  ban: (serverId: string, userId: string) => moderate({ action: 'ban', serverId, userId }),
  remove: (serverId: string) => moderate({ action: 'delete-server', serverId }),
  removeChannel: (channelId: string) => moderate({ action: 'delete-channel', channelId }),
  /** Rol de alguien (null = el de por defecto). */
  setRole: async (serverId: string, userId: string, roleId: string | null) => {
    unwrap(await supabase.rpc('set_member_role', { p_server_id: serverId, p_user_id: userId, p_role_id: roleId }))
  },
  move: (serverId: string, userId: string, channelId: string) => moderate({ action: 'move', serverId, userId, channelId }),
  disconnect: (serverId: string, userId: string) => moderate({ action: 'disconnect', serverId, userId })
}
