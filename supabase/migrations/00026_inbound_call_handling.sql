-- Inbound call lead source and organization-level routing/office settings.

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_source_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_source_check CHECK (source IN (
  'facebook', 'instagram', 'whatsapp', 'website', 'magicbricks', 'housing',
  'manual', 'api', 'referral', '99acres', 'inbound_call'
));

-- Keep existing business hour settings intact while ensuring the JSON keys
-- are available for office details and Ainvox tenant routing.
UPDATE public.organizations
SET settings = COALESCE(settings, '{}'::jsonb)
  || jsonb_build_object(
    'office_address', COALESCE(settings->'office_address', 'null'::jsonb),
    'office_map_url', COALESCE(settings->'office_map_url', 'null'::jsonb),
    'ainvox_inbound_number', COALESCE(settings->'ainvox_inbound_number', 'null'::jsonb)
  );

ALTER TABLE public.organizations ALTER COLUMN settings SET DEFAULT '{
  "business_hours": {"start": "09:00", "end": "18:00", "timezone": "Asia/Kolkata"},
  "breaks": [{"start": "13:00", "end": "14:00", "label": "Lunch"}],
  "after_hours_action": "text_and_queue",
  "office_address": null,
  "office_map_url": null,
  "ainvox_inbound_number": null
}'::jsonb;
