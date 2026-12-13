import { useEffect, useRef, useState } from 'react'
import { Check, WifiOff } from 'lucide-react'
import { supabase } from '@/shared/supabase'

type Link = 'ok' | 'offline' | 'realtime' | 'back'

/** Cuánto tiene que durar el corte de Realtime antes de avisar (evita parpadeos en reconexiones cortas). */
const GRACE_MS = 4000

/**
 * Aviso flotante de conexión para toda la app: sin internet, o sin el canal en vivo de Supabase
 * (presencia, mensajes y no leídos dejan de actualizarse). Flota sobre la interfaz: no mueve nada.
 */
export function ConnectionBanner() {
  const [link, setLink] = useState<Link>('ok')
  const downSince = useRef<number | null>(null)
  const wasDown = useRef(false)

  useEffect(() => {
    let backTimer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      const online = navigator.onLine
      const realtime = supabase.realtime.isConnected()
      if (online && realtime) {
        downSince.current = null
        if (wasDown.current) {
          wasDown.current = false
          setLink('back')
          clearTimeout(backTimer)
          backTimer = setTimeout(() => setLink('ok'), 2500)
        }
        return
      }
      downSince.current ??= Date.now()
      if (!online) {
        wasDown.current = true
        setLink('offline')
      } else if (Date.now() - downSince.current >= GRACE_MS && supabase.realtime.getChannels().length > 0) {
        wasDown.current = true
        setLink('realtime')
      }
    }
    check()
    const timer = setInterval(check, 1500)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      clearInterval(timer)
      clearTimeout(backTimer)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])

  if (link === 'ok') return null
  return (
    <div className={`conn-banner ${link}`} role="status" aria-live="polite">
      {link === 'back' ? <Check size={15} /> : link === 'offline' ? <WifiOff size={15} /> : <span className="spinner" />}
      <span>
        {link === 'offline' && 'Sin internet. Reintentando apenas vuelva…'}
        {link === 'realtime' && 'Se cortó la conexión en vivo. Reconectando…'}
        {link === 'back' && 'Conexión recuperada'}
      </span>
    </div>
  )
}
