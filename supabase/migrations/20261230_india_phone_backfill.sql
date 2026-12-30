-- Idempotent India mobile-number normalization backfill.
-- Only plain 10-digit Indian mobiles or 91 + 10-digit mobiles are changed.
-- Already-prefixed +91 numbers and other country/invalid formats are untouched.
DO $$
BEGIN
  IF to_regclass('public.leads') IS NOT NULL THEN
    UPDATE public.leads
    SET phone = CASE
      WHEN translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
        THEN '+91' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
      ELSE '+' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
    END
    WHERE phone IS NOT NULL
      AND phone ~ '^[+0-9() -]+$'
      AND (
        translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
        OR translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^91[6-9][0-9]{9}$'
      );

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'alternate_phone'
    ) THEN
      UPDATE public.leads
      SET alternate_phone = CASE
        WHEN translate(regexp_replace(alternate_phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
          THEN '+91' || translate(regexp_replace(alternate_phone, '[[:space:]]', '', 'g'), '()-', '')
        ELSE '+' || translate(regexp_replace(alternate_phone, '[[:space:]]', '', 'g'), '()-', '')
      END
      WHERE alternate_phone IS NOT NULL
        AND alternate_phone ~ '^[+0-9() -]+$'
        AND (
          translate(regexp_replace(alternate_phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
          OR translate(regexp_replace(alternate_phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^91[6-9][0-9]{9}$'
        );
    END IF;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    UPDATE public.profiles
    SET phone = CASE
      WHEN translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
        THEN '+91' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
      ELSE '+' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
    END
    WHERE phone IS NOT NULL
      AND phone ~ '^[+0-9() -]+$'
      AND (
        translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
        OR translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^91[6-9][0-9]{9}$'
      );
  END IF;

  IF to_regclass('public.branches') IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'phone'
    ) THEN
    EXECUTE $sql$
      UPDATE public.branches
      SET phone = CASE
        WHEN translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
          THEN '+91' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
        ELSE '+' || translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '')
      END
      WHERE phone IS NOT NULL
        AND phone ~ '^[+0-9() -]+$'
        AND (
          translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^[6-9][0-9]{9}$'
          OR translate(regexp_replace(phone, '[[:space:]]', '', 'g'), '()-', '') ~ '^91[6-9][0-9]{9}$'
        )
    $sql$;
  END IF;
END $$;
