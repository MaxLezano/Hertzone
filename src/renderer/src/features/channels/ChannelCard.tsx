import { MessageSquare, Pencil } from 'lucide-react'
import { Avatar } from '@/shared/ui/Avatar'
import type { PresenceUser } from '@/features/presence/usePresence'
import { usePersonDrop } from '@/features/presence/personDrag'
import { COLORS, ICONS, VOICE_MODES, channelNumber, kindOf } from './channelMeta'
import { hasVoiceChat, type Channel } from './useChannels'
import type { UnreadCount } from '@/features/text/useUnread'

type Props = {
  channel: Channel
  index: number
  occupants: PresenceUser[]
  current: boolean
  connecting: boolean
  canEdit: boolean
  onJoin: () => void
  onEdit: () => void
  /** Abre el chat propio del canal de voz (sin entrar a la llamada). */
  onChat?: () => void
  unread?: UnreadCount
}

export function ChannelCard({ channel, index, occupants, current, connecting, canEdit, onJoin, onEdit, onChat, unread }: Props) {
  const Icon = ICONS[channel.icon] ?? ICONS['audio-lines']
  const color = COLORS[channel.color]?.hex ?? COLORS.amber.hex
  const full = !!channel.user_limit && occupants.length >= channel.user_limit && !current
  const isText = channel.type === 'texto'
  const chat = !isText && !!onChat && hasVoiceChat(channel)
  // Caras + "+N" para que nunca invadan la fila de botones (con "Chat" hay menos lugar).
  const maxFaces = chat && canEdit ? 2 : 4
  const shown = occupants.length > maxFaces ? occupants.slice(0, maxFaces - 1) : occupants
  const drop = usePersonDrop(isText || channel.id === 'preview' ? null : channel)

  if (isText) {
    return (
      <article
        className={`ch-card text ${current ? 'current' : ''} ${unread?.unread ? 'has-unread' : ''}`}
        style={{ ['--ch-color' as string]: color, animationDelay: `${index * 30}ms` }}
        aria-label={`${channelNumber(index)} ${channel.name}`}
      >
        <div className="ch-head">
          <span className="mono faint">{channelNumber(index)}</span>
          <span className="ch-kind">
            <Icon size={12} /> Texto
          </span>
          <span className="grow" />
          <UnreadBadges unread={unread} />
        </div>
        <div>
          <div className="ch-name ellipsis">{channel.name}</div>
          <div className="ch-desc ellipsis">{channel.description || 'Mensajes, imágenes, videos y links.'}</div>
        </div>
        <div className="ch-occupants">
          <span className="mono faint">Canal de texto</span>
        </div>
        <div className="ch-foot">
          {current ? (
            <span className="chip live">Abierto</span>
          ) : (
            <button className="btn primary sm" onClick={onJoin}>
              Abrir
            </button>
          )}
          {canEdit && (
            <button className="btn ghost sm" onClick={onEdit}>
              <Pencil size={13} /> Editar
            </button>
          )}
        </div>
      </article>
    )
  }

  return (
    <article
      className={`ch-card ${current ? 'current' : ''} ${drop.active ? 'drop-ok' : ''} ${drop.over ? 'drop-over' : ''}`}
      style={{ ['--ch-color' as string]: color, animationDelay: `${index * 30}ms` }}
      aria-label={`${channelNumber(index)} ${channel.name}`}
      {...drop.props}
    >
      {drop.over && <div className="drop-label">Mover acá</div>}
      <div className="ch-head">
        <span className="mono faint">{channelNumber(index)}</span>
        <span className="ch-kind">
          <Icon size={12} /> {kindOf(channel.kind).name}
        </span>
        <span className="grow" />
        {chat && <UnreadBadges unread={unread} compact />}
        {channel.voice_mode !== 'abierto' && <span className="chip">{VOICE_MODES[channel.voice_mode]}</span>}
        {channel.user_limit && (
          <span className={`chip ${full ? 'live' : ''}`}>
            {occupants.length}/{channel.user_limit}
          </span>
        )}
      </div>
      <div>
        <div className="ch-name ellipsis">{channel.name}</div>
        <div className="ch-desc ellipsis">{channel.description || kindOf(channel.kind).hint}</div>
      </div>
      <div className="ch-occupants">
        {occupants.length === 0 ? (
          <span className="mono faint">Vacío</span>
        ) : (
          <>
            {shown.map((u) => (
              <Avatar key={u.userId} name={u.name} url={u.avatarUrl} size={26} />
            ))}
            {occupants.length > shown.length && <span className="mono faint more">+{occupants.length - shown.length}</span>}
            {occupants.length <= shown.length && occupants.length === 1 && <span className="small faint more">{occupants[0].name}</span>}
          </>
        )}
      </div>
      <div className="ch-foot">
        {current ? (
          <span className="chip live">Estás acá</span>
        ) : connecting ? (
          <span className="chip accent ch-connecting" role="status">
            <span className="spinner" /> Conectando
          </span>
        ) : (
          <button className="btn primary sm" onClick={onJoin} disabled={full} data-tip={full ? 'Canal lleno' : undefined}>
            Entrar
          </button>
        )}
        {chat && (
          <button className="btn ghost sm" onClick={onChat}>
            <MessageSquare size={13} /> Chat
          </button>
        )}
        {canEdit && (
          <button className="btn ghost sm" onClick={onEdit}>
            <Pencil size={13} /> Editar
          </button>
        )}
      </div>
    </article>
  )
}

/** Menciones (con @) y mensajes sin leer de un canal de texto o del chat de un canal de voz. */
export function UnreadBadges({ unread, compact }: { unread?: UnreadCount; compact?: boolean }) {
  if (!unread?.unread) return null
  const n = (x: number) => (x > 99 ? '99+' : String(x))
  return (
    <>
      {unread.mentions > 0 && (
        <span className="mention-badge" aria-label={`${unread.mentions} ${unread.mentions === 1 ? 'mención' : 'menciones'}`}>
          @{n(unread.mentions)}
        </span>
      )}
      <span className="unread-badge" aria-label={`${unread.unread} sin leer`}>
        {compact ? n(unread.unread) : `${n(unread.unread)} ${unread.unread === 1 ? 'nuevo' : 'nuevos'}`}
      </span>
    </>
  )
}

export function ChannelCardSkeleton({ index }: { index: number }) {
  return (
    <div className="ch-card skeleton-card" style={{ animationDelay: `${index * 60}ms` }} aria-hidden>
      <div className="ch-head">
        <span className="skeleton" style={{ width: 44, height: 12 }} />
        <span className="skeleton" style={{ width: 64, height: 18, borderRadius: 99 }} />
      </div>
      <span className="skeleton" style={{ width: '60%', height: 16 }} />
      <span className="skeleton" style={{ width: '85%', height: 12 }} />
      <div className="ch-foot">
        <span className="skeleton" style={{ width: 70, height: 28 }} />
      </div>
    </div>
  )
}
