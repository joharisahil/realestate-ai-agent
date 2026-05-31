-- Migration: 00004_lead_activities
-- Tracks every action taken on a lead (calls, notes, status changes, etc.)

CREATE TABLE IF NOT EXISTS lead_activities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- References
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  performed_by    UUID REFERENCES profiles(id) ON DELETE SET NULL,

  -- Activity type
  type            TEXT NOT NULL CHECK (type IN (
                    'note', 'call', 'whatsapp', 'email', 'site_visit',
                    'status_change', 'assignment', 'follow_up_set'
                  )),
  title           TEXT NOT NULL,
  body            TEXT,

  -- For calls
  call_duration   INTEGER,  -- seconds
  call_status     TEXT,     -- answered, no_answer, busy, failed

  -- Metadata
  metadata        JSONB DEFAULT '{}'::jsonb
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_lead_activities_lead_id ON lead_activities(lead_id);
CREATE INDEX IF NOT EXISTS idx_lead_activities_organization_id ON lead_activities(organization_id);
CREATE INDEX IF NOT EXISTS idx_lead_activities_type ON lead_activities(type);
CREATE INDEX IF NOT EXISTS idx_lead_activities_created_at ON lead_activities(created_at DESC);

-- RLS
ALTER TABLE lead_activities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "activities_select_own_org" ON lead_activities
  FOR SELECT USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

CREATE POLICY "activities_insert_own_org" ON lead_activities
  FOR INSERT WITH CHECK (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );
