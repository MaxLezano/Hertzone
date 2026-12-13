import { Volume2 } from 'lucide-react'
import { Modal } from '@/shared/ui/Modal'
import { playSound } from '@/shared/sound/sounds'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { DeviceSelect, MicTest } from '@/features/settings/sections'

type Props = {
  channelName: string
  onJoin: () => void
  onClose: () => void
}

/** Antes de la primera llamada: elegir y probar micrófono y salida, con el nivel en vivo. */
export function AudioCheckDialog({ channelName, onJoin, onClose }: Props) {
  const s = useSettings()
  const done = () => settingsStore.set({ audioChecked: true })

  return (
    <Modal
      title="Antes de tu primera llamada"
      subtitle="Revisá que te escuchen bien y que vos escuches a los demás. Lo podés cambiar después en Ajustes."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => (done(), onJoin())}>
            Saltear
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={() => (done(), onJoin())}>
            Entrar a {channelName}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 18 }}>
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Micrófono</span>
          <DeviceSelect kind="audioinput" value={s.audioInputId} onChange={(id) => settingsStore.set({ audioInputId: id })} />
          <MicTest />
          <p className="faint small">Hablá normal: la barra tiene que moverse. Si no se mueve, probá con otro micrófono.</p>
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Salida (auriculares o parlantes)</span>
          <DeviceSelect kind="audiooutput" value={s.audioOutputId} onChange={(id) => settingsStore.set({ audioOutputId: id })} />
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void playSound('join', { force: true })}>
            <Volume2 size={14} /> Probar salida
          </button>
        </div>
      </div>
    </Modal>
  )
}
