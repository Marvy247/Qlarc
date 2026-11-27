import {
  decodeEventLog,
  decodeFunctionData,
  keccak256,
  stringToBytes,
  type Address,
  type Hex,
  type Log,
} from "viem"
import {
  DEPLOYMENT_BLOCK,
  LC_ABI,
  LC_ADDRESS,
  STATE_NAMES,
  isDeployed,
  type LCView,
} from "./contract"
import { ERC20_ABI, FUSD, NATIVE_REST, PQC_ABI, PQC_VERIFY, RECEIPTS_TARGET, RPC_URL, publicClient } from "./qore"
import { expectedQorAddress } from "./qor"
import { fetchNativeReceipts, type NativeReceipt } from "./native"
import {
  EVENT_LABELS,
  eventCodeToEvent,
  parseNote,
  type ParsedNote,
  type ReceiptEvent,
} from "./receipts"
import {
  leafHash,
  leafText,
  verifyProof,
  type DocumentDisclosure,
} from "./merkle"
import { formatFusd } from "./format"

export type CheckStatus = "ok" | "fail" | "partial" | "skip"

export type VerificationCheck = {
  id: string
  label: string
  status: CheckStatus
  detail: string
  expected?: string
  actual?: string
  txHash?: string
  block?: number
}

export type NoteRow = {
  note: string
  noteHash: Hex
  eventCode: string
  eventName: string
  txHash: Hex
  block: bigint
  logIndex: number
  blockTimestamp?: bigint
  parsed: ParsedNote | null
  hashMatches: boolean
}

export type SignatureCheck = {
  action: string
  txHash: string
  signer: string
  expectedRole: string
  digest: string
  valid: boolean
  status: CheckStatus
  block: number
  detail: string
}

export type DocumentItem = {
  index: number
  contentHash: string
  docType: number
  issuerRole: number
  issuedAt: string
  proof: string[]
  leafText: string
  leafHash: string
  proofValid: boolean
  eventMatches: boolean
}

export type VerificationResult = {
  lcId: string
  status: "verified" | "partial" | "failed"
  summary: string
  checkedAt: number
  lc: LCView | null
  checks: VerificationCheck[]
  rows: NoteRow[]
  signatures: SignatureCheck[]
  documents: {
    root: string
    count: number
    disclosed: number
    verified: number
    items: DocumentItem[]
  }
  receipts: NativeReceipt[]
  native: {
    height: number
    rest: string
    target: string
    lcQorAddress: string
    source: "configured" | "derived" | "unavailable"
  }
  evm: {
    chainId: number
    block: number
    contract: string
    rpc: string
  }
  error?: string
}

type CreateRequest = {
  applicant: Address
  beneficiary: Address
  issuingBank: Address
  advisingBank: Address
  arbitrator: Address
  amount: bigint
  expiry: bigint
  arbitrationDeadline: bigint
  termsHash: Hex
  nonce: bigint
}

type PQSignature = { pubkey: Hex; signature: Hex }

type EventLog = Log & {
  args?: {
    lcId?: bigint
    eventCode?: Hex
    noteHash?: Hex
    note?: string
    docsRoot?: Hex
    documentCount?: number
    disclosedCount?: number
    index?: number
    contentHash?: Hex
    docType?: number
    issuerRole?: number
    issuedAt?: bigint
    beneficiary?: Address
    applicant?: Address
    amount?: bigint
    trigger?: number
  }
}

const ZERO32 = "0x0000000000000000000000000000000000000000000000000000000000000000" as const
const TERMINAL_EVENTS: ReceiptEvent[] = ["SETL", "SILN", "RESL", "EXPR", "TOUT"]

async function readLc<T>(
  functionName: string,
  args: readonly unknown[],
  blockNumber?: bigint,
): Promise<T> {
  return (await publicClient.readContract({
    address: LC_ADDRESS as Address,
    abi: LC_ABI,
    functionName,
    args,
    ...(blockNumber !== undefined ? { blockNumber } : {}),
  } as never)) as T
}

