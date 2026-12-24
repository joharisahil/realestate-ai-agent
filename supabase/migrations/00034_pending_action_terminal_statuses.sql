-- Allow the pending-actions workflow to represent missed follow-ups and cancelled queue rows.
ALTER TABLE public.followups
  DROP CONSTRAINT IF EXISTS followups_status_check;
ALTER TABLE public.followups
  ADD CONSTRAINT followups_status_check
  CHECK (status IN ('pending', 'completed', 'cancelled', 'missed', 'failed'));

ALTER TABLE public.call_queue
  DROP CONSTRAINT IF EXISTS call_queue_status_check;
ALTER TABLE public.call_queue
  ADD CONSTRAINT call_queue_status_check
  CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled'));
