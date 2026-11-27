import { NextResponse } from "next/server"
import type { Address } from "viem"
import { LC_ABI, LC_ADDRESS, isDeployed, type LCView } from "@/lib/contract"
import { publicClient } from "@/lib/qore"

export const dynamic = "force-dynamic"

function serialize(v: LCView) {
  return {
    ...v,
    id: v.id.toString(),
    amount: v.amount.toString(),
    createdAt: v.createdAt.toString(),
    expiry: v.expiry.toString(),
    arbitrationDeadline: v.arbitrationDeadline.toString(),
    presentedAt: v.presentedAt.toString(),
    decisionDeadline: v.decisionDeadline.toString(),
    discrepancyAt: v.discrepancyAt.toString(),
    settledAt: v.settledAt.toString(),
  }
}

export async function GET() {
  if (!isDeployed) {
    return NextResponse.json({ deployed: false, count: 0, lcs: [] }, { status: 200 })
  }
  try {
    const address = LC_ADDRESS as Address
    const count = (await publicClient.readContract({
      address,
      abi: LC_ABI,
      functionName: "lcCount",
    })) as bigint
    const max = Number(count) > 60 ? 60 : Number(count)
    const lcs: ReturnType<typeof serialize>[] = []
    for (let i = 1; i <= max; i++) {
      const view = (await publicClient.readContract({
        address,
        abi: LC_ABI,
        functionName: "getLC",
        args: [BigInt(i)],
      })) as unknown as LCView
      lcs.push(serialize(view))
    }
    return NextResponse.json({ deployed: true, count: Number(count), lcs })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "RPC read failed" },
      { status: 502 },
    )
  }
}
