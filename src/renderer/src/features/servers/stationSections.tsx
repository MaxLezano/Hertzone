import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Globe, ImagePlus, Check, UserPlus, Lock, LogOut, Pencil, Plus, RefreshCw, Send, ShieldBan, Trash2, UserMinus } from 'lucide-react'
import { Switch } from '@/shared/ui/Switch'
import { Avatar, StationMark } from '@/shared/ui/Avatar'
import { Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { COLORS, ICONS, KINDS, VOICE_MODES, channelNumber, kindOf } from '@/features/channels/channelMeta'
import type { Channel } from '@/features/channels/useChannels'
import { inviteLink, serverApi, stationIconUrl, type Ban, type FriendInviteState, type Member, type PendingInvite, type Server } from './serverApi'
import type { Access } from './roles'
import { RoleChip } from './RolesSection'

/** Ejecuta una acción marcando cuál está ocupada; muestra el error como aviso. */
function useBusy() {
  const { toast } = useFeedback()
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key)
    try {
      await fn()
      if (ok) toast(ok, 'success')
      return true
    } catch (e) {
      toast(errorMessage(e), 'error')
      return false
    } finally {
      setBusy(null)
    }
  }
  return { busy, run }
}

const Spin = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on ? <span className="spinner" /> : <>{children}</>)

function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="stack" style={{ gap: 12, padding: '0.5rem 0.25rem' }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row" style={{ gap: 12 }}>
          <Skeleton w={32} h={32} r={16} />
          <Skeleton w={`${40 + ((i * 23) % 40)}%`} h={12} />
        </div>
      ))}
    </div>
  )
}

// ─── Invitar ─────────────────────────────────────────────────────────────────

/** Tus amigos con un botón para invitarlos a la estación. */
function FriendInvites({ server, onInvited }: { server: Server; onInvited: () => void }) {
  const { busy, run } = useBusy()
  const [friends, setFriends] = useState<FriendInviteState[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setError(null)
    void serverApi
      .friendsFor(server.id)
      .then(setFriends)
      .catch((e) => (setFriends([]), setError(errorMessage(e))))
  }, [server.id])
  useEffect(load, [load])

  const invite = (f: FriendInviteState) =>
    void run(`friend:${f.user_id}`, () => serverApi.inviteFriend(server.id, f.user_id), `Invitación enviada a ${f.display_name}`).then(
      (ok) => ok && (load(), onInvited())
    )

  return (
    <div className="settings-card">
      <span className="label">Tus amigos</span>
      {!friends ? (
        <ListSkeleton rows={2} />
      ) : error ? (
        <div className="row" style={{ marginTop: 6 }}>
          <p className="error-text small grow">{error}</p>
          <button className="btn sm" onClick={load}>Reintentar</button>
        </div>
      ) : friends.length === 0 ? (
        <p className="faint small" style={{ marginTop: 6 }}>Todavía no tenés amigos agregados. Sumalos desde Amigos, en la barra superior.</p>
      ) : (
        friends.map((f) => (
          <div key={f.user_id} className="member">
            <Avatar name={f.display_name} url={f.avatar_url} size={30} />
            <span className="grow ellipsis strong">{f.display_name}</span>
            {f.state === 'member' ? (
              <span className="friend-state faint small"><Check size={14} /> Ya está</span>
            ) : f.state === 'invited' ? (
              <span className="friend-state faint small"><Send size={14} /> Invitado</span>
            ) : (
              <button className="btn sm" disabled={!!busy} onClick={() => invite(f)}>
                <Spin on={busy === `friend:${f.user_id}`}><UserPlus size={14} /></Spin> Invitar
              </button>
            )}
          </div>
        ))
      )}
    </div>
  )
}

