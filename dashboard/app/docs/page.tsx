import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { RECEIPTS_TARGET, explorerAddress } from "@/lib/qore"
import { LC_ADDRESS, isDeployed } from "@/lib/contract"
import { shortHash } from "@/lib/format"

export const metadata = {
  title: "Docs — Qlarc",
  description:
    "How Qlarc turns a letter of credit into a document-conditioned, quantum-safe settlement across QoreChain's EVM and Native lanes.",
}

const STEPS = [
  {
    title: "Create",
    body: "The applicant and issuing bank both sign the canonical terms. The applicant escrows fUSD. The contract fixes five role addresses and writes a CREA note to qday-receipts.",
  },
  {
    title: "Accept",
    body: "The beneficiary signs the acceptance digest before expiry. State moves to Accepted and an ACCP note is written.",
  },
  {
    title: "Present",
    body: "The beneficiary commits a Merkle root over the document bundle and may disclose individual leaves. Each disclosed leaf is verified in-contract against the root, index, tree size, type, content hash, issuer, and issue time.",
  },
  {
    title: "Approve",
    body: "The issuing and advising banks each sign an approval bound to the same document root. The second approval settles in one transaction.",
  },
  {
    title: "Settle",
    body: "fUSD moves to the beneficiary and a SETL note is written to the Native lane in the same EVM transaction. If either the transfer or the receipt fails, the whole settlement reverts.",
  },
  {
    title: "Resolve",
    body: "A bank can raise a discrepancy before the decision deadline. The arbitrator resolves it before the arbitration deadline. Missing deadlines fall back to refund (or bank-silence settlement).",
  },
]

const KITS = [
  "QoreChain CrossVM precompile (0x…0901) → allowlisted qday-receipts",
  "PQ precompiles: pqcVerify (0x…0a01) for ML-DSA-87 signatures",
  "fUSD (6 decimals) escrow and settlement",
  "Foundry, Solidity 0.8.28, OpenZeppelin 5.1.0",
  "Next.js 15, viem, Tailwind, shadcn/ui",
]

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="docs" />

      <main className="mx-auto max-w-4xl px-5 py-10 sm:px-8">
        <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-sky-500">/ Docs</p>
        <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
          How Qlarc works
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
          Qlarc is a quantum-safe, document-conditioned letter of credit. The contract enforces who
          approved what, which document was disclosed, and whether payment and its public Native
          receipt happened in the same transaction. It does not judge whether the document is
          genuine.
        </p>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Two lanes
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-900">EVM lane</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                One immutable contract: fUSD escrow, five roles, six states, ML-DSA-87 signature
                checks, Merkle inclusion, approvals, dispute, arbitration, and bounded liveness.
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-900">Native lane</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Every transition writes a ≤140-byte canonical note to the allowlisted{" "}
                <span className="font-mono">qday-receipts</span> contract through CrossVM. The
                verifier matches each note to a Native transaction from the LC contract&apos;s{" "}
                <span className="font-mono">qor1</span> address.
              </p>
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Lifecycle
          </h2>
          <ol className="mt-4 space-y-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-4">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 font-mono text-xs text-sky-700">
                  {index + 1}
                </span>
                <div>
                  <p className="text-sm font-medium text-slate-900">{step.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            What the proof means
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-sm font-medium text-emerald-700">Proven on-chain</p>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600">
                <li>• a registered role key signed that action digest;</li>
                <li>• a disclosed leaf is inside the committed root;</li>
                <li>• both banks approved the same root;</li>
                <li>• fUSD and the Native receipt came from the same transaction;</li>
                <li>• the Native note matches the EVM event and sender.</li>
              </ul>
            </div>
            <div>
              <p className="text-sm font-medium text-rose-700">Not proven on-chain</p>
              <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600">
                <li>• that the off-chain document is genuine or complete;</li>
                <li>• that the goods exist or were shipped;</li>
                <li>• that a role address is a real bank or legal entity;</li>
                <li>• that a bank is solvent or will honour off-chain duties.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Built with
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-600">
            {KITS.map((kit) => (
              <li key={kit} className="flex gap-2">
                <span className="text-sky-500">—</span>
                <span>{kit}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-6 text-xs leading-relaxed text-slate-600">
          <p className="font-semibold text-slate-800">Deployment facts</p>
          <p className="mt-2">
            Contract{" "}
            {isDeployed ? (
              <a
                href={explorerAddress(LC_ADDRESS)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-sky-600 hover:underline"
              >
                {shortHash(LC_ADDRESS)}
              </a>
            ) : (
              <span className="font-mono">not configured</span>
            )}{" "}
            · Native target <span className="font-mono">{shortHash(RECEIPTS_TARGET)}</span>
          </p>
          <p className="mt-2">
            Qlarc is a hackathon prototype on QoreChain Diana testnet. It is not audited and must
            not be used with real funds. See the repository&apos;s risk notes for the remaining
            testnet spikes.
          </p>
        </section>

        <div className="mt-8 flex flex-wrap gap-4 text-sm">
          <Link href="/dashboard" className="text-sky-600 hover:underline">
            Open the dashboard
          </Link>
          <Link href="/verify" className="text-sky-600 hover:underline">
            Verify a credit
          </Link>
          <Link href="/console" className="text-sky-600 hover:underline">
            Action console
          </Link>
        </div>
      </main>
    </div>
  )
}
