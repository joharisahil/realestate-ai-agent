import { redirect } from 'next/navigation'
import TeamPageClient from '@/components/team/team-page-client'
import { getBranchContext } from '@/modules/branches/context'

export default async function TeamPage() {
  const context = await getBranchContext()
  if (!context) redirect('/login')

  return <TeamPageClient showBranchLabel={context.isSuperadmin && !context.branchId} />
}
