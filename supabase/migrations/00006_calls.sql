-- Migration: 00006_calls
-- Creates the calls tracking table for EstateFlow CRM

CREATE TABLE IF NOT EXISTS calls (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- References
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  lead_id         UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  agent_id        UUID REFERENCES profiles(id) ON DELETE SET NULL,

  -- Call details
  direction       TEXT NOT NULL DEFAULT 'outbound' CHECK (direction IN ('inbound', 'outbound')),
  status          TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN (
                    'queued', 'initiated', 'ringing', 'answered', 'completed',
                    'busy', 'no-answer', 'failed', 'canceled'
                  )),
  duration        INTEGER, -- duration in seconds
  recording_url   TEXT,
  twilio_sid      TEXT UNIQUE
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_calls_organization_id ON calls(organization_id);
CREATE INDEX IF NOT EXISTS idx_calls_lead_id ON calls(lead_id);
CREATE INDEX IF NOT EXISTS idx_calls_agent_id ON calls(agent_id);
CREATE INDEX IF NOT EXISTS idx_calls_status ON calls(status);
CREATE INDEX IF NOT EXISTS idx_calls_twilio_sid ON calls(twilio_sid);

-- Trigger for updated_at
CREATE TRIGGER trg_calls_updated_at
  BEFORE UPDATE ON calls
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;

CREATE POLICY "calls_select_own_org" ON calls
  FOR SELECT USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

CREATE POLICY "calls_insert_own_org" ON calls
  FOR INSERT WITH CHECK (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

CREATE POLICY "calls_update_own_org" ON calls
  FOR UPDATE USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

CREATE POLICY "calls_delete_own_org" ON calls
  FOR DELETE USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );
