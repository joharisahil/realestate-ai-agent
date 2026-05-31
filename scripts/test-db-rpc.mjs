import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envContent = fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf-8')
const env = {}
for (const line of envContent.split('\n')) {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) continue
  const eqIdx = trimmed.indexOf('=')
  if (eqIdx === -1) continue
  env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim()
}

const SUPABASE_URL = env['NEXT_PUBLIC_SUPABASE_URL']
const SERVICE_ROLE_KEY = env['SUPABASE_SERVICE_ROLE_KEY']

async function testRpc() {
  const rpcs = ['exec', 'exec_sql', 'execute_sql', 'run_sql']
  for (const rpc of rpcs) {
    console.log(`Testing RPC: ${rpc}...`)
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpc}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${SERVICE_ROLE_KEY}`,
          'apikey': SERVICE_ROLE_KEY,
        },
        body: JSON.stringify({ query: 'SELECT 1 as val;' }),
      })
      const text = await res.text()
      console.log(`RPC ${rpc} response status: ${res.status}, body: ${text.slice(0, 100)}`)
      if (res.ok) {
        console.log(`🎉 SUCCESS! RPC ${rpc} works!`)
        return rpc
      }
    } catch (e) {
      console.error(`Error testing ${rpc}:`, e)
    }
  }
  return null
}

testRpc().catch(console.error)
