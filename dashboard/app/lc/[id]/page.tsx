import Link from "next/link"
import { notFound } from "next/navigation"
import { CopyButton } from "@/components/copy-button"
import { SiteHeader } from "@/components/site-header"
import {
  DOC_TYPE_LABELS,
  ISSUER_ROLE_LABELS,
  LC_ADDRESS,
  ROLE_LABELS,
  STATE_STYLES,
  isDeployed,
  parseLcId,
  stateName,
  type LCView,
} from "@/lib/contract"
import { formatFusd, formatTs, shortAddr, shortHash } from "@/lib/format"
import { explorerAddress, explorerTx, RECEIPTS_TARGET } from "@/lib/qore"
import { runVerification, type NoteRow, type VerificationResult } from "@/lib/verify"

export const dynamic = "force-dynamic"

const ZERO = "0x0000000000000000000000000000000000000000"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const lcId = parseLcId(id)
  return {
    title: lcId ? `LC-${lcId.toString().padStart(4, "0")} — Qlarc` : "Letter of credit — Qlarc",
  }
}

export default async function LcDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const lcId = parseLcId(id)
  if (lcId === null) notFound()

  if (!isDeployed) {
    return (
      <Shell>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-semibold">No contract configured</p>
          <p className="mt-1 leading-relaxed">
            Set <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_LC_ADDRESS</code> after
            deployment. The app will not show invented credits.
          </p>
        </div>
      </Shell>
    )
  }

  const result = await runVerification(lcId)
  const lc = result.lc
  if (!lc) notFound()

  const now = Math.floor(Date.now() / 1000)
  const label = `LC-${String(lc.id).padStart(4, "0")}`
  const sharePath = `/lc/${lc.id.toString()}`

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="dashboard" />

      <main className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <nav className="mb-5 flex items-center gap-2 text-xs text-slate-500">
          <Link href="/dashboard" className="hover:text-slate-900">
            Desk
          </Link>
          <span>/</span>
          <span className="font-mono text-slate-700">{label}</span>
        </nav>

        <header className="mb-8 flex flex-wrap items-start justify-between gap-5">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
                {label}
              </h1>
              <StateBadge state={lc.state} />
            </div>
            <p className="mt-3 text-2xl font-light tabular-nums text-slate-900">
              {formatFusd(lc.amount)}{" "}
              <span className="text-base font-normal text-slate-500">fUSD</span>
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {shortAddr(lc.applicant)} → {shortAddr(lc.beneficiary)} · expires{" "}
              {formatTs(lc.expiry)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/verify/${lc.id.toString()}`}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-sky-700"
            >
              Verify on both lanes
            </Link>
            <Link
              href={`/console?lc=${lc.id.toString()}`}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400"
            >
              Demo actions
            </Link>
            <CopyButton value={sharePath} label="Share link" className="px-2 py-2" />
          </div>
        </header>

        <StateProgress state={lc.state} />

        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          <PartiesCard lc={lc} />
          <TermsCard lc={lc} now={now} />
          <ApprovalsCard lc={lc} />
          <DocumentsCard result={result} />
        </div>

        <div className="mt-5">
          <TimelineCard result={result} />
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
          <ProofCard result={result} />
          <NextActionsCard lc={lc} now={now} />
        </div>

        <p className="mt-8 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-xs leading-relaxed text-slate-500">
          This page proves that registered role keys signed the recorded digests and that disclosed
          documents are inside the committed Merkle root. It does not prove that the documents are
          authentic, that the goods exist, or that a bank is solvent.
        </p>
      </main>
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="dashboard" />
      <main className="mx-auto max-w-4xl px-5 py-12 sm:px-8">{children}</main>
    </div>
  )
}

function StateBadge({ state }: { state: number }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${
        STATE_STYLES[state] ?? "border-slate-200 bg-slate-50 text-slate-600"
      }`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {stateName(state)}
    </span>
  )
}

