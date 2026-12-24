import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHmac } from 'node:crypto'

// Loads .env.local and .env. Never prints token or secret values.
async function loadEnvFile(fileName) {
  try {
    const contents = await readFile(resolve(process.cwd(), fileName), 'utf8')
    for (const line of contents.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!m) continue
      const [, key, raw] = m
      if (process.env[key]) continue
      let v = raw.trim()
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
      else v = v.replace(/\s+#.*$/, '').trim()
      process.env[key] = v
    }
  } catch (e) {
    if (e?.code !== 'ENOENT') throw e
  }
}
await loadEnvFile('.env.local')
await loadEnvFile('.env')

// ---------- Config & flags ----------
const V = process.env.META_GRAPH_VERSION || 'v27.0'
const BASE = `https://graph.facebook.com/${V}`
const SUBSCRIBE = process.argv.includes('--subscribe')
const SHOW_LEADS = process.argv.includes('--leads')
const LIMIT = Number(process.argv.find(a => a.startsWith('--limit='))?.split('=')[1]) || 10

let failed = false
const pass = (l, d) => console.log(`✅ PASS ${l}${d ? ` — ${d}` : ''}`)
const fail = (l, r) => { console.log(`❌ FAIL ${l} — ${r}`); failed = true }
const info = (l, d) => console.log(`ℹ️  ${l} — ${d}`)

async function graph(path, { token, method = 'GET', params = {} } = {}) {
  const url = new URL(`${BASE}/${path}`)
  const init = { method, signal: AbortSignal.timeout(15_000), headers: {} }
  if (token) init.headers.Authorization = `Bearer ${token}`
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  } else {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded'
    init.body = new URLSearchParams(params).toString()
  }
  const res = await fetch(url, init)
  const body = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, body }
}

