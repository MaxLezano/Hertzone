import { useState } from 'react'
import { AtSign, RefreshCw } from 'lucide-react'
import { supabase } from '@/shared/supabase'
import { errorMessage } from '@/shared/errors'
import { Menu } from '@/shared/ui/Menu'
import { Avatar } from '@/shared/ui/Avatar'
import { plainBody } from './mentions'

type Mention = {
  id: string
  channelId: string
  serverId: string
  channelName: string
  serverName: string
  author: string
  avatarUrl: string | null
  text: string
  at: string
}

type Props = {
  userId: string
  /** Menciones sin leer en todas las estaciones (para el contador). */
  unread: number
  servers: { id: string; name: string }[]
  onOpen: (serverId: string, channelId: string) => void
}

const when = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

async function fetchMentions(userId: string, servers: Props['servers']): Promise<Mention[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id,channel_id,server_id,author_id,body,created_at')
    .or(`mention_all.eq.true,mentions.cs.{${userId}}`)
    .neq('author_id', userId)
    .order('created_at', { ascending: false })
    .limit(30)
  if (error) throw error
  const rows = (data ?? []) as { id: string; channel_id: string; server_id: string; author_id: string; body: string; created_at: string }[]
  if (!rows.length) return []

  const channelIds = [...new Set(rows.map((r) => r.channel_id))]
  const people = [...new Set(rows.flatMap((r) => [r.author_id, ...[...r.body.matchAll(/<@([0-9a-f-]{36})>/g)].map((m) => m[1])]))]
  const [channels, profiles] = await Promise.all([
    supabase.from('channels').select('id,name').in('id', channelIds),
    supabase.from('profiles').select('id,display_name,avatar_url').in('id', people)
  ])
  if (channels.error) throw channels.error
  if (profiles.error) throw profiles.error
  const channelName = new Map((channels.data ?? []).map((c: { id: string; name: string }) => [c.id, c.name]))
  const profile = new Map(
    (profiles.data ?? []).map((p: { id: string; display_name: string; avatar_url: string | null }) => [p.id, p])
  )
  const serverName = new Map(servers.map((s) => [s.id, s.name]))
  return rows
    .filter((r) => channelName.has(r.channel_id))
    .map((r) => ({
      id: r.id,
      channelId: r.channel_id,
      serverId: r.server_id,
      channelName: channelName.get(r.channel_id) ?? 'Canal',
      serverName: serverName.get(r.server_id) ?? 'Estación',
      author: profile.get(r.author_id)?.display_name ?? 'Alguien',
      avatarUrl: profile.get(r.author_id)?.avatar_url ?? null,
      text: plainBody(r.body, (id) => profile.get(id)?.display_name ?? 'alguien'),
      at: r.created_at
    }))
}

/** Bandeja de menciones: las últimas veces que te nombraron, en todas tus estaciones. */
export function MentionsInbox({ userId, unread, servers, onOpen }: Props) {
  const [items, setItems] = useState<Mention[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      setItems(await fetchMentions(userId, servers))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Menu
      trigger={({ toggle, open }) => (
        <button
          className="btn ghost"
          onClick={() => {
            if (!open) void load()
            toggle()
          }}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <AtSign size={16} /> Menciones
          {unread > 0 && <span className="count-badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
      )}
    >
      {(close) => (
        <div className="mentions-inbox">
          <div className="menu-title row" style={{ gap: 8 }}>
            <span className="strong small grow">Menciones</span>
            <button className="btn ghost sm" onClick={() => void load()} disabled={loading}>
              {loading ? <span className="spinner" /> : <RefreshCw size={13} />} Actualizar
            </button>
          </div>
          <div className="menu-sep" />
          {error ? (
            <p className="error-text small" style={{ padding: '0.5rem 0.6rem' }}>{error}</p>
          ) : !items ? (
            <div className="stack" style={{ gap: 10, padding: '0.6rem' }}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="row" style={{ gap: 10 }}>
                  <span className="skeleton" style={{ width: 28, height: 28, borderRadius: 14 }} />
                  <span className="skeleton" style={{ height: 12, flex: 1 }} />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <p className="faint small" style={{ padding: '0.75rem 0.6rem' }}>Nadie te mencionó todavía.</p>
          ) : (
            <div className="mentions-list">
              {items.map((m) => (
                <button
                  key={m.id}
                  role="menuitem"
                  className="mention-item"
                  onClick={() => (close(), onOpen(m.serverId, m.channelId))}
                >
                  <Avatar name={m.author} url={m.avatarUrl} size={28} />
                  <span className="mention-item-body">
                    <span className="row" style={{ gap: 6 }}>
                      <span className="strong small ellipsis">{m.author}</span>
                      <span className="faint tiny ellipsis grow">{m.channelName} · {m.serverName}</span>
                      <span className="faint tiny">{when.format(new Date(m.at))}</span>
                    </span>
                    <span className="mention-item-text small">{m.text || 'Adjunto'}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Menu>
  )
}
