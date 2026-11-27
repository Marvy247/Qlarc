import Link from "next/link"
import { redirect } from "next/navigation"
import { SiteHeader } from "@/components/site-header"
import { isDeployed, parseLcId } from "@/lib/contract"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Verify a letter of credit — Qlarc",
  description:
    "Check the EVM lane, document inclusion, role signatures, and the Native-lane receipt for a Qlarc letter of credit.",
}

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>
}) {
  const { id } = await searchParams
  if (id) {
    const parsed = parseLcId(id)
    if (parsed !== null) redirect(`/verify/${parsed.toString()}`)
  }

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="verify" />

      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">
        <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-sky-500">
          / Public verifier
        </p>
        <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
          Check a letter of credit
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
          Enter an LC ID. The verifier reads the EVM lane, re-checks role signatures from
          calldata, proves each disclosed document against the committed Merkle root, and
          compares every note to the Native-lane receipt. No wallet required.
        </p>

        <form action="/verify" method="get" className="mt-8 flex max-w-md gap-2">
          <label htmlFor="lc-id" className="sr-only">
            Letter of credit ID
          </label>
          <input
            id="lc-id"
            name="id"
            inputMode="numeric"
            placeholder="LC ID, e.g. 1 or LC-0001"
            defaultValue=""
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none transition-colors focus:border-sky-500"
          />
          <button
            type="submit"
            className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700"
          >
            Verify
          </button>
        </form>

        {id && parseLcId(id) === null && (
          <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            That does not look like an LC ID. Use a number such as <code>1</code> or{" "}
            <code>LC-0001</code>.
          </p>
        )}

        {!isDeployed && (
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            <p className="font-semibold">No deployment configured</p>
            <p className="mt-1 leading-relaxed">
              Set <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_LC_ADDRESS</code> after
              deployment. The verifier reports missing configuration instead of inventing a
              result.
            </p>
          </div>
        )}

        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          <Card
            title="EVM lane"
            body="Contract state, event path, note hashes, and the terminal fUSD transfer."
          />
          <Card
            title="Documents"
            body="Each disclosed leaf is hashed and proven against the on-chain Merkle root."
          />
          <Card
            title="Native lane"
            body="Every note must also exist in qday-receipts from the LC contract's qor1 sender."
          />
        </section>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-600">
          <p className="font-semibold text-slate-900">What a pass means</p>
          <p className="mt-2">
            A registered role key signed the digest, the disclosed documents are inside the
            committed root, and a matching receipt was written to{" "}
            <code className="rounded bg-slate-100 px-1">qday-receipts</code>. It does not prove
            that a document is genuine, that goods exist, or that a bank is solvent. Read the{" "}
            <Link href="/docs" className="text-sky-600 underline underline-offset-2">
              verifier notes
            </Link>
            .
          </p>
        </section>
      </main>
    </div>
  )
}

function Card({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-2 text-xs leading-relaxed text-slate-600">{body}</p>
    </div>
  )
}
