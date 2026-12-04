ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS referral JSONB;

ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS referred_by_name TEXT,
  ADD COLUMN IF NOT EXISTS referred_by_relation TEXT;
