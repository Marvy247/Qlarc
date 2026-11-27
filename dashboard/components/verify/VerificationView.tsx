import Link from "next/link"
import { CopyButton } from "@/components/copy-button"
import type { CheckStatus, VerificationResult } from "@/lib/verify"
import { STATE_NAMES } from "@/lib/contract"
import { formatFusd, formatTs, shortAddr, shortHash } from "@/lib/format"
import { explorerAddress, explorerTx } from "@/lib/qore"

const STATUS_STYLE: Record<CheckStatus, string> = {
  ok: "bg-emerald-100 text-emerald-700",
  fail: "bg-rose-100 text-rose-700",
  partial: "bg-amber-100 text-amber-800",
  skip: "bg-slate-100 text-slate-500",
}

const STATUS_ICON: Record<CheckStatus, string> = {
  ok: "✓",
  fail: "✕",
  partial: "!",
  skip: "–",
}

const BANNER_STYLE: Record<VerificationResult["status"], string> = {
  verified: "border-emerald-200 bg-emerald-50 text-emerald-900",
  partial: "border-amber-200 bg-amber-50 text-amber-900",
  failed: "border-rose-200 bg-rose-50 text-rose-900",
}

const BANNER_TITLE: Record<VerificationResult["status"], string> = {
  verified: "Verified on both lanes",
  partial: "Partially verified",
  failed: "Not verified",
}

