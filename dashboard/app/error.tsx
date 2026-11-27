"use client"

import Link from "next/link"
import { useEffect } from "react"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-5">
      <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-rose-500">/ Error</p>
        <h1 className="mt-2 text-2xl font-light text-slate-900">Something broke</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          The page could not render. This is usually a temporary RPC or build issue, not a state
          change on-chain.
        </p>
        {error.digest && (
          <p className="mt-2 break-all font-mono text-[11px] text-slate-400">
            digest {error.digest}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            onClick={reset}
            className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
          >
            Try again
          </button>
          <Link
            href="/dashboard"
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    </div>
  )
}
