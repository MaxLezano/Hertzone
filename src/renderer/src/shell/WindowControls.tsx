import { useEffect, useState } from 'react'

/** Botones propios de ventana (la barra de Windows está oculta). */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    void window.hertzone.window.isMaximized().then(setMaximized)
    return window.hertzone.window.onMaximized(setMaximized)
  }, [])

  return (
    <div className="win-controls">
      <button className="win-btn" onClick={() => void window.hertzone.window.minimize()} aria-label="Minimizar" data-tip="Minimizar">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 6.5h8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      </button>
      <button
        className="win-btn"
        onClick={() => void window.hertzone.window.toggleMaximize().then(setMaximized)}
        aria-label={maximized ? 'Restaurar' : 'Maximizar'}
        data-tip={maximized ? 'Restaurar' : 'Maximizar'}
      >
        {maximized ? (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
            <rect x="2" y="4" width="6" height="6" rx="1.5" />
            <path d="M4.5 4V3.5A1.5 1.5 0 0 1 6 2h2.5A1.5 1.5 0 0 1 10 3.5V6a1.5 1.5 0 0 1-1.5 1.5H8" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
            <rect x="2" y="2" width="8" height="8" rx="2" />
          </svg>
        )}
      </button>
      <button className="win-btn close" onClick={() => void window.hertzone.window.close()} aria-label="Cerrar" data-tip="Cerrar">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
      </button>
    </div>
  )
}
