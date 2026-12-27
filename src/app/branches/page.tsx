import { redirect } from 'next/navigation'
import { getBranchContext } from '@/modules/branches/context'
import { getBranchSummaries } from '@/modules/branches/queries'
import BranchCards from '@/components/branches/branch-cards'

export default async function BranchesPage() {
  const context = await getBranchContext()
  if (!context) redirect('/login')
  if (!context.isSuperadmin) redirect('/dashboard')

  const branches = await getBranchSummaries(context.organizationId)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Branches</h1>
        <p className="mt-1 text-sm text-slate-500">
          Choose a branch to open its workspace, or view all branches together.
        </p>
      </div>
      <BranchCards branches={branches} />
    </div>
  )
}
