import { useState } from 'react'
import { AudioLines, Hash, Minus, Plus, Trash2, X } from 'lucide-react'
import { useLayer, trapFocus } from '@/shared/ui/Modal'
import { Switch } from '@/shared/ui/Switch'
import { errorMessage } from '@/shared/errors'
import { ChannelCard } from './ChannelCard'
import { COLORS, ICONS, KINDS, VOICE_MODES, VOICE_MODE_HINTS, type ChannelColor, type ChannelKind, type ChannelType, type VoiceMode } from './channelMeta'
import type { Channel, ChannelPatch } from './useChannels'

type Props = {
  channel: Channel | null // null = crear
  serverId: string
  index: number
  canDelete: boolean
  onSave: (patch: ChannelPatch & { name: string; type?: ChannelType }) => Promise<void>
  onDelete: () => Promise<void>
  onClose: () => void
}

export function ChannelEditor({ channel, serverId, index, canDelete, onSave, onDelete, onClose }: Props) {
  useLayer(onClose)
  const [draft, setDraft] = useState<Required<ChannelPatch>>({
    name: channel?.name ?? '',
    kind: channel && channel.kind in KINDS ? channel.kind : 'charla',
    icon: channel?.icon ?? KINDS.charla.icon,
    color: channel?.color ?? KINDS.charla.color,
    description: channel?.description ?? '',
    user_limit: channel?.user_limit ?? null,
    voice_mode: channel?.voice_mode ?? 'abierto',
    join_muted: channel?.join_muted ?? false,
    quiet: channel?.quiet ?? false,
    allow_camera: channel?.allow_camera ?? true,
    allow_screen: channel?.allow_screen ?? true,
    allow_music: channel?.allow_music ?? false,
    allow_chat: channel?.allow_chat ?? true
  })
  const [type, setType] = useState<ChannelType>(channel?.type ?? 'voz')
  const isText = type === 'texto'
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }))

  const pickType = (t: ChannelType) => {
    setType(t)
    if (t === 'texto') set({ icon: 'hash', color: 'sand' })
    else pickKind(draft.kind)
  }

  const pickKind = (kind: ChannelKind) => {
    const k = KINDS[kind]
    set({ kind, icon: k.icon, color: k.color, voice_mode: k.mode, ...k.rules })
  }

  const run = async (kind: 'save' | 'delete', fn: () => Promise<void>) => {
    setBusy(kind)
    setError(null)
    try {
      await fn()
      onClose()
    } catch (e) {
      if (!(e instanceof Error && e.name === "CancelledError")) setError(errorMessage(e))
      setBusy(null)
    }
  }

  const preview: Channel = {
    id: channel?.id ?? 'preview',
    server_id: serverId,
    type,
    position: index,
    ...draft,
    name: draft.name || 'Nuevo canal',
    description: draft.description || null
  }

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet-float-preview" aria-label="Vista previa" inert>
        <div className="float-card">
          <span className="label">Vista previa</span>
          <ChannelCard channel={preview} index={index} occupants={[]} current={false} connecting={false} canEdit={false} onJoin={() => undefined} onEdit={() => undefined} />
          <p className="faint tiny">Así ven el canal los miembros de la estación.</p>
        </div>
      </div>
      <aside className="sheet" role="dialog" aria-modal="true" aria-label={channel ? 'Editar canal' : 'Nuevo canal'} onKeyDown={trapFocus}>
        <div className="sheet-head">
          <h2 className="grow" style={{ fontSize: '1.1rem' }}>{channel ? 'Editar canal' : 'Nuevo canal'}</h2>
          <button className="btn ghost sm" onClick={onClose}><X size={15} /> Cerrar</button>
        </div>

        <form className="sheet-body" id="channel-form" onSubmit={(e) => (e.preventDefault(), void run('save', () => onSave({
              ...draft,
              ...(draft.voice_mode === 'silencio' ? { join_muted: true, allow_camera: false, allow_screen: false, allow_music: false, allow_chat: false } : {}),
              ...(channel ? {} : { type }),
              name: draft.name.trim(),
              description: draft.description?.trim() || null
            })))}>

          {!channel && (
            <div className="field">
              <span className="label">Clase de canal</span>
              <div className="segmented wide" role="radiogroup" aria-label="Clase de canal">
                <button type="button" role="radio" aria-checked={!isText} className={!isText ? 'on' : ''} onClick={() => pickType('voz')}>
                  <span className="row" style={{ gap: 6 }}><AudioLines size={14} /> Voz</span>
                </button>
                <button type="button" role="radio" aria-checked={isText} className={isText ? 'on' : ''} onClick={() => pickType('texto')}>
                  <span className="row" style={{ gap: 6 }}><Hash size={14} /> Texto</span>
                </button>
              </div>
              <span className="faint tiny">
                {isText
                  ? 'Un canal aparte para dejar cosas por escrito: guías, links, imágenes y archivos.'
                  : 'Llamada con cámara, pantalla compartida y su propio chat.'}
              </span>
            </div>
          )}

          <label className="field">
            <span className="label">Nombre</span>
            <input className="input" autoFocus required maxLength={40} value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={isText ? 'Ej.: general' : 'Ej.: Ranked'} />
          </label>
          <label className="field">
            <span className="label">Descripción</span>
            <input className="input" maxLength={120} value={draft.description ?? ''} onChange={(e) => set({ description: e.target.value })} placeholder="Para qué es este canal (opcional)" />
          </label>

          {!isText && (
          <div className="field">
            <span className="label">Tipo</span>
            <div className="kind-grid" role="radiogroup">
              {(Object.keys(KINDS) as ChannelKind[]).map((k) => {
                const Icon = ICONS[KINDS[k].icon]
                const hex = COLORS[KINDS[k].color].hex
                return (
                  <button type="button" role="radio" aria-checked={draft.kind === k} key={k} className={`kind-option ${draft.kind === k ? 'on' : ''}`} onClick={() => pickKind(k)}>
                    <span className="ico" style={{ background: `color-mix(in srgb, ${hex} 16%, transparent)`, color: hex }}><Icon size={16} /></span>
                    <span className="grow">
                      <span className="strong">{KINDS[k].name}</span>
                      <span className="faint tiny" style={{ display: 'block' }}>{KINDS[k].hint}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          )}

          <div className="field">
            <span className="label">Icono</span>
            <div className="icon-grid" role="radiogroup">
              {Object.entries(ICONS).map(([id, Icon]) => (
                <button type="button" role="radio" aria-checked={draft.icon === id} aria-label={id} key={id} className={`icon-choice ${draft.icon === id ? 'on' : ''}`} onClick={() => set({ icon: id })}>
                  <Icon size={16} />
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="label">Color</span>
            <div className="swatches" role="radiogroup">
              {(Object.keys(COLORS) as ChannelColor[]).map((c) => (
                <button type="button" role="radio" aria-checked={draft.color === c} aria-label={COLORS[c].name} data-tip={COLORS[c].name} key={c}
                  className={`swatch ${draft.color === c ? 'on' : ''}`} style={{ background: COLORS[c].hex }} onClick={() => set({ color: c })} />
              ))}
            </div>
          </div>

          {!isText && (<>
          <div className="field">
            <span className="label">Límite de personas</span>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <label className="row small">
                <Switch checked={draft.user_limit === null} onChange={(v) => set({ user_limit: v ? null : 5 })} label="Sin límite" /> Sin límite
              </label>
              {draft.user_limit !== null && (
                <span className="stepper">
                  <button type="button" className="icon-btn" aria-label="Menos" onClick={() => set({ user_limit: Math.max(2, (draft.user_limit ?? 2) - 1) })}><Minus size={15} /></button>
                  <span className="value mono">{draft.user_limit}</span>
                  <button type="button" className="icon-btn" aria-label="Más" onClick={() => set({ user_limit: Math.min(25, (draft.user_limit ?? 2) + 1) })}><Plus size={15} /></button>
                </span>
              )}
            </div>
          </div>

          <div className="field">
            <span className="label">Modo de voz</span>
            <div className="kind-grid" role="radiogroup" aria-label="Modo de voz">
              {(Object.keys(VOICE_MODES) as VoiceMode[]).map((m) => (
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.voice_mode === m}
                  key={m}
                  className={`kind-option compact ${draft.voice_mode === m ? 'on' : ''}`}
                  onClick={() => set({ voice_mode: m })}
                >
                  <span className="grow">
                    <span className="strong small">{VOICE_MODES[m]}</span>
                    <span className="faint tiny block">{VOICE_MODE_HINTS[m]}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="label">Reglas del canal</span>
            <div className="rules">
              {(
                [
                  ['allow_chat', 'Chat del canal', 'Un chat propio para este canal, aparte de los canales de texto.'],
                  ['join_muted', 'Entrar silenciado', 'El micrófono arranca apagado al entrar.'],
                  ['quiet', 'Sin sonidos de aviso', 'No suenan entradas ni salidas de gente.'],
                  ['allow_camera', 'Permitir cámara', 'Si se apaga, nadie puede encender la cámara acá.'],
                  ['allow_screen', 'Permitir compartir pantalla', 'Si se apaga, nadie puede compartir pantalla acá.'],
                  ['allow_music', 'Permitir música', 'Cualquiera en el canal pone música de YouTube. Cada uno la apaga o le baja el volumen para sí.']
                ] as const
              ).map(([key, title, hint]) => {
                const forced = draft.voice_mode === 'silencio' && key !== 'quiet'
                const value = forced ? key === 'join_muted' : draft[key]
                return (
                  <label key={key} className={`rule-row ${forced ? 'disabled' : ''}`}>
                    <span className="grow">
                      <span className="strong small">{title}</span>
                      <span className="faint tiny block">
                        {!forced ? hint : key === 'allow_chat' ? 'En silencio total no hay chat.' : 'Incluido en silencio total.'}
                      </span>
                    </span>
                    <Switch checked={value} disabled={forced} onChange={(v) => set({ [key]: v })} label={title} />
                  </label>
                )
              })}
            </div>
          </div>
          </>)}
          {error && <p className="error-text">{error}</p>}
        </form>

        <div className="sheet-foot">
          {channel && (
            <button className="btn danger" disabled={!canDelete || !!busy} data-tip={canDelete ? undefined : 'La estación necesita al menos un canal'} onClick={() => void run('delete', onDelete)}>
              {busy === 'delete' ? <span className="spinner" /> : <Trash2 size={15} />} Borrar
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" type="submit" form="channel-form" disabled={!draft.name.trim() || !!busy}>
            {busy === 'save' && <span className="spinner" />} {channel ? 'Guardar' : 'Crear canal'}
          </button>
        </div>
      </aside>
    </div>
  )
}