const LINEAR = [
  { state: 1, label: "Created" },
  { state: 2, label: "Accepted" },
  { state: 3, label: "Presented" },
  { state: 4, label: "Discrepant" },
] as const

function StateProgress({ state }: { state: number }) {
  const terminal = state === 5 ? "Settled" : state === 6 ? "Refunded" : null
  return (
    <section className="rounded-2xl border border-slate-200 bg-white px-5 py-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {LINEAR.map((step, index) => {
          const reached = state >= step.state
          const active = state === step.state
          return (
            <div key={step.state} className="flex flex-1 items-center gap-3">
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${
                    active
                      ? "border-sky-600 bg-sky-600 text-white"
                      : reached
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  {reached && !active ? "✓" : step.state}
                </span>
                <span
                  className={`text-xs ${active ? "font-semibold text-slate-900" : reached ? "text-slate-700" : "text-slate-400"}`}
                >
                  {step.label}
                </span>
              </div>
              {index < LINEAR.length - 1 && (
                <span
                  className={`hidden h-px flex-1 sm:block ${state > step.state ? "bg-emerald-300" : "bg-slate-200"}`}
                  aria-hidden="true"
                />
              )}
            </div>
          )
        })}
        <div className="flex items-center gap-2 sm:ml-4">
          <span
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              state === 5
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : state === 6
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-slate-200 bg-slate-50 text-slate-400"
            }`}
          >
            {terminal ?? "Settled / Refunded"}
          </span>
        </div>
      </div>
    </section>
  )
}

function PartiesCard({ lc }: { lc: LCView }) {
  const parties = [
    { role: ROLE_LABELS[0], address: lc.applicant },
    { role: ROLE_LABELS[1], address: lc.beneficiary },
    { role: ROLE_LABELS[2], address: lc.issuingBank },
    { role: ROLE_LABELS[3], address: lc.advisingBank },
    { role: ROLE_LABELS[4], address: lc.arbitrator },
  ]
  return (
    <Panel title="Parties">
      <div className="space-y-1">
        {parties.map((party) => (
          <div
            key={party.role}
            className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0"
          >
            <span className="text-sm text-slate-500">{party.role}</span>
            <div className="flex items-center gap-3">
              <a
                href={explorerAddress(party.address)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs text-slate-800 hover:text-sky-600"
                title={party.address}
              >
                {shortAddr(party.address)}
              </a>
              <CopyButton value={party.address} label="" className="px-0" />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Five fixed roles. Each action is authorised by an ML-DSA-87 key registered to that
        address; the verifier re-checks every signature from calldata.
      </p>
    </Panel>
  )
}

function TermsCard({ lc, now }: { lc: LCView; now: number }) {
  return (
    <Panel title="Terms & deadlines">
      <Row label="Amount" value={`${formatFusd(lc.amount)} fUSD`} />
      <Row label="Opened" value={formatTs(lc.createdAt)} />
      <Row
        label="Expiry"
        value={formatTs(lc.expiry)}
        hint={Number(lc.expiry) <= now ? "passed" : "open"}
        tone={Number(lc.expiry) <= now ? "rose" : "slate"}
      />
      <Row
        label="Arbitration deadline"
        value={formatTs(lc.arbitrationDeadline)}
        hint={Number(lc.arbitrationDeadline) <= now ? "passed" : "open"}
        tone={Number(lc.arbitrationDeadline) <= now ? "rose" : "slate"}
      />
      <Row label="Presented" value={lc.presentedAt ? formatTs(lc.presentedAt) : "—"} />
      <Row
        label="Decision deadline"
        value={lc.decisionDeadline ? formatTs(lc.decisionDeadline) : "—"}
      />
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2">
        <span className="text-sm text-slate-500">Terms hash</span>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-slate-800" title={lc.termsHash}>
            {shortHash(lc.termsHash)}
          </span>
          <CopyButton value={lc.termsHash} label="" className="px-0" />
        </div>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Only the hash is stored on-chain. The canonical terms JSON stays with the parties; a
        mismatched hash means a different agreement.
      </p>
    </Panel>
  )
}

function ApprovalsCard({ lc }: { lc: LCView }) {
  return (
    <Panel title="Approvals">
      <ApprovalRow label="Issuing bank" approved={lc.issuingApproved} address={lc.issuingBank} />
      <ApprovalRow label="Advising bank" approved={lc.advisingApproved} address={lc.advisingBank} />
      {lc.state === 5 && (
        <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          Settled atomically — the second approval transferred fUSD and wrote the Native receipt in
          one transaction.
        </p>
      )}
      {lc.discrepancyBy !== ZERO && (
        <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p className="font-medium">Discrepancy raised by {shortAddr(lc.discrepancyBy)}</p>
          <p className="mt-1 font-mono text-[11px]" title={lc.reasonHash}>
            reason {shortHash(lc.reasonHash)}
          </p>
          {lc.resolutionHash !== `0x${"0".repeat(64)}` && (
            <p className="mt-1 font-mono text-[11px]" title={lc.resolutionHash}>
              resolution {shortHash(lc.resolutionHash)}
            </p>
          )}
        </div>
      )}
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Settlement needs both banks to approve the same document root. A single approval never
        moves funds.
      </p>
    </Panel>
  )
}

function ApprovalRow({
  label,
  approved,
  address,
}: {
  label: string
  approved: boolean
  address: string
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
      <div>
        <p className="text-sm text-slate-700">{label}</p>
        <p className="font-mono text-[11px] text-slate-400">{shortAddr(address)}</p>
      </div>
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
          approved ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
        }`}
      >
        {approved ? "Approved" : "Pending"}
      </span>
    </div>
  )
}

