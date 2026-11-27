#!/usr/bin/env node
// Seed Qlarc on QoreChain Diana.
//
// Required env:
//   QORE_EVM_RPC, LC_ADDRESS, FUSD, RELAYER_PRIVATE_KEY
//   APPLICANT_PRIVATE_KEY, BENEFICIARY_PRIVATE_KEY, ISSUING_PRIVATE_KEY,
//   ADVISING_PRIVATE_KEY, ARBITRATOR_PRIVATE_KEY
//   APPLICANT_PQ_SECRET, BENEFICIARY_PQ_SECRET, ISSUING_PQ_SECRET,
//   ADVISING_PQ_SECRET, ARBITRATOR_PQ_SECRET
// Optional:
//   LC_QOR1, SEED_AMOUNT (default 100.00 fUSD each), TERMS_FILE,
//   NEXT_PUBLIC_DEPLOYMENT_BLOCK (log scan start when rebuilding the manifest)
//
// Modes:
//   (none)                     seed every scenario that does not exist yet
//   --resume <lcId>            turn an interrupted Accepted LC into the Settled one
//   --advance <lcId>:<State>   walk an existing LC forward (e.g. 3:Accepted)
//   --seed <State,State>       create only these scenarios
//   --manifest-only            rewrite deployments/testnet.json from chain logs, no transactions
//
// deployments/testnet.json is rebuilt from chain logs, so hashes are real even
// for transitions made by an earlier run that never wrote the manifest.
//
// Run `forge build` first; the ABI is read from out/LetterOfCredit.sol/LetterOfCredit.json.
// This script spends testnet QOR and fUSD. Never point it at mainnet.

import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatUnits,
  hexToBytes,
  http,
  decodeEventLog,
  keccak256,
  parseUnits,
  stringToBytes,
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js"
import net from "node:net"
import dns from "node:dns"

// An unreachable IPv6 route makes undici's happy-eyeballs stall on every call.
net.setDefaultAutoSelectFamily(false)
dns.setDefaultResultOrder("ipv4first")

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "../..")
const RPC = required("QORE_EVM_RPC")
const LC_ADDRESS = required("LC_ADDRESS")
const FUSD = required("FUSD")
const CHAIN_ID = Number(process.env.QORE_CHAIN_ID ?? 9800)

const ROLES = [
  { name: "applicant", evm: "APPLICANT_PRIVATE_KEY", pq: "APPLICANT_PQ_SECRET" },
  { name: "beneficiary", evm: "BENEFICIARY_PRIVATE_KEY", pq: "BENEFICIARY_PQ_SECRET" },
  { name: "issuing", evm: "ISSUING_PRIVATE_KEY", pq: "ISSUING_PQ_SECRET" },
  { name: "advising", evm: "ADVISING_PRIVATE_KEY", pq: "ADVISING_PQ_SECRET" },
  { name: "arbitrator", evm: "ARBITRATOR_PRIVATE_KEY", pq: "ARBITRATOR_PQ_SECRET" },
]

function required(name) {
  const value = process.env[name]
  if (!value) throw new Error(`missing env ${name}`)
  return value
}

const artifact = JSON.parse(
  readFileSync(join(root, "out/LetterOfCredit.sol/LetterOfCredit.json"), "utf8"),
)
const abi = artifact.abi

const chain = defineChain({
  id: CHAIN_ID,
  name: "QoreChain Diana",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
})

// Diana's RPC occasionally drops a request; retry rather than abort a seeding run.
const transport = http(RPC, { retryCount: 5, retryDelay: 1_000, timeout: 60_000 })

const publicClient = createPublicClient({ chain, transport })
const relayer = createWalletClient({
  account: privateKeyToAccount(required("RELAYER_PRIVATE_KEY")),
  chain,
  transport,
})

const wallets = {}
const pubkeys = {}
const secrets = {}

for (const role of ROLES) {
  const account = privateKeyToAccount(required(role.evm))
  wallets[role.name] = { account, client: createWalletClient({ account, chain, transport }) }
  secrets[role.name] = secretToBytes(required(role.pq))
  pubkeys[role.name] = bytesToHex(ml_dsa87.getPublicKey(secrets[role.name]))
}

/** A PQ secret is stored as either 0x-hex or base64 in .env. */
function secretToBytes(secret) {
  const value = secret.trim()
  const hex = value.startsWith("0x") ? value.slice(2) : value
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) return hexToBytes(`0x${hex}`)
  return new Uint8Array(Buffer.from(value, "base64"))
}

function bytesToHex(bytes) {
  return "0x" + Buffer.from(bytes).toString("hex")
}

function signDigest(digest, role) {
  return bytesToHex(ml_dsa87.sign(hexToBytes(digest), secrets[role]))
}

