import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Mic, Play, Square, Volume2 } from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { Avatar } from '@/shared/ui/Avatar'
import { Switch } from '@/shared/ui/Switch'
import { playSound, type SoundName } from '@/shared/sound/sounds'
import { Wordmark } from '@/brand/Logo'
import { Emblem } from '@/brand/Emblem'
import { ACCENTS, THEMES, settingsStore, useSettings, type ScreenQuality } from './settingsStore'
import { useDevices } from './useDevices'
import { SCREEN_QUALITY } from '@/features/voice/screenQuality'
import { DEFAULT_PTT_KEY, pttKeyName } from '@/features/voice/pttKeys'
import { UpdateStatus } from '@/features/update/UpdateStatus'

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div className="grow">
        <div>{title}</div>
        {hint && <div className="faint small">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

// ─── Cuenta ──────────────────────────────────────────────────────────────────

export function AccountSection({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const meta = session.user.user_metadata
  const name = (meta.full_name ?? meta.name ?? session.user.email) as string
  return (
    <>
      <p className="muted">Tu identidad viene de tu cuenta de Google.</p>
      <div className="settings-card row" style={{ gap: 16 }}>
        <Avatar name={name} url={meta.avatar_url as string | undefined} size={64} />
        <div className="grow">
          <div style={{ fontWeight: 800, fontSize: '1.1rem' }}>{name}</div>
          <div className="muted small">{session.user.email}</div>
        </div>
        <button className="btn danger" onClick={onSignOut}>Cerrar sesión</button>
      </div>
    </>
  )
}

// ─── Apariencia ──────────────────────────────────────────────────────────────

export function AppearanceSection() {
  const s = useSettings()
  return (
    <>
      <p className="muted">Hacé que Hertzone se vea a tu gusto. Los cambios se aplican al instante.</p>

      <div className="settings-card">
        <span className="label">Tema</span>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button key={t.id} className={`theme-card ${s.theme === t.id ? 'on' : ''}`} onClick={() => settingsStore.set({ theme: t.id })}>
              <span className="theme-swatch">
                <span style={{ background: t.preview[0] }} />
                <span>
                  <span style={{ background: t.preview[1] }} />
                  <span style={{ background: t.preview[2] }} />
                </span>
              </span>
              {t.name}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-card">
        <span className="label">Color de acento</span>
        <div className="swatches">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              className={`swatch ${s.accent === a.color ? 'on' : ''}`}
              style={{ background: a.color }}
              data-tip={a.name}
              aria-label={a.name}
              onClick={() => settingsStore.set({ accent: a.color })}
            />
          ))}
        </div>
      </div>

      <div className="settings-card">
        <Row title="Tamaño del texto" hint={`${Math.round(s.fontScale * 100)}%`}>
          <input
            type="range"
            min={0.875}
            max={1.25}
            step={0.025}
            value={s.fontScale}
            style={{ width: 200 }}
            onChange={(e) => settingsStore.set({ fontScale: Number(e.target.value) })}
          />
        </Row>
        <Row title="Reducir animaciones" hint="Desactiva transiciones y movimientos de la interfaz.">
          <Switch checked={s.reduceMotion} onChange={(v) => settingsStore.set({ reduceMotion: v })} label="Reducir animaciones" />
        </Row>
      </div>
    </>
  )
}

// ─── Voz y video ─────────────────────────────────────────────────────────────

export function MicTest() {
  const s = useSettings()
  const [level, setLevel] = useState(0)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    if (!testing) return
    let raf = 0
    let stream: MediaStream | null = null
    const ctx = new AudioContext()
    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          deviceId: s.audioInputId ? { exact: s.audioInputId } : undefined,
          echoCancellation: s.echoCancellation,
          noiseSuppression: s.noiseSuppression,
          autoGainControl: s.autoGainControl
        }
      })
      .then((st) => {
        stream = st
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        ctx.createMediaStreamSource(st).connect(analyser)
        const data = new Uint8Array(analyser.fftSize)
        const tick = () => {
          analyser.getByteTimeDomainData(data)
          let peak = 0
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128))
          setLevel(Math.min(1, (peak / 128) * 1.6))
          raf = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch(() => setTesting(false))
    return () => {
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
      void ctx.close()
      setLevel(0)
    }
  }, [testing, s.audioInputId, s.echoCancellation, s.noiseSuppression, s.autoGainControl])

  return (
    <div className="row" style={{ gap: 12 }}>
      <button className={`btn sm ${testing ? 'danger' : ''}`} onClick={() => setTesting((t) => !t)}>
        {testing ? <Square size={14} /> : <Mic size={14} />} {testing ? 'Detener' : 'Probar micrófono'}
      </button>
      <div className="meter grow">
        <div style={{ width: `${level * 100}%` }} />
      </div>
    </div>
  )
}

