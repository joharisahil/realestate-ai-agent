import { redirect } from 'next/navigation'
import BranchManager from '@/components/branches/branch-manager'
import { getBranchContext } from '@/modules/branches/context'
import { getBranchesForOrg } from '@/modules/branches/queries'

export default async function BranchManagementPage() {
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!context.isSuperadmin) redirect('/settings')
  const branches = await getBranchesForOrg(context.organizationId)
  return <div className="space-y-5 py-4">
    <div><h1 className="text-2xl font-bold text-slate-900">Branch Management</h1><p className="mt-1 text-sm text-slate-500">Configure branch details, office hours, Meta pages, and lead routing.</p></div>
    <BranchManager initialBranches={branches} />
  </div>
}
