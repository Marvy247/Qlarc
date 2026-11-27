import { NATIVE_REST, RECEIPTS_TARGET } from "./qore"

export type NativeReceipt = {
  note: string
  txHash: string
  height: number
  sender: string
  target: string
  timestamp?: string
}

export type NativeLookup = {
  receipts: NativeReceipt[]
  source: "rest" | "unavailable"
  height: number
  error?: string
}

type TxAttribute = { key: string; value: string }

type CosmosTxResponse = {
  txhash?: string
  height?: string
  timestamp?: string
  events?: { type: string; attributes?: TxAttribute[] }[]
  tx?: { body?: { messages?: unknown[] } }
}

type CosmosTxSearch = {
  tx_responses?: CosmosTxResponse[]
}

type ReceiptRecord = {
  id?: number
  sender?: string
  note?: string
  height?: number
}

function attr(attributes: TxAttribute[] | undefined, key: string): string | undefined {
  return attributes?.find((attribute) => attribute.key === key)?.value
}

async function getJson<T>(url: string): Promise<T> {
  // Diana's REST gateway occasionally drops a request; retry once before
  // downgrading the check to partial.
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
        next: { revalidate: 15 },
      })
      if (!response.ok) {
        throw new Error(`Native REST ${response.status} ${response.statusText}`)
      }
      return (await response.json()) as T
    } catch (err) {
      lastError = err
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
  throw lastError
}

/**
 * Resolve the Native `qday-receipts` record written in a given block.
 *
 * The receipts contract exposes `receipt { id }`, `latest { limit }` (capped at
 * 20) and `count`, but nothing by note. Each LC transition writes its receipt
 * from the LC contract in the same block as the EVM transaction, so the wasm
 * `record` event for that block names the record id, and the contract returns
 * the exact note. Nothing here treats an EVM event as a Native receipt.
 */
export async function fetchNativeReceipts(
  lcId: bigint,
  sender: string,
  blocks: bigint[] = [],
): Promise<NativeLookup> {
  const base = NATIVE_REST.replace(/\/$/, "")
  const prefix = `QLARC1|${lcId.toString()}|`
  const heights = [...new Set(blocks.map((block) => Number(block)))].filter((h) => h > 0)

  if (heights.length === 0) {
    return { receipts: [], source: "rest", height: 0 }
  }

  const records = new Map<number, ReceiptRecord>()
  const noteFor = async (id: number): Promise<ReceiptRecord | null> => {
    const cached = records.get(id)
    if (cached) return cached
    try {
      const query = Buffer.from(JSON.stringify({ receipt: { id } })).toString("base64")
      const body = await getJson<{ data?: ReceiptRecord }>(
        `${base}/cosmwasm/wasm/v1/contract/${RECEIPTS_TARGET}/smart/${query}`,
      )
      const record = body.data
      if (!record || typeof record.note !== "string") return null
      records.set(id, record)
      return record
    } catch {
      return null
    }
  }

  try {
    const receipts: NativeReceipt[] = []
    let height = 0

    for (const blockHeight of heights) {
      const query = encodeURIComponent(`tx.height=${blockHeight}`)
      const search = await getJson<CosmosTxSearch>(
        `${base}/cosmos/tx/v1beta1/txs?query=${query}&pagination.limit=50`,
      )
      if (blockHeight > height) height = blockHeight

      for (const tx of search.tx_responses ?? []) {
        for (const event of tx.events ?? []) {
          if (event.type !== "wasm") continue
          if (attr(event.attributes, "_contract_address") !== RECEIPTS_TARGET) continue
          if (attr(event.attributes, "action") !== "record") continue
          const id = Number(attr(event.attributes, "id"))
          if (!Number.isInteger(id) || id <= 0) continue

          const record = await noteFor(id)
          if (!record?.note || !record.note.startsWith(prefix)) continue

          receipts.push({
            note: record.note,
            txHash: tx.txhash ?? "",
            height: Number(tx.height ?? blockHeight),
            sender: record.sender ?? attr(event.attributes, "sender") ?? "",
            target: RECEIPTS_TARGET,
            timestamp: tx.timestamp,
          })
        }
      }
    }

    return { receipts, source: "rest", height }
  } catch (err) {
    return {
      receipts: [],
      source: "unavailable",
      height: 0,
      error: err instanceof Error ? err.message : "Native REST request failed",
    }
  }
}
