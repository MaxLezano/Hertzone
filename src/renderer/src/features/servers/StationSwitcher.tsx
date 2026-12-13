import { useEffect } from 'react'
import { ChevronDown, Inbox, Link2, Plus } from 'lucide-react'
import { Menu } from '@/shared/ui/Menu'
import { StationMark } from '@/shared/ui/Avatar'
import { Skeleton } from '@/shared/ui/Skeleton'
import { stationIconUrl, type Server } from './serverApi'
import type { UnreadCount } from '@/features/text/useUnread'
import { UnreadBadges } from '@/features/channels/ChannelCard'

type Props = {
  servers: Server[]
  loaded: boolean
  selected: Server | null
  voiceServerId: string | null
  pendingInvites: number
  unread: Record<string, UnreadCount>
  onSelect: (id: string) => void
  onCreate: () => void
  onJoin: () => void
  onInvitations: () => void
}

export function StationSwitcher(p: Props) {
  // Ctrl+1..9 cambia de estación.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.shiftKey || e.altKey) return
      const n = Number(e.key)
      if (n >= 1 && n <= 9 && p.servers[n - 1]) {
        e.preventDefault()
        p.onSelect(p.servers[n - 1].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [p.servers, p.onSelect])

  if (!p.loaded) return <Skeleton w={160} h={36} r={10} />

  // En el botón sólo se avisa lo de las otras estaciones: lo de la actual ya se ve en los canales.
  const others = p.servers.filter((s) => s.id !== p.selected?.id).map((s) => p.unread[s.id])
  const otherMentions = others.reduce((n, u) => n + (u?.mentions ?? 0), 0)
  const otherUnread = others.some((u) => u?.unread)

  return (
    <Menu
      placement="down-left"
      trigger={({ toggle, open }) => (
        <button className="station-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
          {p.selected ? <StationMark id={p.selected.id} name={p.selected.name} icon={stationIconUrl(p.selected.icon_path)} /> : null}
          <span className="label">Estación</span>
          <span className="ellipsis strong">{p.selected?.name ?? 'Ninguna'}</span>
          {p.selected?.id === p.voiceServerId && <span className="live-dot" aria-label="En llamada" />}
          {otherMentions > 0 ? (
            <span className="mention-badge" aria-label="Menciones en otras estaciones">@{otherMentions > 99 ? '99+' : otherMentions}</span>
          ) : (
            otherUnread && <span className="unread-dot" aria-label="Mensajes nuevos en otras estaciones" />
          )}
          <ChevronDown size={15} className="faint" />
        </button>
      )}
    >
      {(close) => (
        <div className="station-pop">
          <div className="menu-title label">Tus estaciones</div>
          {p.servers.length === 0 && <p className="faint small" style={{ padding: '0.25rem 0.6rem 0.5rem' }}>Todavía no estás en ninguna.</p>}
          {p.servers.map((s, i) => (
            <button
              key={s.id}
              role="menuitem"
              className={`station-item ${s.id === p.selected?.id ? 'on' : ''}`}
              onClick={() => (close(), p.onSelect(s.id))}
            >
              <StationMark id={s.id} name={s.name} icon={stationIconUrl(s.icon_path)} />
              <span className="ellipsis">{s.name}</span>
              {s.id === p.voiceServerId && <span className="live-dot" aria-label="En llamada" />}
              <UnreadBadges unread={p.unread[s.id]} compact />
              {i < 9 && <span className="kbd-hint mono faint">Ctrl {i + 1}</span>}
            </button>
          ))}
          <div className="menu-sep" />
          <button role="menuitem" className="menu-item" onClick={() => (close(), p.onCreate())}>
            <Plus size={16} /> Crear estación
          </button>
          <button role="menuitem" className="menu-item" onClick={() => (close(), p.onJoin())}>
            <Link2 size={16} /> Unirme con un link
          </button>
          <button role="menuitem" className="menu-item" onClick={() => (close(), p.onInvitations())}>
            <Inbox size={16} /> Invitaciones
            {p.pendingInvites > 0 && <span className="count-badge" style={{ marginLeft: 'auto' }}>{p.pendingInvites}</span>}
          </button>
        </div>
      )}
    </Menu>
  )
}
