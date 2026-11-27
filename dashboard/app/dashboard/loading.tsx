export default function DashboardLoading() {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <div className="border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="h-6 w-28 animate-pulse rounded bg-slate-200" />
        </div>
      </div>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="mt-8 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <p className="mt-6 text-sm text-slate-500">Reading letters of credit from the chain…</p>
      </main>
    </div>
  )
}
