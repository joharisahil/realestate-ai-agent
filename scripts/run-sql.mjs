/**
 * Direct SQL executor — runs migration files against Supabase via REST API.
 * Uses the service role key to execute arbitrary SQL.
 *
 * Run: node scripts/run-sql.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Load from .env.local manually
const envPath = path.join(__dirname, '..', '.env.local')
const envContent = fs.readFileSync(envPath, 'utf-8')
const env = {}
for (const line of envContent.split('\n')) {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) continue
  const eqIdx = trimmed.indexOf('=')
  if (eqIdx === -1) continue
  const key = trimmed.slice(0, eqIdx).trim()
  const value = trimmed.slice(eqIdx + 1).trim()
  env[key] = value
}

const SUPABASE_URL = env['NEXT_PUBLIC_SUPABASE_URL']
const SERVICE_ROLE_KEY = env['SUPABASE_SERVICE_ROLE_KEY']

if (!SUPABASE_URL || !SERVICE_ROLE_KEY || SERVICE_ROLE_KEY === 'your-service-role-key') {
  console.error('❌ Missing or placeholder Supabase credentials in .env.local')
  process.exit(1)
}

async function executeSql(sql) {
  const url = `${SUPABASE_URL}/rest/v1/rpc/exec`
  
  // Use the Supabase SQL endpoint via pg REST
  const response = await fetch(`${SUPABASE_URL}/pg/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
      'apikey': SERVICE_ROLE_KEY,
    },
    body: JSON.stringify({ query: sql }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`HTTP ${response.status}: ${body}`)
  }

  return await response.json()
}

async function runMigrations() {
  const migrationsDir = path.join(__dirname, '..', 'supabase', 'migrations')
  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort()

  console.log(`\n🚀 EstateFlow CRM — Running ${files.length} migrations against Supabase\n`)
  console.log(`   URL: ${SUPABASE_URL}\n`)

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8')
    process.stdout.write(`⏳ ${file} ... `)
    
    try {
      await executeSql(sql)
      console.log('✅')
    } catch (err) {
      console.log(`⚠️  (${err.message.slice(0, 80)})`)
    }
  }

  console.log('\n✅ Migration run complete!\n')
}

runMigrations()
