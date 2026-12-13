import { useState } from 'react'
import { ArrowDown, ArrowUp, Crown, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Switch } from '@/shared/ui/Switch'
import { Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { COLORS, type ChannelColor } from '@/features/channels/channelMeta'
import { PERM_GROUPS, ROLE_TEMPLATES, type Access, type PermKey, type StationRole } from './roles'
import { rolesApi } from './useRoles'

/** Etiqueta de rol con su color. El dueño lleva corona. */
export function RoleChip({ role, owner }: { role: StationRole | null; owner?: boolean }) {
  if (owner) {
    return (
      <span className="chip role-owner">
        <Crown size={12} /> Dueño
      </span>
    )
  }
  if (!role) return null
  const hex = COLORS[role.color]?.hex ?? COLORS.slate.hex
  return (
    <span className="chip role-chip" style={{ ['--role-color' as string]: hex }}>
      <span className="role-dot" aria-hidden /> {role.name}
    </span>
  )
}

type Draft = { name: string; color: ChannelColor; perms: PermKey[] }

type Props = {
  serverId: string
  access: Access
  /** null mientras cargan; error si no se pudieron traer. */
  roles: StationRole[] | null
  error: unknown
  onRetry: () => void
}

export function RolesSection({ serverId, access, roles, error, onRetry }: Props) {
  const { toast, confirm } = useFeedback()
  const [busy, setBusy] = useState<string | null>(null)
  /** Rol que se está editando ('new' = uno nuevo). */
  const [editing, setEditing] = useState<StationRole | 'new' | null>(null)
  const canManage = access.me.can('manage_roles')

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

  if (error && !roles?.length) {
    return (
      <div className="settings-card">
        <p className="strong">No se pudieron cargar los roles</p>
        <p className="faint small" style={{ margin: '0.25rem 0 0.75rem' }}>{errorMessage(error)}</p>
        <button className="btn sm" onClick={onRetry}>Reintentar</button>
      </div>
    )
  }
  if (!roles) {
    return (
      <div className="settings-card stack" style={{ gap: 12 }}>
        {[0, 1, 2].map((i) => <Skeleton key={i} w={`${50 + i * 12}%`} h={14} />)}
      </div>
    )
  }

  // Los que puedo ordenar: por debajo del mío y sin el de por defecto (siempre queda abajo de todo).
  const movable = access.below.filter((r) => !r.is_default)
  const move = (role: StationRole, dir: 1 | -1) => {
    const list = [...movable] // de mayor a menor
    const i = list.findIndex((r) => r.id === role.id)
    const j = i - dir
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    void run(`move:${role.id}`, () => rolesApi.reorder(serverId, [...list].reverse().map((r) => r.id)))
  }

  const remove = async (role: StationRole) => {
    const ok = await confirm({
      title: `Borrar el rol ${role.name}`,
      message: `Quienes lo tienen pasan a ${access.defaultRole?.name ?? 'el rol por defecto'}.`,
      confirmLabel: 'Borrar rol',
      danger: true
    })
    if (ok) await run(`delete:${role.id}`, () => rolesApi.remove(role.id), 'Rol borrado')
  }

  if (editing) {
    return (
      <RoleEditor
        role={editing === 'new' ? null : editing}
        access={access}
        onCancel={() => setEditing(null)}
        onSave={async (d) => {
          const done =
            editing === 'new'
              ? await run('save', () => rolesApi.create(serverId, d.name, d.color, d.perms), 'Rol creado')
              : await run('save', () => rolesApi.update(editing.id, d.name, d.color, d.perms), 'Rol guardado')
          if (done) setEditing(null)
        }}
        saving={busy === 'save'}
      />
    )
  }

  return (
    <>
      <div className="settings-card">
        <div className="row" style={{ marginBottom: '0.75rem' }}>
          <span className="label grow">Roles de la estación</span>
          {canManage && (
            <button className="btn sm" onClick={() => setEditing('new')} disabled={!!busy}>
              <Plus size={14} /> Nuevo rol
            </button>
          )}
        </div>
        <p className="faint small" style={{ marginBottom: '0.75rem' }}>
          Arriba, más poder. Cada uno sólo actúa sobre gente con un rol más abajo que el suyo, y sólo da o edita roles por debajo del propio.
        </p>
        <div className="member">
          <RoleChip role={null} owner />
          <span className="grow faint small">Todos los permisos. No se puede cambiar.</span>
        </div>
        {access.roles.map((r) => {
          const editable = canManage && r.position < access.me.level
          const i = movable.findIndex((x) => x.id === r.id)
          return (
            <div key={r.id} className="member">
              <RoleChip role={r} />
              <span className="grow faint small ellipsis">
                {r.is_default ? 'Por defecto: lo recibe quien entra. ' : ''}
                {r.perms.length === 0 ? 'Sin permisos extra' : `${r.perms.length} permiso${r.perms.length === 1 ? '' : 's'}`}
              </span>
              {editable && i >= 0 && (
                <>
                  <button className="btn ghost sm" disabled={!!busy || i === 0} onClick={() => move(r, 1)} aria-label={`Subir ${r.name}`} data-tip="Subir">
                    {busy === `move:${r.id}` ? <span className="spinner" /> : <ArrowUp size={14} />} Subir
                  </button>
                  <button className="btn ghost sm" disabled={!!busy || i === movable.length - 1} onClick={() => move(r, -1)} aria-label={`Bajar ${r.name}`} data-tip="Bajar">
                    <ArrowDown size={14} /> Bajar
                  </button>
                </>
              )}
              {editable && (
                <button className="btn ghost sm" disabled={!!busy} onClick={() => setEditing(r)}>
                  <Pencil size={13} /> Editar
                </button>
              )}
              {editable && !r.is_default && (
                <button className="btn ghost sm danger-text" disabled={!!busy} onClick={() => void remove(r)}>
                  {busy === `delete:${r.id}` ? <span className="spinner" /> : <Trash2 size={13} />} Borrar
                </button>
              )}
            </div>
          )
        })}
        {!canManage && <p className="faint small" style={{ marginTop: '0.75rem' }}>Para crear o editar roles hace falta el permiso "Gestionar roles".</p>}
      </div>
    </>
  )
}

function RoleEditor({ role, access, saving, onSave, onCancel }: {
  role: StationRole | null
  access: Access
  saving: boolean
  onSave: (d: Draft) => Promise<void>
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Draft>({ name: role?.name ?? '', color: role?.color ?? 'slate', perms: role?.perms ?? [] })
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const toggle = (perm: PermKey, on: boolean) => set({ perms: on ? [...draft.perms, perm] : draft.perms.filter((p) => p !== perm) })
  // Sólo se dan permisos que uno tiene (el dueño, todos).
  const mine = (perm: PermKey) => access.me.can(perm)
  const applyTemplate = (t: (typeof ROLE_TEMPLATES)[number]) => set({ name: draft.name || t.name, color: t.color, perms: t.perms.filter(mine) })

  return (
    <form className="stack" style={{ gap: 0 }} onSubmit={(e) => (e.preventDefault(), void onSave({ ...draft, name: draft.name.trim() }))}>
      {!role && (
        <div className="settings-card">
          <span className="label">Empezar desde una plantilla</span>
          <div className="role-templates">
            {ROLE_TEMPLATES.map((t) => (
              <button type="button" key={t.name} className="kind-option compact" onClick={() => applyTemplate(t)}>
                <span className="role-dot big" style={{ ['--role-color' as string]: COLORS[t.color].hex }} aria-hidden />
                <span className="grow">
                  <span className="strong small">{t.name}</span>
                  <span className="faint tiny block">{t.hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="settings-card stack" style={{ gap: 12 }}>
        <label className="field">
          <span className="label">Nombre</span>
          <input className="input" autoFocus required maxLength={32} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ej.: Capitán" />
        </label>
        <div className="field">
          <span className="label">Color</span>
          <div className="swatches" role="radiogroup" aria-label="Color del rol">
            {(Object.keys(COLORS) as ChannelColor[]).map((c) => (
              <button type="button" role="radio" aria-checked={draft.color === c} aria-label={COLORS[c].name} data-tip={COLORS[c].name} key={c}
                className={`swatch ${draft.color === c ? 'on' : ''}`} style={{ background: COLORS[c].hex }} onClick={() => set({ color: c })} />
            ))}
          </div>
        </div>
      </div>

      {PERM_GROUPS.map((g) => (
        <div key={g.title} className="settings-card">
          <span className="label">{g.title}</span>
          <div className="rules">
            {g.perms.map((p) => {
              const allowed = mine(p.key)
              return (
                <label key={p.key} className={`rule-row ${allowed ? '' : 'disabled'}`}>
                  <span className="grow">
                    <span className="strong small">{p.label}</span>
                    <span className="faint tiny block">{allowed ? p.hint : 'No lo podés dar porque no lo tenés.'}</span>
                  </span>
                  <Switch checked={draft.perms.includes(p.key)} disabled={!allowed} onChange={(v) => toggle(p.key, v)} label={p.label} />
                </label>
              )
            })}
          </div>
        </div>
      ))}

      <div className="row role-editor-foot">
        <button type="button" className="btn ghost" onClick={onCancel} disabled={saving}>
          <X size={15} /> Cancelar
        </button>
        <span className="grow" />
        <button className="btn primary" disabled={saving || !draft.name.trim()}>
          {saving && <span className="spinner" />} {role ? 'Guardar rol' : 'Crear rol'}
        </button>
      </div>
    </form>
  )
}
