function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Falta la variable ${name} en el archivo .env`)
  return value
}

export const config = {
  supabaseUrl: required('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabaseAnonKey: required('VITE_SUPABASE_ANON_KEY', import.meta.env.VITE_SUPABASE_ANON_KEY),
  livekitUrl: required('VITE_LIVEKIT_URL', import.meta.env.VITE_LIVEKIT_URL)
}
