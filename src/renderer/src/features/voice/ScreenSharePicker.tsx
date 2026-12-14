import { useCallback, useEffect, useState } from 'react'
import { AppWindow, Monitor, RefreshCw } from 'lucide-react'
import type { ScreenSource } from '../../../../preload'
import { Modal } from '@/shared/ui/Modal'
import { Switch } from '@/shared/ui/Switch'
import { Skeleton } from '@/shared/ui/Skeleton'
import { settingsStore, useSettings, type ScreenQuality } from '@/features/settings/settingsStore'
import { SCREEN_QUALITY } from './screenQuality'

export type ShareChoice = { sourceId: string; quality: ScreenQuality; audio: boolean }

type Props = { switching?: boolean; onPick: (choice: ShareChoice) => void; onCancel: () => void }

export function ScreenSharePicker({ switching, onPick, onCancel }: Props) {
  const settings = useSettings()
  const [sources, setSources] = useState<ScreenSource[] | null>(null)
  const [tab, setTab] = useState<'screen' | 'window'>('screen')
  const [selected, setSelected] = useState<string | null>(null)
  const [quality, setQuality] = useState<ScreenQuality>(settings.screenQuality)
  const [audio, setAudio] = useState(settings.shareSystemAudio)

  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    window.hertzone.screen
      .listSources()
      .then((list) => {
        setSources(list)
        setSelected((cur) => (cur && list.some((s) => s.id === cur) ? cur : list.find((s) => s.kind === 'screen')?.id ?? null))
      })
      .catch((e: unknown) => (setSources([]), setError(e instanceof Error ? e.message : String(e))))
  }, [])
  useEffect(load, [load])

  const visible = (sources ?? []).filter((s) => s.kind === tab && !s.name.startsWith('Hertzone'))
  const selectedSource = sources?.find((s) => s.id === selected)

  const confirm = () => {
    if (!selected) return
    settingsStore.set({ screenQuality: quality, shareSystemAudio: audio })
    onPick({ sourceId: selected, quality, audio })
  }

  return (
    <Modal
      wide
      title={switching ? 'Cambiar lo que compartes' : 'Compartir pantalla'}
      subtitle="Elegí una pantalla completa o una ventana concreta."
      onClose={onCancel}
      footer={
        <>
          <button className="btn ghost" onClick={onCancel}>Cancelar</button>
          <button className="btn primary" disabled={!selected} onClick={confirm}>
            {switching ? 'Cambiar' : 'Empezar a compartir'}
          </button>
        </>
      }
    >
      <div className="row source-tabs">
        <div className="segmented">
          <button className={tab === 'screen' ? 'on' : ''} onClick={() => setTab('screen')}>
            <span className="row"><Monitor size={15} /> Pantallas</span>
          </button>
          <button className={tab === 'window' ? 'on' : ''} onClick={() => setTab('window')}>
            <span className="row"><AppWindow size={15} /> Ventanas</span>
          </button>
        </div>
        <div className="grow" />
        <button className="btn ghost sm" onClick={load}>
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>

      {tab === 'window' && (
        <p className="share-hint faint small">
          Los videos y transmisiones que se ven dentro de otra app (Discord, el navegador, un reproductor) pueden salir en negro o
          congelados al compartir sólo esa ventana. Para mostrarlos, compartí la pantalla completa.
        </p>
      )}
      {error && <p className="error-text">No se pudieron listar las fuentes: {error}</p>}
      {!sources ? (
        <div className="source-grid">
          {[0, 1, 2].map((i) => <Skeleton key={i} h={150} r={10} />)}
        </div>
      ) : (
        <div className="source-grid">
          {visible.map((s, i) => (
            <button
              key={s.id}
              className={`source ${selected === s.id ? 'selected' : ''}`}
              style={{ animationDelay: `${i * 30}ms` }}
              onClick={() => setSelected(s.id)}
              onDoubleClick={() => (setSelected(s.id), onPick({ sourceId: s.id, quality, audio }))}
            >
              <img className="thumb" src={s.thumbnail} alt="" />
              <span className="meta">
                {s.icon ? <img src={s.icon} alt="" /> : s.kind === 'screen' ? <Monitor size={15} /> : <AppWindow size={15} />}
                <span className="ellipsis">{s.kind === 'screen' && s.name === 'Entire screen' ? 'Pantalla completa' : s.name}</span>
              </span>
            </button>
          ))}
          {visible.length === 0 && <p className="muted small">No hay {tab === 'screen' ? 'pantallas' : 'ventanas'} disponibles.</p>}
        </div>
      )}

      <div className="share-options">
        <div className="stack" style={{ gap: 6 }}>
          <span className="label">Calidad</span>
          <div className="quality-options" role="radiogroup" aria-label="Calidad">
            {(Object.keys(SCREEN_QUALITY) as ScreenQuality[]).map((q) => (
              <button key={q} type="button" role="radio" aria-checked={quality === q} className={`quality-option ${quality === q ? 'on' : ''}`} onClick={() => setQuality(q)}>
                <strong className="small">{SCREEN_QUALITY[q].label}</strong>
                <span className="mono tiny">{SCREEN_QUALITY[q].detail}</span>
                <span className="faint tiny">{SCREEN_QUALITY[q].use}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <label className="row share-audio" style={{ gap: 10 }}>
          <Switch checked={audio} onChange={setAudio} label="Compartir el audio de la PC" />
          <span className="small">
            <strong>Audio de la PC</strong>
            <br />
            <span className="faint tiny">Sin las voces de la llamada</span>
          </span>
      </label>
    </Modal>
  )
}
