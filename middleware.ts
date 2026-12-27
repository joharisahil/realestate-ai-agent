import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'
import { isAdminLike, isSuperadmin as isSuperadminRole } from '@/lib/permissions'

const ACTIVE_BRANCH_COOKIE = 'active_branch_id'
const LEGACY_ACTIVE_BRANCH_COOKIE = 'estateflow_active_branch'

const PUBLIC_ROUTES = ['/login', '/signup', '/forgot-password', '/reset-password']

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

function resolveEffectiveRole(profileRole?: string | null, roleKey?: string | null) {
  const p = (profileRole || '').trim().toLowerCase()
  const r = (roleKey || '').trim().toLowerCase()
  // FIX: superadmin on profile always wins
  if (p === 'superadmin') return 'superadmin'
  return r || p
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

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

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const isPublicRoute = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(route)
  )

  if (!user && !isPublicRoute) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    loginUrl.searchParams.set('next', pathname)
    return NextResponse.redirect(loginUrl)
  }

  if (user && isPublicRoute) {
    const homeUrl = request.nextUrl.clone()
    const { data: profile } = await supabase.from('profiles').select('role, role_id').eq('id', user.id).maybeSingle() as {
      data: { role: string | null; role_id: string | null } | null
    }
    let roleKey: string | null = null
    if (profile?.role_id) {
      const { data: roleRecord } = await supabase.from('roles').select('role_key').eq('id', profile.role_id).maybeSingle() as { data: { role_key: string } | null }
      roleKey = roleRecord?.role_key || null
    }
    const role = resolveEffectiveRole(profile?.role, roleKey)
    const branchSelected = request.cookies.get(ACTIVE_BRANCH_COOKIE)?.value != null || request.cookies.get(LEGACY_ACTIVE_BRANCH_COOKIE)?.value != null
    homeUrl.pathname = role === 'receptionist' ? '/reception' : isSuperadminRole(role) && !branchSelected ? '/branches' : '/dashboard'
    homeUrl.search = ''
    return preventAuthenticatedPageCaching(NextResponse.redirect(homeUrl))
  }

  if (user && !pathname.startsWith('/api/')) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, role_id, branch_id, roles(role_key, permissions)')
      .eq('id', user.id)
      .single() as { data: { role: string | null; role_id: string | null; branch_id: string | null; roles: { role_key: string; permissions: Record<string, boolean> } | null } | null }

    // FIX: superadmin on profile wins over joined role key
    const effectiveRole = resolveEffectiveRole(profile?.role, profile?.roles?.role_key)
    const isReceptionist = effectiveRole === 'receptionist'
    const isSuperadmin = isSuperadminRole(effectiveRole)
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

    const branchSelected = request.cookies.get(ACTIVE_BRANCH_COOKIE)?.value != null || request.cookies.get(LEGACY_ACTIVE_BRANCH_COOKIE)?.value != null
    const isBranchesRoute = pathname === '/branches' || pathname.startsWith('/branches/')
    const isBranchSettingsRoute = pathname === '/settings/branches' || pathname.startsWith('/settings/branches/')
    if (isSuperadmin && !branchSelected && !isBranchesRoute && !isBranchSettingsRoute) {
      const branchUrl = request.nextUrl.clone()
      branchUrl.pathname = '/branches'
      branchUrl.search = ''
      const redirectResponse = NextResponse.redirect(branchUrl)
      supabaseResponse.cookies.getAll().forEach((cookie) => redirectResponse.cookies.set(cookie))
      return preventAuthenticatedPageCaching(redirectResponse)
    }

    const permissions = profile?.roles?.permissions
    const isLeadRoute = pathname === '/leads' || pathname.startsWith('/leads/')
    const isReceptionPage = pathname === '/reception' || pathname.startsWith('/reception/')
    const allowed = isAdminLike(effectiveRole) || (isLeadRoute
      ? permissions?.can_view_leads === true
      : isReceptionPage
        ? isReceptionist || permissions?.can_view_reception === true
        : true)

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