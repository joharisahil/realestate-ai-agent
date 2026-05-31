import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Load environment variables from .env.local
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env.local')
  if (!fs.existsSync(envPath)) {
    console.error('❌ .env.local not found. Please create it first.')
    process.exit(1)
  }
  const content = fs.readFileSync(envPath, 'utf-8')
  const env = {}
  for (const line of content.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i === -1) continue
    env[t.slice(0, i).trim()] = t.slice(i + 1).trim()
  }
  return env
}

const env = loadEnv()
const SUPABASE_URL = env['NEXT_PUBLIC_SUPABASE_URL']
const SERVICE_KEY = env['SUPABASE_SERVICE_ROLE_KEY']

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('❌ Supabase URL or Service Role Key missing in .env.local')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

async function seed() {
  console.log('🚀 EstateFlow CRM — Seeding Database...')

  // 1. Create or Find Organization
  console.log('🏢 Creating Organization...')
  const orgSlug = 'estateflow-india'
  let orgId = ''
  
  const { data: existingOrg, error: orgFindErr } = await supabase
    .from('organizations')
    .select('id')
    .eq('slug', orgSlug)
    .maybeSingle()

  if (orgFindErr) {
    console.error('Error finding organization:', orgFindErr)
  }

  if (existingOrg) {
    console.log(`✅ Organization already exists: ${existingOrg.id}`)
    orgId = existingOrg.id
  } else {
    const { data: newOrg, error: orgCreateErr } = await supabase
      .from('organizations')
      .insert({
        name: 'EstateFlow India',
        slug: orgSlug,
        plan: 'enterprise',
        is_active: true,
        settings: { timezone: 'Asia/Kolkata', currency: 'INR' }
      })
      .select('id')
      .single()

    if (orgCreateErr || !newOrg) {
      console.error('❌ Failed to create organization:', orgCreateErr)
      process.exit(1)
    }
    console.log(`✅ Created Organization: ${newOrg.id}`)
    orgId = newOrg.id
  }

  // 2. Create Users & Profiles
  console.log('👥 Creating User Accounts & Profiles...')
  const testUsers = [
    {
      email: 'sonu.owner@estateflow.in',
      password: 'EstateFlowPassword123!',
      full_name: 'Sonu Sharma',
      phone: '+919876543210',
      role: 'admin'
    },
    {
      email: 'rahul.manager@estateflow.in',
      password: 'EstateFlowPassword123!',
      full_name: 'Rahul Varma',
      phone: '+919876543211',
      role: 'sales_manager'
    },
    {
      email: 'priya.agent@estateflow.in',
      password: 'EstateFlowPassword123!',
      full_name: 'Priya Patel',
      phone: '+919876543212',
      role: 'sales_agent'
    }
  ]

  const userMapping = {} // email -> user_id

  // List existing auth users to avoid recreation issues
  const { data: { users: authUsers }, error: authListErr } = await supabase.auth.admin.listUsers()
  if (authListErr) {
    console.error('Error listing auth users:', authListErr)
  }

  for (const tu of testUsers) {
    let userId = ''
    const matchUser = authUsers?.find(u => u.email === tu.email)

    if (matchUser) {
      console.log(`   User ${tu.email} already exists in auth: ${matchUser.id}`)
      userId = matchUser.id
    } else {
      const { data: authUser, error: authErr } = await supabase.auth.admin.createUser({
        email: tu.email,
        password: tu.password,
        email_confirm: true,
        phone: tu.phone
      })

      if (authErr || !authUser.user) {
        console.error(`❌ Failed to create auth user ${tu.email}:`, authErr?.message)
        continue
      }
      console.log(`   Created auth user: ${tu.email} (${authUser.user.id})`)
      userId = authUser.user.id
    }

    userMapping[tu.email] = userId

    // Insert profile
    const { error: profileErr } = await supabase
      .from('profiles')
      .upsert({
        id: userId,
        organization_id: orgId,
        full_name: tu.full_name,
        email: tu.email,
        phone: tu.phone,
        role: tu.role,
        is_available: true,
        is_active: true
      })

    if (profileErr) {
      console.error(`❌ Profile upsert error for ${tu.full_name}:`, profileErr)
    } else {
      console.log(`   Upserted profile for ${tu.full_name}`)
    }
  }

  const agentId = userMapping['priya.agent@estateflow.in']
  const adminId = userMapping['sonu.owner@estateflow.in']

  // 3. Seed Properties
  console.log('🏡 Seeding Premium Properties...')
  const propertiesData = [
    {
      organization_id: orgId,
      title: 'Elysium Sky Villas',
      description: 'Ultra-luxurious 4BHK duplex villas with double-height ceilings, private infinity pools, and panoramic skyline views.',
      location: 'Whitefield, Bangalore',
      address: 'Elysium Road, opposite Prestige Palms',
      type: 'villa',
      price: 48000000,
      bedrooms: 4,
      bathrooms: 5,
      area_sqft: 5200,
      furnishing: 'fully-furnished',
      availability: 'available',
      amenities: ['Private Pool', 'Gym', 'Home Theater', 'Elevator', '24/7 Security', 'Concierge']
    },
    {
      organization_id: orgId,
      title: 'Marina Heights Residence',
      description: 'Sophisticated 3BHK high-rise apartment overlooks the sea, featuring premium imported marble flooring and automated climate controls.',
      location: 'Worli, Mumbai',
      address: 'Sea Face Avenue, Worli Sea Face',
      type: 'apartment',
      price: 85000000,
      bedrooms: 3,
      bathrooms: 4,
      area_sqft: 2800,
      furnishing: 'semi-furnished',
      availability: 'available',
      amenities: ['Sea View', 'Infinity Pool', 'Terrace Garden', 'Concierge', 'High-Speed Elevators']
    },
    {
      organization_id: orgId,
      title: 'Regency Commercial Hub',
      description: 'A-grade commercial office spaces configured for tech companies and modern corporate headquarters with smart floor plates.',
      location: 'DLF Phase 3, Gurgaon',
      address: 'Cyber City Sector 24',
      type: 'commercial',
      price: 120000000,
      bedrooms: 0,
      bathrooms: 8,
      area_sqft: 12000,
      furnishing: 'unfurnished',
      availability: 'available',
      amenities: ['100% Power Backup', 'Central AC', 'Fibre Internet', 'Executive Boardroom', 'Cafeteria']
    },
    {
      organization_id: orgId,
      title: 'Green Meadows plotted estate',
      description: 'Prime residential villa plots inside a gated sanctuary, featuring internal paved avenues and pre-connected utilities.',
      location: 'Devalahalli, Bangalore',
      address: 'Near Kempegowda International Airport road',
      type: 'plot',
      price: 8500000,
      bedrooms: 0,
      bathrooms: 0,
      area_sqft: 2400,
      furnishing: 'unfurnished',
      availability: 'available',
      amenities: ['Gated Community', 'Jogging Track', 'Electric Cables Underground', 'Rainwater Harvesting']
    }
  ]

  const propertyMapping = []

  for (const prop of propertiesData) {
    const { data, error } = await supabase
      .from('properties')
      .insert(prop)
      .select('id, title')
      .single()

    if (error || !data) {
      console.error(`❌ Failed to seed property ${prop.title}:`, error)
    } else {
      console.log(`   Seeded Property: ${data.title}`)
      propertyMapping.push(data.id)
    }
  }

  // 4. Seed Leads
  console.log('📊 Seeding Real Estate Leads...')
  const leadsData = [
    {
      organization_id: orgId,
      full_name: 'Ananya Nair',
      phone: '+919900112233',
      email: 'ananya.nair@outlook.com',
      source: 'instagram',
      status: 'new',
      priority: 'high',
      interested_in: '3BHK Sea Face Worli',
      budget_min: 70000000,
      budget_max: 95000000,
      location_preference: 'Worli, Mumbai',
      assigned_to: agentId,
      assigned_at: new Date().toISOString(),
      notes: 'Came via Instagram DM. Looking for sea-view apartment for immediate move-in.'
    },
    {
      organization_id: orgId,
      full_name: 'Vikram Malhotra',
      phone: '+919900112244',
      email: 'vikram.malhotra@gmail.com',
      source: 'facebook',
      status: 'contacted',
      priority: 'hot',
      interested_in: 'Elysium Sky Villas',
      budget_min: 40000000,
      budget_max: 50000000,
      location_preference: 'Whitefield, Bangalore',
      assigned_to: agentId,
      assigned_at: new Date().toISOString(),
      notes: 'Completed automated call bridge. Client wants a private pool. Scheduling site visit.'
    },
    {
      organization_id: orgId,
      full_name: 'Rajesh Singhania',
      phone: '+919900112255',
      email: 'rajesh@singhaniagroup.com',
      source: 'website',
      status: 'negotiation',
      priority: 'high',
      interested_in: 'Corporate HQ cyber city',
      budget_min: 100000000,
      budget_max: 150000000,
      location_preference: 'DLF Cyber City, Gurgaon',
      assigned_to: adminId,
      assigned_at: new Date().toISOString(),
      notes: 'Commercial lease negotiations ongoing. Reviewing final draft agreements.'
    },
    {
      organization_id: orgId,
      full_name: 'Kavita Reddy',
      phone: '+919900112266',
      email: 'kavita.reddy@yahoo.com',
      source: 'magicbricks',
      status: 'site_visit_scheduled',
      priority: 'medium',
      interested_in: 'Residential plot 2400 sqft',
      budget_min: 7000000,
      budget_max: 9000000,
      location_preference: 'Devalahalli, Bangalore',
      assigned_to: agentId,
      assigned_at: new Date().toISOString(),
      notes: 'Site visit scheduled for upcoming Saturday 11 AM.'
    },
    {
      organization_id: orgId,
      full_name: 'Amitabh Mishra',
      phone: '+919900112277',
      email: 'amitabh.mishra@gmail.com',
      source: 'manual',
      status: 'converted',
      priority: 'medium',
      interested_in: '4BHK Duplex Elysium',
      budget_min: 45000000,
      budget_max: 50000000,
      location_preference: 'Whitefield, Bangalore',
      assigned_to: agentId,
      assigned_at: new Date().toISOString(),
      notes: 'Sale closed successfully. Registration completed.'
    }
  ]

  const leadIds = []

  for (const lead of leadsData) {
    const { data, error } = await supabase
      .from('leads')
      .insert(lead)
      .select('id, full_name')
      .single()

    if (error || !data) {
      console.error(`❌ Failed to seed lead ${lead.full_name}:`, error)
    } else {
      console.log(`   Seeded Lead: ${data.full_name}`)
      leadIds.push(data.id)
    }
  }

  // 5. Seed Activities & Timeline Events
  if (leadIds.length >= 2) {
    console.log('⏰ Seeding Lead Timelines...')
    const activities = [
      {
        lead_id: leadIds[0], // Ananya Nair
        organization_id: orgId,
        performed_by: agentId,
        type: 'assignment',
        title: 'Lead Routed to Agent',
        body: 'Lead auto-routed to Priya Patel via Round Robin distribution.'
      },
      {
        lead_id: leadIds[0],
        organization_id: orgId,
        performed_by: agentId,
        type: 'whatsapp',
        title: 'Sent Brochure Link',
        body: 'Shared Marina Heights digital brochure and floor plans link via WhatsApp.'
      },
      {
        lead_id: leadIds[1], // Vikram Malhotra
        organization_id: orgId,
        performed_by: agentId,
        type: 'call',
        title: 'Call Bridged Successfully',
        body: 'Agent was bridged to Vikram. Discussion covered budget and duplex floor layout preferences.',
        call_duration: 184,
        call_status: 'answered'
      },
      {
        lead_id: leadIds[1],
        organization_id: orgId,
        performed_by: agentId,
        type: 'follow_up_set',
        title: 'Follow-up Set',
        body: 'Follow-up call scheduled to finalize site-visit calendar details.'
      }
    ]

    for (const act of activities) {
      const { error } = await supabase
        .from('lead_activities')
        .insert(act)

      if (error) {
        console.error('❌ Failed to seed lead activity:', error)
      } else {
        console.log(`   Seeded timeline activity: ${act.title}`)
      }
    }

    // Seed Follow-ups
    console.log('📅 Seeding Pending Tasks & Follow-ups...')
    const followups = [
      {
        lead_id: leadIds[0],
        organization_id: orgId,
        assigned_to: agentId,
        due_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), // Tomorrow
        status: 'pending',
        type: 'whatsapp',
        notes: 'Confirm if client has reviewed Worli apartment brochure'
      },
      {
        lead_id: leadIds[1],
        organization_id: orgId,
        assigned_to: agentId,
        due_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(), // Day after tomorrow
        status: 'pending',
        type: 'site_visit',
        notes: 'Conduct private tour of Elysium Sky Villas with Vikram Malhotra'
      }
    ]

    for (const fu of followups) {
      const { error } = await supabase
        .from('followups')
        .insert(fu)

      if (error) {
        console.error('❌ Failed to seed followup:', error)
      } else {
        console.log(`   Seeded followup due at ${new Date(fu.due_at).toLocaleDateString()}`)
      }
    }

    // Seed Call Logs
    console.log('📞 Seeding Outbound Call Bridge Logs...')
    const calls = [
      {
        organization_id: orgId,
        lead_id: leadIds[1],
        agent_id: agentId,
        direction: 'outbound',
        status: 'completed',
        duration: 184,
        twilio_sid: 'CA' + Math.random().toString(36).substring(2, 17) + Math.random().toString(36).substring(2, 17)
      },
      {
        organization_id: orgId,
        lead_id: leadIds[0],
        agent_id: agentId,
        direction: 'outbound',
        status: 'no-answer',
        duration: 0,
        twilio_sid: 'CA' + Math.random().toString(36).substring(2, 17) + Math.random().toString(36).substring(2, 17)
      }
    ]

    for (const call of calls) {
      const { error } = await supabase
        .from('calls')
        .insert(call)

      if (error) {
        console.error('❌ Failed to seed call record:', error)
      } else {
        console.log(`   Seeded Twilio call record: ${call.twilio_sid}`)
      }
    }
  }

  // 6. Seed Attendance Logs
  console.log('📌 Seeding Representative Attendance logs...')
  const todayStr = new Date().toISOString().split('T')[0]
  const yesterdayStr = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0]

  const attendanceData = [
    {
      organization_id: orgId,
      user_id: agentId,
      date: yesterdayStr,
      check_in_at: new Date(new Date(yesterdayStr).setHours(9, 14, 0)).toISOString(),
      check_out_at: new Date(new Date(yesterdayStr).setHours(18, 30, 0)).toISOString(),
      check_in_lat: 12.9716,
      check_in_lng: 77.5946,
      check_out_lat: 12.9718,
      check_out_lng: 77.5948,
      notes: 'Morning routine review | Finished evening lead follow-ups.'
    },
    {
      organization_id: orgId,
      user_id: agentId,
      date: todayStr,
      check_in_at: new Date(new Date(todayStr).setHours(9, 45, 0)).toISOString(),
      check_in_lat: 12.9715,
      check_in_lng: 77.5945,
      notes: 'Check-in from site visit at Elysium COMPLEX.'
    }
  ]

  for (const att of attendanceData) {
    const { error } = await supabase
      .from('attendance')
      .upsert(att, { onConflict: 'user_id,date' })

    if (error) {
      console.error('❌ Failed to seed attendance logs:', error)
    } else {
      console.log(`   Upserted attendance for date ${att.date}`)
    }
  }

  console.log('\n🌟 Database Seeding Completed Successfully! 🌟\n')
}

seed().catch(err => {
  console.error('Fatal Seeding Error:', err)
  process.exit(1)
})
