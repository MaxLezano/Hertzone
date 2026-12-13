import { useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AudioLines, FlaskConical, Info, Keyboard, ListOrdered, Mic, Palette, Send, SlidersHorizontal, User, Users, Volume2, X } from 'lucide-react'
import { useLayer, trapFocus } from '@/shared/ui/Modal'
import { StationMark } from '@/shared/ui/Avatar'
import { stationIconUrl, type Server } from '@/features/servers/serverApi'
import type { Channel } from '@/features/channels/useChannels'
import { ChannelsSection, GeneralSection, InviteSection, MembersSection } from '@/features/servers/stationSections'
import { DEMO_ENABLED } from '@/features/dev/demo'
import { SoundboardSection } from '@/features/soundboard/Soundboard'
import { DevSection } from '@/features/dev/DevSection'
import { AboutSection, AccountSection, AppearanceSection, ShortcutsSection, SoundsSection, VoiceVideoSection } from './sections'

export type SettingsTab =
  | 'account' | 'appearance' | 'voice' | 'sounds' | 'shortcuts' | 'about'
  | 'invite' | 'members' | 'channels' | 'soundboard' | 'general' | 'dev'

const PERSONAL: { id: SettingsTab; label: string; icon: typeof User }[] = [
  { id: 'account', label: 'Cuenta', icon: User },
  { id: 'appearance', label: 'Apariencia', icon: Palette },
  { id: 'voice', label: 'Voz y video', icon: Mic },
  { id: 'sounds', label: 'Sonidos', icon: Volume2 },
  { id: 'shortcuts', label: 'Atajos', icon: Keyboard }
]
const STATION: { id: SettingsTab; label: string; icon: typeof User }[] = [
  { id: 'invite', label: 'Invitar', icon: Send },
  { id: 'members', label: 'Miembros', icon: Users },
  { id: 'channels', label: 'Canales', icon: ListOrdered },
  { id: 'soundboard', label: 'Botonera', icon: AudioLines },
  { id: 'general', label: 'General', icon: SlidersHorizontal }
]
const TITLES: Record<SettingsTab, string> = {
  account: 'Cuenta', appearance: 'Apariencia', voice: 'Voz y video', sounds: 'Sonidos', shortcuts: 'Atajos', about: 'Acerca de',
  invite: 'Invitar', members: 'Miembros', channels: 'Canales', soundboard: 'Botonera', general: 'General', dev: 'Pruebas'
}

type Props = {
  session: Session
  initialTab?: SettingsTab
  server: Server | null
  /** Rango en la estación: 3 dueño, 2 admin, 1 moderador, 0 miembro. */
  myRank: number
  channels: Channel[]
  onEditChannel: (c: Channel | null) => void
  onDeleteChannel: (c: Channel) => void
  onReorderChannels: (ids: string[]) => Promise<void>
  onLeaveStation: () => Promise<void>
  onStationChanged: () => void
  onClose: () => void
  onSignOut: () => void
}

export function SettingsDialog(p: Props) {
  useLayer(p.onClose)
  const stationTabs = STATION.map((s) => s.id)
  const [tab, setTab] = useState<SettingsTab>(p.initialTab ?? 'account')
  const current = !p.server && stationTabs.includes(tab) ? 'account' : tab
  const myId = p.session.user.id
  const isOwner = p.server?.owner_id === myId
  const isAdmin = isOwner || p.myRank >= 2

  const item = ({ id, label, icon: Icon }: { id: SettingsTab; label: string; icon: typeof User }) => (
    <button key={id} className={`nav-item ${current === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={current === id ? 'page' : undefined}>
      <Icon size={16} /> {label}
    </button>
  )

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="settings" role="dialog" aria-modal="true" aria-label="Ajustes" onKeyDown={trapFocus}>
        <nav className="settings-nav" aria-label="Secciones de ajustes">
          <span className="label">Vos</span>
          {PERSONAL.map(item)}
          {p.server && (
            <>
              <span className="label row" style={{ gap: 6 }}>
                Estación
              </span>
              <div className="row small strong" style={{ gap: 8, padding: '0 0.6rem 0.4rem', minWidth: 0 }}>
                <StationMark id={p.server.id} name={p.server.name} size={20} icon={stationIconUrl(p.server.icon_path)} />
                <span className="ellipsis">{p.server.name}</span>
              </div>
              {STATION.map(item)}
            </>
          )}
          <span className="spacer" />
          {DEMO_ENABLED && item({ id: 'dev', label: 'Pruebas', icon: FlaskConical })}
          {item({ id: 'about', label: 'Acerca de', icon: Info })}
        </nav>
        <div className="settings-main">
          <div className="settings-top">
            <h2 className="grow">{TITLES[current]}</h2>
            <button className="btn ghost sm" onClick={p.onClose} aria-label="Cerrar ajustes">
              <X size={15} /> Cerrar
            </button>
          </div>
          <section className="settings-content" key={current}>
            {current === 'account' && <AccountSection session={p.session} onSignOut={p.onSignOut} />}
            {current === 'appearance' && <AppearanceSection />}
            {current === 'voice' && <VoiceVideoSection />}
            {current === 'sounds' && <SoundsSection />}
            {current === 'shortcuts' && <ShortcutsSection />}
            {current === 'about' && <AboutSection />}
            {DEMO_ENABLED && current === 'dev' && <DevSection />}
            {p.server && current === 'invite' && <InviteSection server={p.server} isOwner={isAdmin} />}
            {p.server && current === 'members' && <MembersSection server={p.server} myId={myId} myRank={isOwner ? 3 : p.myRank} />}
            {p.server && current === 'channels' && (
              <ChannelsSection channels={p.channels} isOwner={isAdmin} onEdit={p.onEditChannel} onDelete={p.onDeleteChannel} onReorder={p.onReorderChannels} />
            )}
            {p.server && current === 'soundboard' && <SoundboardSection server={p.server} myId={myId} myRank={isOwner ? 3 : p.myRank} />}
            {p.server && current === 'general' && (
              <GeneralSection server={p.server} isOwner={isOwner} onLeave={p.onLeaveStation} onDeleted={p.onClose} onChanged={p.onStationChanged} />
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
