export default function VerifyLoading() {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <div className="border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="h-6 w-28 animate-pulse rounded bg-slate-200" />
        </div>
      </div>
      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <div className="h-9 w-48 animate-pulse rounded bg-slate-200" />
        <div className="mt-6 h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
        <p className="mt-6 text-sm text-slate-500">
          Checking the EVM lane, signatures, documents, and the Native receipt…
        </p>
      </main>
    </div>
  )
}
