import { useSyncExternalStore } from 'react'
import type { PresenceUser } from '@/features/presence/usePresence'
import type { Member } from '@/features/servers/serverApi'
import type { StationRole } from '@/features/servers/roles'

/**
 * Participantes de prueba (sólo en desarrollo): gente simulada para ver cómo se ve la app
 * con la estación llena. No toca la base ni LiveKit; todo vive en memoria.
 */
export const DEMO_ENABLED = import.meta.env.DEV

const NAMES = [
  'Lucía Ferreyra', 'Mateo Ríos', 'Valentina Sosa', 'Tomás Acosta', 'Camila Benítez', 'Joaquín Paz', 'Martina Ledesma',
  'Bruno Quiroga', 'Sofía Medina', 'Ignacio Vera', 'Julieta Cabrera', 'Franco Aguirre', 'Agustina Molina', 'Nicolás Rey'
]
export const DEMO_MAX = NAMES.length

export const isDemoId = (id: string) => id.startsWith('demo-')

type State = {
  count: number
  /** Todos en mi canal de voz (para probar la grilla de la llamada). */
  withMe: boolean
  /** Cambios hechos a mano: a qué canal se movió cada uno, roles, expulsados. */
  moved: Record<string, string | null>
  /** Id del rol de cada uno (null = el de por defecto). */
  roles: Record<string, string | null>
  removed: string[]
}

const KEY = 'hertzone.demo.v1'
const load = (): State => {
  const base: State = { count: 0, withMe: false, moved: {}, roles: {}, removed: [] }
  if (!DEMO_ENABLED) return base
  try {
    return { ...base, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>) }
  } catch {
    return base
  }
}

let state = load()
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  localStorage.setItem(KEY, JSON.stringify(state))
  listeners.forEach((l) => l())
}

export const demoStore = {
  get: () => state,
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  setCount: (count: number) => set({ count: Math.max(0, Math.min(DEMO_MAX, count)) }),
  setWithMe: (withMe: boolean) => set({ withMe, moved: {} }),
  move: (id: string, channelId: string | null) => set({ moved: { ...state.moved, [id]: channelId } }),
  setRole: (id: string, roleId: string | null) => set({ roles: { ...state.roles, [id]: roleId } }),
  remove: (id: string) => set({ removed: [...state.removed, id] }),
  reset: () => set({ moved: {}, roles: {}, removed: [] })
}

export const useDemo = () => useSyncExternalStore(demoStore.subscribe, demoStore.get)

/** Los dos primeros arrancan con los dos roles más altos de la estación; el resto, con el de por defecto. */
const defaultRole = (i: number, roles: StationRole[]) => {
  const extra = roles.filter((r) => !r.is_default).sort((a, b) => b.position - a.position)
  return extra[i]?.id ?? null
}

/** Gente de prueba repartida entre los canales de voz (uno de cada cuatro queda sin canal). */
export function demoPeople(s: State, voiceIds: string[], myChannelId: string | null, roles: StationRole[] = []) {
  const online: PresenceUser[] = []
  const members: Member[] = []
  if (!DEMO_ENABLED) return { online, members }
  for (let i = 0; i < s.count; i++) {
    const userId = `demo-${i}`
    if (s.removed.includes(userId)) continue
    let channelId: string | null
    if (userId in s.moved) channelId = s.moved[userId]
    else if (s.withMe && myChannelId) channelId = myChannelId
    else channelId = voiceIds.length && i % 4 !== 3 ? voiceIds[i % voiceIds.length] : null
    if (channelId && !voiceIds.includes(channelId)) channelId = null
    online.push({ userId, name: NAMES[i], avatarUrl: null, channelId })
    const stored = s.roles[userId]
    // Un rol guardado que ya no existe (o de la versión vieja, como 'admin') vuelve al de arranque.
    const roleId = stored === null || (stored && roles.some((r) => r.id === stored)) ? stored : defaultRole(i < 2 ? i : 99, roles)
    members.push({ user_id: userId, role: 'member', role_id: roleId, display_name: NAMES[i], avatar_url: null })
  }
  return { online, members }
}
