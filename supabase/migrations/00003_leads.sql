-- Migration: 00003_leads
-- Creates the core leads table for EstateFlow CRM

CREATE TABLE IF NOT EXISTS leads (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Multi-tenancy
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,

  -- Lead contact info
  full_name           TEXT NOT NULL,
  phone               TEXT NOT NULL,
  email               TEXT,
  alternate_phone     TEXT,

  -- Lead details
  source              TEXT NOT NULL DEFAULT 'manual' CHECK (source IN (
                        'facebook', 'instagram', 'whatsapp', 'website',
                        'magicbricks', 'housing', 'manual', 'api', 'referral', '99acres'
                      )),
  status              TEXT NOT NULL DEFAULT 'new' CHECK (status IN (
                        'new', 'contacted', 'interested', 'site_visit_scheduled',
                        'site_visit_done', 'negotiation', 'converted', 'lost', 'junk'
                      )),
  priority            TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'hot')),

  -- Property interest
  interested_in       TEXT,              -- e.g. "3BHK in Whitefield"
  budget_min          BIGINT,            -- in INR
  budget_max          BIGINT,
  location_preference TEXT,

  -- Assignment
  assigned_to         UUID REFERENCES profiles(id) ON DELETE SET NULL,
  assigned_at         TIMESTAMPTZ,

  -- Follow-up
  next_follow_up      TIMESTAMPTZ,
  last_contacted_at   TIMESTAMPTZ,

  -- Notes
  notes               TEXT,
  tags                TEXT[] DEFAULT '{}',

  -- Source metadata (raw webhook payload, UTM params, etc.)
  metadata            JSONB DEFAULT '{}'::jsonb
);

-- ─── Indexes ─────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_leads_organization_id ON leads(organization_id);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_source ON leads(source);
CREATE INDEX IF NOT EXISTS idx_leads_assigned_to ON leads(assigned_to);
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone);
CREATE INDEX IF NOT EXISTS idx_leads_created_at ON leads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_next_follow_up ON leads(next_follow_up);
CREATE INDEX IF NOT EXISTS idx_leads_priority ON leads(priority);

-- ─── Auto updated_at ─────────────────────────────────────────────────────────
CREATE TRIGGER trg_leads_updated_at
  BEFORE UPDATE ON leads
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;

-- Members can view leads in their organization
CREATE POLICY "leads_select_own_org" ON leads
  FOR SELECT USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Members can insert leads in their organization
CREATE POLICY "leads_insert_own_org" ON leads
  FOR INSERT WITH CHECK (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Members can update leads in their organization
CREATE POLICY "leads_update_own_org" ON leads
  FOR UPDATE USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Only admins/managers can delete leads
CREATE POLICY "leads_delete_admin" ON leads
  FOR DELETE USING (
    organization_id = (
      SELECT organization_id FROM profiles
      WHERE id = auth.uid() AND role IN ('admin', 'sales_manager')
    )
  );
