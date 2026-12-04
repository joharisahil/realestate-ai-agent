-- A single WhatsApp message can contain several property listings, so each
-- property_shares row for that message must be allowed to reuse the Meta ID.
ALTER TABLE public.property_shares
  DROP CONSTRAINT IF EXISTS property_shares_message_id_key;

CREATE INDEX IF NOT EXISTS idx_property_shares_message_id
  ON public.property_shares(message_id);