function DocumentsCard({ result }: { result: VerificationResult }) {
  const { documents } = result
  const locked = Math.max(0, documents.count - documents.disclosed)
  return (
    <Panel title="Documents">
      <Row label="Bundle root" value={shortHash(documents.root)} mono title={documents.root} />
      <Row label="Committed" value={`${documents.count} document(s)`} />
      <Row label="Disclosed" value={`${documents.disclosed} on-chain`} />
      {documents.items.length === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
          {documents.count === 0
            ? "No document bundle committed yet."
            : "Bundle committed, no documents disclosed. Banks reviewed the bundle off-chain."}
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {documents.items.map((item) => (
            <details
              key={item.index}
              className="rounded-lg border border-slate-100 px-3 py-2 open:bg-slate-50"
            >
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm text-slate-800">
                <span>
                  #{item.index} · {DOC_TYPE_LABELS[item.docType] ?? `Type ${item.docType}`} ·{" "}
                  {ISSUER_ROLE_LABELS[item.issuerRole] ?? `Role ${item.issuerRole}`}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    item.proofValid
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {item.proofValid ? "Proof valid" : "Proof invalid"}
                </span>
              </summary>
              <div className="mt-3 space-y-1.5 text-[11px]">
                <ProofLine label="Content hash" value={item.contentHash} />
                <ProofLine label="Leaf hash" value={item.leafHash} />
                <p className="break-all font-mono text-slate-500">
                  <span className="text-slate-400">leaf text </span>
                  {item.leafText}
                </p>
                <p className="break-all font-mono text-slate-500">
                  <span className="text-slate-400">proof </span>
                  {item.proof.length === 0
                    ? "(single-leaf tree)"
                    : item.proof.map((p) => shortHash(p)).join(" → ")}
                </p>
                <p className="text-slate-500">
                  issued {formatTs(BigInt(item.issuedAt))} ·{" "}
                  {item.eventMatches ? "matches DocumentVerified" : "no matching event"}
                </p>
              </div>
            </details>
          ))}
        </div>
      )}
      {locked > 0 && (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          {locked} document(s) not disclosed. Their leaves stay private; only the root is public.
        </p>
      )}
    </Panel>
  )
}

function ProofLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-slate-400">{label}</span>
      <span className="break-all text-right font-mono text-slate-600">{value}</span>
    </div>
  )
}

