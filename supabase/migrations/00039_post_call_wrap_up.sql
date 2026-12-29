ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS wrap_up_status text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS wrap_up_agent_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.calls'::regclass
      AND conname = 'calls_wrap_up_status_check'
  ) THEN
    ALTER TABLE public.calls
      ADD CONSTRAINT calls_wrap_up_status_check
      CHECK (wrap_up_status IN ('pending', 'completed', 'skipped'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_calls_pending_wrap_up_agent
  ON public.calls (wrap_up_agent_id, created_at DESC)
  WHERE wrap_up_status = 'pending';

NOTIFY pgrst, 'reload schema';