function CameraTest() {
  const s = useSettings()
  const [on, setOn] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (!on) return
    let stream: MediaStream | null = null
    void navigator.mediaDevices
      .getUserMedia({ video: { deviceId: s.videoInputId ? { exact: s.videoInputId } : undefined, width: 1280, height: 720 } })
      .then((st) => {
        stream = st
        if (videoRef.current) videoRef.current.srcObject = st
      })
      .catch(() => setOn(false))
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [on, s.videoInputId])

  return (
    <div className="stack">
      {on && <video ref={videoRef} className="cam-preview" autoPlay muted playsInline />}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOn((o) => !o)}>
        {on ? <CameraOff size={14} /> : <Camera size={14} />} {on ? 'Apagar vista previa' : 'Probar cámara'}
      </button>
    </div>
  )
}

export function DeviceSelect({ kind, value, onChange }: { kind: MediaDeviceKind; value: string; onChange: (id: string) => void }) {
  const devices = useDevices(kind)
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Predeterminado del sistema</option>
      {devices
        .filter((d) => d.deviceId !== 'default')
        .map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || 'Dispositivo sin nombre'}
          </option>
        ))}
    </select>
  )
}

export function VoiceVideoSection() {
  const s = useSettings()
  return (
    <>
      <p className="muted">Elegí tus dispositivos y probalos antes de entrar a una llamada.</p>

      <div className="settings-card stack">
        <div className="row" style={{ gap: 16, alignItems: 'flex-start' }}>
          <label className="field grow">
            <span className="label">Micrófono</span>
            <DeviceSelect kind="audioinput" value={s.audioInputId} onChange={(id) => settingsStore.set({ audioInputId: id })} />
          </label>
          <label className="field grow">
            <span className="label">Salida de audio</span>
            <DeviceSelect kind="audiooutput" value={s.audioOutputId} onChange={(id) => settingsStore.set({ audioOutputId: id })} />
          </label>
        </div>
        <MicTest />
        <div>
          <button className="btn sm" onClick={() => void playSound('test', { force: true })}>
            <Volume2 size={14} /> Probar salida
          </button>
        </div>
      </div>

      <div className="settings-card">
        <span className="label">Procesamiento de voz</span>
        <Row title="Supresión de ruido" hint="Filtra teclado, ventiladores y ruido de fondo.">
          <Switch checked={s.noiseSuppression} onChange={(v) => settingsStore.set({ noiseSuppression: v })} label="Supresión de ruido" />
        </Row>
        <Row title="Cancelación de eco" hint="Evita que los demás se escuchen a sí mismos si usás parlantes.">
          <Switch checked={s.echoCancellation} onChange={(v) => settingsStore.set({ echoCancellation: v })} label="Cancelación de eco" />
        </Row>
        <Row title="Control automático de volumen" hint="Ajusta el volumen de tu micrófono solo.">
          <Switch checked={s.autoGainControl} onChange={(v) => settingsStore.set({ autoGainControl: v })} label="Control automático de volumen" />
        </Row>
      </div>

      <div className="settings-card stack">
        <label className="field">
          <span className="label">Cámara</span>
          <DeviceSelect kind="videoinput" value={s.videoInputId} onChange={(id) => settingsStore.set({ videoInputId: id })} />
        </label>
        <CameraTest />
      </div>

      <div className="settings-card">
        <span className="label">Pantalla compartida</span>
        <Row title="Calidad predeterminada" hint="Más calidad usa más internet, tanto tuyo como de quienes te ven.">
          <div className="segmented">
            {(Object.keys(SCREEN_QUALITY) as ScreenQuality[]).map((q) => (
              <button key={q} className={s.screenQuality === q ? 'on' : ''} onClick={() => settingsStore.set({ screenQuality: q })} title={SCREEN_QUALITY[q].detail}>
                {SCREEN_QUALITY[q].label}
              </button>
            ))}
          </div>
        </Row>
      </div>
    </>
  )
}

// ─── Sonidos ─────────────────────────────────────────────────────────────────

const SOUND_LABELS: [SoundName, string][] = [
  ['join', 'Entrar a un canal'],
  ['leave', 'Salir de un canal'],
  ['peerJoin', 'Alguien entra'],
  ['peerLeave', 'Alguien sale'],
  ['mute', 'Silenciar'],
  ['unmute', 'Activar micrófono'],
  ['deafen', 'Ensordecer'],
  ['shareStart', 'Compartir pantalla'],
  ['notify', 'Invitación nueva']
]