function TimelineCard({ result }: { result: VerificationResult }) {
  const nativeByNote = new Map<string, VerificationResult["receipts"][number]>()
  for (const receipt of result.receipts) {
    if (!nativeByNote.has(receipt.note)) nativeByNote.set(receipt.note, receipt)
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
          Receipt timeline
        </h2>
        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-500" /> EVM
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-violet-500" /> Native
          </span>
          <span className="font-mono">{result.rows.length} transitions</span>
        </div>
      </div>
      {result.rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-slate-500">
          No receipts yet. The first state transition will appear here.
        </p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {result.rows.map((row, index) => (
            <TimelineRow
              key={`${row.txHash}-${index}`}
              row={row}
              native={nativeByNote.get(row.note)}
              nativeAvailable={result.native.source !== "unavailable"}
            />
          ))}
        </ol>
      )}
    </section>
  )
}

function TimelineRow({
  row,
  native,
  nativeAvailable,
}: {
  row: NoteRow
  native?: VerificationResult["receipts"][number]
  nativeAvailable: boolean
}) {
  const lane = native ? "matched" : nativeAvailable ? "missing" : "unknown"
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded bg-slate-900 px-1.5 font-mono text-[10px] font-semibold text-white">
            {row.parsed?.event ?? "????"}
          </span>
          <span className="text-sm text-slate-800">{row.eventName}</span>
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
            state {row.parsed?.state ?? "?"}
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <a
            href={explorerTx(row.txHash)}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-sky-600 hover:underline"
          >
            block {String(row.block)}
          </a>
          <span
            className={`rounded-full px-2 py-0.5 font-medium ${
              lane === "matched"
                ? "bg-emerald-100 text-emerald-700"
                : lane === "missing"
                  ? "bg-rose-100 text-rose-700"
                  : "bg-slate-100 text-slate-500"
            }`}
          >
            {lane === "matched" ? "Native ✓" : lane === "missing" ? "Native missing" : "Native ?"}
          </span>
        </div>
      </div>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">
        {row.note || "(empty)"}
      </pre>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span className="font-mono">note {shortHash(row.noteHash)}</span>
        {row.parsed && (
          <span className="font-mono">
            ts {row.parsed.timestamp.toString()} · amount {row.parsed.amount.toString()} · root{" "}
            {row.parsed.root8}
          </span>
        )}
        {native && (
          <span className="font-mono">
            native height {native.height} · {shortHash(native.txHash)}
          </span>
        )}
      </div>
    </li>
  )
}

