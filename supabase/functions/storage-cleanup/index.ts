// Limpieza diaria de adjuntos: borra los de más de 90 días y los huérfanos
// (subidas que nunca llegaron a un mensaje, o de mensajes y canales borrados).
// La llama pg_cron. No necesita sesión: corre como mucho una vez cada 12 h
// sin importar quién la invoque, y sólo borra lo que la base marca como borrable.
import { createClient } from 'npm:@supabase/supabase-js@2'

const KEEP = '90 days'
const GRACE = '1 day'
const BATCH = 200
const MAX_ROUNDS = 25

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false }
  })

  const { data: claimed, error: claimError } = await admin.rpc('claim_maintenance', {
    p_job: 'storage-cleanup',
    p_every: '12 hours'
  })
  if (claimError) return json({ error: claimError.message }, 500)
  if (!claimed) return json({ skipped: true })

  let removed = 0
  let expired = 0
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data: paths, error } = await admin.rpc('attachments_to_purge', { p_keep: KEEP, p_grace: GRACE, p_limit: BATCH })
    if (error) return json({ error: error.message, removed, expired }, 500)
    const list = (paths ?? []) as string[]
    if (list.length === 0) break
    const { error: rmError } = await admin.storage.from('attachments').remove(list)
    if (rmError) return json({ error: rmError.message, removed, expired }, 500)
    removed += list.length
    const { data: marked, error: markError } = await admin.rpc('mark_attachments_expired', { p_paths: list })
    if (markError) return json({ error: markError.message, removed, expired }, 500)
    expired += (marked as number) ?? 0
    if (list.length < BATCH) break
  }
  console.log(`storage-cleanup: ${removed} archivos borrados, ${expired} mensajes actualizados`)
  return json({ removed, expired })
})
