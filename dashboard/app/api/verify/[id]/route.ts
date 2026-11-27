import { NextResponse } from "next/server"
import { parseLcId } from "@/lib/contract"
import { runVerification } from "@/lib/verify"

export const dynamic = "force-dynamic"

/** JSON.stringify cannot serialise bigint; normalise to decimal strings. */
function replacer(_key: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const lcId = parseLcId(id)
  if (lcId === null) {
    return NextResponse.json({ error: "invalid LC id" }, { status: 400 })
  }
  try {
    const result = await runVerification(lcId)
    return new NextResponse(JSON.stringify(result, replacer), {
      status: result.status === "failed" ? 422 : 200,
      headers: { "content-type": "application/json" },
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "verification failed" },
      { status: 502 },
    )
  }
}
