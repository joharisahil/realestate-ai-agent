# EstateFlow CRM

> **AI-Powered Real Estate Lead Response & Sales Automation SaaS Platform**

EstateFlow CRM is a modern, high-performance, multi-tenant SaaS built for real estate brokerages, sales agencies, and builders. It features a stunning **dark glassmorphic UI aesthetic** and focuses on automated sales enablement.

Its **killer feature** is **Instant Lead Response Automation** — when a customer submits a inquiry on Facebook, Instagram, or a web portal, EstateFlow catches the lead, assigns an agent, calls that agent immediately, verifies availability, and bridges the agent to the homebuyer in a live voice call — **all within seconds**.

---

## 🏗️ Architecture & Core Technologies

EstateFlow CRM is built with state-of-the-art technologies optimized for speed, reliability, and security:

- **Framework**: [Next.js 15 App Router](https://nextjs.org) using **React Server Components** for performance and **Server Actions** for secure database mutations.
- **Styling**: Tailored **Vanilla CSS & Tailwind CSS** implementing a cohesive, premium glassmorphism theme system.
- **Backend & Database**: [Supabase](https://supabase.com) (PostgreSQL) leveraging:
  - **Row Level Security (RLS)**: Enforces complete tenant isolation.
  - **Supabase Auth**: Cookie-based secure sessions.
  - **Supabase Realtime**: Live Postgres changes feed for instant notifications.
  - **Supabase Storage**: RLS-secured buckets for webcam attendance selfies and property brochures.
- **Integrations**:
  - **Ainvox**: Initiates broker-to-customer call bridges, flow instructions, and status callbacks.
  - **Meta Graph API**: Integrations for WhatsApp DMs and Instagram Lead Ads.
  - **Resend**: Transactional emails for property sharing.
  - **OpenAI / Gemini SDK**: Multi-agent lead extraction and smart property recommendations.

---

## 🛠️ Feature Walkthrough

### 1. Instant Ainvox Call Bridging
- Catch-all universal webhook receives incoming leads from Zapier, Make, custom forms, or Meta DMs.
- Fast assignment algorithm (Round Robin or Least Busy) picks an active agent.
- Orchestrator triggers an outbound Ainvox call to the assigned agent.
- Ainvox flow instructions connect the agent with the lead and record the conversation.

### 2. Live GPS & Selfie Attendance Tracking
- Built-in biometric check-in panel for field executives at `/attendance`.
- Utilizes browser **Geolocation API** for precise location validation.
- Live webcam integration using **MediaStream API** captures identity verification selfies.
- Custom mobile fallback enables native front-camera snapping.
- Admins and Sales Managers access a real-time "Team Presence Today" log to review active team coordinates.

### 3. High-Fidelity Custom Reports & Analytics
- Bespoke charts, cascades, and graphs built entirely with CSS and SVG (zero charting library bloat).
- Realtime business aggregates including:
  - **Lead Conversion Cascade Funnel**: New → Contacted → Site Visit → Negotiation → Closed Won.
  - **Temperature Breakdown**: Visual heat map of Hot, Warm, and Cold leads.
  - **Lead Source Yield**: Outlines performance of portals (Housing, 99acres, Magicbricks, Meta Ads).
  - **Agent Leaderboard**: Ranks agents by conversion rates, response times, and total revenue.

### 4. Interactive Timeline & Follow-up Task System
- Audit trail logs every change (notes, calls, assignment shifts, property shared).
- Due/Overdue follow-up center at `/followups` with smart snooze and pre-configured text templates for fast messaging.

---

## 📂 Project Structure

```
REALESTATE/
├── supabase/                       # Direct database files
│   └── migrations/                 # Idempotent sequential SQL migrations
├── scripts/                        # Utility & developer helper scripts
│   ├── seed.mjs                    # Multi-tenant realistic database seeder
│   └── run-migrations.mjs          # Script to push schemas via management API
├── src/
│   ├── app/                        # Next.js App Router (pages & API paths)
│   │   ├── (auth)/                 # Unprotected auth pages (login, signup)
│   │   ├── (dashboard)/            # Protected Shell and main feature pages
│   │   └── api/                    # Integrations and Webhook endpoints
│   ├── components/                 # Global UI skeletons, dialogs, layout menus
│   ├── modules/                    # Feature-specific server actions, queries, schemas
│   ├── services/                   # Business logic (Ainvox, messaging, Resend, AI)
│   ├── lib/                        # Client/Server Supabase and app utilities
│   └── types/                      # Database and application types
```

---

## 🚀 Step-by-Step Installation

### 1. Clone the repository and install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy the environment template file:
```bash
cp .env.example .env.local
```
Open `.env.local` and populate the keys:
- `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Found in Supabase project API settings.
- `SUPABASE_SERVICE_ROLE_KEY`: Service role key bypasses RLS for scripts and server-side actions.
- `AINVOX_PUBLIC_KEY`, `AINVOX_SECRET_KEY`, `AINVOX_CALLER_ID`: Ainvox credentials and caller ID.
- `NEXT_PUBLIC_APP_URL`: Public URL used by Ainvox flow and status webhooks.
- Twilio credentials remain optional for the separate SMS/WhatsApp messaging integration.

### 3. Deploy database schema
Apply migrations sequentially through the Supabase Dashboard SQL Editor, or run:
```bash
node scripts/run-migrations.mjs
```

### 4. Seed the database with mock data
EstateFlow includes a comprehensive seeder to populate dummy organizations, profiles, properties, and leads:
```bash
node scripts/seed.mjs
```

### 5. Start the local server
```bash
npm run dev
```
Open [http://localhost:3001](http://localhost:3001) in your browser.

---

## 🧪 Testing Webhook lead intake

You can simulate a lead entering the system from external portals or ads using the following `curl` request:

```bash
curl -X POST http://localhost:3001/api/webhooks/leads \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: your-webhook-secret" \
  -d '{
    "fullName": "Amit Patel",
    "phone": "+919876543219",
    "email": "amit.patel@gmail.com",
    "source": "facebook",
    "interestedIn": "Marina Heights 3BHK",
    "budget": 80000000,
    "notes": "Looking for high floor Worli apartment"
  }'
```

---

## 🌩️ Cloud Deployment

### 1. Database (Supabase)
- Ensure all tables, schemas, and storage buckets (`'attendance-selfies'`) are set up via the SQL editor.
- Make sure RLS is fully enabled on all tables to prevent cross-tenant data leaks.

### 2. Hosting (Vercel)
- Push your project code to a GitHub repository.
- Connect the repository to Vercel.
- Configure all environment variables in Vercel under Project Settings → Environment Variables.
- Enable the Server Actions experiment configuration.
- Click **Deploy**.