const FUSD_ABI = [
  {
    name: "allowance",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    name: "approve",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
]

/** Let the contract pull the applicant's fUSD for escrow. */
async function approveEscrow(total) {
  const applicant = wallets.applicant
  const allowance = await publicClient.readContract({
    address: FUSD,
    abi: FUSD_ABI,
    functionName: "allowance",
    args: [applicant.account.address, LC_ADDRESS],
  })
  if (allowance >= total) {
    console.log(`escrow allowance already ${formatUnits(allowance, 6)} fUSD`)
    return null
  }
  const hash = await applicant.client.writeContract({
    address: FUSD,
    abi: FUSD_ABI,
    functionName: "approve",
    args: [LC_ADDRESS, total],
  })
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success") throw new Error(`approve reverted: ${hash}`)
  console.log(`approved ${formatUnits(total, 6)} fUSD for escrow → ${hash}`)
  return hash
}

async function read(functionName, args = [], blockNumber) {
  return publicClient.readContract({
    address: LC_ADDRESS,
    abi,
    functionName,
    args,
    ...(blockNumber ? { blockNumber } : {}),
  })
}

async function send(wallet, functionName, args) {
  if (process.env.SEED_DEBUG) {
    try {
      await publicClient.simulateContract({ address: LC_ADDRESS, abi, functionName, args, account: wallet.account })
      console.log(`[debug] ${functionName} simulates cleanly`)
    } catch (e) {
      console.log(`[debug] ${functionName} simulate failed:`, e.details ?? e.message, JSON.stringify(e.data ?? e.cause?.data ?? null).slice(0, 300))
    }
  }
  const hash = await wallet.writeContract({
    address: LC_ADDRESS,
    abi,
    functionName,
    args,
  })
  const receipt = await publicClient.waitForTransactionReceipt({ hash })
  if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`)
  return hash
}

async function register(role) {
  const existing = await read("getKey", [wallets[role].account.address])
  if (existing[0] !== "0x0000000000000000000000000000000000000000000000000000000000000000") {
    console.log(`key already registered for ${role}`)
    return null
  }
  const pubkey = pubkeys[role]
  const pubkeyHash = keccak256(pubkey)
  const digest = await read("digestKeyPossession", [
    wallets[role].account.address,
    pubkeyHash,
    0n,
  ])
  const signature = signDigest(digest, role)
  return send(wallets[role].client, "registerPQKey", [pubkey, signature])
}

function leafText(lcId, d) {
  return [
    "QLARC-DOC",
    "1",
    String(lcId),
    String(d.index),
    String(d.treeSize),
    String(d.docType),
    d.contentHash.slice(2).toLowerCase(),
    String(d.issuerRole),
    String(d.issuedAt),
  ].join("|")
}

const leafHash = (lcId, d) => keccak256(stringToBytes(leafText(lcId, d)))
const leafNode = (h) => keccak256(concatHex("0x00", h))
const hashPair = (a, b) => {
  const [lo, hi] = BigInt(a) < BigInt(b) ? [a, b] : [b, a]
  return keccak256(concatHex("0x01", lo, hi))
}

function concatHex(...parts) {
  return "0x" + parts.map((p) => p.slice(2)).join("")
}

function buildDocs(lcId, issuedAt) {
  const files = ["invoice.pdf", "packing.pdf", "bol.pdf"]
  const types = [0, 1, 2]
  const docs = files.map((file, index) => ({
    index,
    treeSize: 3,
    docType: types[index],
    contentHash: keccak256(readFileSync(join(root, "fixtures/docs", file))),
    issuerRole: 1,
    issuedAt,
    proof: [],
  }))
  const nodes = docs.map((d) => leafNode(leafHash(lcId, d)))
  const n01 = hashPair(nodes[0], nodes[1])
  const merkleRoot = hashPair(n01, nodes[2])
  docs[0].proof = [nodes[1], nodes[2]]
  docs[1].proof = [nodes[0], nodes[2]]
  docs[2].proof = [n01]
  return { root: merkleRoot, docs }
}

// The chain's block clock can lag wall-clock time, so document timestamps and
// deadlines are anchored to the latest block instead of Date.now().
async function chainNow() {
  return (await publicClient.getBlock()).timestamp
}

async function createLc({ amount, beneficiary }) {
  const now = await chainNow()
  const req = {
    applicant: wallets.applicant.account.address,
    beneficiary: beneficiary ?? wallets.beneficiary.account.address,
    issuingBank: wallets.issuing.account.address,
    advisingBank: wallets.advising.account.address,
    arbitrator: wallets.arbitrator.account.address,
    amount,
    expiry: now + 30n * 86400n,
    arbitrationDeadline: now + 42n * 86400n,
    termsHash: keccak256(stringToBytes(JSON.stringify({ lc: String(amount), at: Number(now) }))),
    nonce: await read("createNonce", [wallets.applicant.account.address]),
  }
  const digest = await read("digestCreate", [req])
  const applicantSig = { pubkey: pubkeys.applicant, signature: signDigest(digest, "applicant") }
  const issuingSig = { pubkey: pubkeys.issuing, signature: signDigest(digest, "issuing") }
  const hash = await send(relayer, "createLC", [req, applicantSig, issuingSig])
  const count = await read("lcCount")
  return { id: count, hash, termsHash: req.termsHash }
}

async function accept(id) {
  const digest = await read("digestAccept", [id])
  return send(relayer, "acceptLC", [id, { pubkey: pubkeys.beneficiary, signature: signDigest(digest, "beneficiary") }])
}

async function present(id) {
  const now = await chainNow()
  const { root, docs } = buildDocs(id, now)
  const digest = await read("digestPresent", [id, root, 3, docs])
  return send(relayer, "presentDocuments", [
    id,
    root,
    3,
    docs,
    { pubkey: pubkeys.beneficiary, signature: signDigest(digest, "beneficiary") },
  ])
}

async function approve(id, role) {
  const digest = await read("digestApprove", [id])
  return send(relayer, "approveDocuments", [id, { pubkey: pubkeys[role], signature: signDigest(digest, role) }])
}

async function dispute(id) {
  const reason = keccak256(stringToBytes("late shipment"))
  const digest = await read("digestDiscrepancy", [id, reason])
  return send(relayer, "raiseDiscrepancy", [id, reason, { pubkey: pubkeys.issuing, signature: signDigest(digest, "issuing") }])
}

const each = parseUnits(process.env.SEED_AMOUNT ?? "100", 6)
const SEED_PLAN = {
  Settled: each * 5n,
  Presented: each * 2n,
  Accepted: each,
  Discrepant: each,
  Created: each * 3n / 10n,
}
const STATE_ID = { None: 0, Created: 1, Accepted: 2, Presented: 3, Discrepant: 4, Settled: 5, Refunded: 6 }
const stateName = (id) => Object.keys(STATE_ID).find((name) => STATE_ID[name] === id) ?? String(id)

function argValues(flag) {
  const values = []
  process.argv.forEach((arg, i) => {
    if (arg === flag && process.argv[i + 1] !== undefined) values.push(process.argv[i + 1])
  })
  return values
}

/** Walk an existing LC forward to `target`, signing each step in role order. */
async function advanceTo(id, target) {
  const lc = await read("getLC", [id])
  let state = Number(lc.state)
  const goal = STATE_ID[target]
  if (goal === undefined) throw new Error(`unknown target state ${target}`)
  if (state > goal) throw new Error(`LC-${id} is already ${stateName(state)}, cannot go back to ${target}`)
  const steps = []
  if (state < STATE_ID.Created) throw new Error(`LC-${id} does not exist`)
  if (state === goal) return { state, steps }
  if (state < STATE_ID.Accepted) {
    steps.push(await accept(id))
    state = STATE_ID.Accepted
  }
  if (goal >= STATE_ID.Presented) {
    steps.push(await present(id))
    state = STATE_ID.Presented
  }
  if (goal === STATE_ID.Discrepant) {
    steps.push(await dispute(id))
    state = STATE_ID.Discrepant
  }
  if (goal === STATE_ID.Settled) {
    steps.push(await approve(id, "issuing"))
    steps.push(await approve(id, "advising"))
    state = STATE_ID.Settled
  }
  return { state, steps }
}

const TRANSITION_EVENTS = {
  LCDCreated: "createLC",
  LCAccepted: "acceptLC",
  DocumentsPresented: "presentDocuments",
  DocumentsApproved: "approveDocuments",
  DiscrepancyRaised: "raiseDiscrepancy",
  DiscrepancyResolved: "resolveDiscrepancy",
  LCSettled: "settle",
  LCRefunded: "claimExpiry",
}

/** Every transition already on chain, decoded from logs — no remembered hashes. */
async function scanTransitions() {
  const head = await publicClient.getBlockNumber()
  const start = BigInt(
    process.env.NEXT_PUBLIC_DEPLOYMENT_BLOCK ?? process.env.DEPLOYMENT_BLOCK ?? 10_852_807n,
  )
  const chunk = 2_000n
  const byLc = new Map()
  for (let from = start; from <= head; from += chunk) {
    const to = from + chunk - 1n > head ? head : from + chunk - 1n
    const logs = await publicClient.getLogs({ address: LC_ADDRESS, fromBlock: from, toBlock: to })
    for (const log of logs) {
      let event
      try {
        event = decodeEventLog({ abi, data: log.data, topics: log.topics })
      } catch {
        continue
      }
      const action = TRANSITION_EVENTS[event.eventName]
      if (!action) continue
      const lcId = String(event.args.lcId)
      const row = { action, hash: log.transactionHash, block: Number(log.blockNumber) }
      if (event.eventName === "DocumentsApproved") {
        row.bankRole = Number(event.args.bankRole) === 1 ? "issuing" : "advising"
      }
      if (!byLc.has(lcId)) byLc.set(lcId, [])
      // A single transaction can emit several events (the final approval settles
      // the LC), so record each transaction once, under its first action.
      const seen = byLc.get(lcId)
      if (seen.at(-1)?.hash !== row.hash) seen.push(row)
    }
  }
  return byLc
}

async function buildManifest() {
  const history = await scanTransitions()
  const count = await read("lcCount")
  const seededLcs = []
  for (let i = 1n; i <= count; i++) {
    const lc = await read("getLC", [i])
    seededLcs.push({
      id: String(i),
      state: stateName(Number(lc.state)),
      amount: lc.amount.toString(),
      amountFusd: formatUnits(lc.amount, 6),
      termsHash: lc.termsHash,
      transactions: history.get(String(i)) ?? [],
    })
  }
  return {
    network: "QoreChain Diana testnet",
    chainId: CHAIN_ID,
    evmRpc: RPC,
    nativeRest: process.env.QORE_REST ?? "https://api-testnet.qore.host",
    explorer: "https://explore.qore.network",
    letterOfCredit: LC_ADDRESS,
    lcQor1Address: process.env.LC_QOR1 ?? "",
    fUsd: FUSD,
    pqcVerify: "0x0000000000000000000000000000000000000a01",
    crossVm: "0x0000000000000000000000000000000000000901",
    receiptsTarget: "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8",
    seededLcs,
    seededAt: new Date().toISOString(),
    notes: "Generated by tools/e2e/seed.mjs from chain logs. Every hash is a real Diana transaction.",
  }
}

async function main() {
  console.log("chain", CHAIN_ID, "contract", LC_ADDRESS)
  if (process.argv.includes("--manifest-only")) {
    const manifest = await buildManifest()
    writeFileSync(join(root, "deployments/testnet.json"), JSON.stringify(manifest, null, 2) + "\n")
    console.log(`wrote deployments/testnet.json with ${manifest.seededLcs.length} LCs`)
    return
  }
  for (const role of ROLES) {
    const hash = await register(role.name)
    if (hash) console.log(`registered ${role.name}`, hash)
  }

  // `--resume <lcId>` finishes an LC that an interrupted run left in Accepted,
  // so its escrowed fUSD is not stranded: it becomes the Settled LC.
  const [resumeId] = argValues("--resume").map((value) => BigInt(value))
  const advances = argValues("--advance").map((spec) => {
    const [id, state] = spec.split(":")
    if (!id || !state) throw new Error(`--advance expects <lcId>:<State>, got "${spec}"`)
    return { id: BigInt(id), state }
  })
  const only = argValues("--seed").flatMap((value) => value.split(",")).filter(Boolean)
  const seeds = only.length
    ? only.map((state) => {
        if (SEED_PLAN[state] === undefined) throw new Error(`unknown scenario ${state}`)
        return { state, amount: SEED_PLAN[state] }
      })
    : Object.entries(SEED_PLAN)
        .map(([state, amount]) => ({ state, amount }))
        .filter((seed) => !(resumeId !== undefined && seed.state === "Settled"))

  const budget = seeds.reduce((sum, seed) => sum + seed.amount, 0n)
  if (budget > 0n) await approveEscrow(budget)

  if (resumeId !== undefined) {
    const lc = await read("getLC", [resumeId])
    await advanceTo(resumeId, "Settled")
    console.log(`resumed LC-${resumeId} Settled ${formatUnits(lc.amount, 6)} fUSD`)
  }

  for (const { id, state } of advances) {
    const lc = await read("getLC", [id])
    const result = await advanceTo(id, state)
    const note = result.steps.length ? "" : " (already there)"
    console.log(`advanced LC-${id} ${formatUnits(lc.amount, 6)} fUSD → ${state}${note}`)
  }

  for (const seed of seeds) {
    const { id } = await createLc({ amount: seed.amount })
    await advanceTo(id, seed.state)
    console.log(`seeded LC-${id} ${seed.state} ${formatUnits(seed.amount, 6)} fUSD`)
  }

  const manifest = await buildManifest()
  writeFileSync(join(root, "deployments/testnet.json"), JSON.stringify(manifest, null, 2) + "\n")
  console.log(`wrote deployments/testnet.json with ${manifest.seededLcs.length} LCs`)
}

main().catch((err) => {
  // viem dumps entire calldata payloads; the useful part is the first two lines.
  const detail = err?.details ?? err?.cause?.details ?? err?.cause?.message ?? err?.message
  console.error(`${err?.shortMessage ?? err?.name ?? "error"}: ${detail}`)
  process.exit(1)
})
