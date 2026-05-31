-- ============================================================
-- DAY 14: ATTENDANCE TRACKING MIGRATION
-- Creates public.attendance table, configures RLS, and sets up selfies bucket.
-- ============================================================

-- 1. Create public.attendance table
CREATE TABLE IF NOT EXISTS public.attendance (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    date date NOT NULL DEFAULT CURRENT_DATE,
    check_in_at timestamptz NOT NULL DEFAULT now(),
    check_out_at timestamptz,
    check_in_lat numeric,
    check_in_lng numeric,
    check_out_lat numeric,
    check_out_lng numeric,
    selfie_url text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, date)
);

-- 2. Create indexes for quick lookups
CREATE INDEX IF NOT EXISTS idx_attendance_org ON public.attendance(organization_id);
CREATE INDEX IF NOT EXISTS idx_attendance_user ON public.attendance(user_id);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON public.attendance(date);
CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON public.attendance(user_id, date);

-- 3. Enable RLS
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;

-- 4. RLS policies
-- SELECT policy: user can view their own attendance, and admins/managers can view any attendance in their organization
CREATE POLICY select_attendance_policy ON public.attendance
    FOR SELECT TO authenticated
    USING (
        user_id = auth.uid()
        OR organization_id = (
            SELECT organization_id FROM public.profiles 
            WHERE id = auth.uid() AND role IN ('admin', 'sales_manager')
        )
    );

-- INSERT policy: users can check in for themselves only
CREATE POLICY insert_attendance_policy ON public.attendance
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND organization_id = (
            SELECT organization_id FROM public.profiles WHERE id = auth.uid()
        )
    );

-- UPDATE policy: users can update (check-out) their own attendance record
CREATE POLICY update_attendance_policy ON public.attendance
    FOR UPDATE TO authenticated
    USING (
        user_id = auth.uid()
    )
    WITH CHECK (
        user_id = auth.uid()
    );

-- DELETE policy: only admins can delete attendance records
CREATE POLICY delete_attendance_policy ON public.attendance
    FOR DELETE TO authenticated
    USING (
        organization_id = (
            SELECT organization_id FROM public.profiles 
            WHERE id = auth.uid() AND role = 'admin'
        )
    );

-- 5. Auto-update updated_at trigger
CREATE TRIGGER trg_attendance_updated_at
  BEFORE UPDATE ON public.attendance
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 6. Initialize 'attendance-selfies' storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', true)
ON CONFLICT (id) DO NOTHING;

-- 7. Storage policies for attendance-selfies
CREATE POLICY "Allow public select on attendance bucket" ON storage.objects
    FOR SELECT USING (bucket_id = 'attendance-selfies');

CREATE POLICY "Allow authenticated insert on attendance bucket" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'attendance-selfies');

CREATE POLICY "Allow authenticated update on attendance bucket" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'attendance-selfies') WITH CHECK (bucket_id = 'attendance-selfies');

CREATE POLICY "Allow authenticated delete on attendance bucket" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'attendance-selfies');
