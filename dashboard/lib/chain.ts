import { createPublicClient, defineChain, http } from "viem"

/**
 * Client-safe chain configuration. This module must not import Node built-ins:
 * the console page reads chain state directly from the browser.
 * Server-side transport tweaks live in `lib/qore.ts`.
 */

export const RPC_URL =
  process.env.NEXT_PUBLIC_QORE_EVM_RPC ?? "https://evm-testnet.qore.host"

export const NATIVE_REST =
  process.env.NEXT_PUBLIC_QORE_REST ??
  process.env.QORE_REST ??
  "https://api-testnet.qore.host"

export const qoreChain = defineChain({
  id: Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 9800),
  name: "QoreChain Diana",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: {
    default: {
      name: "QoreChain Explorer",
      url: process.env.NEXT_PUBLIC_EXPLORER_BASE ?? "https://explore.qore.network",
    },
  },
  testnet: true,
})

export const publicClient = createPublicClient({
  chain: qoreChain,
  transport: http(RPC_URL, { timeout: 30_000, retryCount: 3, retryDelay: 1_000 }),
})

const EXPLORER =
  process.env.NEXT_PUBLIC_EXPLORER_BASE ?? "https://explore.qore.network"
const TX_PATH = process.env.NEXT_PUBLIC_EXPLORER_TX_PATH ?? "/tx/{hash}"
const ADDRESS_PATH =
  process.env.NEXT_PUBLIC_EXPLORER_ADDRESS_PATH ?? "/address/{address}"

export function explorerTx(hash: string): string {
  return `${EXPLORER}${TX_PATH.replace("{hash}", hash)}`
}

export function explorerAddress(address: string): string {
  return `${EXPLORER}${ADDRESS_PATH.replace("{address}", address)}`
}

export const PQC_VERIFY =
  (process.env.NEXT_PUBLIC_PQC_VERIFY ??
    "0x0000000000000000000000000000000000000a01") as `0x${string}`

export const CROSSVM =
  (process.env.NEXT_PUBLIC_CROSSVM ??
    "0x0000000000000000000000000000000000000901") as `0x${string}`

export const FUSD =
  (process.env.NEXT_PUBLIC_FUSD ??
    "0x97143B771D34ddb9130b807b135Ae675A5a963CA") as `0x${string}`

export const RECEIPTS_TARGET =
  process.env.NEXT_PUBLIC_RECEIPTS_TARGET ??
  "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8"

/**
 * The LC contract's Native `qor1...` sender. If unset, the verifier derives it
 * from the EVM address with the default bech32 mapping and labels it `Derived`.
 * After deployment, record the observed address in `deployments/testnet.json`
 * and set `NEXT_PUBLIC_LC_QOR1` to label it `Configured`.
 */
export const LC_QOR1 =
  process.env.NEXT_PUBLIC_LC_QOR1 ??
  "qor1rqnzeex9nz7gajv4xjq72e9fmlswzln0r0g324"

/** Minimal PQ precompile ABI used by the verifier's signature re-check. */
export const PQC_ABI = [
  {
    type: "function",
    name: "pqcVerify",
    stateMutability: "view",
    inputs: [
      { name: "pubkey", type: "bytes" },
      { name: "signature", type: "bytes" },
      { name: "message", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const

/** Minimal ERC20 ABI for terminal transfer checks. */
export const ERC20_ABI = [
  {
    type: "event",
    name: "Transfer",
    inputs: [
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "value", type: "uint256", indexed: false },
    ],
  },
] as const
