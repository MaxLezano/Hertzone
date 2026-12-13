import { useState } from 'react'
import { AudioLines, ListOrdered, Send, ShieldCheck, SlidersHorizontal, Users, X, type LucideIcon } from 'lucide-react'
import { useLayer, trapFocus } from '@/shared/ui/Modal'
import { StationMark } from '@/shared/ui/Avatar'
import type { Channel } from '@/features/channels/useChannels'
import { SoundboardSection } from '@/features/soundboard/Soundboard'
import { stationIconUrl, type Server } from './serverApi'
import { ChannelsSection, GeneralSection, InviteSection, MembersSection } from './stationSections'
import { RolesSection } from './RolesSection'
import type { Access, StationRole } from './roles'

export type StationTab = 'invite' | 'members' | 'roles' | 'channels' | 'soundboard' | 'general'

const TABS: { id: StationTab; label: string; icon: LucideIcon }[] = [
  { id: 'invite', label: 'Invitar', icon: Send },
  { id: 'members', label: 'Miembros', icon: Users },
  { id: 'roles', label: 'Roles', icon: ShieldCheck },
  { id: 'channels', label: 'Canales', icon: ListOrdered },
  { id: 'soundboard', label: 'Botonera', icon: AudioLines },
  { id: 'general', label: 'General', icon: SlidersHorizontal }
]

type Props = {
  server: Server
  myId: string
  access: Access
  roles: StationRole[] | null
  rolesError: unknown
  onRetryRoles: () => void
  channels: Channel[]
  initialTab?: StationTab
  onEditChannel: (c: Channel | null) => void
  onDeleteChannel: (c: Channel) => void
  onReorderChannels: (ids: string[]) => Promise<void>
  onLeaveStation: () => Promise<void>
  onStationChanged: () => void
  onClose: () => void
}

/** Ajustes de una estación: se abren desde el botón "Configurar" junto al selector de estación. */
export function StationSettingsDialog(p: Props) {
  useLayer(p.onClose)
  const [tab, setTab] = useState<StationTab>(p.initialTab ?? 'invite')
  const can = p.access.me.can
  const title = TABS.find((t) => t.id === tab)?.label ?? ''

  return (
    <div className="modal-backdrop blur" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="settings" role="dialog" aria-modal="true" aria-label={`Ajustes de ${p.server.name}`} onKeyDown={trapFocus}>
        <nav className="settings-nav" aria-label="Secciones de la estación">
          <span className="label">Estación</span>
          <div className="row small strong" style={{ gap: 8, padding: '0 0.6rem 0.6rem', minWidth: 0 }}>
            <StationMark id={p.server.id} name={p.server.name} size={20} icon={stationIconUrl(p.server.icon_path)} />
            <span className="ellipsis">{p.server.name}</span>
          </div>
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>
        <div className="settings-main">
          <div className="settings-top">
            <h2 className="grow">{title}</h2>
            <button className="btn ghost sm" onClick={p.onClose} aria-label="Cerrar ajustes de la estación">
              <X size={15} /> Cerrar
            </button>
          </div>
          <section className="settings-content" key={tab}>
            {tab === 'invite' && <InviteSection server={p.server} isOwner={can('invite')} />}
            {tab === 'members' && <MembersSection server={p.server} myId={p.myId} access={p.access} />}
            {tab === 'roles' && <RolesSection serverId={p.server.id} access={p.access} roles={p.roles} error={p.rolesError} onRetry={p.onRetryRoles} />}
            {tab === 'channels' && (
              <ChannelsSection channels={p.channels} isOwner={can('manage_channels')} onEdit={p.onEditChannel} onDelete={p.onDeleteChannel} onReorder={p.onReorderChannels} />
            )}
            {tab === 'soundboard' && <SoundboardSection server={p.server} myId={p.myId} canManage={can('manage_sounds')} />}
            {tab === 'general' && (
              <GeneralSection server={p.server} isOwner={p.access.me.isOwner} canEdit={can('manage_station')} canInvite={can('invite')} onLeave={p.onLeaveStation} onDeleted={p.onClose} onChanged={p.onStationChanged} />
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
