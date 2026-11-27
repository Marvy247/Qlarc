"use client"

import { useState } from "react"
import type { Address, Hex } from "viem"
import { SiteHeader } from "@/components/site-header"
import { CopyButton } from "@/components/copy-button"
import {
  LC_ABI,
  LC_ADDRESS,
  isDeployed,
  parseLcId,
  stateName,
  type LCView,
} from "@/lib/contract"
import { publicClient } from "@/lib/chain"
import { formatFusd, formatTs, shortAddr } from "@/lib/format"

type Prepared =
  | { kind: "sign"; action: string; role: string; digest: Hex }
  | { kind: "send"; action: string; command: string }

const HEX32 = /^0x[0-9a-fA-F]{64}$/

async function readLc(id: bigint): Promise<LCView> {
  return (await publicClient.readContract({
    address: LC_ADDRESS as Address,
    abi: LC_ABI,
    functionName: "getLC",
    args: [id],
  } as never)) as unknown as LCView
}

async function readDigest(
  functionName: string,
  args: readonly unknown[],
): Promise<Hex> {
  return (await publicClient.readContract({
    address: LC_ADDRESS as Address,
    abi: LC_ABI,
    functionName,
    args,
  } as never)) as Hex
}

function signerCommand(digest: string, role: string): string {
  const env = role.toUpperCase().replace(/[^A-Z]/g, "_")
  return `node tools/pq-signer/index.js sign --priv $${env}_PQ_PRIVATE_KEY --digest ${digest}`
}

