import { useState } from 'react'
import { useUpdate, type UpdateState } from './useUpdate'

function describe(state: UpdateState): string {
  switch (state.status) {
    case 'disabled':
      return 'Las actualizaciones automáticas funcionan sólo en la versión instalada.'
    case 'idle':
      return state.checkedAt
        ? `Estás al día. Última búsqueda: ${new Date(state.checkedAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}.`
        : 'Hertzone busca versiones nuevas al abrirse y cada 4 horas.'
    case 'checking':
      return 'Buscando versiones nuevas…'
    case 'downloading':
      return `Descargando la versión ${state.version} (${state.percent}%).`
    case 'ready':
      return `La versión ${state.version} está lista. Se instala al reiniciar o al cerrar Hertzone.`
    case 'error':
      return state.message
  }
}

/** Versión instalada, estado de la actualización y acciones (en Ajustes, "Acerca de"). */
export function UpdateStatus() {
  const { state, version } = useUpdate()
  const [installing, setInstalling] = useState(false)
  const busy = state.status === 'checking' || state.status === 'downloading'

  return (
    <div className="settings-card stack" style={{ gap: 12 }}>
      <div className="setting-row">
        <div className="grow">
          <div>Versión {version ?? '…'}</div>
          <div className={`small ${state.status === 'error' ? 'update-error' : 'faint'}`} aria-live="polite">
            {describe(state)}
          </div>
        </div>
        {state.status === 'ready' ? (
          <button
            className="btn primary"
            disabled={installing}
            onClick={() => {
              setInstalling(true)
              void window.hertzone.update.install()
            }}
          >
            {installing && <span className="spinner" />}
            {installing ? 'Reiniciando…' : 'Reiniciar y actualizar'}
          </button>
        ) : (
          state.status !== 'disabled' && (
            <button className="btn outline" disabled={busy} onClick={() => void window.hertzone.update.check()}>
              {busy && <span className="spinner" />}
              {state.status === 'downloading' ? 'Descargando…' : busy ? 'Buscando…' : 'Buscar actualizaciones'}
            </button>
          )
        )}
      </div>
      {state.status === 'downloading' && (
        <div className="update-progress" role="progressbar" aria-valuenow={state.percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${state.percent}%` }} />
        </div>
      )}
    </div>
  )
}
