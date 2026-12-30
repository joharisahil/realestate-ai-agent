import { NextRequest, NextResponse } from 'next/server'
import { processCallQueue } from '@/services/call-queue-dispatcher.service'

export const maxDuration = 60

async function handleDispatchRequest(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ error: 'Cron processing is not configured.' }, { status: 503 })
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }
  try {
    return NextResponse.json(await processCallQueue())
  } catch {
    return NextResponse.json({ error: 'Could not process call queue.' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  return handleDispatchRequest(request)
}

export async function POST(request: NextRequest) {
  return handleDispatchRequest(request)
}