export function SoundsSection() {
  const s = useSettings()
  return (
    <>
      <p className="muted">Avisos sonoros de lo que pasa en tus llamadas.</p>
      <div className="settings-card">
        <Row title="Sonidos de la interfaz">
          <Switch checked={s.sounds} onChange={(v) => settingsStore.set({ sounds: v })} label="Sonidos de la interfaz" />
        </Row>
        <Row title="Volumen de los avisos" hint={`${Math.round(s.soundVolume * 100)}%`}>
          <input type="range" min={0} max={1} step={0.05} value={s.soundVolume} style={{ width: 200 }} disabled={!s.sounds}
            onChange={(e) => settingsStore.set({ soundVolume: Number(e.target.value) })} />
        </Row>
      </div>
      <div className="settings-card">
        <Row title="Botonera de la estación" hint="Los sonidos que mandan los demás en la llamada.">
          <Switch checked={s.soundboard} onChange={(v) => settingsStore.set({ soundboard: v })} label="Botonera de la estación" />
        </Row>
        <Row title="Volumen de la botonera" hint={`${Math.round(s.soundboardVolume * 100)}%`}>
          <input type="range" min={0} max={1} step={0.05} value={s.soundboardVolume} style={{ width: 200 }} disabled={!s.soundboard}
            onChange={(e) => settingsStore.set({ soundboardVolume: Number(e.target.value) })} />
        </Row>
      </div>
      <div className="settings-card">
        <span className="label">Escuchar</span>
        <div className="sound-list">
          {SOUND_LABELS.map(([id, label]) => (
            <button key={id} className="btn ghost sm" style={{ justifyContent: 'flex-start' }} onClick={() => void playSound(id, { force: true })}>
              <Play size={13} /> {label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

// ─── Atajos ──────────────────────────────────────────────────────────────────

const Keys = ({ keys }: { keys: string[] }) => (
  <span className="kbd">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
)

function PushToTalkKeyRow() {
  const s = useSettings()
  const [available, setAvailable] = useState<boolean | null>(null)
  const [capturing, setCapturing] = useState(false)

  useEffect(() => {
    let alive = true
    void window.hertzone.pushToTalk.available().then((ok) => alive && setAvailable(ok))
    return () => {
      alive = false
    }
  }, [])

  const choose = async () => {
    setCapturing(true)
    try {
      const vk = await window.hertzone.pushToTalk.capture()
      if (vk) settingsStore.set({ pttKey: vk })
    } finally {
      setCapturing(false)
    }
  }

  const hint =
    available === false
      ? 'El componente de teclado no está instalado: la tecla sólo funciona con Hertzone al frente.'
      : capturing
        ? 'Apretá la tecla o el botón lateral del mouse que quieras usar. Esc cancela.'
        : 'Se mantiene apretada para hablar en los canales con pulsar para hablar. Funciona aunque estés en un juego.'

  return (
    <Row title="Pulsar para hablar" hint={hint}>
      <span className="row" style={{ gap: 8 }}>
        <Keys keys={[pttKeyName(s.pttKey)]} />
        <button className="btn sm" onClick={() => void choose()} disabled={capturing || available === null}>
          {capturing && <span className="spinner" />}
          {capturing ? 'Esperando tecla…' : 'Cambiar tecla'}
        </button>
        {s.pttKey !== DEFAULT_PTT_KEY && !capturing && (
          <button className="btn ghost sm" onClick={() => settingsStore.set({ pttKey: DEFAULT_PTT_KEY })}>
            Volver a V
          </button>
        )}
      </span>
    </Row>
  )
}

export function ShortcutsSection() {
  const s = useSettings()
  return (
    <>
      <p className="muted">Controlá tu micrófono sin salir del juego.</p>
      <div className="settings-card">
        <PushToTalkKeyRow />
      </div>
      <div className="settings-card">
        <Row title="Atajos globales" hint="Funcionan aunque Hertzone esté en segundo plano.">
          <Switch checked={s.globalShortcuts} onChange={(v) => settingsStore.set({ globalShortcuts: v })} label="Atajos globales" />
        </Row>
        <Row title="Silenciar / activar micrófono"><Keys keys={['Ctrl', 'Shift', 'M']} /></Row>
        <Row title="Ensordecer / volver a escuchar"><Keys keys={['Ctrl', 'Shift', 'D']} /></Row>
        <Row title="Pantalla completa de lo compartido" hint="Sobre la pantalla compartida."><Keys keys={['Doble clic']} /></Row>
        <Row title="Salir de pantalla completa / cerrar ventanas"><Keys keys={['Esc']} /></Row>
      </div>
    </>
  )
}

// ─── Aplicación ──────────────────────────────────────────────────────────────

export function AppSection() {
  const s = useSettings()
  return (
    <div className="settings-card">
      <Row
        title="Seguir abierta en la bandeja al cerrar"
        hint={
          s.closeToTray
            ? 'Cerrar la ventana la oculta junto al reloj y la llamada sigue. Para salir, clic derecho en el ícono y "Salir de Hertzone".'
            : 'Cerrar la ventana sale de Hertzone y corta la llamada.'
        }
      >
        <Switch checked={s.closeToTray} onChange={(v) => settingsStore.set({ closeToTray: v })} label="Seguir abierta en la bandeja al cerrar" />
      </Row>
    </div>
  )
}

// ─── Acerca de ───────────────────────────────────────────────────────────────

export function AboutSection() {
  return (
    <>
      <div className="settings-card row" style={{ gap: 20 }}>
        <Emblem size={96} mode="idle" />
        <div className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 10 }}>
            <span style={{ fontSize: '1.5rem' }}><Wordmark /></span>
          </div>
          <p className="muted">Hecho por y para nuestro grupo.</p>
          <p className="faint small">Hecho para hablar con tu grupo, sin vueltas.</p>
        </div>
      </div>
      <UpdateStatus />
    </>
  )
}