async function getLcEvents(
  eventName: string,
  lcId: bigint,
  latest: bigint,
): Promise<EventLog[]> {
  let from = DEPLOYMENT_BLOCK
  if (from === 0n && latest > 2_000_000n) from = latest - 2_000_000n

  const logs: EventLog[] = []
  // Diana rejects eth_getLogs ranges wider than 10,000 blocks.
  const chunk = 9_000n
  for (let start = from; start <= latest; start += chunk) {
    const end = start + chunk - 1n > latest ? latest : start + chunk - 1n
    const part = (await publicClient.getContractEvents({
      address: LC_ADDRESS as Address,
      abi: LC_ABI,
      eventName,
      args: { lcId },
      fromBlock: start,
      toBlock: end,
    } as never)) as EventLog[]
    logs.push(...part)
  }
  return logs
}

function sortLogs(logs: EventLog[]): EventLog[] {
  return [...logs].sort((a, b) => {
    const blockA = a.blockNumber ?? 0n
    const blockB = b.blockNumber ?? 0n
    if (blockA !== blockB) return blockA < blockB ? -1 : 1
    return (a.logIndex ?? 0) - (b.logIndex ?? 0)
  })
}

function pushCheck(checks: VerificationCheck[], check: VerificationCheck) {
  checks.push(check)
}

function aggregateSignatureStatus(checks: SignatureCheck[]): CheckStatus {
  if (checks.some((s) => s.status === "fail")) return "fail"
  if (checks.some((s) => s.status === "partial")) return "partial"
  return "ok"
}

function expectedRoot8(lc: LCView, event: ReceiptEvent): string {
  switch (event) {
    case "CREA":
      return lc.termsHash.slice(2, 10).toLowerCase()
    case "PRES":
    case "APPR":
    case "SETL":
    case "SILN":
      return lc.docsRoot.slice(2, 10).toLowerCase()
    case "DISC":
      return lc.reasonHash.slice(2, 10).toLowerCase()
    case "RESL":
      return lc.resolutionHash.slice(2, 10).toLowerCase()
    default:
      return "00000000"
  }
}

function validateSequence(rows: NoteRow[], lc: LCView): { ok: boolean; detail: string } {
  const events = rows
    .map((row) => row.parsed)
    .filter((parsed): parsed is ParsedNote => parsed !== null)
  if (events.length === 0) return { ok: false, detail: "no parsed receipt events" }

  let state = 0
  for (const note of events) {
    const ev = note.event
    if (ev === "CREA" && state === 0) state = 1
    else if (ev === "ACCP" && state === 1) state = 2
    else if (ev === "PRES" && state === 2) state = 3
    else if (ev === "APPR" && state === 3) {
      // stays Presented
    } else if (ev === "DISC" && state === 3) state = 4
    else if ((ev === "SETL" || ev === "SILN") && state === 3) state = 5
    else if (ev === "RESL" && state === 4) state = note.state === "R" ? 6 : 5
    else if (ev === "EXPR" && (state === 1 || state === 2)) state = 6
    else if (ev === "TOUT" && state === 4) state = 6
    else {
      return {
        ok: false,
        detail: `event ${ev} is not valid while state is ${STATE_NAMES[state] ?? "unknown"}`,
      }
    }
  }

  const terminals = events.filter((note) => TERMINAL_EVENTS.includes(note.event))
  if (terminals.length !== (lc.state === 5 || lc.state === 6 ? 1 : 0)) {
    return { ok: false, detail: `${terminals.length} terminal event(s) for state ${STATE_NAMES[lc.state]}` }
  }
  if (state !== lc.state) {
    return {
      ok: false,
      detail: `event path ends in ${STATE_NAMES[state] ?? "unknown"}, contract is ${STATE_NAMES[lc.state]}`,
    }
  }
  return { ok: true, detail: `${events.length} events follow a valid path` }
}

async function loadBlockTimestamps(rows: NoteRow[]): Promise<void> {
  const blocks = [...new Set(rows.map((row) => row.block.toString()))]
  await Promise.all(
    blocks.map(async (blockKey) => {
      try {
        const block = await publicClient.getBlock({ blockNumber: BigInt(blockKey) })
        for (const row of rows) {
          if (row.block.toString() === blockKey) row.blockTimestamp = block.timestamp
        }
      } catch {
        // Leave undefined; the timestamp check becomes partial.
      }
    }),
  )
}

