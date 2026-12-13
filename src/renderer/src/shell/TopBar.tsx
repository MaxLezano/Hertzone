import type { ReactNode } from 'react'
import { ChevronDown, Inbox, LogOut, Settings, User, Users } from 'lucide-react'
import { Emblem } from '@/brand/Emblem'
import { Wordmark } from '@/brand/Logo'
import { Avatar } from '@/shared/ui/Avatar'
import { Menu } from '@/shared/ui/Menu'
import type { Me } from '@/features/presence/usePresence'
import { UpdateButton } from '@/features/update/UpdateButton'
import { WindowControls } from './WindowControls'

type Props = {
  me: Me
  email: string
  onAir: boolean
  switcher: ReactNode
  mentions: ReactNode
  pendingInvites: number
  onInvitations: () => void
  friendRequests: number
  onFriends: () => void
  onSettings: () => void
  onAccount: () => void
  onSignOut: () => void
}

export function TopBar(p: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <Emblem size={28} mode={p.onAir ? 'live' : 'static'} />
        <Wordmark />
      </div>
      <span className="topbar-sep" />
      {p.switcher}
      <div className="topbar-actions">
        <UpdateButton inCall={p.onAir} />
        {p.mentions}
        <button className="btn ghost" onClick={p.onFriends}>
          <Users size={16} /> Amigos
          {p.friendRequests > 0 && <span className="count-badge">{p.friendRequests}</span>}
        </button>
        <button className="btn ghost" onClick={p.onInvitations}>
          <Inbox size={16} /> Invitaciones
          {p.pendingInvites > 0 && <span className="count-badge">{p.pendingInvites}</span>}
        </button>
        <button className="btn ghost" onClick={p.onSettings} data-tip="Ctrl+,">
          <Settings size={16} /> Ajustes
        </button>
        <Menu
          trigger={({ toggle, open }) => (
            <button className="account-btn" onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label="Tu cuenta">
              <Avatar name={p.me.name} url={p.me.avatarUrl} size={28} />
              <ChevronDown size={14} className="faint" />
            </button>
          )}
        >
          {(close) => (
            <>
              <div className="account-head">
                <Avatar name={p.me.name} url={p.me.avatarUrl} size={36} />
                <div style={{ minWidth: 0 }}>
                  <div className="strong small ellipsis">{p.me.name}</div>
                  <div className="faint tiny ellipsis">{p.email}</div>
                </div>
              </div>
              <div className="menu-sep" />
              <button role="menuitem" className="menu-item" onClick={() => (close(), p.onAccount())}>
                <User size={15} /> Mi cuenta
              </button>
              <button role="menuitem" className="menu-item danger" onClick={() => (close(), p.onSignOut())}>
                <LogOut size={15} /> Cerrar sesión
              </button>
            </>
          )}
        </Menu>
        <WindowControls />
      </div>
    </header>
  )
}
