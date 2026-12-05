const AINVOX_CALLS_URL = 'https://app.ainvox.com/api/calls'

function getBasicAuthToken() {
  const publicKey = process.env.AINVOX_PUBLIC_KEY
  const secretKey = process.env.AINVOX_SECRET_KEY
  if (!publicKey || !secretKey) {
    throw new Error('AINVOX_PUBLIC_KEY and AINVOX_SECRET_KEY must be configured.')
  }
  return btoa(`${publicKey}:${secretKey}`)
}

async function createAinvoxCall(
  phoneNumber: string,
  flowUrl: string,
  callStatusUrl?: string
): Promise<{ uuid: string }> {
  const callerId = process.env.AINVOX_CALLER_ID
  if (!callerId) throw new Error('AINVOX_CALLER_ID must be configured.')
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  console.log('Using Ainvox Callback URL:', process.env.NEXT_PUBLIC_APP_URL)
  const response = await fetch(AINVOX_CALLS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${getBasicAuthToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      phoneNumber,
      callerId,
      flowUrl,
      callStatusUrl: callStatusUrl || `${appUrl}/api/webhooks/ainvox/status`,
      recordStatusUrl: `${appUrl}/api/webhooks/ainvox/recording-status`,
    }),
    cache: 'no-store',
  })

  const result = await response.json().catch(() => ({})) as {
    uuid?: string
    data?: { uuid?: string }
    message?: string
    error?: string
  }

  if (!response.ok) {
    throw new Error(result.message || result.error || `Ainvox call request failed (${response.status}).`)
  }

  const uuid = result.uuid || result.data?.uuid
  if (!uuid) throw new Error('Ainvox call response did not include a uuid.')
  return { uuid }
}

export async function initiateAinvoxCall(
  phoneNumber: string,
  flowType: 'agent' | 'customer',
  leadId: string,
  agentId?: string
): Promise<{ uuid: string }> {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  const flowQuery = new URLSearchParams({ type: flowType, leadId })
  if (agentId && flowType === 'agent') flowQuery.set('agentId', agentId)
  return createAinvoxCall(
    phoneNumber,
    `${appUrl}/api/webhooks/ainvox/flow?${flowQuery.toString()}`,
    `${appUrl}/api/webhooks/ainvox/status?leg=${flowType === 'agent' ? 'agent' : 'client'}`
  )
}

/** Starts a direct retry call for one bridge leg; the status callback identifies that leg. */
export async function initiateAinvoxLegCall(
  phoneNumber: string,
  leg: 'agent' | 'client'
): Promise<{ uuid: string }> {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  return createAinvoxCall(
    phoneNumber,
    `${appUrl}/api/webhooks/ainvox/flow?type=end`,
    `${appUrl}/api/webhooks/ainvox/status?leg=${leg}`
  )
}

export async function initiateAinvoxFollowupCall(
  phoneNumber: string,
  followupId: string
): Promise<{ uuid: string }> {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/+$/, '')
  return createAinvoxCall(
    phoneNumber,
    `${appUrl}/api/webhooks/ainvox/flow?type=followup&followupId=${encodeURIComponent(followupId)}`
  )
}