function decodeSignature(value: unknown): PQSignature | null {
  if (!value || typeof value !== "object") return null
  const candidate = value as { pubkey?: unknown; signature?: unknown }
  if (typeof candidate.pubkey !== "string" || typeof candidate.signature !== "string") return null
  return { pubkey: candidate.pubkey as Hex, signature: candidate.signature as Hex }
}

function decodeDisclosures(value: unknown): DocumentDisclosure[] | null {
  if (!Array.isArray(value)) return null
  const out: DocumentDisclosure[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") return null
    const d = item as Record<string, unknown>
    const proof = Array.isArray(d.proof) ? d.proof.filter((p): p is Hex => typeof p === "string") : []
    if (
      typeof d.index !== "number" ||
      typeof d.treeSize !== "number" ||
      typeof d.docType !== "number" ||
      typeof d.contentHash !== "string" ||
      typeof d.issuerRole !== "number" ||
      (typeof d.issuedAt !== "bigint" && typeof d.issuedAt !== "number")
    ) {
      return null
    }
    out.push({
      index: d.index,
      treeSize: d.treeSize,
      docType: d.docType,
      contentHash: d.contentHash as Hex,
      issuerRole: d.issuerRole,
      issuedAt: d.issuedAt,
      proof,
    })
  }
  return out
}

async function checkSignatures(
  rows: NoteRow[],
  lc: LCView,
  checks: VerificationCheck[],
): Promise<SignatureCheck[]> {
  const txHashes = [...new Set(rows.map((row) => row.txHash).filter(Boolean))]
  const results: SignatureCheck[] = []

  for (const txHash of txHashes) {
    let tx
    try {
      tx = await publicClient.getTransaction({ hash: txHash })
    } catch {
      results.push({
        action: "unknown",
        txHash,
        signer: "—",
        expectedRole: "—",
        digest: "—",
        valid: false,
        status: "partial",
        block: 0,
        detail: "transaction unavailable",
      })
      continue
    }

    let decoded
    try {
      decoded = decodeFunctionData({ abi: LC_ABI, data: tx.input })
    } catch {
      continue
    }

    const args = (decoded.args ?? []) as readonly unknown[]
    const block = tx.blockNumber ?? 0n

    const verifyOne = async (
      action: string,
      sig: PQSignature,
      digestFn: string,
      digestArgs: readonly unknown[],
      expected: Address | Address[],
      role: string,
    ) => {
      let digest: Hex
      let digestPartial = false
      try {
        digest = await readLc<Hex>(digestFn, digestArgs, block)
      } catch {
        try {
          digest = await readLc<Hex>(digestFn, digestArgs)
          digestPartial = true
        } catch {
          results.push({
            action,
            txHash,
            signer: "—",
            expectedRole: role,
            digest: "—",
            valid: false,
            status: "partial",
            block: Number(block),
            detail: "digest view unavailable",
          })
          return
        }
      }

      let owner: Address
      let keyPartial = false
      try {
        owner = await readLc<Address>("keyOwner", [keccak256(sig.pubkey)], block)
      } catch {
        try {
          owner = await readLc<Address>("keyOwner", [keccak256(sig.pubkey)])
          keyPartial = true
        } catch {
          results.push({
            action,
            txHash,
            signer: "—",
            expectedRole: role,
            digest,
            valid: false,
            status: "partial",
            block: Number(block),
            detail: "key owner unavailable",
          })
          return
        }
      }

      const expectedList = Array.isArray(expected) ? expected : [expected]
      if (!expectedList.some((address) => address.toLowerCase() === owner.toLowerCase())) {
        results.push({
          action,
          txHash,
          signer: owner,
          expectedRole: role,
          digest,
          valid: false,
          status: "fail",
          block: Number(block),
          detail: `signer is not ${role}`,
        })
        return
      }

      let valid = false
      let pqcPartial = false
      try {
        valid = await publicClient.readContract({
          address: PQC_VERIFY,
          abi: PQC_ABI,
          functionName: "pqcVerify",
          args: [sig.pubkey, sig.signature, digest],
        })
      } catch {
        pqcPartial = true
      }

      const partial = digestPartial || keyPartial || pqcPartial
      const status: CheckStatus = pqcPartial || digestPartial || keyPartial
        ? "partial"
        : valid
          ? "ok"
          : "fail"
      results.push({
        action,
        txHash,
        signer: owner,
        expectedRole: role,
        digest,
        valid: valid && !partial,
        status,
        block: Number(block),
        detail: pqcPartial
          ? "PQ precompile unavailable; signature not re-checked"
          : digestPartial
            ? "digest read at latest block; historical state unavailable"
            : keyPartial
              ? "key owner read at latest block; historical state unavailable"
              : valid
                ? "signature valid"
                : "signature invalid",
      })
    }

    if (decoded.functionName === "createLC") {
      const req = args[0] as CreateRequest
      const applicantSig = decodeSignature(args[1])
      const issuingSig = decodeSignature(args[2])
      if (applicantSig) {
        await verifyOne("create applicant", applicantSig, "digestCreate", [req], lc.applicant, "applicant")
      }
      if (issuingSig) {
        await verifyOne("create issuing bank", issuingSig, "digestCreate", [req], lc.issuingBank, "issuing bank")
      }
    } else if (decoded.functionName === "acceptLC") {
      const sig = decodeSignature(args[1])
      if (sig) await verifyOne("accept", sig, "digestAccept", [lc.id], lc.beneficiary, "beneficiary")
    } else if (decoded.functionName === "presentDocuments") {
      const sig = decodeSignature(args[4])
      const disclosures = decodeDisclosures(args[3])
      if (sig && disclosures) {
        await verifyOne(
          "present",
          sig,
          "digestPresent",
          [lc.id, args[1] as Hex, args[2] as number, disclosures],
          lc.beneficiary,
          "beneficiary",
        )
      }
    } else if (decoded.functionName === "approveDocuments") {
      const sig = decodeSignature(args[1])
      if (sig) {
        await verifyOne(
          "approve",
          sig,
          "digestApprove",
          [lc.id],
          [lc.issuingBank, lc.advisingBank],
          "issuing or advising bank",
        )
      }
    } else if (decoded.functionName === "raiseDiscrepancy") {
      const sig = decodeSignature(args[2])
      if (sig) {
        await verifyOne(
          "raise discrepancy",
          sig,
          "digestDiscrepancy",
          [lc.id, args[1] as Hex],
          [lc.issuingBank, lc.advisingBank],
          "issuing or advising bank",
        )
      }
    } else if (decoded.functionName === "resolveDiscrepancy") {
      const sig = decodeSignature(args[3])
      if (sig) {
        await verifyOne(
          "resolve discrepancy",
          sig,
          "digestResolve",
          [lc.id, args[1] as number, args[2] as Hex],
          lc.arbitrator,
          "arbitrator",
        )
      }
    }
  }

  const status = aggregateSignatureStatus(results)
  const validCount = results.filter((r) => r.valid).length
  pushCheck(checks, {
    id: "signature",
    label: "Role signatures re-checked from calldata",
    status: results.length === 0 ? "partial" : status,
    detail:
      results.length === 0
        ? "no signed action calldata found"
        : `${validCount}/${results.length} signature(s) re-checked`,
  })
  return results
}

