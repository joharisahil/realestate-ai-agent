import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.join(__dirname, '../.env.local')

// Parse env variables manually from .env.local
function getEnvConfig() {
  if (!fs.existsSync(envPath)) {
    console.error('❌ .env.local file not found!')
    process.exit(1)
  }
  const content = fs.readFileSync(envPath, 'utf8')
  const config = {}
  content.split('\n').forEach((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const index = trimmed.indexOf('=')
    if (index === -1) return
    const key = trimmed.substring(0, index).trim()
    const value = trimmed.substring(index + 1).trim().replace(/^['"]|['"]$/g, '')
    config[key] = value
  })
  return config
}

async function runTests() {
  console.log('🚀 Initializing Instagram DM Automation Auto-Tester...')
  const env = getEnvConfig()
  
  const webhookSecret = env.WEBHOOK_SECRET || 'dev-webhook-secret-change-in-production'
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceKey = env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('❌ Supabase configuration missing in .env.local!')
    return
  }

  // 1. Fetch a valid organization ID from Supabase
  console.log('📡 Fetching a valid Organization ID from your Supabase database...')
  let orgId = ''
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/organizations?select=id&limit=1`, {
      headers: {
        apikey: supabaseServiceKey,
        Authorization: `Bearer ${supabaseServiceKey}`,
      },
    })
    
    if (!res.ok) {
      throw new Error(`Supabase query failed: ${res.statusText}`)
    }
    
    const data = await res.json()
    if (!data || data.length === 0) {
      console.error('❌ No organizations found in your database! Please sign up first.')
      return
    }
    orgId = data[0].id
    console.log(`✅ Target Organization ID found: ${orgId}`)
  } catch (err) {
    console.error('❌ Error connecting to Supabase:', err.message)
    return
  }

  const endpoint = `http://localhost:3001/api/webhooks/instagram?org_id=${orgId}&secret=${webhookSecret}`
  console.log(`🔗 Webhook Endpoint: ${endpoint}\n`)

  // 2. Mock Instagram Events
  const testCases = [
    {
      name: 'Scenario 1: Instagram DM WITHOUT Phone Number (Should request contact details)',
      payload: {
        object: 'instagram',
        entry: [
          {
            id: 'ig-business-acct-111',
            time: Date.now(),
            messaging: [
              {
                sender: { id: 'ig_scoped_user_9928' },
                recipient: { id: 'ig-business-acct-111' },
                timestamp: Date.now(),
                message: {
                  mid: 'm_ig_msg_901',
                  text: 'Hello, is the new project in Whitefield still open for bookings?',
                },
              },
            ],
          },
        ],
      },
    },
    {
      name: 'Scenario 2: Instagram DM WITH Phone Number (Should create lead & auto-assign agent)',
      payload: {
        object: 'instagram',
        entry: [
          {
            id: 'ig-business-acct-111',
            time: Date.now(),
            messaging: [
              {
                sender: { id: 'ig_scoped_user_9928' },
                recipient: { id: 'ig-business-acct-111' },
                timestamp: Date.now(),
                message: {
                  mid: 'm_ig_msg_902',
                  text: 'Hi! Yes I am extremely interested. You can call or WhatsApp me at +91 90000 88888. Thank you!',
                },
              },
            ],
          },
        ],
      },
    },
  ]

  // 3. Dispatch requests
  for (const tc of testCases) {
    console.log(`--------------------------------------------------`)
    console.log(`📤 Sending Test Case: ${tc.name}`)
    console.log(`📦 Payload message: "${tc.payload.entry[0].messaging[0].message.text}"`)
    
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(tc.payload),
      })

      const status = response.status
      const data = await response.json()

      if (status === 200) {
        console.log(`✅ Response [200]: Success!`)
        console.log(`ℹ️ Event Details:`, JSON.stringify(data, null, 2))
      } else {
        console.log(`❌ Response [${status}]: Failed!`)
        console.log(`⚠️ Error Message:`, data.error)
      }
    } catch (err) {
      console.log(`❌ Fatal request error: ${err.message}`)
      console.log(`👉 Is your dev server running on port 3001?`)
    }
    console.log(`--------------------------------------------------\n`)
  }

  console.log('🎉 Instagram DM Automation testing complete! Review server console outputs or Leads list to verify.')
}

runTests()
