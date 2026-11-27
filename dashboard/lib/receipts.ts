export type ReceiptEvent =
  | "CREA"
  | "ACCP"
  | "PRES"
  | "APPR"
  | "DISC"
  | "RESL"
  | "SETL"
  | "EXPR"
  | "SILN"
  | "TOUT"

export type ReceiptState = "C" | "A" | "P" | "D" | "S" | "R"

export type ParsedNote = {
  version: "QLARC1"
  lcId: bigint
  event: ReceiptEvent
  state: ReceiptState
  amount: bigint
  root8: string
  timestamp: bigint
  raw: string
}

const NOTE_RE =
  /^QLARC1\|(0|[1-9][0-9]{0,19})\|(CREA|ACCP|PRES|APPR|DISC|RESL|SETL|EXPR|SILN|TOUT)\|([CAPDSR])\|(0|[1-9][0-9]{0,15})\|([0-9a-f]{8})\|(0|[1-9][0-9]{0,19})$/

const ALLOWED: Record<ReceiptEvent, ReceiptState[]> = {
  CREA: ["C"],
  ACCP: ["A"],
  PRES: ["P"],
  APPR: ["P"],
  DISC: ["D"],
  RESL: ["S", "R"],
  SETL: ["S"],
  EXPR: ["R"],
  SILN: ["S"],
  TOUT: ["R"],
}

export const EVENT_LABELS: Record<ReceiptEvent, string> = {
  CREA: "Created",
  ACCP: "Accepted",
  PRES: "Documents presented",
  APPR: "Bank approved",
  DISC: "Discrepancy raised",
  RESL: "Arbitrator resolved",
  SETL: "Settled",
  EXPR: "Refunded after expiry",
  SILN: "Settled after bank silence",
  TOUT: "Refunded after arbitration timeout",
}

export function parseNote(raw: string): ParsedNote {
  if (raw.length > 140) throw new Error("note exceeds 140 bytes")
  const m = NOTE_RE.exec(raw)
  if (!m) throw new Error("invalid note format")
  const [, lcId, event, state, amount, root8, timestamp] = m
  const ev = event as ReceiptEvent
  const st = state as ReceiptState
  if (!ALLOWED[ev]?.includes(st)) throw new Error("invalid event/state pair")
  const lc = BigInt(lcId)
  const amt = BigInt(amount)
  if (lc < 1n) throw new Error("invalid lcId")
  if (amt < 1n || amt > 10n ** 15n) throw new Error("invalid amount")
  return {
    version: "QLARC1",
    lcId: lc,
    event: ev,
    state: st,
    amount: amt,
    root8,
    timestamp: BigInt(timestamp),
    raw,
  }
}

export function eventCodeToEvent(code: string): string {
  // bytes4 hex from an indexed topic, e.g. 0x43524541 -> CREA
  try {
    const hex = code.startsWith("0x") ? code.slice(2, 10) : code.slice(0, 8)
    return Buffer.from(hex, "hex").toString("ascii")
  } catch {
    return "????"
  }
}