async function checkDocuments(
  lc: LCView,
  latest: bigint,
  checks: VerificationCheck[],
): Promise<VerificationResult["documents"]> {
  const empty = {
    root: lc.docsRoot,
    count: lc.documentCount,
    disclosed: lc.disclosedCount,
    verified: 0,
    items: [] as DocumentItem[],
  }
  if (lc.state < 3 || lc.docsRoot === ZERO32) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "skip",
      detail: "no document bundle committed",
    })
    return empty
  }

  const presented = sortLogs(await getLcEvents("DocumentsPresented", lc.id, latest))
  if (presented.length === 0) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "fail",
      detail: "DocumentsPresented event missing",
    })
    return empty
  }

  const event = presented[0]
  const txHash = event.transactionHash
  if (!txHash) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "partial",
      detail: "presentation transaction hash missing",
    })
    return empty
  }

  let disclosures: DocumentDisclosure[] | null = null
  let root = event.args?.docsRoot ?? lc.docsRoot
  let count = event.args?.documentCount ?? lc.documentCount
  try {
    const tx = await publicClient.getTransaction({ hash: txHash })
    const decoded = decodeFunctionData({ abi: LC_ABI, data: tx.input })
    if (decoded.functionName === "presentDocuments") {
      const args = decoded.args as readonly unknown[]
      root = args[1] as Hex
      count = args[2] as number
      disclosures = decodeDisclosures(args[3])
    }
  } catch {
    // fall through to partial
  }

  if (!disclosures) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "partial",
      detail: "presentation calldata unavailable",
    })
    return { ...empty, root, count }
  }

  if (root.toLowerCase() !== (event.args?.docsRoot ?? lc.docsRoot).toLowerCase()) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "fail",
      detail: "calldata root does not match DocumentsPresented",
    })
    return { ...empty, root, count }
  }
  if (count !== (event.args?.documentCount ?? lc.documentCount)) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "fail",
      detail: "calldata document count does not match event",
    })
    return { ...empty, root, count }
  }

  if (disclosures.length === 0) {
    pushCheck(checks, {
      id: "documents",
      label: "Document inclusion",
      status: "ok",
      detail: "bundle committed; no documents disclosed",
    })
    return { root, count, disclosed: 0, verified: 0, items: [] }
  }

  const verifiedLogs = sortLogs(await getLcEvents("DocumentVerified", lc.id, latest))
  const byIndex = new Map<number, EventLog>()
  for (const log of verifiedLogs) {
    if (typeof log.args?.index === "number") byIndex.set(log.args.index, log)
  }

  const items: DocumentItem[] = []
  let allProofs = true
  let allEvents = true
  for (const disclosure of disclosures) {
    const proofValid =
      disclosure.treeSize === count &&
      disclosure.index < count &&
      disclosure.contentHash !== ZERO32 &&
      disclosure.docType <= 7 &&
      disclosure.issuerRole <= 5 &&
      verifyProof(root, leafHash(lc.id, disclosure), disclosure.proof)
    if (!proofValid) allProofs = false

    const event = byIndex.get(disclosure.index)
    const eventMatches =
      !!event &&
      event.args?.contentHash?.toLowerCase() === disclosure.contentHash.toLowerCase() &&
      event.args?.docType === disclosure.docType &&
      event.args?.issuerRole === disclosure.issuerRole &&
      event.args?.issuedAt === BigInt(disclosure.issuedAt)
    if (!eventMatches) allEvents = false

    items.push({
      index: disclosure.index,
      contentHash: disclosure.contentHash,
      docType: disclosure.docType,
      issuerRole: disclosure.issuerRole,
      issuedAt: disclosure.issuedAt.toString(),
      proof: disclosure.proof,
      leafText: leafText(lc.id, disclosure),
      leafHash: leafHash(lc.id, disclosure),
      proofValid,
      eventMatches,
    })
  }

  pushCheck(checks, {
    id: "documents",
    label: "Document inclusion",
    status: allProofs && allEvents ? "ok" : allProofs ? "partial" : "fail",
    detail: `${items.filter((item) => item.proofValid).length}/${items.length} disclosed leaf proof(s) valid`,
  })

  return {
    root,
    count,
    disclosed: disclosures.length,
    verified: items.filter((item) => item.proofValid).length,
    items,
  }
}

