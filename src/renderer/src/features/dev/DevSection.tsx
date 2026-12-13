import { Minus, Plus, RotateCcw } from 'lucide-react'
import { Switch } from '@/shared/ui/Switch'
import { DEMO_MAX, demoStore, useDemo } from './demo'

/** Ajustes de prueba: sólo existen en desarrollo. */
export function DevSection() {
  const demo = useDemo()
  return (
    <>
      <div className="settings-card stack">
        <span className="label">Participantes de prueba</span>
        <p className="faint small">
          Gente simulada para ver cómo se ve la estación llena. Sólo la ves vos, sólo en desarrollo, y no se guarda en la base.
        </p>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="strong small">Cantidad</span>
          <span className="stepper">
            <button type="button" className="icon-btn" aria-label="Menos" disabled={demo.count === 0} onClick={() => demoStore.setCount(demo.count - 1)}>
              <Minus size={15} />
            </button>
            <span className="value mono">{demo.count}</span>
            <button type="button" className="icon-btn" aria-label="Más" disabled={demo.count >= DEMO_MAX} onClick={() => demoStore.setCount(demo.count + 1)}>
              <Plus size={15} />
            </button>
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={DEMO_MAX}
          step={1}
          value={demo.count}
          aria-label="Cantidad de participantes de prueba"
          onChange={(e) => demoStore.setCount(Number(e.target.value))}
        />
        <label className="rule-row">
          <span className="grow">
            <span className="strong small">Todos en mi canal</span>
            <span className="faint tiny block">Para probar la grilla de la llamada con muchas personas.</span>
          </span>
          <Switch checked={demo.withMe} onChange={(v) => demoStore.setWithMe(v)} label="Todos en mi canal" />
        </label>
        <div className="row">
          <button className="btn ghost sm" onClick={demoStore.reset}>
            <RotateCcw size={13} /> Deshacer movimientos, roles y expulsiones
          </button>
        </div>
      </div>
    </>
  )
}
