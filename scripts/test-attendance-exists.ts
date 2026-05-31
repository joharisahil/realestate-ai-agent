import { createClient } from '@supabase/supabase-js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envContent = fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf-8')
const env: { [key: string]: string } = {}
for (const line of envContent.split('\n')) {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) continue
  const eqIdx = trimmed.indexOf('=')
  if (eqIdx === -1) continue
  env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim()
}

const SUPABASE_URL = env['NEXT_PUBLIC_SUPABASE_URL']
const SERVICE_ROLE_KEY = env['SUPABASE_SERVICE_ROLE_KEY']

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY)

async function testConnection() {
  console.log('Testing connection to Supabase...')
  
  const { data: propData, error: propError } = await supabase.from('properties').select('*').limit(1)
  if (propError) {
    console.error('❌ Properties table error or missing:', propError)
  } else {
    console.log('🎉 SUCCESS! Properties table exists! Count:', propData.length)
  }

  const { data: attData, error: attError } = await supabase.from('attendance').select('*').limit(1)
  if (attError) {
    console.error('❌ Attendance table error or missing:', attError)
  } else {
    console.log('🎉 SUCCESS! Attendance table exists! Count:', attData.length)
  }
}

testConnection().catch(console.error)
