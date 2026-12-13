import { useEffect, useRef, useState } from 'react'
import { Lock, Monitor, Radio } from 'lucide-react'
import { Emblem } from '@/brand/Emblem'
import { Wordmark } from '@/brand/Logo'
import { errorMessage } from '@/shared/errors'
import { signInWithGoogle } from './signInWithGoogle'
import { WindowControls } from '@/shell/WindowControls'

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export function LoginScreen() {
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void window.hertzone.update.version().then((v) => alive && setVersion(v))
    return () => {
      alive = false
    }
  }, [])
  const [error, setError] = useState<string | null>(null)
  const attempt = useRef(0)

  const login = async () => {
    const n = ++attempt.current
    setBusy(true)
    setError(null)
    try {
      await signInWithGoogle()
    } catch (e) {
      if (attempt.current === n) setError(errorMessage(e))
    } finally {
      if (attempt.current === n) setBusy(false)
    }
  }

  const cancel = () => {
    attempt.current++
    setBusy(false)
  }

  return (
    <div className="login">
      <div className="login-titlebar">
        <WindowControls />
      </div>
      <section className="login-brand">
        <div className="row" style={{ gap: 10 }}>
          <Emblem size={30} />
          <span style={{ fontSize: '1.25rem' }}><Wordmark /></span>
        </div>
        <div className="stack" style={{ gap: 28 }}>
          <Emblem size={200} mode={busy ? 'tuning' : 'idle'} />
          <h1>Hablá con tu grupo, sin vueltas.</h1>
          <div className="login-features">
            <div><Radio size={16} /> Canales de voz con reglas propias: charla, juego, música, escenario</div>
            <div><Monitor size={16} /> Pantalla compartida hasta 1080p a 60 fps</div>
            <div><Lock size={16} /> Estaciones privadas: sólo entra quien invites</div>
          </div>
        </div>
        <span className="faint tiny">Versión {version ?? '…'}</span>
      </section>
      <section className="login-side">
        <div className="login-card">
          <div>
            <h2 style={{ fontSize: '1.6rem' }}>Entrar</h2>
            <p className="muted" style={{ marginTop: 6 }}>Usá tu cuenta de Google para acceder a tus estaciones.</p>
          </div>
          <button className="btn lg block google-btn" onClick={() => void login()} disabled={busy}>
            {busy ? <span className="spinner" /> : <GoogleMark />}
            <span className="google-btn-label">{busy ? 'Continúa en tu navegador…' : 'Continuar con Google'}</span>
          </button>
          {busy && (
            <button className="btn ghost block" onClick={cancel}>
              Cancelar
            </button>
          )}
          {error && <p className="error-text">{error}</p>}
          <p className="faint tiny">Se abre tu navegador para elegir la cuenta. Hertzone sólo usa tu nombre, correo y foto.</p>
        </div>
      </section>
    </div>
  )
}
