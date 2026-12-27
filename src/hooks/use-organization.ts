'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { isAdminLike, isManagerLike } from '@/lib/permissions'
import type { Profile, Organization } from '@/types'

interface OrgContext {
  profile: Profile | null
  organization: Organization | null
  loading: boolean
  isAdmin: boolean
  isManager: boolean
}

/**
 * Hook to get the current user's profile and organization.
 * Provides role checks for permission-gated UI.
 */
export function useOrganization(): OrgContext {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [organization, setOrganization] = useState<Organization | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createClient()

    async function load() {
      const { data: { user } } = await supabase.auth.getUser()

      if (!user) {
        setLoading(false)
        return
      }

      // Fetch profile
      const { data: profileData } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single()

      if (!profileData) {
        setLoading(false)
        return
      }

      const typedProfile = profileData as unknown as Profile
      setProfile(typedProfile)

      // Fetch organization
      const { data: orgData } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', typedProfile.organization_id)
        .single()

      setOrganization(orgData as unknown as Organization)
      setLoading(false)
    }

    load()
  }, [])

  return {
    profile,
    organization,
    loading,
    isAdmin: isAdminLike(profile?.role),
    isManager: isManagerLike(profile?.role),
  }
}