async function checkTerminalTransfer(
  lc: LCView,
  latest: bigint,
  checks: VerificationCheck[],
): Promise<void> {
  if (lc.state !== 5 && lc.state !== 6) {
    pushCheck(checks, {
      id: "transfer",
      label: "Terminal transfer",
      status: "skip",
      detail: "not a terminal state",
    })
    return
  }

  const eventName = lc.state === 5 ? "LCSettled" : "LCRefunded"
  const logs = sortLogs(await getLcEvents(eventName, lc.id, latest))
  if (logs.length !== 1) {
    pushCheck(checks, {
      id: "transfer",
      label: "Terminal transfer",
      status: "fail",
      detail: `${logs.length} ${eventName} event(s) found`,
    })
    return
  }

  const terminal = logs[0]
  const txHash = terminal.transactionHash
  if (!txHash) {
    pushCheck(checks, {
      id: "transfer",
      label: "Terminal transfer",
      status: "partial",
      detail: "terminal transaction hash missing",
    })
    return
  }

  const expectedTo = lc.state === 5 ? lc.beneficiary : lc.applicant
  try {
    const receipt = await publicClient.getTransactionReceipt({ hash: txHash })
    let found = false
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== FUSD.toLowerCase()) continue
      try {
        const decoded = decodeEventLog({
          abi: ERC20_ABI,
          eventName: "Transfer",
          topics: log.topics,
          data: log.data,
        })
        if (
          decoded.args.from.toLowerCase() === LC_ADDRESS.toLowerCase() &&
          decoded.args.to.toLowerCase() === expectedTo.toLowerCase() &&
          decoded.args.value === lc.amount
        ) {
          found = true
          break
        }
      } catch {
        // not a Transfer log
      }
    }
    pushCheck(checks, {
      id: "transfer",
      label: "Terminal transfer",
      status: found ? "ok" : "fail",
      detail: found
        ? `${formatFusd(lc.amount)} fUSD to ${expectedTo.slice(0, 8)}…`
        : "no matching fUSD transfer in the terminal transaction",
      txHash,
      block: Number(terminal.blockNumber ?? 0n),
    })
  } catch {
    pushCheck(checks, {
      id: "transfer",
      label: "Terminal transfer",
      status: "partial",
      detail: "terminal transaction receipt unavailable",
      txHash,
    })
  }
}

