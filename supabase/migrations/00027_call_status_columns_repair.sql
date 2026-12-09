-- Ensure call leg status fields exist in environments where the earlier
-- call-leg migration was not applied or was partially applied.
ALTER TABLE public.calls
  ADD COLUMN IF NOT EXISTS agent_status text,
  ADD COLUMN IF NOT EXISTS client_status text;
