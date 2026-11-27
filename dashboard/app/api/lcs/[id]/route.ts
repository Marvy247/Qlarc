import { NextResponse } from "next/server"
import type { Address } from "viem"
import { LC_ABI, LC_ADDRESS, isDeployed, parseLcId, type LCView } from "@/lib/contract"
import { DEPLOYMENT_BLOCK } from "@/lib/contract"
import { publicClient } from "@/lib/qore"

export const dynamic = "force-dynamic"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const lcId = parseLcId(id)
  if (lcId === null) {
    return NextResponse.json({ error: "invalid LC id" }, { status: 400 })
  }
  if (!isDeployed) {
    return NextResponse.json({ deployed: false, error: "contract not configured" }, { status: 200 })
  }

  try {
    const address = LC_ADDRESS as Address
    const view = (await publicClient.readContract({
      address,
      abi: LC_ABI,
      functionName: "getLC",
      args: [lcId],
    })) as unknown as LCView

    const latest = await publicClient.getBlockNumber()
    const from = DEPLOYMENT_BLOCK > 0n ? DEPLOYMENT_BLOCK : latest > 2_000_000n ? latest - 2_000_000n : 0n
    // Diana rejects eth_getLogs ranges wider than 10,000 blocks.
    const chunk = 9_000n
    const logs = []
    for (let start = from; start <= latest; start += chunk) {
      const end = start + chunk - 1n > latest ? latest : start + chunk - 1n
      const part = await publicClient.getContractEvents({
        address,
        abi: LC_ABI,
        eventName: "ReceiptAnchored",
        args: { lcId },
        fromBlock: start,
        toBlock: end,
      })
      logs.push(...part)
    }

    return NextResponse.json({
      deployed: true,
      lc: {
        ...view,
        id: view.id.toString(),
        amount: view.amount.toString(),
        createdAt: view.createdAt.toString(),
        expiry: view.expiry.toString(),
        arbitrationDeadline: view.arbitrationDeadline.toString(),
        presentedAt: view.presentedAt.toString(),
        decisionDeadline: view.decisionDeadline.toString(),
        discrepancyAt: view.discrepancyAt.toString(),
        settledAt: view.settledAt.toString(),
      },
      receipts: logs.map((log) => ({
        note: (log.args as { note?: string }).note ?? "",
        noteHash: (log.args as { noteHash?: string }).noteHash ?? "",
        eventCode: (log.args as { eventCode?: string }).eventCode ?? "",
        txHash: log.transactionHash,
        block: log.blockNumber?.toString() ?? "0",
      })),
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "RPC read failed" },
      { status: 502 },
    )
  }
}