export default function ConsolePage() {
  const [idInput, setIdInput] = useState("")
  const [lc, setLc] = useState<LCView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [root, setRoot] = useState("")
  const [count, setCount] = useState("3")
  const [docsJson, setDocsJson] = useState("[]")
  const [reason, setReason] = useState("")
  const [resolution, setResolution] = useState("")
  const [outcome, setOutcome] = useState("1")

  async function load() {
    setError(null)
    setPrepared(null)
    const id = parseLcId(idInput)
    if (id === null) {
      setError("Enter a positive LC ID, e.g. 1 or LC-0001.")
      setLc(null)
      return
    }
    setBusy(true)
    try {
      setLc(await readLc(id))
    } catch (err) {
      setLc(null)
      setError(err instanceof Error ? err.message : "Could not read the LC")
    } finally {
      setBusy(false)
    }
  }

  async function prepareSign(action: string, role: string, functionName: string, args: readonly unknown[]) {
    if (!lc) return
    setError(null)
    setBusy(true)
    try {
      const digest = await readDigest(functionName, args)
      setPrepared({ kind: "sign", action, role, digest })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not compute the digest")
    } finally {
      setBusy(false)
    }
  }

  function prepareSend(action: string, method: string) {
    if (!lc) return
    setPrepared({
      kind: "send",
      action,
      command: `cast send ${LC_ADDRESS} "${method}" ${lc.id.toString()} --rpc-url $QORE_EVM_RPC --private-key $RELAYER_PRIVATE_KEY`,
    })
  }

  function preparePresent() {
    if (!lc) return
    try {
      if (!HEX32.test(root)) throw new Error("document root must be 32-byte hex")
      const n = Number(count)
      if (!Number.isInteger(n) || n < 1 || n > 1024) throw new Error("document count must be 1..1024")
      const parsed = JSON.parse(docsJson) as unknown
      if (!Array.isArray(parsed)) throw new Error("disclosures must be a JSON array")
      void prepareSign("Present documents", "beneficiary", "digestPresent", [lc.id, root as Hex, n, parsed])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid presentation input")
    }
  }

  function prepareDiscrepancy() {
    if (!lc) return
    if (!HEX32.test(reason)) {
      setError("reason hash must be 32-byte hex")
      return
    }
    void prepareSign("Raise discrepancy", "issuing or advising bank", "digestDiscrepancy", [lc.id, reason as Hex])
  }

  function prepareResolve() {
    if (!lc) return
    if (!HEX32.test(resolution)) {
      setError("resolution hash must be 32-byte hex")
      return
    }
    void prepareSign("Resolve discrepancy", "arbitrator", "digestResolve", [
      lc.id,
      Number(outcome),
      resolution as Hex,
    ])
  }

  const now = Math.floor(Date.now() / 1000)

  return (
    <div className="min-h-screen bg-[#f8fafc]">
      <SiteHeader active="console" />

      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-sky-500">/ Console</p>
        <h1 className="text-3xl font-light tracking-tight text-slate-900 sm:text-4xl">
          Prepare an action
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
          This console reads the credit, computes the exact action digest, and prints the ML-DSA-87
          signing command. It never holds role keys and does not submit transactions. The relayer
          submits the signed payload; the contract does not care who sends it.
        </p>

        {!isDeployed && (
          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            <p className="font-semibold">Contract address not configured.</p>
            <p className="mt-1">
              Set <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_LC_ADDRESS</code> after
              deployment. The console will not invent state.
            </p>
          </div>
        )}

        <div className="mt-6 flex max-w-md gap-2">
          <input
            value={idInput}
            onChange={(e) => setIdInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="LC ID, e.g. 1 or LC-0001"
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-sky-500"
          />
          <button
            onClick={load}
            disabled={busy || !isDeployed}
            className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {busy ? "Reading…" : "Load"}
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}

        {lc && (
          <div className="mt-6 space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm text-slate-500">LC #{lc.id.toString()}</p>
                  <p className="text-2xl font-light text-slate-900">
                    {formatFusd(lc.amount)} fUSD
                  </p>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700">
                  {stateName(lc.state)}
                </span>
              </div>
              <div className="mt-4 grid gap-1 font-mono text-[11px] text-slate-500 sm:grid-cols-2">
                <span>applicant {shortAddr(lc.applicant)}</span>
                <span>beneficiary {shortAddr(lc.beneficiary)}</span>
                <span>issuing {shortAddr(lc.issuingBank)}</span>
                <span>advising {shortAddr(lc.advisingBank)}</span>
                <span>expiry {formatTs(lc.expiry)}</span>
                <span>root {lc.docsRoot === "0x" + "0".repeat(64) ? "—" : lc.docsRoot.slice(0, 12) + "…"}</span>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
                Actions for this state
              </h2>

              {lc.state === 1 && (
                <Action
                  title="Accept"
                  role="beneficiary"
                  disabled={Number(lc.expiry) < now}
                  note={Number(lc.expiry) < now ? "expired: claim the refund instead" : undefined}
                  onClick={() => prepareSign("Accept", "beneficiary", "digestAccept", [lc.id])}
                />
              )}

              {lc.state === 2 && (
                <div className="mt-4 rounded-xl border border-slate-200 p-4">
                  <p className="text-sm font-medium text-slate-900">Present documents</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Beneficiary signs the bundle root, count, and disclosures.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_120px]">
                    <input
                      value={root}
                      onChange={(e) => setRoot(e.target.value)}
                      placeholder="docsRoot 0x…"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                    <input
                      value={count}
                      onChange={(e) => setCount(e.target.value)}
                      placeholder="count"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <textarea
                    value={docsJson}
                    onChange={(e) => setDocsJson(e.target.value)}
                    rows={4}
                    placeholder='[{"index":0,"treeSize":3,"docType":0,"contentHash":"0x…","issuerRole":1,"issuedAt":1767225600,"proof":["0x…"]}]'
                    className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px]"
                  />
                  <button
                    onClick={preparePresent}
                    className="mt-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    Compute presentation digest
                  </button>
                </div>
              )}

              {lc.state === 3 && (
                <>
                  <Action
                    title="Approve documents"
                    role="issuing or advising bank"
                    onClick={() => prepareSign("Approve documents", "issuing or advising bank", "digestApprove", [lc.id])}
                  />
                  <div className="mt-4 rounded-xl border border-slate-200 p-4">
                    <p className="text-sm font-medium text-slate-900">Raise discrepancy</p>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="reason hash 0x… (keccak256 of the reason text)"
                      className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                    <button
                      onClick={prepareDiscrepancy}
                      className="mt-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                    >
                      Compute discrepancy digest
                    </button>
                  </div>
                </>
              )}

              {lc.state === 4 && (
                <div className="mt-4 rounded-xl border border-slate-200 p-4">
                  <p className="text-sm font-medium text-slate-900">Resolve discrepancy</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[120px_1fr]">
                    <select
                      value={outcome}
                      onChange={(e) => setOutcome(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    >
                      <option value="1">Pay</option>
                      <option value="2">Refund</option>
                    </select>
                    <input
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                      placeholder="resolution hash 0x…"
                      className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <button
                    onClick={prepareResolve}
                    className="mt-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    Compute resolution digest
                  </button>
                </div>
              )}

              {(lc.state === 1 || lc.state === 2) && Number(lc.expiry) < now && (
                <Action
                  title="Claim expiry refund"
                  role="anyone"
                  onClick={() => prepareSend("Claim expiry", "claimExpiry(uint64)")}
                />
              )}
              {lc.state === 3 && Number(lc.decisionDeadline) < now && (
                <Action
                  title="Claim bank silence"
                  role="anyone"
                  onClick={() => prepareSend("Claim bank silence", "claimBankSilence(uint64)")}
                />
              )}
              {lc.state === 4 && Number(lc.arbitrationDeadline) < now && (
                <Action
                  title="Claim arbitration timeout"
                  role="anyone"
                  onClick={() => prepareSend("Claim arbitration timeout", "claimArbitrationTimeout(uint64)")}
                />
              )}

              {(lc.state === 5 || lc.state === 6) && (
                <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  This credit is terminal. No further state changes are possible.
                </p>
              )}
            </section>

            {prepared && (
              <section className="rounded-2xl border border-sky-200 bg-sky-50 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-sky-900">{prepared.action}</p>
                  <CopyButton
                    value={prepared.kind === "sign" ? prepared.digest : prepared.command}
                    label="Copy"
                  />
                </div>
                {prepared.kind === "sign" ? (
                  <>
                    <p className="mt-1 text-xs text-sky-800">
                      Role: <span className="font-medium">{prepared.role}</span>
                    </p>
                    <p className="mt-3 font-mono text-[11px] text-sky-900">digest</p>
                    <pre className="mt-1 overflow-x-auto rounded bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                      {prepared.digest}
                    </pre>
                    <p className="mt-3 font-mono text-[11px] text-sky-900">sign</p>
                    <pre className="mt-1 overflow-x-auto rounded bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                      {signerCommand(prepared.digest, prepared.role)}
                    </pre>
                    <p className="mt-2 text-[11px] leading-relaxed text-sky-800">
                      Signing with the role&apos;s ML-DSA-87 key happens outside this page. Submit the
                      signature through your relayer; the contract verifies the digest and role.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-xs text-sky-800">
                      Permissionless liveness call. Any account can submit it.
                    </p>
                    <pre className="mt-2 overflow-x-auto rounded bg-white px-3 py-2 font-mono text-[11px] text-slate-700">
                      {prepared.command}
                    </pre>
                  </>
                )}
              </section>
            )}
          </div>
        )}

        <p className="mt-8 text-xs leading-relaxed text-slate-500">
          Prototype on Diana testnet. Never paste a mainnet key here. The console does not store,
          transmit, or request role private keys.
        </p>
      </main>
    </div>
  )
}

function Action({
  title,
  role,
  note,
  disabled = false,
  onClick,
}: {
  title: string
  role: string
  note?: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
      <div>
        <p className="text-sm font-medium text-slate-900">{title}</p>
        <p className="mt-0.5 text-xs text-slate-500">Role: {role}</p>
        {note && <p className="mt-0.5 text-xs text-amber-700">{note}</p>}
      </div>
      <button
        onClick={onClick}
        disabled={disabled}
        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
      >
        Compute digest
      </button>
    </div>
  )
}
