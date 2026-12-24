import { createAdminClient } from '@/lib/supabase/admin'

const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 120_000
const RECORDING_FETCH_ATTEMPTS = 3

function getAinvoxCredentials() {
  const publicKey = process.env.AINVOX_PUBLIC_KEY
  const secretKey = process.env.AINVOX_SECRET_KEY
  if (!publicKey || !secretKey) throw new Error('Ainvox media credentials are not configured.')
  return `Basic ${btoa(`${publicKey}:${secretKey}`)}`
}

async function fetchRecording(recordingUrl: string, signal: AbortSignal) {
  if (recordingUrl.length > 8192) throw new Error('Recording URL is invalid.')

  let url: URL
  try {
    url = new URL(recordingUrl, process.env.NEXT_PUBLIC_APP_URL)
  } catch {
    throw new Error('Recording URL is invalid.')
  }

  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('Recording URL must use HTTPS.')
  }
  if (url.username || url.password) throw new Error('Recording URL must not contain embedded credentials.')
  const isAinvoxHost = url.hostname === 'app.ainvox.com'
  const isAwsMediaHost = url.hostname.endsWith('.amazonaws.com')
  const isAppProxy = url.pathname === '/api/webhooks/ainvox/recording'
  if (!isAinvoxHost && !isAwsMediaHost && !isAppProxy) {
    throw new Error('Recording host is not an approved Ainvox media host.')
  }

  const requestHeaders = new Headers()
  if (url.hostname === 'app.ainvox.com' && url.pathname === '/api/media/file') {
    requestHeaders.set('Authorization', getAinvoxCredentials())
  } else if (url.pathname === '/api/webhooks/ainvox/recording') {
    // The UI proxy requires a user session. Fetch its underlying Ainvox media path
    // directly from this trusted server-side job instead.
    const path = url.searchParams.get('path')
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) {
      throw new Error('Ainvox recording path is invalid.')
    }
    url = new URL('https://app.ainvox.com/api/media/file')
    url.searchParams.set('path', path)
    requestHeaders.set('Authorization', getAinvoxCredentials())
  }

  const response = await fetch(url, {
    headers: requestHeaders,
    signal,
    cache: 'no-store',
    redirect: 'error',
  })
  if (!response.ok || !response.body) {
    throw new Error(`Could not download recording (HTTP ${response.status}).`)
  }

  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > MAX_AUDIO_BYTES) {
    throw new Error('Recording exceeds the 25 MB transcription limit.')
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let totalSize = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    totalSize += value.byteLength
    if (totalSize > MAX_AUDIO_BYTES) {
      await reader.cancel()
      throw new Error('Recording exceeds the 25 MB transcription limit.')
    }
    chunks.push(value)
  }

  const audio = new Uint8Array(totalSize)
  let offset = 0
  for (const chunk of chunks) {
    audio.set(chunk, offset)
    offset += chunk.byteLength
  }

  return {
    audio,
    contentType: response.headers.get('content-type')?.split(';')[0] || 'audio/mpeg',
    filename: url.pathname.split('/').pop() || 'recording.audio',
  }
}

function isNetworkError(error: unknown) {
  if (error instanceof TypeError) return true
  const candidate = error as { message?: string; cause?: { code?: string; message?: string } } | null
  const detail = `${candidate?.message ?? ''} ${candidate?.cause?.code ?? ''} ${candidate?.cause?.message ?? ''}`
  return /fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|socket hang up/i.test(detail)
}

async function getLatestRecordingUrl(callId: string) {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.from('calls')
      .select('recording_url')
      .eq('id', callId)
      .maybeSingle() as { data: { recording_url: string | null } | null; error: unknown }
    if (error) throw error
    return data?.recording_url ?? null
  } catch (error) {
    console.error('[transcription] Could not refresh call recording URL:', { callId, error })
    return null
  }
}

async function fetchRecordingWithRetry(recordingUrl: string, callId: string | undefined, signal: AbortSignal) {
  let currentUrl = recordingUrl
  let lastError: unknown

  for (let attempt = 1; attempt <= RECORDING_FETCH_ATTEMPTS; attempt++) {
    try {
      return await fetchRecording(currentUrl, signal)
    } catch (error) {
      lastError = error
      console.error(`[transcription] Recording download failed (attempt ${attempt}/${RECORDING_FETCH_ATTEMPTS}):`, error)

      if (signal.aborted) throw new Error('Audio transcription timed out.')

      if (isNetworkError(error) && callId) {
        const refreshedUrl = await getLatestRecordingUrl(callId)
        if (refreshedUrl && refreshedUrl !== currentUrl) {
          console.log('[transcription] Using refreshed recording URL from calls table:', { callId })
          currentUrl = refreshedUrl
        }
      }

      if (attempt < RECORDING_FETCH_ATTEMPTS) {
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)))
      }
    }
  }

  const detail = lastError instanceof Error ? lastError.message : 'Unknown recording download error.'
  throw new Error(`Could not download the Ainvox recording after ${RECORDING_FETCH_ATTEMPTS} attempts: ${detail}`)
}

export async function transcribeRecording(recordingUrl: string, callId?: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured.')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const { audio, contentType, filename } = await fetchRecordingWithRetry(recordingUrl, callId, controller.signal)
    if (!audio.byteLength) throw new Error('The recording is empty.')

    const extension = filename.match(/\.[a-z0-9]{2,5}$/i)?.[0] || (contentType.includes('wav') ? '.wav' : '.audio')
    const formData = new FormData()
    formData.set('file', new Blob([audio], { type: contentType }), `recording${extension}`)
    formData.set('model', 'whisper-large-v3')
    formData.set('response_format', 'json')

    const response = await fetch(GROQ_TRANSCRIPTION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      const message = result?.error?.message
      throw new Error(typeof message === 'string' ? `Groq transcription failed: ${message}` : `Groq transcription failed (HTTP ${response.status}).`)
    }

    const transcript = result?.text
    if (typeof transcript !== 'string' || !transcript.trim()) {
      throw new Error('Groq returned an empty transcription.')
    }
    return transcript.trim()
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Audio transcription timed out.')
    throw error instanceof Error ? error : new Error('Audio transcription failed.')
  } finally {
    clearTimeout(timeout)
  }
}