async function checkNative(
  rows: NoteRow[],
  lc: LCView,
  checks: VerificationCheck[],
): Promise<{
  receipts: NativeReceipt[]
  native: VerificationResult["native"]
}> {
  const qor = expectedQorAddress(LC_ADDRESS)
  // Each receipt is written in the same block as its EVM transition, so the
  // blocks of the EVM notes locate the Native records without a wide scan.
  const lookup = await fetchNativeReceipts(
    lc.id,
    qor.address,
    rows.map((row) => row.block),
  )

  const native = {
    height: lookup.height,
    rest: NATIVE_REST,
    target: RECEIPTS_TARGET,
    lcQorAddress: qor.address,
    source: lookup.source === "unavailable" ? ("unavailable" as const) : qor.source,
  }

  pushCheck(checks, {
    id: "native-sender-source",
    label: "Native sender source",
    status: qor.source === "configured" ? "ok" : "partial",
    detail:
      qor.source === "configured"
        ? "sender recorded in deployment config"
        : "derived with the default bech32 mapping; confirm Spike S4",
  })

  if (lookup.source === "unavailable") {
    pushCheck(checks, {
      id: "native-receipt",
      label: "Native receipt exists",
      status: "partial",
      detail: `Native REST unavailable: ${lookup.error ?? "unknown error"}`,
    })
    return { receipts: [], native }
  }

  if (rows.length === 0) {
    pushCheck(checks, {
      id: "native-receipt",
      label: "Native receipt exists",
      status: "skip",
      detail: "no EVM receipts to match",
    })
    return { receipts: lookup.receipts, native }
  }

  const byNote = new Map<string, NativeReceipt[]>()
  for (const receipt of lookup.receipts) {
    const list = byNote.get(receipt.note) ?? []
    list.push(receipt)
    byNote.set(receipt.note, list)
  }

  let matched = 0
  let missing = 0
  let ambiguous = 0
  let senderBad = 0
  let targetBad = 0
  let timestampBad = 0
  let timestampPartial = 0

  for (const row of rows) {
    const candidates = byNote.get(row.note) ?? []
    if (candidates.length === 0) {
      missing++
      continue
    }
    matched++
    if (candidates.length > 1) ambiguous++
    const receipt = candidates[0]
    if (receipt.sender !== qor.address) senderBad++
    if (receipt.target !== RECEIPTS_TARGET) targetBad++
    if (!receipt.timestamp || row.blockTimestamp === undefined) {
      timestampPartial++
      continue
    }
    const nativeTs = Math.floor(new Date(receipt.timestamp).getTime() / 1000)
    if (!Number.isFinite(nativeTs) || Math.abs(nativeTs - Number(row.blockTimestamp)) > 120) {
      timestampBad++
    }
  }

  pushCheck(checks, {
    id: "native-receipt",
    label: "Native receipt exists",
    status:
      missing > 0
        ? qor.source === "configured"
          ? "fail"
          : "partial"
        : ambiguous > 0
          ? "partial"
          : "ok",
    detail: `${matched}/${rows.length} EVM note(s) matched on the Native lane${missing ? `; ${missing} missing` : ""}${ambiguous ? `; ${ambiguous} ambiguous` : ""}`,
  })
  pushCheck(checks, {
    id: "native-sender",
    label: "Native sender matches the LC contract",
    status: matched === 0 ? "skip" : senderBad > 0 ? "fail" : "ok",
    detail: senderBad > 0 ? `${senderBad} receipt(s) from another sender` : qor.address,
  })
  pushCheck(checks, {
    id: "native-target",
    label: "Native target is qday-receipts",
    status: matched === 0 ? "skip" : targetBad > 0 ? "fail" : "ok",
    detail: targetBad > 0 ? `${targetBad} receipt(s) to another target` : RECEIPTS_TARGET,
  })
  pushCheck(checks, {
    id: "native-timestamp",
    label: "Native timestamp matches the EVM block",
    status:
      matched === 0
        ? "skip"
        : timestampBad > 0
          ? "fail"
          : timestampPartial > 0
            ? "partial"
            : "ok",
    detail:
      timestampBad > 0
        ? `${timestampBad} receipt(s) outside ±120s`
        : timestampPartial > 0
          ? `${timestampPartial} receipt(s) missing a comparable timestamp`
          : "within ±120s",
  })

  return { receipts: lookup.receipts, native }
}

