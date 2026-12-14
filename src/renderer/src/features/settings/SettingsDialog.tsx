import { useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { AppWindow, FlaskConical, Info, Keyboard, Mic, Palette, User, Volume2, X } from 'lucide-react'
import { useLayer, trapFocus } from '@/shared/ui/Modal'
import { DEMO_ENABLED } from '@/features/dev/demo'
import { DevSection } from '@/features/dev/DevSection'
import { AboutSection, AccountSection, AppearanceSection, AppSection, ShortcutsSection, SoundsSection, VoiceVideoSection } from './sections'

/** Ajustes personales de la app. Los de cada estación están en StationSettingsDialog. */
export type SettingsTab = 'account' | 'appearance' | 'voice' | 'sounds' | 'shortcuts' | 'app' | 'about' | 'dev'

const PERSONAL: { id: SettingsTab; label: string; icon: typeof User }[] = [
  { id: 'account', label: 'Cuenta', icon: User },
  { id: 'appearance', label: 'Apariencia', icon: Palette },
  { id: 'voice', label: 'Voz y video', icon: Mic },
  { id: 'sounds', label: 'Sonidos', icon: Volume2 },
  { id: 'shortcuts', label: 'Atajos', icon: Keyboard },
  { id: 'app', label: 'Aplicación', icon: AppWindow }
]
const TITLES: Record<SettingsTab, string> = {
  account: 'Cuenta', appearance: 'Apariencia', voice: 'Voz y video', sounds: 'Sonidos', shortcuts: 'Atajos', app: 'Aplicación', about: 'Acerca de', dev: 'Pruebas'
}

type Props = {
  session: Session
  initialTab?: SettingsTab
  onClose: () => void
  onSignOut: () => void
}

export function SettingsDialog(p: Props) {
  useLayer(p.onClose)
  const [tab, setTab] = useState<SettingsTab>(p.initialTab ?? 'account')

  const item = ({ id, label, icon: Icon }: { id: SettingsTab; label: string; icon: typeof User }) => (
    <button key={id} className={`nav-item ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}>
      <Icon size={16} /> {label}
    </button>
  )

  return (
    <div className="modal-backdrop blur" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="settings" role="dialog" aria-modal="true" aria-label="Ajustes" onKeyDown={trapFocus}>
        <nav className="settings-nav" aria-label="Secciones de ajustes">
          <span className="label">Vos</span>
          {PERSONAL.map(item)}
          <span className="spacer" />
          {DEMO_ENABLED && item({ id: 'dev', label: 'Pruebas', icon: FlaskConical })}
          {item({ id: 'about', label: 'Acerca de', icon: Info })}
        </nav>
        <div className="settings-main">
          <div className="settings-top">
            <h2 className="grow">{TITLES[tab]}</h2>
            <button className="btn ghost sm" onClick={p.onClose} aria-label="Cerrar ajustes">
              <X size={15} /> Cerrar
            </button>
          </div>
          <section className="settings-content" key={tab}>
            {tab === 'account' && <AccountSection session={p.session} onSignOut={p.onSignOut} />}
            {tab === 'appearance' && <AppearanceSection />}
            {tab === 'voice' && <VoiceVideoSection />}
            {tab === 'sounds' && <SoundsSection />}
            {tab === 'shortcuts' && <ShortcutsSection />}
            {tab === 'app' && <AppSection />}
            {tab === 'about' && <AboutSection />}
            {DEMO_ENABLED && tab === 'dev' && <DevSection />}
          </section>
        </div>
      </div>
    </div>
  )
}
