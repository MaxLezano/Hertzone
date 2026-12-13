import { useState } from 'react'
import { Check, UserMinus, UserPlus, X } from 'lucide-react'
import { Modal } from '@/shared/ui/Modal'
import { Avatar } from '@/shared/ui/Avatar'
import { EmptyState, Skeleton } from '@/shared/ui/Skeleton'
import { useFeedback } from '@/shared/ui/feedback'
import { errorMessage } from '@/shared/errors'
import { friendsApi, type Friend } from './friendsApi'
import type { FriendsData } from './useFriends'

type Props = { data: FriendsData; onClose: () => void }

export function FriendsDialog({ data, onClose }: Props) {
  const { toast, confirm } = useFeedback()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key)
    try {
      await fn()
      if (ok) toast(ok, 'success')
      await data.reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const add = async () => {
    setBusy('add')
    setFormError(null)
    try {
      const result = await friendsApi.requestByEmail(email)
      toast(result === 'accepted' ? 'Ya tenías una solicitud suya: ahora son amigos' : 'Solicitud enviada', 'success')
      setEmail('')
      await data.reload()
    } catch (e) {
      setFormError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (f: Friend) => {
    const ok = await confirm({
      title: `Quitar a ${f.display_name}`,
      message: 'Deja de estar en tu lista de amigos. Las estaciones que comparten no cambian.',
      confirmLabel: 'Quitar',
      danger: true
    })
    if (ok) await run(`remove:${f.user_id}`, () => friendsApi.remove(f.user_id), `${f.display_name} ya no está en tus amigos`)
  }

  const spin = (key: string) => busy === key && <span className="spinner" />

  return (
    <Modal title="Amigos" subtitle="Agregá gente para invitarla a tus estaciones sin buscar su correo." onClose={onClose}>
      <form className="stack" style={{ gap: 6 }} onSubmit={(e) => (e.preventDefault(), void add())}>
        <span className="label">Agregar por Gmail</span>
        <div className="row">
          <input
            className="input"
            type="email"
            autoFocus
            value={email}
            placeholder="amigo@gmail.com"
            aria-invalid={!!formError}
            onChange={(e) => (setEmail(e.target.value), setFormError(null))}
          />
          <button className="btn primary" disabled={!!busy || !email.trim()}>
            {busy === 'add' ? <span className="spinner" /> : <UserPlus size={16} />} Agregar
          </button>
        </div>
        {formError ? (
          <p className="error-text small">{formError}</p>
        ) : (
          <p className="faint small">Tiene que haber entrado a Hertzone al menos una vez con esa cuenta.</p>
        )}
      </form>

      {!data.loaded ? (
        <div className="stack" style={{ gap: 10, marginTop: 18 }}>
          {[0, 1, 2].map((i) => <Skeleton key={i} h={44} r={10} />)}
        </div>
      ) : data.error ? (
        <div className="stack" style={{ marginTop: 18, gap: 8 }}>
          <p className="error-text small">{data.error}</p>
          <button className="btn sm" onClick={() => void data.reload()}>Reintentar</button>
        </div>
      ) : (
        <div className="friends-lists">
          {data.incoming.length > 0 && (
            <section>
              <span className="label">Te pidieron amistad · {data.incoming.length}</span>
              {data.incoming.map((f) => (
                <div key={f.id} className="member">
                  <Avatar name={f.display_name} url={f.avatar_url} size={32} />
                  <span className="grow ellipsis strong">{f.display_name}</span>
                  <button className="btn ghost sm" disabled={!!busy} onClick={() => void run(`no:${f.id}`, () => friendsApi.respond(f.id, false))}>
                    {spin(`no:${f.id}`) || <X size={14} />} Rechazar
                  </button>
                  <button
                    className="btn primary sm"
                    disabled={!!busy}
                    onClick={() => void run(`yes:${f.id}`, () => friendsApi.respond(f.id, true), `${f.display_name} ahora es tu amigo`)}
                  >
                    {spin(`yes:${f.id}`) || <Check size={14} />} Aceptar
                  </button>
                </div>
              ))}
            </section>
          )}

          <section>
            <span className="label">Tus amigos · {data.friends.length}</span>
            {data.friends.length === 0 ? (
              <EmptyState title="Todavía no agregaste a nadie" text="Agregá a alguien por su Gmail o desde el panel de gente de una estación." />
            ) : (
              data.friends.map((f) => (
                <div key={f.id} className="member">
                  <Avatar name={f.display_name} url={f.avatar_url} size={32} />
                  <span className="grow ellipsis strong">{f.display_name}</span>
                  <button className="btn ghost sm" disabled={!!busy} onClick={() => void remove(f)}>
                    {spin(`remove:${f.user_id}`) || <UserMinus size={14} />} Quitar
                  </button>
                </div>
              ))
            )}
          </section>

          {data.outgoing.length > 0 && (
            <section>
              <span className="label">Enviadas, sin respuesta · {data.outgoing.length}</span>
              {data.outgoing.map((f) => (
                <div key={f.id} className="member">
                  <Avatar name={f.display_name} url={f.avatar_url} size={32} />
                  <span className="grow ellipsis">{f.display_name}</span>
                  <button
                    className="btn ghost sm"
                    disabled={!!busy}
                    onClick={() => void run(`remove:${f.user_id}`, () => friendsApi.remove(f.user_id), 'Solicitud cancelada')}
                  >
                    {spin(`remove:${f.user_id}`) || <X size={14} />} Cancelar
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}
