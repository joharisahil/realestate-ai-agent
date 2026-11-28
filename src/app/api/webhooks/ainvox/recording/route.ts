import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const AINVOX_MEDIA_URL = 'https://app.ainvox.com/api/media/file'

export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get('path')
  if (!path || path.length > 2048 || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) {
    return NextResponse.json({ error: 'Invalid recording path.' }, { status: 400 })
  }

  const publicKey = process.env.AINVOX_PUBLIC_KEY
  const secretKey = process.env.AINVOX_SECRET_KEY
  if (!publicKey || !secretKey) {
    return NextResponse.json({ error: 'Recording service is not configured.' }, { status: 503 })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })

  const recordingUrl = `/api/webhooks/ainvox/recording?path=${encodeURIComponent(path)}`
  const { data: call } = await supabase
    .from('calls')
    .select('id')
    .eq('recording_url', recordingUrl)
    .maybeSingle() as { data: { id: string } | null }

  if (!call) return NextResponse.json({ error: 'Recording not found.' }, { status: 404 })

  const upstreamUrl = new URL(AINVOX_MEDIA_URL)
  upstreamUrl.searchParams.set('path', path)
  const headers = new Headers({ Authorization: `Basic ${btoa(`${publicKey}:${secretKey}`)}` })
  const range = request.headers.get('range')
  if (range) headers.set('Range', range)

  try {
    const upstream = await fetch(upstreamUrl, { headers, cache: 'no-store' })
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: 'Unable to retrieve the recording.' }, { status: 502 })
    }

    const responseHeaders = new Headers({
      'Content-Type': upstream.headers.get('content-type') || 'audio/mpeg',
      'Content-Disposition': 'inline; filename="call-recording.mp3"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    for (const name of ['accept-ranges', 'content-length', 'content-range']) {
      const value = upstream.headers.get(name)
      if (value) responseHeaders.set(name, value)
    }

    return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders })
  } catch (error) {
    console.error('Ainvox recording proxy failed:', error)
    return NextResponse.json({ error: 'Unable to retrieve the recording.' }, { status: 502 })
  }
}
