import { z } from 'zod'

const GeminiAnalysisSchema = z.object({
  summary: z.string().catch('No summary provided'),
  intent: z.enum(['Buy', 'Rent', 'Invest', 'Unknown']).catch('Unknown'),
  buying_signals: z.array(z.string()).catch([]),
  objections: z.array(z.string()).catch([]),
  requirements: z.object({
    property_type: z.string().nullable().catch(null),
    configuration: z.string().nullable().catch(null),
    budget_min: z.number().finite().nullable().catch(null),
    budget_max: z.number().finite().nullable().catch(null),
    location: z.string().nullable().catch(null),
    timeline: z.string().nullable().catch(null),
    financing_needed: z.boolean().nullable().catch(null),
  }).catch({
    property_type: null,
    configuration: null,
    budget_min: null,
    budget_max: null,
    location: null,
    timeline: null,
    financing_needed: null,
  }),
  referral: z.object({
    name: z.string().nullable().catch(null),
    relation: z.string().nullable().catch(null),
    requirements: z.string().nullable().catch(null),
    phone: z.string().nullable().catch(null),
  }).nullable().catch(null),
  lead_score: z.object({
    score: z.number().int().min(0).max(100).catch(0),
    category: z.enum(['Hot', 'Warm', 'Cold']).catch('Cold'),
    reason: z.string().catch('Not enough data to score.'),
  }).catch({ score: 0, category: 'Cold', reason: 'Not enough data to score.' }),
  recommended_next_action: z.string().catch('Follow up with the customer.'),
  suggested_followup_days: z.number().int().min(0).catch(3),
}).strict()

export type CallAnalysis = z.infer<typeof GeminiAnalysisSchema>

const ANALYSIS_PROMPT = `Analyze this real estate sales call transcript. The conversation may be in Hindi, English, or Hinglish. Understand all three and analyze only what the speakers actually say. Do not invent facts or infer budget, location, timeline, financing, or requirements from stereotypes.\n\nCRITICAL: You MUST return a valid JSON object with ALL of the following keys. Do not omit any keys. If a value is not mentioned or clearly supported by the transcript, use null for single requirement values, [] for arrays, or "Unknown" for the intent enum. Use numeric values for budgets when stated, otherwise null. Keep budget currency or units as stated; if ambiguous, explain that in the summary.\n\nIf the customer mentions a friend, relative, or colleague who is also interested in buying/renting a property, extract their name, relation, requirements, and phone number only if explicitly stated; otherwise use null for phone. If no referral is mentioned, return null for referral. Do not infer missing referral details.\n\nRequired JSON shape:\n{\n  "summary": "string",\n  "intent": "Buy | Rent | Invest | Unknown",\n  "buying_signals": ["string"],\n  "objections": ["string"],\n  "requirements": { "property_type": "string or null", "configuration": "string or null", "budget_min": "number or null", "budget_max": "number or null", "location": "string or null", "timeline": "string or null", "financing_needed": "boolean or null" },\n  "referral": { "name": "string or null", "relation": "string or null", "requirements": "string or null", "phone": "string or null" } or null,\n  "lead_score": { "score": 0, "category": "Hot | Warm | Cold", "reason": "string" },\n  "recommended_next_action": "string",\n  "suggested_followup_days": 3\n}\n\nScore lead intent/readiness based only on the conversation and give a concise evidence-based reason. suggested_followup_days must be a non-negative integer. Return JSON only, with no Markdown fences or additional text.\n\nTranscript:\n`

const REQUEST_TIMEOUT_MS = 45_000
const MAX_GEMINI_RETRIES = 3
const GEMINI_RETRYABLE_STATUSES = new Set([429, 503])
const RETRY_DELAYS_MS = [2_000, 4_000, 8_000]

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function parseAndValidateAnalysis(text: string, provider: string): CallAnalysis {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error(`${provider} returned invalid JSON.`)
  }

  const validated = GeminiAnalysisSchema.safeParse(parsed)
  if (!validated.success) {
    throw new Error(`${provider} analysis did not match the required schema: ${validated.error.issues.map(issue => issue.path.join('.')).join(', ')}`)
  }
  return validated.data
}