export function InviteSection({ server, isOwner }: { server: Server; isOwner: boolean }) {
  const { toast } = useFeedback()
  const { busy, run } = useBusy()
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState<PendingInvite[] | null>(null)

  const load = useCallback(() => {
    if (!isOwner) return setPending([])
    void serverApi.pendingInvites(server.id).then(setPending).catch(() => setPending([]))
  }, [server.id, isOwner])
  useEffect(load, [load])

  const invite = () =>
    run('invite', async () => {
      await serverApi.invite(server.id, email)
      toast(`Invitación enviada a ${email.trim().toLowerCase()}`, 'success')
      setEmail('')
      load()
    })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink(server.invite_code))
      toast('Link copiado', 'success')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      {isOwner && <FriendInvites server={server} onInvited={load} />}
      {isOwner ? (
        <form className="settings-card stack" onSubmit={(e) => (e.preventDefault(), void invite())}>
          <span className="label">Invitar por Gmail</span>
          <div className="row">
            <input className="input" type="email" value={email} placeholder="amigo@gmail.com" onChange={(e) => setEmail(e.target.value)} />
            <button className="btn primary" disabled={busy === 'invite' || !email.trim()}>
              <Spin on={busy === 'invite'}><Send size={16} /></Spin> Invitar
            </button>
          </div>
          <p className="faint small">Le aparece en Hertzone cuando inicie sesión con esa cuenta.</p>
        </form>
      ) : (
        <p className="settings-card muted small">Sólo el dueño y los admins pueden enviar invitaciones.</p>
      )}

      {isOwner && (
        <div className="settings-card">
          <span className="label">Pendientes</span>
          {!pending ? (
            <ListSkeleton rows={2} />
          ) : pending.length === 0 ? (
            <p className="faint small">No hay invitaciones esperando respuesta.</p>
          ) : (
            pending.map((p) => (
              <div key={p.id} className="member">
                <Avatar name={p.invited_email} size={30} />
                <span className="grow ellipsis">{p.invited_email}</span>
                <span className="faint tiny mono">{new Date(p.created_at).toLocaleDateString()}</span>
              </div>
            ))
          )}
        </div>
      )}

      <div className="settings-card">
        {server.is_public ? (
          <div className="stack">
            <span className="label row"><Globe size={13} /> Link público</span>
            <div className="row">
              <input className="input mono" readOnly value={inviteLink(server.invite_code)} onFocus={(e) => e.target.select()} />
              <button className="btn" onClick={() => void copy()}><Copy size={16} /> Copiar</button>
            </div>
            <p className="faint small">Cualquiera con este link puede entrar.</p>
          </div>
        ) : (
          <p className="row muted small"><Lock size={15} /> Estación privada: sólo se entra con invitación.</p>
        )}
      </div>
    </>
  )
}

// ─── Miembros ────────────────────────────────────────────────────────────────

