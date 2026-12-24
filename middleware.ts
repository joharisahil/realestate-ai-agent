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

function preventAuthenticatedPageCaching(response: NextResponse) {
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  response.headers.set('Pragma', 'no-cache')
  response.headers.set('Expires', '0')
  return response
}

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
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle() as {
      data: { role: string | null } | null
    }
    homeUrl.pathname = profile?.role?.toLowerCase() === 'receptionist' ? '/reception' : '/dashboard'
    homeUrl.search = ''
    return preventAuthenticatedPageCaching(NextResponse.redirect(homeUrl))
  }

  // Resolve profile role and permissions on authenticated app routes. This keeps
  // sidebar and direct URL access in sync after an administrator changes a role.
  if (user && !pathname.startsWith('/api/')) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, roles(permissions)')
      .eq('id', user.id)
      .single() as { data: { role: string | null; roles: { permissions: Record<string, boolean> } | null } | null }

    const isReceptionist = profile?.role?.toLowerCase() === 'receptionist'
    const isReceptionRoute = pathname === '/reception' || pathname.startsWith('/reception/')
    const isSettingsRoute = pathname === '/settings' || pathname.startsWith('/settings/')
    if (isReceptionist && !isReceptionRoute && !isSettingsRoute) {
      const deniedUrl = request.nextUrl.clone()
      deniedUrl.pathname = '/reception'
      deniedUrl.search = ''
      const redirectResponse = NextResponse.redirect(deniedUrl)
      supabaseResponse.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie))
      return preventAuthenticatedPageCaching(redirectResponse)
    }

    const permissions = profile?.roles?.permissions
    const isLeadRoute = pathname === '/leads' || pathname.startsWith('/leads/')
    const isReceptionPage = pathname === '/reception' || pathname.startsWith('/reception/')
    const allowed = isLeadRoute
      ? permissions?.can_view_leads === true
      : isReceptionPage
        ? isReceptionist || permissions?.can_view_reception === true
        : true

    if ((isLeadRoute || isReceptionPage) && !allowed) {
      const deniedUrl = request.nextUrl.clone()
      deniedUrl.pathname = '/dashboard'
      deniedUrl.searchParams.set('access', 'denied')
      const redirectResponse = NextResponse.redirect(deniedUrl)
      supabaseResponse.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie))
      return preventAuthenticatedPageCaching(redirectResponse)
    }
  }

  return user ? preventAuthenticatedPageCaching(supabaseResponse) : supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