export async function runVerification(id: bigint): Promise<VerificationResult> {
  const checkedAt = Date.now()
  const base: VerificationResult = {
    lcId: id.toString(),
    checkedAt,
    lc: null,
    status: "failed",
    summary: "",
    error: undefined,
    checks: [] as VerificationCheck[],
    rows: [] as NoteRow[],
    signatures: [] as SignatureCheck[],
    documents: { root: ZERO32, count: 0, disclosed: 0, verified: 0, items: [] },
    receipts: [] as NativeReceipt[],
    native: {
      height: 0,
      rest: NATIVE_REST,
      target: RECEIPTS_TARGET,
      lcQorAddress: "",
      source: "unavailable" as const,
    },
    evm: {
      chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 9800),
      block: 0,
      contract: LC_ADDRESS,
      rpc: RPC_URL,
    },
  }

  if (!isDeployed) {
    return {
      ...base,
      status: "failed",
      summary: "Contract address not configured",
      checks: [
        {
          id: "config",
          label: "Contract configured",
          status: "fail",
          detail: "NEXT_PUBLIC_LC_ADDRESS is empty",
        },
      ],
    }
  }

  const checks: VerificationCheck[] = []
  let lc: LCView
  let latest: bigint
  try {
    latest = await publicClient.getBlockNumber()
    base.evm.block = Number(latest)
    const count = await readLc<bigint>("lcCount", [])
    if (id < 1n || id > count) {
      return {
        ...base,
        status: "failed",
        summary: `LC-${id.toString().padStart(4, "0")} does not exist`,
        checks: [
          {
            id: "state",
            label: "Contract state",
            status: "fail",
            detail: `id ${id} is outside 1..${count}`,
          },
        ],
      }
    }
    lc = await readLc<LCView>("getLC", [id], latest)
    base.lc = lc
  } catch (err) {
    return {
      ...base,
      status: "failed",
      summary: "EVM lane unavailable",
      error: err instanceof Error ? err.message : "RPC read failed",
      checks: [
        {
          id: "state",
          label: "Contract state",
          status: "fail",
          detail: "could not read the LC from the EVM RPC",
        },
      ],
    }
  }

  pushCheck(checks, {
    id: "state",
    label: "Contract state",
    status: lc.state >= 1 && lc.state <= 6 ? "ok" : "fail",
    detail: `${STATE_NAMES[lc.state] ?? "Unknown"} · ${formatFusd(lc.amount)} fUSD`,
  })

  let rows: NoteRow[] = []
  try {
    const receiptLogs = sortLogs(await getLcEvents("ReceiptAnchored", id, latest))
    rows = receiptLogs.map((log) => {
      const note = log.args?.note ?? ""
      const noteHash = log.args?.noteHash ?? "0x"
      const eventCode = log.args?.eventCode ?? "0x"
      let parsed: ParsedNote | null = null
      try {
        parsed = parseNote(note)
      } catch {
        parsed = null
      }
      return {
        note,
        noteHash: noteHash as Hex,
        eventCode: eventCodeToEvent(eventCode),
        eventName: parsed ? EVENT_LABELS[parsed.event] : "Unparsed",
        txHash: (log.transactionHash ?? "0x") as Hex,
        block: log.blockNumber ?? 0n,
        logIndex: log.logIndex ?? 0,
        parsed,
        hashMatches: note ? keccak256(stringToBytes(note)) === noteHash : false,
      }
    })
    await loadBlockTimestamps(rows)
  } catch (err) {
    return {
      ...base,
      lc,
      status: "partial",
      summary: "EVM state read; event log scan failed",
      error: err instanceof Error ? err.message : "event read failed",
      checks,
    }
  }

  base.rows = rows
  base.lc = lc

  const sequence = validateSequence(rows, lc)
  pushCheck(checks, {
    id: "sequence",
    label: "Event sequence",
    status: sequence.ok ? "ok" : "fail",
    detail: sequence.detail,
  })

  if (lc.state === 3 || lc.state === 4 || lc.state === 5) {
    const presentationOk = lc.docsRoot !== ZERO32 && lc.documentCount > 0
    pushCheck(checks, {
      id: "presentation",
      label: "Presentation state is complete",
      status: presentationOk ? "ok" : "fail",
      detail: presentationOk
        ? `${lc.documentCount} document(s), ${lc.disclosedCount} disclosed`
        : "docsRoot or documentCount is zero",
    })
  }
  if (lc.state === 4) {
    const discrepancyOk = lc.discrepancyBy !== "0x0000000000000000000000000000000000000000" && lc.reasonHash !== ZERO32
    pushCheck(checks, {
      id: "discrepancy",
      label: "Discrepancy state is complete",
      status: discrepancyOk ? "ok" : "fail",
      detail: discrepancyOk ? "bank and reason recorded" : "discrepancyBy or reasonHash is zero",
    })
  }

  pushCheck(checks, {
    id: "receipt-exists",
    label: "EVM receipt emitted",
    status: rows.length > 0 ? "ok" : "fail",
    detail: `${rows.length} ReceiptAnchored event(s)`,
  })
  pushCheck(checks, {
    id: "note-parse",
    label: "Every note parses as QLARC1",
    status: rows.length > 0 && rows.every((row) => row.parsed) ? "ok" : "fail",
    detail: `${rows.filter((row) => row.parsed).length}/${rows.length} parsed`,
  })
  pushCheck(checks, {
    id: "note-hash",
    label: "Every note hash matches keccak256(note)",
    status: rows.length > 0 && rows.every((row) => row.hashMatches) ? "ok" : "fail",
    detail: `${rows.filter((row) => row.hashMatches).length}/${rows.length} match`,
  })

  const bindingOk = rows.every((row) => {
    if (!row.parsed) return false
    if (row.parsed.lcId !== id) return false
    if (row.parsed.amount !== lc.amount) return false
    return row.parsed.root8 === expectedRoot8(lc, row.parsed.event)
  })
  pushCheck(checks, {
    id: "note-binding",
    label: "Notes are bound to this LC, amount, and root",
    status: rows.length > 0 && bindingOk ? "ok" : "fail",
    detail: bindingOk ? "all bindings match" : "lcId, amount, or root prefix mismatch",
  })

  const timestampOk = rows.every(
    (row) =>
      row.parsed &&
      row.blockTimestamp !== undefined &&
      row.parsed.timestamp === row.blockTimestamp,
  )
  pushCheck(checks, {
    id: "note-timestamp",
    label: "Note timestamps match EVM block timestamps",
    status: timestampOk ? "ok" : "partial",
    detail: timestampOk ? "all timestamps match" : "one or more block timestamps unavailable or mismatched",
  })

  const signatures = await checkSignatures(rows, lc, checks)
  const documents = await checkDocuments(lc, latest, checks)
  await checkTerminalTransfer(lc, latest, checks)
  const native = await checkNative(rows, lc, checks)

  const failed = checks.some((check) => check.status === "fail")
  const partial = checks.some((check) => check.status === "partial")
  const status = failed ? "failed" : partial ? "partial" : "verified"
  const summary =
    status === "verified"
      ? "Verified on both lanes"
      : status === "partial"
        ? "Partially verified"
        : "Not verified"

  return {
    ...base,
    status,
    summary,
    lc,
    checks,
    rows,
    signatures,
    documents,
    receipts: native.receipts,
    native: native.native,
  }
}