export function MembersSection({ server, myId, access }: { server: Server; myId: string; access: Access }) {
  const { toast, confirm } = useFeedback()
  const { busy, run } = useBusy()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [bans, setBans] = useState<Ban[]>([])
  const canBan = access.me.can('ban')

  const load = useCallback(() => {
    void serverApi.members(server.id).then(setMembers).catch((e) => (setMembers([]), toast(errorMessage(e), 'error')))
    if (canBan) void serverApi.bans(server.id).then(setBans).catch(() => undefined)
  }, [server.id, canBan, toast])
  useEffect(load, [load])

  const act = async (kind: 'kick' | 'ban', m: Member) => {
    const ok = await confirm({
      title: kind === 'kick' ? `Expulsar a ${m.display_name}` : `Vetar a ${m.display_name}`,
      message:
        kind === 'kick'
          ? 'Sale de la estación y de cualquier canal. Puede volver si lo invitas de nuevo.'
          : 'Sale de la estación y no podrá volver ni con invitación ni con el link (el link se regenera).',
      confirmLabel: kind === 'kick' ? 'Expulsar' : 'Vetar',
      danger: true
    })
    if (!ok) return
    await run(
      `${kind}:${m.user_id}`,
      () => (kind === 'kick' ? serverApi.kick(server.id, m.user_id) : serverApi.ban(server.id, m.user_id)),
      kind === 'kick' ? `${m.display_name} fue expulsado` : `${m.display_name} fue vetado`
    )
    load()
  }

  const changeRole = (m: Member, roleId: string) => {
    const role = access.roles.find((r) => r.id === roleId)
    if (!role) return
    void run(
      `role:${m.user_id}`,
      () => serverApi.setRole(server.id, m.user_id, role.is_default ? null : role.id),
      `${m.display_name} ahora es ${role.name}`
    ).then(load)
  }

  return (
    <>
      <div className="settings-card">
        <span className="label">{members ? `${members.length} miembro${members.length === 1 ? '' : 's'}` : 'Miembros'}</span>
        {!members ? (
          <ListSkeleton />
        ) : (
          members.map((m) => (
            <div key={m.user_id} className="member">
              <Avatar name={m.display_name} url={m.avatar_url} size={32} />
              <span className="grow ellipsis strong">
                {m.display_name} {m.user_id === myId && <span className="faint small">(vos)</span>}
              </span>
              {(() => {
                const canAct = access.canActOn(m.user_id)
                const role = access.roleOf(m.user_id)
                return (
                  <div className="row" style={{ gap: 4 }}>
                    {canAct && access.me.can('manage_roles') && role ? (
                      <label className="role-select">
                        <span className="sr-only">Rol de {m.display_name}</span>
                        <select
                          className="input sm"
                          value={role.id}
                          disabled={!!busy}
                          onChange={(e) => changeRole(m, e.target.value)}
                        >
                          {access.below.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                        {busy === `role:${m.user_id}` && <span className="spinner" />}
                      </label>
                    ) : (
                      <RoleChip role={role} owner={access.isOwner(m.user_id)} />
                    )}
                    {canAct && access.me.can('kick') && (
                      <button className="btn ghost sm" disabled={!!busy} onClick={() => void act('kick', m)}>
                        <Spin on={busy === `kick:${m.user_id}`}><UserMinus size={14} /></Spin> Expulsar
                      </button>
                    )}
                    {canAct && access.me.can('ban') && (
                      <button className="btn danger sm" disabled={!!busy} onClick={() => void act('ban', m)}>
                        <Spin on={busy === `ban:${m.user_id}`}><ShieldBan size={14} /></Spin> Vetar
                      </button>
                    )}
                  </div>
                )
              })()}
            </div>
          ))
        )}
      </div>
      {access.me.can('ban') && bans.length > 0 && (
        <div className="settings-card">
          <span className="label">Vetados</span>
          {bans.map((b) => (
            <div key={b.user_id} className="member">
              <Avatar name={b.email || '?'} size={30} />
              <span className="grow ellipsis">{b.email || 'Cuenta sin correo'}</span>
              <button
                className="btn ghost sm"
                disabled={!!busy}
                onClick={() => void run(`unban:${b.user_id}`, () => serverApi.unban(server.id, b.user_id), 'Veto quitado').then(load)}
              >
                <Spin on={busy === `unban:${b.user_id}`}>{null}</Spin> Quitar veto
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// ─── Canales ─────────────────────────────────────────────────────────────────

type ChannelsProps = {
  channels: Channel[]
  isOwner: boolean
  onEdit: (c: Channel | null) => void
  onDelete: (c: Channel) => void
  onReorder: (ids: string[]) => Promise<void>
}

export function ChannelsSection({ channels, isOwner, onEdit, onDelete, onReorder }: ChannelsProps) {
  const { busy, run } = useBusy()
  const move = (i: number, dir: -1 | 1) => {
    const ids = channels.map((c) => c.id)
    ;[ids[i], ids[i + dir]] = [ids[i + dir], ids[i]]
    void run('reorder', () => onReorder(ids))
  }

  return (
    <>
      <div className="settings-card">
        <div className="row" style={{ marginBottom: '0.5rem' }}>
          <span className="label grow">{channels.length} canal{channels.length === 1 ? '' : 'es'}</span>
          {isOwner && (
            <button className="btn sm" onClick={() => onEdit(null)}>
              <Plus size={14} /> Nuevo canal
            </button>
          )}
        </div>
        {channels.map((c, i) => {
          const Icon = ICONS[c.icon] ?? ICONS[KINDS.charla.icon]
          return (
            <div key={c.id} className="reorder-row">
              <span className="mono faint tiny" style={{ width: '3rem' }}>{channelNumber(i)}</span>
              <span className="ch-icon" style={{ color: COLORS[c.color]?.hex }}><Icon size={16} /></span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong small ellipsis">{c.name}</div>
                <div className="faint tiny ellipsis">
                  {c.type === 'texto' ? 'Texto' : (
                    <>
                      {kindOf(c.kind).name} · {VOICE_MODES[c.voice_mode]}
                      {c.user_limit ? ` · máx. ${c.user_limit}` : ''}
                    </>
                  )}
                </div>
              </div>
              {isOwner && (
                <div className="row" style={{ gap: 2 }}>
                  <button className="icon-btn sm" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} aria-label={`Subir ${c.name}`} data-tip="Subir">
                    <ArrowUp size={15} />
                  </button>
                  <button className="icon-btn sm" disabled={i === channels.length - 1 || !!busy} onClick={() => move(i, 1)} aria-label={`Bajar ${c.name}`} data-tip="Bajar">
                    <ArrowDown size={15} />
                  </button>
                  <button className="btn ghost sm" onClick={() => onEdit(c)}>
                    <Pencil size={14} /> Editar
                  </button>
                  <button className="icon-btn sm danger" disabled={channels.length <= 1} onClick={() => onDelete(c)} aria-label={`Borrar ${c.name}`} data-tip={channels.length <= 1 ? 'Debe quedar al menos un canal' : 'Borrar'}>
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {!isOwner && <p className="faint small">Para editar los canales hace falta el permiso "Gestionar canales".</p>}
    </>
  )
}

// ─── General ─────────────────────────────────────────────────────────────────

type GeneralProps = {
  server: Server
  isOwner: boolean
  /** Puede cambiar nombre, imagen y si es pública (permiso "editar la estación"). */
  canEdit: boolean
  canInvite: boolean
  onLeave: () => Promise<void>; onDeleted: () => void; onChanged: () => void }

export function GeneralSection({ server, isOwner, canEdit, canInvite, onLeave, onDeleted, onChanged }: GeneralProps) {
  const { confirm } = useFeedback()
  const { busy, run } = useBusy()
  const [name, setName] = useState(server.name)
  useEffect(() => setName(server.name), [server.name])
  const fileInput = useRef<HTMLInputElement>(null)

  const leaveCard = (
      <div className="settings-card danger-zone row">
        <div className="grow">
          <div className="strong">Salir de la estación</div>
          <div className="faint small">Para volver vas a necesitar otra invitación (o el link, si es pública).</div>
        </div>
        <button className="btn danger" disabled={busy === 'leave'} onClick={() => void run('leave', onLeave)}>
          <Spin on={busy === 'leave'}><LogOut size={16} /></Spin> Salir
        </button>
      </div>
  )
  if (!canEdit && !isOwner) return leaveCard

  const remove = async () => {
    const yes = await confirm({
      title: `Borrar ${server.name}`,
      message: 'Se borran sus canales, invitaciones y miembros, y se corta cualquier llamada en curso. No se puede deshacer.',
      confirmLabel: 'Borrar para siempre',
      danger: true
    })
    if (yes && (await run('delete', () => serverApi.remove(server.id), 'Estación borrada'))) onDeleted()
  }

  const save = (key: string, fn: () => Promise<unknown>, ok?: string) => void run(key, fn, ok).then((done) => done && onChanged())
  const pickIcon = (file: File | undefined) => file && save('icon', () => serverApi.setIcon(server, file), 'Imagen actualizada')

  return (
    <>
      {canEdit && (<>
      <div className="settings-card">
        <span className="label">Imagen de la estación</span>
        <div className="row" style={{ gap: 14, marginTop: 8 }}>
          <span className={`icon-preview ${busy === 'icon' ? 'busy' : ''}`}>
            <StationMark id={server.id} name={server.name} size={64} icon={stationIconUrl(server.icon_path)} />
            {busy === 'icon' && <span className="spinner" />}
          </span>
          <div className="grow stack" style={{ gap: 8 }}>
            <p className="faint small">Se recorta en un cuadrado. PNG, JPG, WebP o GIF (sin animación).</p>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" disabled={!!busy} onClick={() => fileInput.current?.click()}>
                <ImagePlus size={14} /> {server.icon_path ? 'Cambiar imagen' : 'Subir imagen'}
              </button>
              {server.icon_path && (
                <button className="btn ghost sm" disabled={!!busy} onClick={() => save('icon-remove', () => serverApi.removeIcon(server), 'Imagen quitada')}>
                  <Spin on={busy === 'icon-remove'}><Trash2 size={14} /></Spin> Usar la inicial
                </button>
              )}
            </div>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(e) => (pickIcon(e.target.files?.[0]), (e.target.value = ''))}
          />
        </div>
      </div>

      <form className="settings-card stack" onSubmit={(e) => (e.preventDefault(), save('rename', () => serverApi.rename(server.id, name), 'Nombre actualizado'))}>
        <span className="label">Nombre de la estación</span>
        <div className="row">
          <input className="input" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={busy === 'rename' || !name.trim() || name.trim() === server.name}>
            <Spin on={busy === 'rename'}>{null}</Spin> Guardar
          </button>
        </div>
      </form>

      <div className="settings-card">
        <div className="setting-row">
          <div className="grow">
            <div>Estación pública</div>
            <div className="faint small">Cualquiera con el link puede entrar. Si está apagado, sólo con invitación.</div>
          </div>
          {busy === 'public' && <span className="spinner" />}
          <Switch checked={server.is_public} disabled={busy === 'public'} onChange={(v) => save('public', () => serverApi.setPublic(server.id, v))} label="Estación pública" />
        </div>
        {server.is_public && canInvite && (
          <div className="setting-row">
            <div className="grow">
              <div>Regenerar link</div>
              <div className="faint small">El link anterior deja de funcionar.</div>
            </div>
            <button className="btn sm" disabled={busy === 'regen'} onClick={() => save('regen', () => serverApi.regenerateCode(server.id), 'Link regenerado')}>
              <Spin on={busy === 'regen'}><RefreshCw size={14} /></Spin> Regenerar
            </button>
          </div>
        )}
      </div>

      </>)}

      {!isOwner ? leaveCard : (
      <div className="settings-card danger-zone row">
        <div className="grow">
          <div className="strong">Borrar estación</div>
          <div className="faint small">La elimina para todos.</div>
        </div>
        <button className="btn danger" disabled={busy === 'delete'} onClick={() => void remove()}>
          <Spin on={busy === 'delete'}><Trash2 size={16} /></Spin> Borrar
        </button>
      </div>
      )}
    </>
  )
}
