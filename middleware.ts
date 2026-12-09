import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'

// Routes that do NOT require authentication
const PUBLIC_ROUTES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
]

// Routes that are always accessible (API webhooks, static files etc.)
const ALWAYS_PUBLIC_PREFIXES = [
  '/api/webhooks/',
  '/api/public/',
  '/book-call',
  '/p/',
  '/_next/',
  '/favicon.ico',
  '/icons/',
  '/manifest.json',
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Always allow webhook endpoints and static assets
  if (ALWAYS_PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return NextResponse.next()
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        // FIX: Explicitly type cookiesToSet
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set({ name, value, ...options })
            supabaseResponse = NextResponse.next({ request })
            supabaseResponse.cookies.set({ name, value, ...options })
          })
        },
      },
    }
  )

  // Refresh session — IMPORTANT: do not remove
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isPublicRoute = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route)
  )

  // Redirect unauthenticated users to login
  if (!user && !isPublicRoute) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    loginUrl.searchParams.set('next', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Redirect authenticated users away from auth pages
  if (user && isPublicRoute) {
    const homeUrl = request.nextUrl.clone()
    homeUrl.pathname = '/'
    return NextResponse.redirect(homeUrl)
  }

  // Resolve the organization role on each authenticated request so route
  // permissions take effect immediately after an administrator changes them.
  if (user && (pathname === '/leads' || pathname.startsWith('/leads/') || pathname === '/reception' || pathname.startsWith('/reception/'))) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('roles(permissions)')
      .eq('id', user.id)
      .single() as { data: { roles: { permissions: Record<string, boolean> } | null } | null }

    const permissions = profile?.roles?.permissions
    const allowed = pathname === '/leads' || pathname.startsWith('/leads/')
      ? permissions?.can_view_leads === true
      : permissions?.can_view_reception === true

    if (!allowed) {
      const deniedUrl = request.nextUrl.clone()
      deniedUrl.pathname = '/dashboard'
      deniedUrl.searchParams.set('access', 'denied')
      const redirectResponse = NextResponse.redirect(deniedUrl)
      supabaseResponse.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie))
      return redirectResponse
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
