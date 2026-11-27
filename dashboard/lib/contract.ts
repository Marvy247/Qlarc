import type { Address } from "viem"
import { LC_ABI } from "./abi"

export { LC_ABI }

export const LC_ADDRESS = (process.env.NEXT_PUBLIC_LC_ADDRESS ?? "") as Address | ""

export const isDeployed =
  LC_ADDRESS.length === 42 && LC_ADDRESS.startsWith("0x")

/** First block to scan for LC events. Set after deployment to avoid genesis scans. */
export const DEPLOYMENT_BLOCK = BigInt(
  process.env.NEXT_PUBLIC_DEPLOYMENT_BLOCK ?? "0",
)

export type LCView = {
  id: bigint
  applicant: Address
  beneficiary: Address
  issuingBank: Address
  advisingBank: Address
  arbitrator: Address
  amount: bigint
  createdAt: bigint
  expiry: bigint
  arbitrationDeadline: bigint
  presentedAt: bigint
  decisionDeadline: bigint
  discrepancyAt: bigint
  settledAt: bigint
  termsHash: `0x${string}`
  docsRoot: `0x${string}`
  reasonHash: `0x${string}`
  resolutionHash: `0x${string}`
  discrepancyBy: Address
  state: number
  issuingApproved: boolean
  advisingApproved: boolean
  documentCount: number
  disclosedCount: number
}

export const STATE_NAMES = [
  "None",
  "Created",
  "Accepted",
  "Presented",
  "Discrepant",
  "Settled",
  "Refunded",
] as const

export const STATE_CODES = ["—", "C", "A", "P", "D", "S", "R"] as const

export const STATE_STYLES: Record<number, string> = {
  1: "bg-slate-100 text-slate-700 border-slate-200",
  2: "bg-sky-50 text-sky-700 border-sky-200",
  3: "bg-indigo-50 text-indigo-700 border-indigo-200",
  4: "bg-amber-50 text-amber-800 border-amber-200",
  5: "bg-emerald-50 text-emerald-700 border-emerald-200",
  6: "bg-rose-50 text-rose-700 border-rose-200",
}

export const ROLE_LABELS = [
  "Applicant",
  "Beneficiary",
  "Issuing bank",
  "Advising bank",
  "Arbitrator",
] as const

export const DOC_TYPE_LABELS = [
  "Commercial invoice",
  "Packing list",
  "Bill of lading",
  "Insurance certificate",
  "Certificate of origin",
  "Inspection certificate",
  "Draft",
  "Other",
] as const

export const ISSUER_ROLE_LABELS = [
  "Applicant",
  "Beneficiary",
  "Issuing bank",
  "Advising bank",
  "Arbitrator",
  "Third party",
] as const

export const SETTLE_TRIGGER_LABELS = [
  "None",
  "Both banks approved",
  "Bank silence",
  "Arbitration: pay",
] as const

export const REFUND_TRIGGER_LABELS = [
  "None",
  "Expiry",
  "Arbitration: refund",
  "Arbitration timeout",
] as const

export function stateName(state: number): string {
  return STATE_NAMES[state] ?? "Unknown"
}

/**
 * Accepts `1`, `LC-0001`, `/lc/1`, `/verify/1`, or a full URL containing one of
 * those paths. Returns null when no positive LC id can be extracted.
 */
export function parseLcId(input: string): bigint | null {
  const trimmed = input.trim()
  if (!trimmed) return null

  const pathMatch = trimmed.match(/\/(?:lc|verify)\/(\d{1,20})(?:[/?#]|$)/i)
  const prefixed = trimmed.match(/^LC-?0*(\d{1,20})$/i)
  const plain = trimmed.match(/^0*(\d{1,20})$/)

  const digits = pathMatch?.[1] ?? prefixed?.[1] ?? plain?.[1]
  if (!digits) return null

  try {
    const id = BigInt(digits)
    return id > 0n ? id : null
  } catch {
    return null
  }
}
