-- ============================================================
-- DAY 12: PROPERTY INVENTORY MIGRATION
-- Creates properties, property_images, and property_documents tables,
-- configures RLS policies, and initializes the storage bucket.
-- ============================================================

-- 1. Create properties table
CREATE TABLE IF NOT EXISTS public.properties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    title text NOT NULL,
    description text,
    location text NOT NULL,
    address text,
    type text NOT NULL CHECK (type IN ('apartment', 'villa', 'commercial', 'plot', 'other')),
    price numeric NOT NULL CHECK (price >= 0),
    bedrooms integer CHECK (bedrooms >= 0),
    bathrooms integer CHECK (bathrooms >= 0),
    area_sqft integer CHECK (area_sqft >= 0),
    furnishing text CHECK (furnishing IN ('unfurnished', 'semi-furnished', 'fully-furnished')),
    availability text NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'sold', 'rented')),
    amenities text[] NOT NULL DEFAULT '{}',
    owner_name text,
    owner_phone text,
    owner_email text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Create properties indexes
CREATE INDEX IF NOT EXISTS idx_properties_org ON public.properties(organization_id);
CREATE INDEX IF NOT EXISTS idx_properties_location ON public.properties(location);
CREATE INDEX IF NOT EXISTS idx_properties_price ON public.properties(price);
CREATE INDEX IF NOT EXISTS idx_properties_type ON public.properties(type);

-- 3. Create property_images table
CREATE TABLE IF NOT EXISTS public.property_images (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    url text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Create property_images index
CREATE INDEX IF NOT EXISTS idx_property_images_property ON public.property_images(property_id);

-- 4. Create property_documents table
CREATE TABLE IF NOT EXISTS public.property_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
    title text NOT NULL,
    url text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Create property_documents index
CREATE INDEX IF NOT EXISTS idx_property_documents_property ON public.property_documents(property_id);

-- 5. Enable Row Level Security (RLS) on all tables
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_documents ENABLE ROW LEVEL SECURITY;

-- 6. Write strict tenant-isolation policies for properties
CREATE POLICY select_properties_policy ON public.properties
    FOR SELECT TO authenticated
    USING (
        organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    );

CREATE POLICY insert_properties_policy ON public.properties
    FOR INSERT TO authenticated
    WITH CHECK (
        organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    );

CREATE POLICY update_properties_policy ON public.properties
    FOR UPDATE TO authenticated
    USING (
        organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    )
    WITH CHECK (
        organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    );

CREATE POLICY delete_properties_policy ON public.properties
    FOR DELETE TO authenticated
    USING (
        organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
    );

-- 7. Write strict tenant-isolation policies for property_images
CREATE POLICY select_property_images_policy ON public.property_images
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_images.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

CREATE POLICY insert_property_images_policy ON public.property_images
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_images.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

CREATE POLICY delete_property_images_policy ON public.property_images
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_images.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

-- 8. Write strict tenant-isolation policies for property_documents
CREATE POLICY select_property_documents_policy ON public.property_documents
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_documents.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

CREATE POLICY insert_property_documents_policy ON public.property_documents
    FOR INSERT TO authenticated
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_documents.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

CREATE POLICY delete_property_documents_policy ON public.property_documents
    FOR DELETE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.properties p
            WHERE p.id = property_documents.property_id
            AND p.organization_id = (SELECT organization_id FROM public.profiles WHERE id = auth.uid())
        )
    );

-- 9. Initialize the 'properties' storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('properties', 'properties', true)
ON CONFLICT (id) DO NOTHING;

-- 10. Enable Row Level Security on storage.objects if not already enabled (by default Supabase enables it)
-- Note: Supabase handles RLS on storage.objects dynamically. We define access policies specifically for the 'properties' bucket.

CREATE POLICY "Allow public select on properties bucket" ON storage.objects
    FOR SELECT USING (bucket_id = 'properties');

CREATE POLICY "Allow authenticated insert on properties bucket" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'properties');

CREATE POLICY "Allow authenticated update on properties bucket" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'properties') WITH CHECK (bucket_id = 'properties');

CREATE POLICY "Allow authenticated delete on properties bucket" ON storage.objects
    FOR DELETE TO authenticated USING (bucket_id = 'properties');
