import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMaybeRoomContext, useSpeakingParticipants } from '@livekit/components-react'
import { ArrowRightLeft, Check, Crown, PhoneOff, Radio, ShieldCheck, UserCheck, UserMinus, UserPlus, Volume2 } from 'lucide-react'
import type { FriendState } from '@/features/friends/useFriends'
import { participantVolumes } from '@/features/voice/participantVolumes'
import { signalLevel, useRoomPings } from '@/features/voice/ping'
import { SignalMeter, demoPing } from '@/features/voice/ParticipantTile'
import { isDemoId } from '@/features/dev/demo'
import { Avatar } from '@/shared/ui/Avatar'
import { Skeleton } from '@/shared/ui/Skeleton'
import type { Member } from '@/features/servers/serverApi'
import type { Access, StationRole } from '@/features/servers/roles'
import { RoleChip } from '@/features/servers/RolesSection'
import { COLORS } from '@/features/channels/channelMeta'
import type { Channel } from '@/features/channels/useChannels'
import { channelNumber } from '@/features/channels/channelMeta'
import type { PresenceUser } from './usePresence'
import { personDrag, useDraggedPerson, usePersonDrop } from './personDrag'

export type PersonActions = {
  move: (userId: string, name: string, channel: Channel) => void
  disconnect: (userId: string, name: string) => void
  /** roleId null = el rol por defecto. */
  setRole: (userId: string, name: string, roleId: string | null) => void
  kick: (userId: string, name: string) => void
  addFriend: (userId: string, name: string) => void
}

type Props = {
  members: Member[] | null
  online: PresenceUser[] | undefined
  channels: Channel[]
  currentChannelId: string | null
  inCall: boolean
  myId: string
  access: Access
  actions: PersonActions
  /** Relación de amistad con cada persona (undefined si no hay ninguna). */
  friendState: (userId: string) => FriendState | undefined
  /** Las personas de prueba no se pueden agregar. */
  canBefriend: (userId: string) => boolean
}

function SpeakingSet({ children }: { children: (speaking: Set<string>) => React.ReactNode }) {
  const ids = new Set(useSpeakingParticipants().map((p) => p.identity))
  return <>{children(ids)}</>
}

/** Marca junto al nombre: corona del dueño o escudo del color de su rol (el rol por defecto no lleva marca). */
function RoleMark({ role, owner }: { role: StationRole | null; owner: boolean }) {
  if (owner) return <Crown size={12} className="role-mark owner" aria-label="Dueño" data-tip="Dueño" />
  if (!role || role.is_default) return null
  return (
    <ShieldCheck
      size={12}
      className="role-mark custom"
      style={{ ['--role-color' as string]: COLORS[role.color]?.hex }}
      aria-label={role.name}
      data-tip={role.name}
    />
  )
}

/** Volumen personal de alguien (sólo lo escuchás vos). Se aplica en vivo si está en tu llamada. */
function VolumeRow({ userId, name }: { userId: string; name: string }) {
  const room = useMaybeRoomContext()
  const [volume, setVolume] = useState(() => participantVolumes.get(userId))
  const change = (v: number) => {
    setVolume(v)
    participantVolumes.set(userId, v)
    room?.remoteParticipants.get(userId)?.setVolume(v)
  }
  return (
    <div className="menu-volume">
      <span className="label row" style={{ gap: 6 }}>
        <Volume2 size={12} /> Volumen
        <span className="grow" />
        <span className="mono faint">{Math.round(volume * 100)} %</span>
      </span>
      <input type="range" min={0} max={1} step={0.01} value={volume} aria-label={`Volumen de ${name}`} onChange={(e) => change(Number(e.target.value))} />
    </div>
  )
}

type PersonProps = {
  userId: string
  name: string
  url: string | null
  speaking?: boolean
  offline?: boolean
  voiceChannelId?: string | null
  self: boolean
  /** Latencia con el servidor (sólo para quienes están en tu llamada; null si todavía no llegó). */
  ping?: number | null
}

