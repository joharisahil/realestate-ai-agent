ALTER TABLE public.followups
  ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS property_id UUID REFERENCES public.properties(id) ON DELETE SET NULL;

-- Coordinates are optional; when absent, reminders use the property's address/location.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_followups_site_visit_reminders
  ON public.followups(due_at)
  WHERE type = 'site_visit' AND status = 'pending' AND reminder_sent = false;
