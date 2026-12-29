ALTER TABLE public.call_queue
  ADD COLUMN IF NOT EXISTS assigned_agent_id uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS dispatch_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_dispatch_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_call_queue_dispatch_order
  ON public.call_queue (organization_id, scheduled_at, priority DESC, created_at)
  WHERE status = 'pending';

NOTIFY pgrst, 'reload schema';
