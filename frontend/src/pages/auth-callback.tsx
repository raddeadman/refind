import { Loader2Icon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'

import { useAuth } from '@/lib/auth-context'

/** The API redirects here after Google sign-in: /auth/callback#token=... */
export function AuthCallbackPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  // Handle the token once. The effect can run again (React StrictMode runs
  // it twice in development, and signIn changes once the user is set); by
  // then the token is gone from the address bar, which would look like a
  // failed sign-in.
  const handled = useRef(false)

  useEffect(() => {
    if (handled.current) return
    handled.current = true
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    if (token) signIn(token)
    // replace: the token never stays in the address bar or history.
    navigate(token ? '/' : '/login?error=Google+sign-in+failed', { replace: true })
  }, [signIn, navigate])

  return <Loader2Icon className="mx-auto mt-24 size-8 animate-spin text-muted-foreground" />
}
