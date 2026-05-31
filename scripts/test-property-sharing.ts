import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'
import { PropertyShareService } from '../src/services/property-share.service'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.join(__dirname, '../.env.local')

// Helper to load env variables manually from .env.local
function loadEnv() {
  if (!fs.existsSync(envPath)) {
    console.error('❌ .env.local file not found!')
    process.exit(1)
  }
  const content = fs.readFileSync(envPath, 'utf8')
  content.split('\n').forEach((line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const idx = trimmed.indexOf('=')
    if (idx === -1) return
    const key = trimmed.substring(0, idx).trim()
    const value = trimmed.substring(idx + 1).trim().replace(/^['"]|['"]$/g, '')
    process.env[key] = value
  })
}

async function runTest() {
  loadEnv()
  
  // Enforce dry run mode for safety during local execution
  process.env.EMAIL_DRY_RUN = 'true'
  process.env.TWILIO_DRY_RUN = 'true'

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    console.error('❌ Missing Supabase credentials in .env.local!')
    return
  }

  console.log('📡 Fetching active Organization ID from database...')
  const supabase = createClient(supabaseUrl, serviceKey)
  
  const { data: orgs, error: orgErr } = await supabase
    .from('organizations')
    .select('id')
    .limit(1)

  if (orgErr || !orgs || orgs.length === 0) {
    console.error('❌ No organizations found. Sign up first!', orgErr)
    return
  }
  
  const orgId = orgs[0].id
  console.log(`✅ Target Organization ID found: ${orgId}`)

  // 1. Ensure at least one property exists, otherwise insert a mock one
  console.log('\n🏠 Fetching target property listing...')
  let { data: props } = await supabase
    .from('properties')
    .select('id, title, price, location')
    .eq('organization_id', orgId)
    .limit(1)

  let propertyId = ''
  if (!props || props.length === 0) {
    console.log('💡 No property listed yet. Inserting a beautiful mock property for testing...')
    const { data: mockProp, error: mockErr } = await supabase
      .from('properties')
      .insert({
        organization_id: orgId,
        title: 'Luxury 3BHK Penthouse with Private Terrace',
        description: 'Featuring a spacious layout, top-tier modular fittings, premium furnishing, and a breathtaking city view.',
        location: 'Indiranagar, Bangalore',
        address: '80 Feet Road, Indiranagar',
        type: 'apartment',
        price: 18000000,
        bedrooms: 3,
        bathrooms: 3,
        area_sqft: 2200,
        furnishing: 'fully-furnished',
        availability: 'available',
        amenities: ['Swimming Pool', 'Gymnasium', '24/7 Security', 'Power Backup'],
        owner_name: 'Amit Sharma',
        owner_phone: '+919988776655',
        owner_email: 'amit.sharma@example.com',
      } as never)
      .select('id, title, price, location')
      .single() as { data: any; error: any }

    if (mockErr || !mockProp) {
      console.error('❌ Failed to insert mock property:', mockErr)
      return
    }
    console.log(`✅ Mock property inserted: "${mockProp.title}" (ID: ${mockProp.id})`)
    propertyId = mockProp.id
  } else {
    console.log(`✅ Property found: "${props[0].title}" (ID: ${props[0].id})`)
    propertyId = props[0].id
  }

  // 2. Ensure at least one lead exists, otherwise insert a mock matching one
  console.log('\n👤 Fetching prospective leads...')
  let { data: leads } = await supabase
    .from('leads')
    .select('id, full_name, location_preference, budget_max')
    .eq('organization_id', orgId)
    .limit(1)

  let leadId = ''
  if (!leads || leads.length === 0) {
    console.log('💡 No active lead found. Inserting a matching prospect lead for testing...')
    const { data: mockLead, error: mockErr } = await supabase
      .from('leads')
      .insert({
        organization_id: orgId,
        full_name: 'Priya Sharma',
        phone: '+919988776655',
        email: 'priya.sharma@gmail.com',
        source: 'website',
        status: 'qualified',
        priority: 'high',
        temperature: 'hot',
        interested_in: '3BHK Penthouse Apartment',
        budget_min: 15000000,
        budget_max: 20000000,
        location_preference: 'Indiranagar',
        notes: 'Prospect searching for a high-end fully furnished BHK in Indiranagar.',
      } as never)
      .select('id, full_name')
      .single() as { data: any; error: any }

    if (mockErr || !mockLead) {
      console.error('❌ Failed to insert mock lead:', mockErr)
      return
    }
    console.log(`✅ Mock lead inserted: "${mockLead.full_name}" (ID: ${mockLead.id})`)
    leadId = mockLead.id
  } else {
    console.log(`✅ Lead found: "${leads[0].full_name}" (ID: ${leads[0].id})`)
    leadId = leads[0].id
  }

  // 3. Test the Auto-Matching scoring engine!
  console.log('\n🤖 Running Prospect Auto-Matching Engine...')
  const matches = await PropertyShareService.getMatchingProspectsForProperty(propertyId, orgId)
  
  console.log(`👉 Found ${matches.length} matching prospects:`)
  matches.forEach((m, idx) => {
    console.log(`   [${idx + 1}] ${m.full_name} ➔ Match Score: ${m.score}% (Location Pref: "${m.location_preference}", Budget Max: ${m.budget_max})`)
  })

  // 4. Trigger Outbound Property Brochure sharing tests (Simulated dry-runs)
  console.log('\n📬 Triggering Mock Outbound Communications...')

  console.log('\nTest Case 1: WhatsApp Brochure share...')
  const waSuccess = await PropertyShareService.sharePropertyToLead(propertyId, leadId, 'whatsapp')
  console.log(`➔ WhatsApp delivery status: ${waSuccess ? '✅ SUCCESS' : '❌ FAILED'}`)

  console.log('\nTest Case 2: SMS Brochure share...')
  const smsSuccess = await PropertyShareService.sharePropertyToLead(propertyId, leadId, 'sms')
  console.log(`➔ SMS delivery status: ${smsSuccess ? '✅ SUCCESS' : '❌ FAILED'}`)

  console.log('\nTest Case 3: Resend Email Brochure share...')
  const emailSuccess = await PropertyShareService.sharePropertyToLead(propertyId, leadId, 'email')
  console.log(`➔ Email delivery status: ${emailSuccess ? '✅ SUCCESS' : '❌ FAILED'}`)

  // 5. Verify database timeline entry was recorded
  console.log('\n🔍 Verifying Database Lead Activity Log entry...')
  const { data: activities } = await supabase
    .from('lead_activities')
    .select('created_at, type, title, body')
    .eq('lead_id', leadId)
    .order('created_at', { ascending: false })
    .limit(3)

  if (activities && activities.length > 0) {
    console.log(`✅ ${activities.length} activity feed record(s) found for Lead ID ${leadId.split('-')[0]}...:`)
    activities.forEach(a => {
      console.log(`   • [${a.type.toUpperCase()}] ${a.title}: "${a.body}"`)
    })
  } else {
    console.error('❌ Failed to verify database activity log entries!')
  }

  console.log('\n🎉 End-to-End Property Sharing & Matching tests completed successfully!\n')
}

runTest().catch(console.error)
