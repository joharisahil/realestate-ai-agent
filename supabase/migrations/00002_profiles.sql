-- Migration: 00002_profiles
-- Creates the profiles table that extends Supabase auth.users

CREATE TABLE IF NOT EXISTS profiles (
  id                UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  full_name         TEXT NOT NULL,
  email             TEXT NOT NULL,
  phone             TEXT,
  role              TEXT NOT NULL DEFAULT 'sales_agent' CHECK (
                      role IN ('admin', 'sales_manager', 'sales_agent', 'field_executive', 'social_media_manager')
                    ),
  avatar_url        TEXT,
  is_available      BOOLEAN NOT NULL DEFAULT true,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  last_assigned_at  TIMESTAMPTZ
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_profiles_organization_id ON profiles(organization_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_is_available ON profiles(is_available);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON profiles(email);

-- Auto-update updated_at
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

-- Users can view all profiles in their own organization
CREATE POLICY "profiles_select_own_org" ON profiles
  FOR SELECT USING (
    organization_id = (
      SELECT organization_id FROM profiles WHERE id = auth.uid()
    )
  );

-- Users can update their own profile
CREATE POLICY "profiles_update_own" ON profiles
  FOR UPDATE USING (id = auth.uid());

-- Admins can update any profile in their org
CREATE POLICY "profiles_update_admin" ON profiles
  FOR UPDATE USING (
    organization_id = (
      SELECT organization_id FROM profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- Service role handles inserts (during signup)
CREATE POLICY "profiles_insert_service" ON profiles
  FOR INSERT WITH CHECK (true);

-- Auto-create profile on auth.users insert (handled in server action, not trigger, for flexibility)
