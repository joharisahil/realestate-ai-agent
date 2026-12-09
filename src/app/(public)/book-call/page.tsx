import BookCallForm from '@/components/public/book-call-form'

export const metadata = { title: 'Schedule a Call | EstateFlow' }

export default async function BookCallPage({ searchParams }: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token = '' } = await searchParams
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">EstateFlow</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Schedule a callback</h1>
        <p className="mt-2 text-sm text-slate-600">Choose a convenient time and our team will call you.</p>
        <BookCallForm token={token} />
      </div>
    </main>
  )
}
