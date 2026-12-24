import { createHash } from 'node:crypto'

export type FollowupSuggestionAction = 'remove' | 'modify' | 'reschedule' | 'keep'
export type FollowupSuggestion = {
  action: FollowupSuggestionAction
  reason: string
  suggestedDate?: string | null
  suggestedMessage?: string | null
}

export function createFollowupSuggestionHash(notes: string | null, dueAt: string, summary: string | null) {
  return createHash('sha256')
    .update(JSON.stringify([notes ?? '', dueAt, summary ?? '']))
    .digest('hex')
}

export async function generateFollowupSuggestion(input: {
  type: string
  notes: string | null
  dueAt: string
  summary: string | null
}): Promise<FollowupSuggestion> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error('AI suggestions are not configured.')

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  const prompt = `You are a real estate CRM assistant. Compare the pending follow-up with the last call summary. Suggest exactly one action: "remove" (if the follow-up is no longer needed), "modify" (if the message or requirement changed), "reschedule" (if the timing changed), or "keep" (if the follow-up is still relevant). Provide a one-line reason. Do not invent facts. If there is not enough information, choose "keep" and say why. Return only a JSON object with keys action, reason, suggestedDate, and suggestedMessage. Use null for suggestedDate or suggestedMessage when not applicable. suggestedDate must be an ISO 8601 date-time only when the conversation clearly specifies a new time. suggestedMessage should only be included if a clear revised message can be grounded in the supplied notes or summary.\n\nPending follow-up type: ${input.type}\nPending follow-up notes: ${input.notes || '(none)'}\nDue date: ${input.dueAt}\nLast call summary: ${input.summary || '(no summary available)'}`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
        signal: controller.signal,
        cache: 'no-store',
      }
    )
    const result = await response.json().catch(() => null)
    if (!response.ok) throw new Error(result?.error?.message || `Gemini request failed (HTTP ${response.status}).`)
    const responseText = result?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || '').join('').trim()
    if (!responseText) throw new Error('Gemini returned an empty suggestion.')

    let parsed: unknown
    try {
      parsed = JSON.parse(responseText)
    } catch {
      throw new Error('Gemini returned invalid suggestion JSON.')
    }
    if (!parsed || typeof parsed !== 'object') throw new Error('Gemini returned an invalid suggestion.')
    const candidate = parsed as Record<string, unknown>
    if (!['remove', 'modify', 'reschedule', 'keep'].includes(String(candidate.action)) || typeof candidate.reason !== 'string' || !candidate.reason.trim()) {
      throw new Error('Gemini suggestion did not match the expected format.')
    }
    return {
      action: candidate.action as FollowupSuggestionAction,
      reason: candidate.reason.trim().slice(0, 300),
      suggestedDate: typeof candidate.suggestedDate === 'string' ? candidate.suggestedDate : null,
      suggestedMessage: typeof candidate.suggestedMessage === 'string' ? candidate.suggestedMessage : null,
    }
  } finally {
    clearTimeout(timeout)
  }
}
