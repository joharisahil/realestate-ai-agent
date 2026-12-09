import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getPreviousLifecycle } from '@/modules/leads/lifecycle-queries'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id: leadId } = await context.params
  const profileResult = await supabase.from('profiles').select('organization_id').eq('id', user.id).maybeSingle()
  const profile = profileResult.data as { organization_id: string } | null
  if (profileResult.error || !profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  const leadResult = await supabase.from('leads').select('id').eq('id', leadId).eq('organization_id', profile.organization_id).maybeSingle()
  if (leadResult.error || !leadResult.data) return NextResponse.json({ error: 'Lead not found' }, { status: 404 })

  const before = Number(new URL(request.url).searchParams.get('before'))
  if (!Number.isInteger(before) || before < 1) return NextResponse.json({ error: 'A valid lifecycle cursor is required.' }, { status: 400 })
  try {
    const lifecycle = await getPreviousLifecycle(leadId, before)
    return NextResponse.json({ lifecycle })
  } catch (error) {
    console.error('Failed to load previous lifecycle:', error)
    return NextResponse.json({ error: 'Could not load previous lifecycle.' }, { status: 500 })
  }
}
