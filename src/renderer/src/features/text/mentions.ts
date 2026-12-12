/**
 * Menciones. En el cuerpo guardado van como tokens <@uuid> y <@todos>; la base extrae de ahí
 * messages.mentions y messages.mention_all. En el compositor se escriben como @Nombre.
 */

export const ALL_TOKEN = '<@todos>'
const TOKEN_RE = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|todos)>/g

export type MentionTarget = { id: string; name: string }

export type BodyPart = { kind: 'text'; text: string } | { kind: 'mention'; id: string }

/** Separa el cuerpo en texto y menciones. */
export function splitMentions(body: string): BodyPart[] {
  const parts: BodyPart[] = []
  let last = 0
  for (const m of body.matchAll(TOKEN_RE)) {
    if (m.index! > last) parts.push({ kind: 'text', text: body.slice(last, m.index) })
    parts.push({ kind: 'mention', id: m[1] })
    last = m.index! + m[0].length
  }
  if (last < body.length) parts.push({ kind: 'text', text: body.slice(last) })
  return parts
}

/** Texto plano (para avisos): los tokens pasan a @Nombre. */
export function plainBody(body: string, nameOf: (id: string) => string): string {
  return body.replace(TOKEN_RE, (_, id: string) => `@${id === 'todos' ? 'todos' : nameOf(id)}`)
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Pasa las @Nombre elegidas en el compositor a tokens. Primero los nombres más largos,
 * para que "@Ana María" no quede como "@Ana" + " María".
 */
export function encodeMentions(text: string, picked: MentionTarget[], allowAll: boolean): string {
  let out = text
  const byLength = [...picked].sort((a, b) => b.name.length - a.name.length)
  for (const t of byLength) {
    out = out.replace(new RegExp(`(^|[\\s(])@${escapeRe(t.name)}(?![\\p{L}\\p{N}_])`, 'gu'), `$1<@${t.id}>`)
  }
  if (allowAll) out = out.replace(/(^|[\s(])@todos(?![\p{L}\p{N}_])/gu, `$1${ALL_TOKEN}`)
  return out
}

/** Consulta de mención en curso justo antes del cursor ("@an" -> "an"), o null. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const m = before.match(/(^|[\s(])@([\p{L}\p{N}_ .'-]{0,24})$/u)
  if (!m) return null
  const query = m[2]
  // Un espacio al final o dos palabras completas suele significar que ya se terminó de escribir.
  if (/\s{2}|^\s/.test(query)) return null
  return { start: caret - query.length - 1, query }
}

export const normalize = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
