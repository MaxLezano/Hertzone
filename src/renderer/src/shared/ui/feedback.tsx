import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { Modal } from './Modal'

type ToastKind = 'info' | 'success' | 'error'
type Toast = { id: number; kind: ToastKind; text: string }
type ConfirmOptions = { title: string; message: ReactNode; confirmLabel?: string; danger?: boolean }

type FeedbackApi = {
  toast: (text: string, kind?: ToastKind) => void
  confirm: (opts: ConfirmOptions) => Promise<boolean>
}

const FeedbackContext = createContext<FeedbackApi | null>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null)
  const nextId = useRef(1)

  const toast = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = nextId.current++
    setToasts((t) => [...t.slice(-3), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 4000)
  }, [])

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    []
  )

  const close = (value: boolean) => {
    pending?.resolve(value)
    setPending(null)
  }

  const api = useRef<FeedbackApi>({ toast, confirm }).current

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
            {t.kind === 'error' ? (
              <AlertTriangle size={18} color="var(--danger)" />
            ) : t.kind === 'success' ? (
              <CheckCircle2 size={18} color="var(--success)" />
            ) : (
              <Info size={18} color="var(--accent)" />
            )}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {pending && (
        <Modal
          title={pending.title}
          onClose={() => close(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => close(false)}>Cancelar</button>
              <button className={`btn ${pending.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => close(true)}>
                {pending.confirmLabel ?? 'Confirmar'}
              </button>
            </>
          }
        >
          <div className="muted">{pending.message}</div>
        </Modal>
      )}
    </FeedbackContext.Provider>
  )
}

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext)
  if (!ctx) throw new Error('useFeedback fuera de FeedbackProvider')
  return ctx
}