export function PeoplePanel(p: Props) {
  const pings = useRoomPings(useMaybeRoomContext())
  if (!p.members || !p.online) {
    return (
      <aside className="people" aria-label="Gente" aria-busy>
        <span className="label" style={{ padding: '0 0.5rem' }}>Gente</span>
        <div className="stack" style={{ gap: 10, padding: '0.75rem 0.5rem' }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="row" style={{ gap: 10 }}>
              <Skeleton w={28} h={28} r={14} />
              <Skeleton w={`${50 + ((i * 17) % 40)}%`} h={12} />
            </div>
          ))}
        </div>
      </aside>
    )
  }

  const voiceChannels = p.channels.filter((c) => c.type !== 'texto')
  const onlineIds = new Set(p.online.map((u) => u.userId))
  const offline = p.members.filter((m) => !onlineIds.has(m.user_id))
  const free = p.online.filter((u) => !u.channelId || !voiceChannels.some((c) => c.id === u.channelId))

  // Función (no componente) para que el menú abierto no se reinicie cuando cambia la presencia.
  const person = (x: PersonProps) => {
    const a = p.access
    const owner = a.isOwner(x.userId)
    const role = a.roleOf(x.userId)
    const below = !x.self && a.canActOn(x.userId)
    const canMove = below && a.me.can('move_members')
    const canDisconnect = below && a.me.can('disconnect_members')
    const canKick = below && a.me.can('kick')
    const canRole = below && a.me.can('manage_roles') && !!role
    const body = (
      <>
        <Avatar name={x.name} url={x.url} size={28} speaking={x.speaking} online={!x.offline} />
        <span className="ellipsis strong small">{x.name}</span>
        <RoleMark role={role} owner={owner} />
        {x.self && <span className="tag faint tiny">Vos</span>}
        {x.ping !== undefined && <SignalMeter ping={x.ping} level={signalLevel(x.ping)} />}
      </>
    )
    // Sin menú sólo para uno mismo: a los demás todos les pueden ajustar el volumen.
    if (x.self) return <div key={x.userId} className={`person ${x.offline ? 'offline' : ''}`}>{body}</div>
    return (
      <PersonMenu
        key={x.userId}
        label={`Acciones para ${x.name}`}
        className={`person actionable ${x.offline ? 'offline' : ''} ${canMove && x.voiceChannelId ? 'draggable' : ''}`}
        body={body}
        drag={canMove && x.voiceChannelId ? { userId: x.userId, name: x.name, fromChannelId: x.voiceChannelId } : undefined}
      >
        {(close) => (
          <>
            <div className="menu-title row" style={{ gap: 8 }}>
              <span className="strong small ellipsis grow">{x.name}</span>
              <RoleChip role={role} owner={owner} />
            </div>
            <div className="menu-sep" />
            <VolumeRow userId={x.userId} name={x.name} />
            {p.canBefriend(x.userId) && (() => {
              const state = p.friendState(x.userId)
              if (state === 'friend')
                return <div className="menu-item static faint"><UserCheck size={14} /> Es tu amigo</div>
              if (state === 'sent')
                return <div className="menu-item static faint"><Check size={14} /> Solicitud de amistad enviada</div>
              return (
                <button role="menuitem" className="menu-item" onClick={() => (close(), p.actions.addFriend(x.userId, x.name))}>
                  <UserPlus size={14} /> {state === 'received' ? 'Aceptar su solicitud de amistad' : 'Agregar a amigos'}
                </button>
              )
            })()}
            {(canMove || canDisconnect) && x.voiceChannelId && (
              <>
                <div className="menu-sep" />
                {canMove && <span className="label menu-title">Mover a</span>}
                {canMove && voiceChannels.map((c) => {
                  const i = p.channels.indexOf(c)
                  const here = c.id === x.voiceChannelId
                  return (
                    <button
                      key={c.id}
                      role="menuitem"
                      className={`menu-item ${here ? 'checked' : ''}`}
                      disabled={here}
                      onClick={() => (close(), p.actions.move(x.userId, x.name, c))}
                    >
                      <ArrowRightLeft size={14} />
                      <span className="mono faint tiny">{channelNumber(i)}</span>
                      <span className="ellipsis">{c.name}</span>
                      {here && <span className="check tiny">Está acá</span>}
                    </button>
                  )
                })}
                {canDisconnect && (
                  <button role="menuitem" className="menu-item" onClick={() => (close(), p.actions.disconnect(x.userId, x.name))}>
                    <PhoneOff size={14} /> Desconectar de la estación
                  </button>
                )}
              </>
            )}
            {canRole && (
              <>
                <div className="menu-sep" />
                <label className="menu-role">
                  <span className="label">Rol</span>
                  <select
                    className="input sm"
                    value={role!.id}
                    onChange={(e) => {
                      const next = a.roles.find((r) => r.id === e.target.value)
                      if (next) (close(), p.actions.setRole(x.userId, x.name, next.is_default ? null : next.id))
                    }}
                  >
                    {a.below.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              </>
            )}
            {canKick && <div className="menu-sep" />}
            {canKick && <button role="menuitem" className="menu-item danger" onClick={() => (close(), p.actions.kick(x.userId, x.name))}>
              <UserMinus size={14} /> Expulsar de la estación
            </button>}
          </>
        )}
      </PersonMenu>
    )
  }

  const render = (speaking: Set<string>) => (
    <>
      {p.channels.map((c, i) => {
        if (c.type === 'texto') return null
        const here = p.online!.filter((u) => u.channelId === c.id)
        return (
          <ChannelGroup key={c.id} channel={c} count={here.length}>
            <span className="label">
              <Radio size={12} color={c.id === p.currentChannelId ? 'var(--live)' : undefined} /> {channelNumber(i)} · {c.name}
              <span className="grow" />
              <span className="mono faint">{here.length}</span>
            </span>
            {here.map((u) => (
              person({ userId: u.userId, name: u.name, url: u.avatarUrl, speaking: c.id === p.currentChannelId && speaking.has(u.userId), voiceChannelId: c.id, self: u.userId === p.myId, ping: c.id === p.currentChannelId && p.inCall ? (isDemoId(u.userId) ? demoPing(u.name) : (pings.get(u.userId) ?? null)) : undefined })
            ))}
          </ChannelGroup>
        )
      })}
      <div className="people-group">
        <span className="label">Disponibles · {free.length}</span>
        {free.length === 0 && <p className="faint tiny" style={{ padding: '0 0.5rem' }}>Todos están en un canal.</p>}
        {free.map((u) => (
          person({ userId: u.userId, name: u.name, url: u.avatarUrl, self: u.userId === p.myId })
        ))}
      </div>
      {offline.length > 0 && (
        <div className="people-group">
          <span className="label">Fuera del aire · {offline.length}</span>
          {offline.map((m) => (
            person({ userId: m.user_id, name: m.display_name, url: m.avatar_url, offline: true, self: m.user_id === p.myId })
          ))}
        </div>
      )}
    </>
  )

  return (
    <aside className="people" aria-label="Gente">
      {p.inCall ? <SpeakingSet>{render}</SpeakingSet> : render(new Set())}
    </aside>
  )
}

