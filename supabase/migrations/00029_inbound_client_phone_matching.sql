-- Store the caller's phone on inbound calls so client-leg status callbacks
-- can locate the call even when Ainvox supplies a different UUID per leg.
ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS client_phone text;

CREATE INDEX IF NOT EXISTS calls_inbound_client_phone_created_at_idx
  ON public.calls (client_phone, created_at DESC)
  WHERE direction = 'inbound';
