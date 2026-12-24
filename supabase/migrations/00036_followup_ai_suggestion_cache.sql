ALTER TABLE public.followups
  ADD COLUMN IF NOT EXISTS ai_suggested_action TEXT,
  ADD COLUMN IF NOT EXISTS ai_suggestion_reason TEXT,
  ADD COLUMN IF NOT EXISTS ai_suggestion_hash TEXT,
  ADD COLUMN IF NOT EXISTS ai_suggestion_computed_at TIMESTAMPTZ;