async function requestGeminiAnalysis(transcript: string, apiKey: string, model: string): Promise<CallAnalysis> {
  let lastRetryableError: Error | null = null

  for (let attempt = 0; attempt <= MAX_GEMINI_RETRIES; attempt += 1) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: `${ANALYSIS_PROMPT}${transcript}` }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          signal: controller.signal,
          cache: 'no-store',
        }
      )

      const result = await response.json().catch(() => null)
      if (!response.ok) {
        const message = result?.error?.message
        const apiError = new Error(typeof message === 'string' ? message : `HTTP ${response.status}`)
        if (GEMINI_RETRYABLE_STATUSES.has(response.status)) {
          lastRetryableError = apiError
          if (attempt < MAX_GEMINI_RETRIES) {
            await delay(RETRY_DELAYS_MS[attempt])
            continue
          }
          throw new Error(`Gemini remained unavailable after ${MAX_GEMINI_RETRIES} retries: ${apiError.message}`)
        }
        throw new Error(`Gemini analysis failed (HTTP ${response.status}): ${apiError.message}`)
      }

      const text = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('')
      if (typeof text !== 'string' || !text.trim()) throw new Error('Gemini returned an empty analysis.')
      return parseAndValidateAnalysis(text, 'Gemini')
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Gemini analysis timed out.')
      if (lastRetryableError && attempt >= MAX_GEMINI_RETRIES) {
        throw new Error(`Gemini remained unavailable after ${MAX_GEMINI_RETRIES} retries: ${lastRetryableError.message}`)
      }
      throw error instanceof Error ? error : new Error('Gemini analysis failed.')
    } finally {
      clearTimeout(timeout)
    }
  }

  throw new Error(`Gemini remained unavailable after ${MAX_GEMINI_RETRIES} retries: ${lastRetryableError?.message || 'Unknown error.'}`)
}

export async function analyzeCallTranscriptWithGroq(transcript: string): Promise<CallAnalysis> {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) throw new Error('GROQ_API_KEY is not configured for Gemini fallback.')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [
          { role: 'system', content: ANALYSIS_PROMPT.split('Transcript:\n')[0] },
          { role: 'user', content: `Transcript:\n${transcript}` },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
      }),
      signal: controller.signal,
      cache: 'no-store',
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      const message = result?.error?.message
      throw new Error(typeof message === 'string' ? `Groq fallback failed (HTTP ${response.status}): ${message}` : `Groq fallback failed (HTTP ${response.status}).`)
    }

    const text = result?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim()) throw new Error('Groq returned an empty analysis.')
    return parseAndValidateAnalysis(text, 'Groq')
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Groq fallback timed out.')
    throw error instanceof Error ? error : new Error('Groq fallback failed.')
  } finally {
    clearTimeout(timeout)
  }
}

export async function analyzeCallTranscript(transcript: string): Promise<CallAnalysis> {
  if (!transcript.trim()) throw new Error('Transcript is empty.')

  const apiKey = process.env.GEMINI_API_KEY
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  let geminiError: Error
  try {
    if (!apiKey) throw new Error('GEMINI_API_KEY is not configured.')
    return await requestGeminiAnalysis(transcript, apiKey, model)
  } catch (error) {
    geminiError = error instanceof Error ? error : new Error('Gemini analysis failed.')
    console.error('Gemini analysis failed; trying Groq fallback:', geminiError)
  }

  try {
    return await analyzeCallTranscriptWithGroq(transcript)
  } catch (groqError) {
    const fallbackError = groqError instanceof Error ? groqError.message : 'Unknown Groq fallback error.'
    throw new Error(`Gemini analysis failed after retries (${geminiError.message}); Groq fallback failed (${fallbackError}).`)
  }
}
