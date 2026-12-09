-- Store the destination agent's phone so inbound Ainvox callbacks can be
-- matched even when the provider assigns different UUIDs to each callback.
ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS agent_phone text;

CREATE INDEX IF NOT EXISTS calls_inbound_agent_phone_created_at_idx
  ON public.calls (agent_phone, created_at DESC)
  WHERE direction = 'inbound';
