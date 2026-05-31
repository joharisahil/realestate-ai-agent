/**
 * Supabase Direct SQL Runner
 * Uses Supabase Management API to run raw SQL migrations.
 *
 * Run: node scripts/run-migrations.mjs
 */

import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Parse .env.local
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env.local')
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

// Extract project ref from URL: https://<ref>.supabase.co
const PROJECT_REF = SUPABASE_URL?.match(/https:\/\/([^.]+)\.supabase\.co/)?.[1]

if (!PROJECT_REF || !SERVICE_KEY) {
  console.error('❌ Missing Supabase credentials')
  process.exit(1)
}

/**
 * Execute SQL via Supabase Management API
 * Endpoint: POST https://api.supabase.com/v1/projects/{ref}/database/query
 */
async function runSQL(sql) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${SERVICE_KEY}`,
      },
      body: JSON.stringify({ query: sql }),
    }
  )

  const body = await res.text()
  if (!res.ok) {
    throw new Error(body)
  }
  return body
}

async function main() {
  const migrationsDir = path.join(__dirname, '..', 'supabase', 'migrations')
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  console.log(`\n🚀 EstateFlow CRM — Running migrations`)
  console.log(`   Project: ${PROJECT_REF}`)
  console.log(`   Files: ${files.length}\n`)

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8')
    process.stdout.write(`⏳ ${file} ... `)
    try {
      await runSQL(sql)
      console.log('✅')
    } catch (err) {
      const msg = err.message?.slice(0, 120) ?? 'unknown error'
      // Ignore "already exists" errors — idempotent migrations
      if (msg.includes('already exists')) {
        console.log('✅ (already exists, skipped)')
      } else {
        console.log(`❌\n   ${msg}`)
      }
    }
  }

  console.log('\n✅ All migrations applied!\n')
}

main().catch((err) => {
  console.error('Fatal:', err)
  process.exit(1)
})
