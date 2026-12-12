import { supabase } from '@/shared/supabase'

export async function signInWithGoogle(): Promise<void> {
  const redirectTo = await window.hertzone.auth.redirectUrl()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } }
  })
  if (error) throw error
  const code = await window.hertzone.auth.open(data.url)
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code)
  if (exchangeError) throw exchangeError
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut()
}
