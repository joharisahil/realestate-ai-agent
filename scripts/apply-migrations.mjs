/**
 * Supabase SQL Runner via PostgREST
 * Uses the /rest/v1/ endpoint with service role to execute SQL
 * through a stored function approach.
 *
 * Run: node scripts/apply-migrations.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function loadEnv() {
  const content = fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf-8')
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

/**
 * Use Supabase's SQL endpoint (available at /pg endpoint in newer versions
 * or via the database API endpoint)
 */
async function executeSql(sql) {
  // Supabase exposes SQL execution at this endpoint with service role
  const res = await fetch(`${SUPABASE_URL}/rest/v1/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
      Prefer: 'return=minimal',
    },
  })
  
  // Try the database REST endpoint
  const res2 = await fetch(`${SUPABASE_URL}/pg`, {
    method: 'POST', 
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
    },
    body: JSON.stringify({ query: sql }),
  })

  return res2
}

// Better approach: use supabase-js client directly
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function main() {
  console.log('\n📋 Testing Supabase connection...')
  
  // Test connection
  const { error } = await supabase.from('_test_connection').select('*').limit(1)
  console.log('Connection test (expected error for missing table):', error?.code)
  
  const migrationsDir = path.join(__dirname, '..', 'supabase', 'migrations')
  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()
  
  console.log(`\nFound ${files.length} migration files`)
  console.log('\nIMPORTANT: The Supabase Management API requires a PERSONAL ACCESS TOKEN,')
  console.log('not the service role key. Please run the SQL manually via:')
  console.log('\n  1. Supabase Dashboard → SQL Editor')
  console.log(`  2. URL: https://supabase.com/dashboard/project/jvglxmvmocwfgdeeaxjw/sql/new`)
  console.log('\nCopy and paste each migration file in order.\n')
  
  for (const file of files) {
    console.log(`📄 ${file}`)
    console.log(`   Path: supabase/migrations/${file}\n`)
  }
}

main().catch(console.error)
