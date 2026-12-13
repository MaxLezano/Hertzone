// Firma un "ticket" de presencia (Ed25519) con el id del usuario de la sesión.
// Los clientes lo publican en la presencia de cada estación y los demás lo verifican con la clave
// pública (va en el cliente): así nadie puede aparecer con el id, el nombre o el canal de otro.
// Secret: PRESENCE_SIGNING_KEY (clave privada Ed25519 en PKCS8, base64).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** Validez del ticket: el cliente pide uno nuevo antes de que venza. */
const TTL_SECONDS = 12 * 60 * 60

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

let keyPromise: Promise<CryptoKey> | null = null
const signingKey = () =>
  (keyPromise ??= crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(Deno.env.get('PRESENCE_SIGNING_KEY') ?? ''), (c) => c.charCodeAt(0)),
    { name: 'Ed25519' },
    false,
    ['sign']
  ))

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'No autenticado' }, 401)
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } }
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ error: 'No autenticado' }, 401)

  try {
    const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS
    const body = b64url(new TextEncoder().encode(JSON.stringify({ sub: user.id, exp })))
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, await signingKey(), new TextEncoder().encode(body)))
    return json({ ticket: `${body}.${b64url(sig)}`, exp })
  } catch {
    keyPromise = null
    return json({ error: 'No se pudo firmar la presencia' }, 500)
  }
})
