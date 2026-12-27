import { redirect } from 'next/navigation'
import CreatePropertyForm from '@/components/properties/create-property-form'
import { getBranchContext } from '@/modules/branches/context'
import { getBranchesForOrg } from '@/modules/branches/queries'
import { isAdminLike } from '@/lib/permissions'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Add New Property',
  description: 'Upload property specifications, pictures, and brochures to the CRM inventory.',
}

export default async function NewPropertyPage() {
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!isAdminLike(context.role)) redirect('/properties')

  const branchRows: Array<{ id: string; name: string; is_active: boolean; is_default?: boolean }> = context.isSuperadmin
    ? (await getBranchesForOrg(context.organizationId)).filter((branch) => branch.is_active)
    : context.branchId
      ? await (async () => {
          const { data } = await context.supabase.from('branches').select('id, name, is_active')
            .eq('id', context.branchId!).eq('organization_id', context.organizationId).eq('is_active', true).maybeSingle() as {
              data: { id: string; name: string; is_active: boolean } | null
            }
          return data ? [data] : []
        })()
      : []
  const initialBranchId = context.isSuperadmin
    ? (branchRows.find((branch) => branch.id === context.branchId)?.id ?? branchRows.find((branch) => branch.is_default)?.id ?? branchRows[0]?.id ?? null)
    : context.branchId
  if (!context.isSuperadmin && !initialBranchId) redirect('/properties')

  return (
    <div className="py-6">
      <CreatePropertyForm
        userId={context.userId}
        orgId={context.organizationId}
        branches={branchRows.map((branch) => ({ id: branch.id, name: branch.name }))}
        initialBranchId={initialBranchId}
        branchLocked={!context.isSuperadmin}
      />
    </div>
  )
}
