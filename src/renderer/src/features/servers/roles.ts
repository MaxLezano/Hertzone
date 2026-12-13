import type { ChannelColor } from '@/features/channels/channelMeta'
import type { Member } from './serverApi'

/**
 * Roles personalizados de cada estación (migración 20261225000000_custom_roles). La base decide:
 * esto sólo sirve para mostrar u ocultar acciones en la interfaz.
 */

export type PermKey =
  | 'manage_station' | 'manage_channels' | 'invite' | 'manage_roles' | 'kick' | 'ban'
  | 'move_members' | 'disconnect_members' | 'delete_messages' | 'mention_all' | 'stage_speak' | 'manage_sounds'

export type StationRole = {
  id: string
  server_id: string
  name: string
  color: ChannelColor
  /** Más alto = más poder. El dueño está por encima de todos. */
  position: number
  perms: PermKey[]
  is_default: boolean
}

export const ROLE_COLUMNS = 'id,server_id,name,color,position,perms,is_default'

export const PERM_GROUPS: { title: string; perms: { key: PermKey; label: string; hint: string }[] }[] = [
  {
    title: 'Estación',
    perms: [
      { key: 'manage_station', label: 'Editar la estación', hint: 'Nombre, imagen y si es pública.' },
      { key: 'manage_channels', label: 'Gestionar canales', hint: 'Crear, editar, ordenar y borrar canales.' },
      { key: 'invite', label: 'Invitar', hint: 'Invitar gente y renovar el link de la estación.' },
      { key: 'manage_roles', label: 'Gestionar roles', hint: 'Crear y editar roles por debajo del suyo y dárselos a otros.' }
    ]
  },
  {
    title: 'Gente',
    perms: [
      { key: 'kick', label: 'Expulsar', hint: 'Sacar a alguien de la estación (puede volver con invitación).' },
      { key: 'ban', label: 'Vetar', hint: 'Sacar a alguien para siempre y quitar vetos.' },
      { key: 'move_members', label: 'Mover gente', hint: 'Pasar a alguien a otro canal de voz.' },
      { key: 'disconnect_members', label: 'Desconectar gente', hint: 'Sacar a alguien de la llamada.' }
    ]
  },
  {
    title: 'Mensajes y sonido',
    perms: [
      { key: 'delete_messages', label: 'Borrar mensajes ajenos', hint: 'Mensajes y adjuntos de gente con un rol más bajo.' },
      { key: 'mention_all', label: 'Avisar a todos', hint: 'Usar @todos en los chats.' },
      { key: 'stage_speak', label: 'Hablar en escenario', hint: 'Hablar en canales de escenario y de sólo escuchar.' },
      { key: 'manage_sounds', label: 'Borrar sonidos ajenos', hint: 'Quitar sonidos de la botonera que subieron otros.' }
    ]
  }
]
export const ALL_PERMS: PermKey[] = PERM_GROUPS.flatMap((g) => g.perms.map((p) => p.key))

/** Plantillas para arrancar un rol nuevo: tildan permisos que después se pueden cambiar. */
export const ROLE_TEMPLATES: { name: string; color: ChannelColor; hint: string; perms: PermKey[] }[] = [
  {
    name: 'Admin', color: 'teal', hint: 'Casi todo, menos borrar la estación.',
    perms: ['manage_channels', 'invite', 'manage_roles', 'kick', 'ban', 'move_members', 'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak', 'manage_sounds']
  },
  {
    name: 'Moderador', color: 'sky', hint: 'Ordena las llamadas y los chats.',
    perms: ['kick', 'move_members', 'disconnect_members', 'delete_messages', 'mention_all', 'stage_speak']
  },
  { name: 'Organizador', color: 'amber', hint: 'Arma canales e invita gente.', perms: ['manage_channels', 'invite', 'mention_all'] },
  { name: 'DJ', color: 'violet', hint: 'Habla en escenario y cuida la botonera.', perms: ['stage_speak', 'manage_sounds'] },
  { name: 'Invitado', color: 'sand', hint: 'Sin permisos extra.', perms: [] }
]

export const OWNER_LEVEL = 1_000_000

export type Access = {
  /** Roles de la estación, del más alto al más bajo. */
  roles: StationRole[]
  defaultRole: StationRole | null
  isOwner: (userId: string) => boolean
  /** El rol de alguien (null para el dueño). */
  roleOf: (userId: string) => StationRole | null
  levelOf: (userId: string) => number
  /** Lo mío. */
  me: { level: number; isOwner: boolean; can: (perm: PermKey) => boolean }
  /** ¿Puedo actuar sobre esta persona? (está por debajo mío). */
  canActOn: (userId: string) => boolean
  /** Roles que puedo dar o editar (por debajo del mío), del más alto al más bajo. */
  below: StationRole[]
}

export function buildAccess(ownerId: string | null, members: Member[] | null | undefined, roles: StationRole[], myId: string): Access {
  const sorted = [...roles].sort((a, b) => b.position - a.position)
  const byId = new Map(sorted.map((r) => [r.id, r]))
  const defaultRole = sorted.find((r) => r.is_default) ?? null
  const memberOf = new Map((members ?? []).map((m) => [m.user_id, m]))
  const isOwner = (id: string) => id === ownerId
  const roleOf = (id: string): StationRole | null => {
    if (isOwner(id)) return null
    const m = memberOf.get(id)
    return (m?.role_id && byId.get(m.role_id)) || defaultRole
  }
  const levelOf = (id: string) => (isOwner(id) ? OWNER_LEVEL : memberOf.has(id) ? (roleOf(id)?.position ?? 0) : -1)
  const myLevel = levelOf(myId)
  const myRole = roleOf(myId)
  const can = (perm: PermKey) => isOwner(myId) || (memberOf.has(myId) && !!myRole?.perms.includes(perm))
  return {
    roles: sorted,
    defaultRole,
    isOwner,
    roleOf,
    levelOf,
    me: { level: myLevel, isOwner: isOwner(myId), can },
    canActOn: (id) => id !== myId && !isOwner(id) && levelOf(id) >= 0 && myLevel > levelOf(id),
    below: sorted.filter((r) => r.position < myLevel)
  }
}
