export function formatFusd(amount: bigint): string {
  const whole = amount / 1_000_000n
  const frac = amount % 1_000_000n
  const fracStr = frac.toString().padStart(6, "0").replace(/0+$/, "")
  const wholeStr = whole.toLocaleString("en-US")
  return fracStr.length > 0 ? `${wholeStr}.${fracStr}` : wholeStr
}

export function shortAddr(addr: string): string {
  if (!addr) return "—"
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

export function shortHash(hash: string): string {
  if (!hash || hash === "0x") return "—"
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`
}

export function formatTs(ts: bigint | number): string {
  const n = Number(ts)
  if (!n) return "—"
  return new Date(n * 1000).toISOString().replace(".000Z", "Z")
}

export function deadlineState(deadline: bigint, now: number): "open" | "passed" {
  return Number(deadline) > now ? "open" : "passed"
}
