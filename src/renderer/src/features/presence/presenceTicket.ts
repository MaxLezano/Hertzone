import { supabase } from '@/shared/supabase'
import { functionErrorMessage } from '@/shared/errors'
import { PRESENCE_PUBLIC_KEY } from './presenceKey'

/**
 * Tickets de presencia: la edge function `presence-ticket` firma (Ed25519) el id de la sesión.
 * Cada uno publica el suyo en la presencia y los demás lo verifican con la clave pública,
 * así nadie puede aparecer con el id (y por lo tanto el nombre o el canal) de otro.
 */

type Ticket = { ticket: string; exp: number }

export async function fetchTicket(): Promise<Ticket> {
  const { data, error } = await supabase.functions.invoke('presence-ticket', { body: {} })
  if (error) throw new Error(await functionErrorMessage(error))
  return data as Ticket
}

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

let keyPromise: Promise<CryptoKey> | null = null
const publicKey = () =>
  (keyPromise ??= crypto.subtle.importKey('raw', Uint8Array.from(atob(PRESENCE_PUBLIC_KEY), (c) => c.charCodeAt(0)), { name: 'Ed25519' }, false, ['verify']))

const verified = new Map<string, Promise<{ sub: string; exp: number } | null>>()

async function check(ticket: string): Promise<{ sub: string; exp: number } | null> {
  const [body, sig] = ticket.split('.')
  if (!body || !sig) return null
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, await publicKey(), fromB64url(sig), new TextEncoder().encode(body))
    if (!ok) return null
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(body))) as { sub?: unknown; exp?: unknown }
    return typeof claims.sub === 'string' && typeof claims.exp === 'number' ? { sub: claims.sub, exp: claims.exp } : null
  } catch {
    return null
  }
}

/** true si el ticket es auténtico, no venció y corresponde a ese usuario. */
export async function verifyTicket(ticket: unknown, userId: string): Promise<boolean> {
  if (typeof ticket !== 'string' || ticket.length > 512) return false
  let p = verified.get(ticket)
  if (!p) {
    p = check(ticket)
    verified.set(ticket, p)
    if (verified.size > 500) verified.delete(verified.keys().next().value!)
  }
  const claims = await p
  return !!claims && claims.sub === userId && claims.exp * 1000 > Date.now()
}
