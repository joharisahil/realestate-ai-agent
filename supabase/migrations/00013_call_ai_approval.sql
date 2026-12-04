ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS ai_approved BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requirements_override JSONB;
