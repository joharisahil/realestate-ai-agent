-- Migration: 00007_notifications
-- Creates the notifications tracking table for EstateFlow CRM

CREATE TABLE IF NOT EXISTS notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- References
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, -- Recipient agent

  -- Notification details
  type            TEXT NOT NULL DEFAULT 'other' CHECK (type IN (
                    'lead_assigned', 'lead_activity', 'followup_due', 'call_missed', 'other'
                  )),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT false,
  
  -- Navigation metadata (e.g. { lead_id: "..." })
  data            JSONB DEFAULT '{}'::jsonb
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_notifications_organization_id ON notifications(organization_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_is_read ON notifications(is_read);
CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);

-- Trigger for updated_at
CREATE TRIGGER trg_notifications_updated_at
  BEFORE UPDATE ON notifications
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "notifications_select_own" ON notifications
  FOR SELECT USING (
    user_id = auth.uid()
  );

CREATE POLICY "notifications_update_own" ON notifications
  FOR UPDATE USING (
    user_id = auth.uid()
  );

CREATE POLICY "notifications_delete_own" ON notifications
  FOR DELETE USING (
    user_id = auth.uid()
  );

-- Enable Postgres replication for Supabase Realtime changes
ALTER publication supabase_realtime ADD TABLE notifications;