function ProofCard({ result }: { result: VerificationResult }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
          Two-lane proof
        </h2>
        <Link
          href={`/verify/${result.lcId}`}
          className="text-xs text-sky-600 hover:underline"
        >
          Full verification
        </Link>
      </div>
      <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
        <Meta label="EVM contract" value={shortAddr(LC_ADDRESS)} />
        <Meta label="EVM block" value={String(result.evm.block)} />
        <Meta label="Native target" value={shortHash(RECEIPTS_TARGET)} />
        <Meta label="LC qor1 sender" value={shortHash(result.native.lcQorAddress)} />
        <Meta label="Native REST" value={result.native.rest.replace(/^https?:\/\//, "")} />
        <Meta
          label="Native height"
          value={result.native.height ? String(result.native.height) : "unavailable"}
        />
      </dl>
      <div className="mt-4 space-y-2">
        {result.checks.map((check) => (
          <div key={check.id} className="flex items-start justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 text-slate-600">
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold ${
                  check.status === "ok"
                    ? "bg-emerald-100 text-emerald-700"
                    : check.status === "fail"
                      ? "bg-rose-100 text-rose-700"
                      : check.status === "partial"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-400"
                }`}
              >
                {check.status === "ok"
                  ? "✓"
                  : check.status === "fail"
                    ? "✕"
                    : check.status === "partial"
                      ? "!"
                      : "–"}
              </span>
              {check.label}
            </span>
            <span className="max-w-[55%] text-right text-slate-400">{check.detail}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
        Native lane reads are labelled <span className="font-mono">{result.native.source}</span>.
        A derived sender is never presented as a confirmed mapping.
      </p>
    </section>
  )
}

function NextActionsCard({ lc, now }: { lc: LCView; now: number }) {
  const actions: { label: string; who: string; ready: boolean; detail: string }[] = []
  const expiryPassed = Number(lc.expiry) <= now

  if (lc.state === 1) {
    actions.push({
      label: "Accept credit",
      who: "Beneficiary",
      ready: !expiryPassed,
      detail: "Sign digestAccept, then submit through a relayer.",
    })
    actions.push({
      label: "Claim expiry",
      who: "Anyone",
      ready: expiryPassed,
      detail: expiryPassed ? "Refunds the applicant." : "Available after expiry.",
    })
  } else if (lc.state === 2) {
    actions.push({
      label: "Present documents",
      who: "Beneficiary",
      ready: !expiryPassed,
      detail: "Commit the Merkle root and disclose selected leaves.",
    })
    actions.push({
      label: "Claim expiry",
      who: "Anyone",
      ready: expiryPassed,
      detail: expiryPassed ? "Refunds the applicant." : "Available after expiry.",
    })
  } else if (lc.state === 3) {
    actions.push({
      label: "Approve documents",
      who: lc.issuingApproved ? "Advising bank" : "Issuing bank",
      ready: Number(lc.decisionDeadline) > now,
      detail: "The second approval settles atomically.",
    })
    actions.push({
      label: "Raise discrepancy",
      who: "Either bank",
      ready: Number(lc.decisionDeadline) > now,
      detail: "Freezes settlement and moves the credit to Discrepant.",
    })
    actions.push({
      label: "Claim bank silence",
      who: "Anyone",
      ready: Number(lc.decisionDeadline) <= now,
      detail:
        Number(lc.decisionDeadline) <= now
          ? "Settles to the beneficiary after the decision deadline."
          : "Available after the decision deadline.",
    })
  } else if (lc.state === 4) {
    actions.push({
      label: "Resolve discrepancy",
      who: "Arbitrator",
      ready: Number(lc.arbitrationDeadline) >= now,
      detail: "Pay or refund; the choice is final.",
    })
    actions.push({
      label: "Claim arbitration timeout",
      who: "Anyone",
      ready: Number(lc.arbitrationDeadline) < now,
      detail:
        Number(lc.arbitrationDeadline) < now
          ? "Refunds the applicant."
          : "Available after the arbitration deadline.",
    })
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
        Available next actions
      </h2>
      {actions.length === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          This credit is in a terminal state. No further state transitions are possible.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {actions.map((action) => (
            <li
              key={action.label}
              className={`rounded-lg border px-3 py-2 ${
                action.ready ? "border-slate-200 bg-white" : "border-slate-100 bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className={`text-sm ${action.ready ? "text-slate-800" : "text-slate-400"}`}>
                  {action.label}
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    action.ready
                      ? "bg-sky-100 text-sky-700"
                      : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {action.who}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{action.detail}</p>
            </li>
          ))}
        </ul>
      )}
      <Link
        href={`/console?lc=${lc.id.toString()}`}
        className="mt-4 inline-block text-xs text-sky-600 hover:underline"
      >
        Open the demo console
      </Link>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        No key is stored in the browser. The console signs with local demo keys and submits through
        a relayer; production users sign in their own wallet.
      </p>
    </section>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-700">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Row({
  label,
  value,
  mono,
  title,
  hint,
  tone,
}: {
  label: string
  value: string
  mono?: boolean
  title?: string
  hint?: string
  tone?: "slate" | "rose"
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className="flex items-center gap-2">
        {hint && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
              tone === "rose" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {hint}
          </span>
        )}
        <span
          className={`text-xs ${mono ? "font-mono" : "tabular-nums"} text-slate-800`}
          title={title}
        >
          {value}
        </span>
      </span>
    </div>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-all font-mono text-slate-700">{value}</dd>
    </div>
  )
}
