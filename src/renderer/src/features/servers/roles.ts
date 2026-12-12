import type { Member, Role } from './serverApi'

export const ROLE_RANK: Record<Role, number> = { owner: 3, admin: 2, mod: 1, member: 0 }

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Dueño',
  admin: 'Admin',
  mod: 'Moderador',
  member: 'Miembro'
}

export const ROLE_HINT: Record<Role, string> = {
  owner: 'Control total de la estación.',
  admin: 'Canales, invitaciones, roles y vetos.',
  mod: 'Mueve y desconecta gente de la voz, expulsa miembros y borra mensajes.',
  member: 'Habla, escucha y escribe.'
}

export const rankOf = (members: Member[] | null | undefined, userId: string | null | undefined): number => {
  const m = members?.find((x) => x.user_id === userId)
  return m ? ROLE_RANK[m.role] : -1
}

/** Lo que puede hacer alguien con rango `rank` en la estación. */
export const permsFor = (rank: number) => ({
  manageChannels: rank >= 2,
  invite: rank >= 2,
  manageRoles: rank >= 2,
  ban: rank >= 2,
  moderate: rank >= 1,
  deleteMessages: rank >= 1,
  editStation: rank >= 3
})
export type Perms = ReturnType<typeof permsFor>

/** ¿`myRank` puede actuar sobre alguien con `targetRank`? */
export const outranks = (myRank: number, targetRank: number) => myRank >= 1 && myRank > targetRank

/** Roles que `myRank` puede asignar (siempre por debajo del suyo). */
export const assignableRoles = (myRank: number): Exclude<Role, 'owner'>[] =>
  (['admin', 'mod', 'member'] as const).filter((r) => ROLE_RANK[r] < myRank)
