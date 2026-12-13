import { useState } from 'react'
import { Hash, LayoutGrid, Network, UserPlus, Plus } from 'lucide-react'
import { ChannelMap } from './ChannelMap'
import { usePersonDrop } from '@/features/presence/personDrag'
import { EmptyState } from '@/shared/ui/Skeleton'
import type { PresenceUser } from '@/features/presence/usePresence'
import { ChannelCard, ChannelCardSkeleton, UnreadBadges } from './ChannelCard'
import { COLORS, channelNumber } from './channelMeta'
import { hasVoiceChat, type Channel } from './useChannels'
import type { UnreadCount } from '@/features/text/useUnread'

type DeckProps = {
  serverId: string
  channels: Channel[]
  loading: boolean
  error: string | null
  occupants: (channelId: string) => PresenceUser[]
  currentId: string | null
  openId: string | null
  connectingId: string | null
  isOwner: boolean
  stationName: string
  onJoin: (c: Channel) => void
  onEdit: (c: Channel) => void
  /** Abre el chat propio de un canal de voz. */
  onChat: (c: Channel) => void
  onCreate: () => void
  onInvite: () => void
  /** Se llama cuando termina la animación de conexión (inmediato en la vista de lista). */
  onTravelEnd: () => void
  unread: (channelId: string) => UnreadCount
}

/** Vista principal en reposo: canales como tarjetas. */
const VIEW_KEY = 'hertzone.deckView'

export function ChannelDeck(p: DeckProps) {
  const [view, setView] = useState<'map' | 'list'>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'map'))
  const changeView = (v: 'map' | 'list') => (setView(v), localStorage.setItem(VIEW_KEY, v))
  const showMap = view === 'map' && !p.error && p.channels.length > 0

  return (
    <section className={`deck ${showMap ? 'with-map' : ''}`} aria-label="Canales">
      <div className="deck-head">
        <div className="grow">
          <span className="label">Canales</span>
          <h1 className="ellipsis">{p.stationName}</h1>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Vista de canales">
          <button role="radio" aria-checked={view === 'map'} className={view === 'map' ? 'on' : ''} onClick={() => changeView('map')}>
            <span className="row" style={{ gap: 6 }}><Network size={14} /> Mapa</span>
          </button>
          <button role="radio" aria-checked={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => changeView('list')}>
            <span className="row" style={{ gap: 6 }}><LayoutGrid size={14} /> Lista</span>
          </button>
        </div>
        <button className="btn" onClick={p.onInvite}>
          <UserPlus size={16} /> Invitar
        </button>
        {p.isOwner && (
          <button className="btn" onClick={p.onCreate}>
            <Plus size={16} /> Nuevo canal
          </button>
        )}
      </div>
      {p.loading && p.channels.length === 0 ? (
        <div className="deck-grid">
          {[0, 1, 2].map((i) => <ChannelCardSkeleton key={i} index={i} />)}
        </div>
      ) : p.error ? (
        <EmptyState title="No se pudieron cargar los canales" text={p.error} />
      ) : p.channels.length === 0 ? (
        <EmptyState title="Sin canales" text="Esta estación todavía no tiene canales.">
          {p.isOwner && (
            <button className="btn primary" onClick={p.onCreate}>
              <Plus size={16} /> Crear canal
            </button>
          )}
        </EmptyState>
      ) : showMap ? (
        <ChannelMap
          key={p.serverId}
          serverId={p.serverId}
          onTravelEnd={p.onTravelEnd}
          channels={p.channels}
          occupants={p.occupants}
          currentId={p.currentId}
          openId={p.openId}
          connectingId={p.connectingId}
          isOwner={p.isOwner}
          unread={p.unread}
          onJoin={p.onJoin}
          onEdit={p.onEdit}
          onChat={p.onChat}
        />
      ) : (
        <div className="deck-grid">
          {p.channels.map((c, i) => (
            <ChannelCard
              key={c.id}
              channel={c}
              index={i}
              occupants={p.occupants(c.id)}
              current={c.type === 'texto' ? p.openId === c.id : p.currentId === c.id}
              connecting={p.connectingId === c.id}
              canEdit={p.isOwner}
              onJoin={() => (p.onJoin(c), c.type !== 'texto' && p.onTravelEnd())}
              onEdit={() => p.onEdit(c)}
              onChat={() => p.onChat(c)}
              unread={p.unread(c.id)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

type StripProps = {
  channels: Channel[]
  occupants: (channelId: string) => PresenceUser[]
  currentId: string | null
  openId?: string | null
  connectingId: string | null
  onJoin: (c: Channel) => void
  unread: (channelId: string) => UnreadCount
}

/** En llamada: tira compacta de presets para saltar de canal. */
export function ChannelStrip(p: StripProps) {
  return (
    <nav className="preset-strip" aria-label="Cambiar de canal">
      {p.channels.map((c, i) => (
        <Preset key={c.id} c={c} i={i} p={p} />
      ))}
    </nav>
  )
}

function Preset({ c, i, p }: { c: Channel; i: number; p: StripProps }) {
  const isText = c.type === 'texto'
  const current = isText ? p.openId === c.id : p.currentId === c.id
  const n = isText ? 0 : p.occupants(c.id).length
  const drop = usePersonDrop(isText ? null : c)
  return (
    <button
      className={`preset ${current ? 'current' : ''} ${drop.active ? 'drop-ok' : ''} ${drop.over ? 'drop-over' : ''}`}
      style={{ ['--ch-color' as string]: COLORS[c.color]?.hex }}
      onClick={() => !current && p.onJoin(c)}
      aria-current={current}
      {...drop.props}
    >
      <span className="mono faint">{channelNumber(i)}</span>
      {isText && <Hash size={12} className="faint" />}
      {c.name}
      {p.connectingId === c.id && <span className="spinner" />}
      {current ? (
        <span className="on-air">{isText ? 'Abierto' : 'Acá'}</span>
      ) : isText ? (
        <UnreadBadges unread={p.unread(c.id)} compact />
      ) : (
        <>
          {hasVoiceChat(c) && <UnreadBadges unread={p.unread(c.id)} compact />}
          {n > 0 && <span className="mono n">{n}</span>}
        </>
      )}
    </button>
  )
}
