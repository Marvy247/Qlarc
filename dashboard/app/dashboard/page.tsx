import Link from "next/link"
import { Logo } from "@/components/Logo"
import { LC_ADDRESS, LC_ABI, isDeployed, stateName, STATE_CODES, type LCView } from "@/lib/contract"
import { publicClient, explorerAddress } from "@/lib/qore"
import { formatFusd, shortAddr, formatTs } from "@/lib/format"
import type { Address } from "viem"

export const dynamic = "force-dynamic"

const STATE_STYLES: Record<number, string> = {
  1: "bg-slate-100 text-slate-700 border-slate-200",
  2: "bg-sky-50 text-sky-700 border-sky-200",
  3: "bg-indigo-50 text-indigo-700 border-indigo-200",
  4: "bg-amber-50 text-amber-800 border-amber-200",
  5: "bg-emerald-50 text-emerald-700 border-emerald-200",
  6: "bg-rose-50 text-rose-700 border-rose-200",
}

async function loadLcs(): Promise<{ lcs: LCView[]; error?: string }> {
  if (!isDeployed) return { lcs: [] }
  try {
    const address = LC_ADDRESS as Address
    const count = (await publicClient.readContract({
      address,
      abi: LC_ABI,
      functionName: "lcCount",
    })) as bigint
    const max = Number(count) > 60 ? 60 : Number(count)
    const lcs: LCView[] = []
    for (let i = 1; i <= max; i++) {
      const view = (await publicClient.readContract({
        address,
        abi: LC_ABI,
        functionName: "getLC",
        args: [BigInt(i)],
      })) as unknown as LCView
      lcs.push(view)
    }
    return { lcs }
  } catch (err) {
    return { lcs: [], error: err instanceof Error ? err.message : "RPC read failed" }
  }
}

export default async function DashboardPage() {
  const { lcs, error } = await loadLcs()
  const total = lcs.reduce((sum, lc) => sum + lc.amount, 0n)
  const active = lcs.filter((lc) => [1, 2, 3, 4].includes(lc.state))
  const settled = lcs.filter((lc) => lc.state === 5).length

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={30} />
            <span className="text-lg font-semibold text-slate-900">Qlarc</span>
          </Link>
          <nav className="flex items-center gap-6 text-sm text-slate-600">
            <Link href="/verify" className="hover:text-slate-900">
              Verify
            </Link>
            <a
              href={isDeployed ? explorerAddress(LC_ADDRESS) : "#"}
              target="_blank"
              rel="noreferrer"
              className="hidden hover:text-slate-900 sm:inline"
            >
              Contract
            </a>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs">
              Diana testnet
            </span>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <div className="mb-8">
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-sky-500">
            / Letters of credit
          </p>
          <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
            On-chain portfolio
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-600">
            Read directly from the Qlarc contract on QoreChain Diana. No database, no indexer
            database — the chain is the source of truth. Demo data is labelled where seeded.
          </p>
        </div>

        {!isDeployed && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            <p className="font-semibold">Contract address not configured.</p>
            <p className="mt-2">
              Set <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_LC_ADDRESS</code> in
              <code className="mx-1 rounded bg-amber-100 px-1">dashboard/.env.local</code>
              after running the deploy script. This page will not invent data.
            </p>
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
            <p className="font-semibold">Could not read the chain.</p>
            <p className="mt-1 break-all font-mono text-xs">{error}</p>
          </div>
        )}

        <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label="Letters of credit" value={String(lcs.length)} />
          <Stat label="Active escrow" value={`${formatFusd(active.reduce((s, lc) => s + lc.amount, 0n))} fUSD`} />
          <Stat label="Settled" value={String(settled)} />
        </div>

        {isDeployed && lcs.length === 0 && !error && (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <p className="text-slate-700">No letters of credit yet.</p>
            <p className="mt-2 text-sm text-slate-500">
              Run the seed script to create the five demo states, or create one from the console.
            </p>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-[80px_1.4fr_1fr_1fr_120px] gap-4 border-b border-slate-200 px-5 py-3 text-xs font-medium uppercase tracking-wide text-slate-500 md:grid">
            <span>LC</span>
            <span>Beneficiary</span>
            <span>Amount</span>
            <span>State</span>
            <span className="text-right">Opened</span>
          </div>
          {lcs.map((lc) => (
            <Link
              key={String(lc.id)}
              href={`/lc/${lc.id}`}
              className="grid grid-cols-1 gap-2 border-b border-slate-100 px-5 py-4 transition-colors last:border-0 hover:bg-slate-50 md:grid-cols-[80px_1.4fr_1fr_1fr_120px] md:items-center md:gap-4"
            >
              <span className="font-mono text-sm text-slate-900">#{String(lc.id)}</span>
              <span className="font-mono text-sm text-slate-700">{shortAddr(lc.beneficiary)}</span>
              <span className="text-sm text-slate-900">{formatFusd(lc.amount)} fUSD</span>
              <span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                    STATE_STYLES[lc.state] ?? "border-slate-200 bg-slate-50 text-slate-600"
                  }`}
                >
                  <span className="font-mono">{STATE_CODES[lc.state]}</span>
                  {stateName(lc.state)}
                </span>
              </span>
              <span className="whitespace-nowrap text-xs text-slate-500 md:text-right">{formatTs(lc.createdAt)}</span>
            </Link>
          ))}
          {lcs.length > 0 && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-500">
              <span>Total escrowed across all states</span>
              <span className="font-mono text-slate-700">{formatFusd(total)} fUSD</span>
            </div>
          )}
        </div>

        <p className="mt-6 text-xs leading-relaxed text-slate-500">
          Qlarc proves that a registered role key signed a digest, that disclosed documents are in
          the committed Merkle root, and that a matching Native receipt exists. It does not prove a
          document is genuine, goods exist, or a bank is solvent. Hackathon prototype, testnet only,
          not audited.
        </p>
      </main>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-light text-slate-900">{value}</p>
    </div>
  )
}
