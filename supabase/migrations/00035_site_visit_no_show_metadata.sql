ALTER TABLE public.followups
  ADD COLUMN IF NOT EXISTS missed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS missed_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_followups_due_site_visit_no_show
  ON public.followups (due_at)
  WHERE type = 'site_visit' AND status = 'pending';
