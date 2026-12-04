ALTER TABLE public.followups
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;

ALTER TABLE public.followups
  DROP CONSTRAINT IF EXISTS followups_status_check;

ALTER TABLE public.followups
  ADD CONSTRAINT followups_status_check
  CHECK (status IN ('pending', 'completed', 'cancelled', 'failed'));

ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS followup_id UUID REFERENCES public.followups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_followups_due_call_pending
  ON public.followups(due_at)
  WHERE status = 'pending' AND type = 'call';

CREATE INDEX IF NOT EXISTS idx_calls_followup_id
  ON public.calls(followup_id)
  WHERE followup_id IS NOT NULL;
