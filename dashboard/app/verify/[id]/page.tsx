import Link from "next/link"
import { notFound } from "next/navigation"
import { SiteHeader } from "@/components/site-header"
import { VerificationView } from "@/components/verify/VerificationView"
import { parseLcId } from "@/lib/contract"
import { runVerification } from "@/lib/verify"

export const dynamic = "force-dynamic"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const parsed = parseLcId(id)
  const label = parsed ? `LC-${parsed.toString().padStart(4, "0")}` : "Unknown LC"
  return {
    title: `${label} verification — Qlarc`,
    description: `Two-lane verification of ${label}: EVM state, document inclusion, role signatures, and the Native receipt.`,
  }
}

export default async function VerifyLcPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const lcId = parseLcId(id)
  if (lcId === null) notFound()

  let result
  try {
    result = await runVerification(lcId)
  } catch (err) {
    return (
      <div className="min-h-screen bg-[#f8fafc]">
        <SiteHeader active="verify" />
        <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
          <h1 className="text-3xl font-light tracking-tight text-slate-900">
            LC-{lcId.toString().padStart(4, "0")}
          </h1>
          <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
            <p className="font-semibold">Verification could not run</p>
            <p className="mt-1 break-all font-mono text-xs">
              {err instanceof Error ? err.message : "Unexpected verifier error"}
            </p>
          </div>
          <Link
            href="/verify"
            className="mt-6 inline-block text-sm text-sky-600 hover:underline"
          >
            Back to the verifier
          </Link>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="verify" />

      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-sky-500">
              / Public verifier
            </p>
            <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
              LC-{lcId.toString().padStart(4, "0")}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            {result.lc && (
              <Link
                href={`/lc/${lcId.toString()}`}
                className="text-slate-600 hover:text-slate-900"
              >
                Open credit
              </Link>
            )}
            <Link href="/verify" className="text-sky-600 hover:underline">
              Verify another
            </Link>
          </div>
        </div>

        <VerificationView result={result} sharePath={`/verify/${lcId.toString()}`} />
      </main>
    </div>
  )
}
