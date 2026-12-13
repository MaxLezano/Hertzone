import { useEffect, useState } from 'react'
import { useLocalParticipant } from '@livekit/components-react'
import { Check, ChevronUp, Headphones, HeadphoneOff, Mic, MicOff, MonitorOff, MonitorUp, PhoneOff, Repeat, SlidersHorizontal, Video, VideoOff, X } from 'lucide-react'
import { Menu } from '@/shared/ui/Menu'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { playSound } from '@/shared/sound/sounds'
import { settingsStore, useSettings } from '@/features/settings/settingsStore'
import { useDevices } from '@/features/settings/useDevices'
import { useVoice } from '@/features/voice/VoiceSession'
import { ScreenSharePicker, type ShareChoice } from '@/features/voice/ScreenSharePicker'
import { captureSettings } from '@/features/voice/screenQuality'
import { pttKeyName } from '@/features/voice/pttKeys'
import { startSystemAudio, stopSystemAudio } from '@/features/voice/systemAudio'
import { SoundboardButton } from '@/features/soundboard/Soundboard'

function DeviceMenu({ kind, label, onSettings }: { kind: 'audioinput' | 'videoinput'; label: string; onSettings: () => void }) {
  const devices = useDevices(kind)
  const settings = useSettings()
  const key = kind === 'audioinput' ? 'audioInputId' : 'videoInputId'
  const active = settings[key]
  return (
    <Menu
      placement="up"
      trigger={({ toggle }) => (
        <button className="tx-btn" onClick={toggle} aria-label={`Elegir ${label.toLowerCase()}`} data-tip={`Elegir ${label.toLowerCase()}`}>
          <ChevronUp size={14} />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="menu-title label">{label}</div>
          {[{ deviceId: '', label: 'Predeterminado del sistema' }, ...devices.filter((d) => d.deviceId !== 'default')].map((d) => (
            <button
              key={d.deviceId || 'default'}
              role="menuitem"
              className={`menu-item ${d.deviceId === active ? 'checked' : ''}`}
              onClick={() => (settingsStore.set({ [key]: d.deviceId }), close())}
            >
              <span className="ellipsis">{d.label || 'Dispositivo sin nombre'}</span>
              {d.deviceId === active && <Check size={15} className="check" />}
            </button>
          ))}
          <div className="menu-sep" />
          <button role="menuitem" className="menu-item" onClick={() => (close(), onSettings())}>
            <SlidersHorizontal size={15} /> Probar y configurar…
          </button>
        </>
      )}
    </Menu>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const hh = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return <>{hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`}</>
}

/** Controles que sólo existen durante una llamada (necesitan la sala de LiveKit). */
function CallControls({ onSettings, onManageSounds }: { onSettings: () => void; onManageSounds: (serverId: string) => void }) {
  const voice = useVoice()
  const { localParticipant, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant()
  const { toast } = useFeedback()
  const [picker, setPicker] = useState<null | 'start' | 'switch'>(null)
  const [busy, setBusy] = useState(false)

  // Si la pantalla deja de compartirse (o se sale de la llamada), cortar también el audio de la PC.
  useEffect(() => {
    if (!isScreenShareEnabled && !busy) void stopSystemAudio()
  }, [isScreenShareEnabled, busy])
  useEffect(() => () => void stopSystemAudio(), [])

  const toggleCamera = async () => {
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled)
    } catch (e) {
      toast(`No se pudo usar la cámara: ${errorMessage(e)}`, 'error')
    }
  }

  const share = async ({ sourceId, quality, audio }: ShareChoice) => {
    setPicker(null)
    setBusy(true)
    const q = captureSettings(quality)
    try {
      await window.hertzone.screen.selectSource(sourceId)
      // Al cambiar de fuente se reemplaza la pista existente (sin cortar antes de tener la nueva).
      if (isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false)
      // El video va sin audio: el audio de la PC se publica aparte, sin las voces de la llamada.
      await localParticipant.setScreenShareEnabled(
        true,
        { audio: false, resolution: q.resolution, contentHint: q.contentHint, selfBrowserSurface: 'include' },
        { screenShareEncoding: q.encoding, screenShareSimulcastLayers: [] }
      )
      void playSound('shareStart')
      if (audio) {
        try {
          await startSystemAudio(localParticipant, (reason) => toast(reason, 'error'))
        } catch (e) {
          toast(`Se comparte la pantalla, pero sin audio: ${errorMessage(e)}`, 'error')
        }
      } else await stopSystemAudio()
    } catch (e) {
      toast(`No se pudo compartir: ${errorMessage(e)}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const stopShare = async () => {
    try {
      await stopSystemAudio()
      await localParticipant.setScreenShareEnabled(false)
      void playSound('shareStop')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <div className="tx-group">
        <button className={`tx-btn ${isCameraEnabled ? 'on' : ''}`} onClick={() => void toggleCamera()} aria-pressed={isCameraEnabled} disabled={!voice.allowCamera} data-tip={voice.allowCamera ? 'Cámara' : 'La cámara no está permitida en este canal'}>
          {isCameraEnabled ? <Video size={17} /> : <VideoOff size={17} />} Cámara
        </button>
        <DeviceMenu kind="videoinput" label="Cámara" onSettings={onSettings} />
      </div>
      {isScreenShareEnabled ? (
        <>
          <button className="tx-btn" onClick={() => setPicker('switch')} disabled={busy} data-tip="Cambiar lo que compartís">
            <Repeat size={16} /> <TxLabel long="Cambiar fuente" short="Fuente" />
          </button>
          <button className="tx-btn off" onClick={() => void stopShare()} data-tip="Dejar de compartir">
            <MonitorOff size={16} /> <TxLabel long="Dejar de compartir" short="Dejar" />
          </button>
        </>
      ) : (
        <button className="tx-btn" onClick={() => setPicker('start')} disabled={busy || !voice.allowScreen} data-tip={voice.allowScreen ? 'Compartir pantalla' : 'Compartir pantalla no está permitido en este canal'}>
          {busy ? <span className="spinner" /> : <MonitorUp size={17} />} <TxLabel long="Compartir pantalla" short="Pantalla" />
        </button>
      )}
      <SoundboardButton onManage={onManageSounds} />
      {picker && <ScreenSharePicker switching={picker === 'switch'} onPick={(c) => void share(c)} onCancel={() => setPicker(null)} />}
    </>
  )
}

/** Texto del botón: en ventanas angostas se usa la versión corta, nunca sólo el icono. */
function TxLabel({ long, short }: { long: string; short: string }) {
  return (
    <>
      <span className="tx-long">{long}</span>
      <span className="tx-short">{short}</span>
    </>
  )
}

type Props = { channelLabel: string | null; onTestAudio: () => void; onManageSounds: (serverId: string) => void }

export function Transmitter({ channelLabel, onTestAudio, onManageSounds }: Props) {
  const voice = useVoice()
  const { pttKey } = useSettings()
  const micOff = voice.selfMuted || voice.deafened || voice.listenOnly
  const inCall = !!voice.room

  let status: React.ReactNode = 'Sin conectar'
  let statusClass = ''
  if (voice.status === 'connecting') (status = `Conectando a ${channelLabel ?? ''}…`), (statusClass = 'warn')
  else if (voice.status === 'reconnecting') (status = 'Reconectando…'), (statusClass = 'warn')
  else if (inCall && voice.connectedAt)
    (status = <>En llamada · {channelLabel} · <Elapsed since={voice.connectedAt} /></>), (statusClass = 'on-air')

  return (
    <footer className="transmitter" aria-label="Controles de voz">
      <div className="tx-left">
        {(inCall || voice.status !== 'idle') && (
          <div className={`tx-call ${statusClass}`}>
            <span className={statusClass === 'on-air' ? 'live-dot' : 'spinner'} aria-hidden />
            <div className="tx-status ellipsis">{status}</div>
          </div>
        )}
      </div>

      <div className="tx-controls">
        {inCall ? (
          <CallControls onSettings={onTestAudio} onManageSounds={onManageSounds} />
        ) : voice.status === 'idle' ? (
          <span className="faint small">Elegí un canal para entrar a la llamada</span>
        ) : null}
      </div>

      <div className="tx-right">
        <div className="tx-personal">
        {voice.pushToTalk && inCall && !voice.listenOnly ? (
          <button
            className={`tx-btn ${voice.talking ? 'talking' : ''}`}
            onMouseDown={() => voice.setTalking(true)}
            onMouseUp={() => voice.setTalking(false)}
            onMouseLeave={() => voice.talking && voice.setTalking(false)}
            aria-pressed={voice.talking}
          >
            <Mic size={17} /> {voice.talking ? 'Hablando' : <TxLabel long={`Mantené ${pttKeyName(pttKey)} para hablar`} short={`Mantené ${pttKeyName(pttKey)}`} />}
          </button>
        ) : (
          <div className="tx-group">
            <button
              className={`tx-btn ${micOff ? 'off' : ''}`}
              onClick={voice.toggleMute}
              disabled={voice.listenOnly}
              aria-pressed={micOff}
              data-tip="Ctrl+Shift+M"
            >
              {micOff ? <MicOff size={17} /> : <Mic size={17} />} {voice.silent ? 'Silencio total' : voice.listenOnly ? 'Sólo escuchás' : micOff ? 'Silenciado' : 'Micrófono'}
            </button>
            <DeviceMenu kind="audioinput" label="Micrófono" onSettings={onTestAudio} />
          </div>
        )}
        <button
          className={`tx-btn ${voice.deafened ? 'off' : ''}`}
          onClick={voice.toggleDeafen}
          disabled={voice.silent}
          aria-pressed={voice.deafened}
          data-tip={voice.silent ? 'En silencio total no se escucha nada' : 'Ctrl+Shift+D'}
        >
          {voice.deafened ? <HeadphoneOff size={17} /> : <Headphones size={17} />} {voice.deafened ? 'Ensordecido' : 'Audio'}
        </button>
        </div>
        {voice.status === 'connecting' ? (
          <button className="tx-btn" onClick={voice.cancel}>
            <X size={16} /> Cancelar
          </button>
        ) : inCall ? (
          <button className="tx-btn leave" onClick={() => void voice.leave()}>
            <PhoneOff size={16} /> Salir
          </button>
        ) : null}
      </div>
    </footer>
  )
}
