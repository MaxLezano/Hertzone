const rawMessage = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e)

/** Errores técnicos frecuentes (Supabase, red, navegador) traducidos a algo entendible. */
const TRANSLATIONS: [RegExp, string][] = [
  [/schema cache|column .* does not exist|could not find the .* column/i, 'La base de datos está desactualizada: falta correr la última migración en Supabase.'],
  [/could not find the function/i, 'La base de datos está desactualizada: falta correr la última migración en Supabase.'],
  // Base anterior a la 017: los canales de voz todavía no tenían chat.
  [/Ese canal no es de texto/i, 'La base de datos está desactualizada: falta correr la última migración en Supabase.'],
  [/failed to fetch|networkerror|network request failed|load failed/i, 'Sin conexión con el servidor. Revisá tu internet y probá de nuevo.'],
  [/jwt expired|invalid jwt|not authenticated/i, 'Tu sesión expiró. Volvé a iniciar sesión.'],
  [/row-level security|permission denied|violates row-level/i, 'No tenés permiso para hacer eso.'],
  [/duplicate key/i, 'Eso ya existe.'],
  [/violates check constraint/i, 'Algún dato no es válido.'],
  [/timeout|timed out/i, 'El servidor tardó demasiado en responder. Probá de nuevo.'],
  [/notallowederror|permission denied by system|permission dismissed/i, 'Windows o la app no dieron permiso para usar ese dispositivo.'],
  [/notfounderror|requested device not found/i, 'No se encontró el dispositivo. Revisá que esté conectado.'],
  [/notreadableerror|could not start/i, 'El dispositivo está ocupado por otra aplicación.'],
  // Mensajes de las funciones SQL (escritos en "tú"), pasados a voseo sin tocar la base.
  [/vas muy rápido/i, 'Vas muy rápido, esperá unos segundos.'],
  [/no eres miembro/i, 'No sos miembro de esta estación.'],
  [/necesitas una invitación/i, 'Link inválido o la estación es privada (necesitás una invitación).'],
  [/no puedes vetarte/i, 'No podés vetarte a vos mismo.'],
  [/no puedes vetar a alguien/i, 'No podés vetar a alguien de tu mismo rango o superior.'],
  [/no puedes cambiar tu propio rol/i, 'No podés cambiar tu propio rol.'],
  [/no puedes cambiar el rol/i, 'No podés cambiar el rol de alguien de tu mismo rango o superior.'],
  [/no puedes dar un rol/i, 'No podés dar un rol igual o superior al tuyo.'],
  [/sólo puedes editar/i, 'Sólo podés editar tus propios mensajes.'],
  [/el mensaje que respondes/i, 'El mensaje que respondés ya no existe.']
]

export const errorMessage = (e: unknown): string => {
  const raw = rawMessage(e)
  return TRANSLATIONS.find(([re]) => re.test(raw))?.[1] ?? raw
}

/** Convierte la respuesta de supabase-js en valor o excepción. */
export function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message)
  return data as T
}

/** Lee el mensaje real de error de una edge function (supabase-js lo envuelve). */
export async function functionErrorMessage(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response })?.context
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = (await ctx.clone().json()) as { error?: string }
      if (body?.error) return body.error
    } catch {
      // cuerpo no JSON
    }
  }
  return errorMessage(error)
}

export const uid = () => Math.random().toString(36).slice(2, 10)