function tokenShapeProblem(t) {
  if (!t) return 'missing'
  if (/\s/.test(t)) return 'contains a space or line break'
  if (/["']/.test(t)) return 'contains quote characters'
  if (!t.startsWith('EAA')) return 'does not start with EAA'
  if (t.length < 100) return `only ${t.length} characters (looks truncated)`
  return null
}

const sysToken = process.env.META_WEBHOOK_VERIFY_TOKEN
const appId = process.env.META_APP_ID
const appSecret = process.env.META_APP_SECRET

// ---------- 1. App secret ----------
if (!appSecret) fail('Meta App Secret', 'Missing META_APP_SECRET.')
else if (!/^[a-fA-F0-9]{32}$/.test(appSecret)) fail('Meta App Secret', 'Expected 32 hex characters.')
else {
  createHmac('sha256', appSecret).update('t').digest('hex')
  pass('Meta App Secret', 'Format OK.')
}

// ---------- 2. System User token + Pages ----------
const shape = tokenShapeProblem(sysToken)
let pages = []
if (shape) {
  fail('System User Token', `META_WEBHOOK_VERIFY_TOKEN ${shape}.`)
} else {
  if (appId && appSecret) {
    const dbg = await graph('debug_token', {
      params: { input_token: sysToken, access_token: `${appId}|${appSecret}` },
    })
    const d = dbg.body?.data
    if (!dbg.ok || !d) fail('System User Token', dbg.body?.error?.message || `HTTP ${dbg.status}`)
    else if (!d.is_valid) fail('System User Token', `Invalid: ${d.error?.message || 'token rejected'}`)
    else {
      const scopes = d.scopes || []
      const need = ['leads_retrieval', 'pages_show_list', 'pages_manage_metadata']
      const missing = need.filter(s => !scopes.includes(s))
      pass('System User Token', `${d.type || 'token'}, ${d.expires_at === 0 ? 'never expires' : 'expires ' + new Date(d.expires_at * 1000).toISOString()}`)
      if (missing.length) fail('Token Permissions', `Missing: ${missing.join(', ')}. Regenerate the token with these.`)
      else pass('Token Permissions', 'Lead permissions present.')
    }
  } else {
    info('Token detail check', 'Set META_APP_ID to also verify permissions and expiry.')
  }

  const acc = await graph('me/accounts', {
    token: sysToken,
    params: { fields: 'id,name,access_token', limit: '100' },
  })
  if (!acc.ok) fail('Pages', acc.body?.error?.message || `HTTP ${acc.status}`)
  else {
    pages = acc.body?.data || []
    if (!pages.length) fail('Pages', 'No Pages assigned to this System User.')
    else pass('Pages', `${pages.length} found: ${pages.map(p => p.name).join(' | ')}`)
  }
}

// ---------- 3. Leadgen subscription per Page ----------
for (const p of pages) {
  const label = `Leadgen — ${p.name}`
  const sub = await graph(`${p.id}/subscribed_apps`, { token: p.access_token })
  if (!sub.ok) { fail(label, sub.body?.error?.message || `HTTP ${sub.status}`); continue }
  const has = (sub.body?.data || []).some(a => (a.subscribed_fields || []).includes('leadgen'))
  if (has) { pass(label, 'Subscribed.'); continue }
  if (!SUBSCRIBE) { fail(label, 'Not subscribed. Re-run with --subscribe to fix.'); continue }
  const r = await graph(`${p.id}/subscribed_apps`, {
    token: p.access_token,
    method: 'POST',
    params: { subscribed_fields: 'leadgen' },
  })
  if (r.ok && r.body?.success) pass(label, 'Subscribed just now.')
  else fail(label, r.body?.error?.message || `Subscribe failed (HTTP ${r.status})`)
}

// ---------- 3b. Lead list per Page (--leads, optional --limit=20) ----------
if (SHOW_LEADS) {
  console.log('\n=== Recent leads by Page ===')
  for (const p of pages) {
    const forms = await graph(`${p.id}/leadgen_forms`, {
      token: p.access_token,
      params: { fields: 'id,name,status,leads_count', limit: '100' },
    })
    if (!forms.ok) {
      fail(`Leads — ${p.name}`, forms.body?.error?.message || `HTTP ${forms.status}`)
      continue
    }
    const formList = forms.body?.data || []
    if (!formList.length) {
      info(`Leads — ${p.name}`, 'No lead forms found on this Page.')
      continue
    }

    const rows = []
    for (const f of formList) {
      const res = await graph(`${f.id}/leads`, {
        token: p.access_token,
        params: { fields: 'id,created_time,field_data,ad_name,campaign_name', limit: String(LIMIT) },
      })
      if (!res.ok) {
        fail(`Leads — ${p.name} / ${f.name}`, res.body?.error?.message || `HTTP ${res.status}`)
        continue
      }
      for (const lead of res.body?.data || []) {
        const field = (...keys) => {
          for (const k of keys) {
            const x = (lead.field_data || []).find(d => d.name === k)
            if (x?.values?.[0]) return x.values[0]
          }
          return ''
        }
        const name = field('full_name') || `${field('first_name')} ${field('last_name')}`.trim()
        rows.push({
          Page: p.name,
          Form: f.name,
          Name: name || '(no name field)',
          Phone: field('phone_number', 'phone'),
          Email: field('email'),
          Campaign: lead.campaign_name || '',
          Created: lead.created_time ? lead.created_time.replace('T', ' ').slice(0, 16) : '',
        })
      }
    }

    rows.sort((a, b) => b.Created.localeCompare(a.Created))
    const total = formList.reduce((n, f) => n + (f.leads_count || 0), 0)
    console.log(`\n📄 ${p.name} — ${formList.length} form(s), ${total} total lead(s), showing latest ${Math.min(rows.length, LIMIT)}`)
    if (rows.length) console.table(rows.slice(0, LIMIT))
    else console.log('   No leads yet.')
  }
}

// ---------- 4. WhatsApp (skipped until WHATSAPP_PHONE_NUMBER_ID is set) ----------
const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID
if (!phoneId) {
  info('WhatsApp Cloud API', 'Skipped. Set WHATSAPP_PHONE_NUMBER_ID when you start WhatsApp setup.')
} else {
  const wt = process.env.WHATSAPP_ACCESS_TOKEN || sysToken
  const r = await graph(phoneId, { token: wt, params: { fields: 'display_phone_number,verified_name' } })
  if (r.ok) pass('WhatsApp Cloud API', `${r.body.display_phone_number} ${r.body.verified_name || ''}`)
  else {
    const hint = process.env.WHATSAPP_ACCESS_TOKEN
      ? ' (WHATSAPP_ACCESS_TOKEN is set and overrides the System User token. Delete it if it is old.)'
      : ''
    fail('WhatsApp Cloud API', (r.body?.error?.message || `HTTP ${r.status}`) + hint)
  }
}

if (failed) {
  console.log('\nOne or more checks failed.')
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}