/** Grupo de un canal de voz en el panel; también es zona para soltar gente arrastrada. */
function ChannelGroup({ channel, count, children }: { channel: Channel; count: number; children: React.ReactNode }) {
  const drop = usePersonDrop(channel)
  const dragging = !!useDraggedPerson()
  if (count === 0 && !dragging) return null
  return (
    <div className={`people-group ${drop.active ? 'drop-ok' : ''} ${drop.over ? 'drop-over' : ''}`} {...drop.props}>
      {children}
      {count === 0 && <p className="faint tiny drop-empty">Soltá acá para mover</p>}
    </div>
  )
}

/** Fila de persona que abre un menú flotante (en portal, para que el panel no lo recorte). */
type DragInfo = { userId: string; name: string; fromChannelId: string }

function PersonMenu({ label, className, body, drag, children }: { label: string; className: string; body: React.ReactNode; drag?: DragInfo; children: (close: () => void) => React.ReactNode }) {
  /** Dónde se pidió el menú (el mouse o la fila); después se acomoda para entrar entero en la ventana. */
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    const el = pop.current
    setPlace(null)
    if (!pos || !el) return
    const M = 8
    const { width, height } = el.getBoundingClientRect()
    const left = Math.max(M, Math.min(window.innerWidth - width - M, pos.left))
    // Si no entra hacia abajo, se abre hacia arriba; si tampoco, se pega al borde (y scrollea por dentro).
    let top = pos.top
    if (top + height > window.innerHeight - M) top = pos.top - height
    top = Math.max(M, Math.min(window.innerHeight - height - M, top))
    setPlace({ top, left })
  }, [pos])

  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setPos(null)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setPos(null))
    const onScroll = () => setPos(null)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onScroll)
    pop.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [pos])

  /** Clic derecho: en el mouse. Teclado (Enter, Espacio o la tecla de menú): debajo de la fila. */
  const openAt = (x: number | null, y: number | null) => {
    const r = btn.current!.getBoundingClientRect()
    setPos(x === null || y === null ? { top: r.bottom + 6, left: r.right - 248 } : { top: y, left: x })
  }
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    // La tecla de menú del teclado manda el evento sin coordenadas reales.
    openAt(e.clientX || e.clientY ? e.clientX : null, e.clientX || e.clientY ? e.clientY : null)
  }
  // El clic izquierdo no abre nada; Enter y Espacio (detail 0) sí, para quien usa el teclado.
  const onClick = (e: React.MouseEvent) => {
    if (e.detail !== 0) return
    if (pos) setPos(null)
    else openAt(null, null)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')]
    const i = items.indexOf(document.activeElement as HTMLElement)
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }

  return (
    <>
      <button
        ref={btn}
        className={className}
        onClick={onClick}
        onContextMenu={onContextMenu}
        aria-haspopup="menu"
        aria-expanded={!!pos}
        aria-label={label}
        draggable={!!drag}
        data-tip={drag ? 'Clic derecho: opciones. Arrastralo a otro canal para moverlo.' : 'Clic derecho: opciones'}
        onDragStart={drag ? (e) => (setPos(null), personDrag.start(drag, e)) : undefined}
        onDragEnd={drag ? () => personDrag.end() : undefined}
      >
        {body}
      </button>
      {pos &&
        createPortal(
          <div
            ref={pop}
            className="menu person-menu"
            role="menu"
            onKeyDown={onKeyDown}
            style={place ?? { top: pos.top, left: pos.left, visibility: "hidden" }}
          >
            {children(() => setPos(null))}
          </div>,
          document.body
        )}
    </>
  )
}