export function VerificationView({
  result,
  sharePath,
}: {
  result: VerificationResult
  sharePath: string
}) {
  const lc = result.lc

  return (
    <div className="space-y-6">
      <section className={`rounded-2xl border p-5 ${BANNER_STYLE[result.status]}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">{BANNER_TITLE[result.status]}</p>
            <p className="mt-1 text-sm">
              {lc
                ? `LC-${String(lc.id).padStart(4, "0")} · ${formatFusd(lc.amount)} fUSD · ${STATE_NAMES[lc.state] ?? "Unknown"}`
                : result.summary}
            </p>
            {result.error && (
              <p className="mt-2 break-all font-mono text-xs opacity-80">{result.error}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <Link href={sharePath} className="underline underline-offset-2">
              Share link
            </Link>
            <CopyButton value={sharePath} label="Copy path" />
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <Meta label="EVM block" value={String(result.evm.block)} />
          <Meta label="Native height" value={result.native.height ? String(result.native.height) : "—"} />
          <Meta label="RPC" value={result.evm.rpc.replace(/^https?:\/\//, "")} />
          <Meta label="Checked" value={formatTs(BigInt(Math.floor(result.checkedAt / 1000)))} />
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">Checks</h2>
          <span className="font-mono text-xs text-slate-500">
            {result.checks.filter((check) => check.status === "ok").length}/{result.checks.length} ok
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {result.checks.map((check) => (
            <div key={check.id} className="flex items-start justify-between gap-4 px-5 py-3">
              <div className="flex items-start gap-3">
                <span
                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${STATUS_STYLE[check.status]}`}
                  aria-hidden="true"
                >
                  {STATUS_ICON[check.status]}
                </span>
                <div>
                  <p className="text-sm text-slate-800">{check.label}</p>
                  {check.expected || check.actual ? (
                    <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                      {check.expected ? `expected ${check.expected}` : ""}
                      {check.expected && check.actual ? " · " : ""}
                      {check.actual ? `actual ${check.actual}` : ""}
                    </p>
                  ) : null}
                  {check.txHash && (
                    <a
                      href={explorerTx(check.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block font-mono text-[11px] text-sky-600 hover:underline"
                    >
                      tx {shortHash(check.txHash)}
                    </a>
                  )}
                </div>
              </div>
              <span className="max-w-[45%] text-right text-xs leading-relaxed text-slate-500">
                {check.detail}
              </span>
            </div>
          ))}
        </div>
      </section>

      {result.signatures.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-5 py-4 text-sm font-semibold uppercase tracking-wide text-slate-700">
            Signature re-checks
          </h2>
          <div className="divide-y divide-slate-100">
            {result.signatures.map((signature, index) => (
              <div key={`${signature.txHash}-${signature.action}-${index}`} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-slate-800">{signature.action}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[signature.status]}`}
                  >
                    {signature.detail}
                  </span>
                </div>
                <div className="mt-2 grid gap-1 font-mono text-[11px] text-slate-500 sm:grid-cols-2">
                  <span>signer {shortAddr(signature.signer)}</span>
                  <span>expected {signature.expectedRole}</span>
                  <span>digest {shortHash(signature.digest)}</span>
                  <a
                    href={explorerTx(signature.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sky-600 hover:underline"
                  >
                    tx {shortHash(signature.txHash)}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {result.documents.count > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
              Document inclusion
            </h2>
            <span className="font-mono text-xs text-slate-500">
              {result.documents.verified}/{result.documents.disclosed} disclosed
            </span>
          </div>
          <div className="px-5 py-4">
            <p className="break-all font-mono text-[11px] text-slate-500">
              root {result.documents.root}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {result.documents.count} document(s) committed; {result.documents.disclosed} disclosed.
            </p>
            {result.documents.items.length === 0 ? (
              <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Bundle committed, no documents disclosed. Banks reviewed the bundle off-chain.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {result.documents.items.map((item) => (
                  <div
                    key={item.index}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2"
                  >
                    <div>
                      <p className="text-sm text-slate-800">
                        Document #{item.index} · type {item.docType} · issuer role {item.issuerRole}
                      </p>
                      <p className="break-all font-mono text-[11px] text-slate-500">
                        {item.contentHash}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        item.proofValid ? STATUS_STYLE.ok : STATUS_STYLE.fail
                      }`}
                    >
                      {item.proofValid ? "Proof valid" : "Proof invalid"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            EVM receipts
          </h2>
          <span className="font-mono text-xs text-slate-500">{result.rows.length} notes</span>
        </div>
        {result.rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No receipts found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {result.rows.map((row, index) => (
              <div key={`${row.txHash}-${index}`} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-slate-800">{row.eventName}</p>
                  <a
                    href={explorerTx(row.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[11px] text-sky-600 hover:underline"
                  >
                    block {String(row.block)}
                  </a>
                </div>
                <pre className="mt-2 overflow-x-auto rounded bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-600">
                  {row.note || "(empty)"}
                </pre>
                <p className="mt-1 text-[11px] text-slate-400">
                  {row.parsed
                    ? `state ${row.parsed.state} · amount ${row.parsed.amount.toString()} · root ${row.parsed.root8} · ts ${row.parsed.timestamp.toString()}`
                    : "unparsed"}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Native receipts
          </h2>
          <span className="font-mono text-xs text-slate-500">
            {result.native.height ? `height ${result.native.height}` : "not available"}
          </span>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500">
            target <span className="font-mono">{shortHash(result.native.target)}</span> · sender{" "}
            <span className="font-mono">{shortHash(result.native.lcQorAddress)}</span> (
            {result.native.source})
          </p>
          {result.receipts.length === 0 ? (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              No Native receipt was matched. The EVM receipt alone is not proof of the Native write.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {result.receipts.map((receipt, index) => (
                <div key={`${receipt.txHash}-${index}`} className="rounded-lg border border-slate-100 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-500">
                      height {receipt.height}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {shortHash(receipt.txHash)}
                    </span>
                  </div>
                  <pre className="mt-1 overflow-x-auto font-mono text-[11px] text-slate-600">
                    {receipt.note}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {lc && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">LC</h2>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <Row label="Applicant" value={shortAddr(lc.applicant)} />
            <Row label="Beneficiary" value={shortAddr(lc.beneficiary)} />
            <Row label="Issuing bank" value={shortAddr(lc.issuingBank)} />
            <Row label="Advising bank" value={shortAddr(lc.advisingBank)} />
            <Row label="Arbitrator" value={shortAddr(lc.arbitrator)} />
            <Row label="Expiry" value={formatTs(lc.expiry)} />
          </div>
          <a
            href={explorerAddress(result.evm.contract)}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-block text-xs text-sky-600 hover:underline"
          >
            Contract on explorer
          </a>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-xs leading-relaxed text-slate-600">
        <p className="font-semibold text-slate-800">What this proves — and what it does not</p>
        <p className="mt-2">
          Qlarc verifies that a registered role key signed a specific digest, that disclosed
          documents are inside the committed Merkle root, and that a matching receipt was written
          to <code className="rounded bg-white px-1">qday-receipts</code> by the LC contract. It does
          not verify that the off-chain documents are genuine, that the goods exist, or that a bank
          is solvent. This is not a legal opinion.
        </p>
      </section>
    </div>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="opacity-70">{label}</dt>
      <dd className="mt-0.5 break-all font-mono">{value}</dd>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="font-mono text-slate-800">{value}</span>
    </div>
  )
}
