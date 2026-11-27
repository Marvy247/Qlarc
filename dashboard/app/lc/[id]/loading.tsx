export default function LcLoading() {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <div className="border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="h-6 w-28 animate-pulse rounded bg-slate-200" />
        </div>
      </div>
      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <div className="h-9 w-40 animate-pulse rounded bg-slate-200" />
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
        <p className="mt-6 text-sm text-slate-500">Reading the credit and its receipts…</p>
      </main>
    </div>
  )
}
