-- Rename the voice provider identifier while preserving existing call records.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'calls' AND column_name = 'twilio_sid'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'calls' AND column_name = 'ainvox_uuid'
  ) THEN
    ALTER TABLE public.calls RENAME COLUMN twilio_sid TO ainvox_uuid;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'calls' AND column_name = 'twilio_conference_sid'
  ) THEN
    ALTER TABLE public.calls DROP COLUMN twilio_conference_sid;
  END IF;
END $$;

ALTER INDEX IF EXISTS public.idx_calls_twilio_sid RENAME TO idx_calls_ainvox_uuid;
ALTER INDEX IF EXISTS public.calls_twilio_sid_key RENAME TO calls_ainvox_uuid_key;
