import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.join(__dirname, '../.env.local')

// Helper to parse env variables manually from .env.local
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
  console.log('🚀 Initializing Webhook Lead Intake Auto-Tester...')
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

  const endpoint = `http://localhost:3001/api/webhooks/leads?org_id=${orgId}&secret=${webhookSecret}`
  console.log(`🔗 Webhook Endpoint: ${endpoint}\n`)

  // 2. Mock Payloads
  const testCases = [
    {
      name: 'Generic API Lead (e.g. Zapier / Custom Form)',
      payload: {
        fullName: 'Vikram Singh',
        phone: '+919876543210',
        email: 'vikram.singh@example.com',
        source: 'website',
        priority: 'high',
        interested_in: '3BHK Flat in Indiranagar',
        budget_min: 12000000,
        budget_max: 18000000,
        location_preference: 'Indiranagar, Bangalore',
        notes: 'Requested a callback tomorrow morning.',
      },
    },
    {
      name: 'Magicbricks Portal Lead (Structured Payload)',
      payload: {
        LeadID: 'MB-8849302',
        Name: 'Priya Sharma',
        Mobile: '9988776655',
        Email: 'priya.sharma@gmail.com',
        ProjectName: 'Godrej Splendour',
        Budget: '1,5000,000',
        notes: 'Inquired through Magicbricks. Interested in 2BHK.',
      },
    },
    {
      name: 'Facebook Lead Ads Webhook (Meta Format Event)',
      payload: {
        object: 'page',
        entry: [
          {
            id: 'page-12345',
            time: Date.now(),
            changes: [
              {
                field: 'leadgen',
                value: {
                  ad_id: 'ad-fb-888',
                  form_id: 'form-fb-999',
                  leadgen_id: 'leadgen_mock_993849',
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
    console.log(`📦 Payload:`, JSON.stringify(tc.payload, null, 2))
    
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

      if (status === 201 || status === 200) {
        console.log(`✅ Response [${status}]: Success!`)
        console.log(`🔑 Lead ID Created/Found: ${data.lead_id}`)
        console.log(`👤 Assigned Agent ID: ${data.assigned_to || 'None (No available agents)'}`)
      } else {
        console.log(`❌ Response [${status}]: Failed!`)
        console.log(`⚠️ Error Message:`, data.error)
      }
    } catch (err) {
      console.log(`❌ Fatal request error: ${err.message}`)
      console.log(`👉 Is your dev server running? Make sure 'npm run dev' is running on port 3001!`)
    }
    console.log(`--------------------------------------------------\n`)
  }

  console.log('🎉 Webhook Intake testing complete! Check your EstateFlow CRM Dashboard or Leads List page to verify the new leads.')
}

runTests()
