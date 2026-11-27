import { LC_QOR1 } from "./qore"

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
const GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]

function polymod(values: number[]): number {
  let chk = 1
  for (const value of values) {
    const top = chk >> 25
    chk = ((chk & 0x1ffffff) << 5) ^ value
    for (let i = 0; i < 5; i++) {
      if ((top >> i) & 1) chk ^= GENERATOR[i]
    }
  }
  return chk
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = []
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5)
  out.push(0)
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31)
  return out
}

function createChecksum(hrp: string, data: number[]): number[] {
  const values = [...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]
  const mod = polymod(values) ^ 1
  const out: number[] = []
  for (let i = 0; i < 6; i++) out.push((mod >> (5 * (5 - i))) & 31)
  return out
}

function convertBits(data: Uint8Array, from: number, to: number, pad: boolean): number[] {
  let acc = 0
  let bits = 0
  const out: number[] = []
  const maxv = (1 << to) - 1

  for (const value of data) {
    if (value < 0 || value >> from !== 0) throw new Error("invalid value")
    acc = (acc << from) | value
    bits += from
    while (bits >= to) {
      bits -= to
      out.push((acc >> bits) & maxv)
    }
  }

  if (pad && bits > 0) out.push((acc << (to - bits)) & maxv)
  else if (!pad && (bits >= from || ((acc << (to - bits)) & maxv) !== 0)) {
    throw new Error("invalid padding")
  }
  return out
}

/** Default QoreChain EVM → Native mapping: bech32 of the 20-byte address. */
export function evmToQor(evmAddress: string): string {
  const hex = evmAddress.startsWith("0x") ? evmAddress.slice(2) : evmAddress
  if (!/^[0-9a-fA-F]{40}$/.test(hex)) throw new Error("invalid EVM address")
  const bytes = Uint8Array.from(hex.match(/.{2}/g)!.map((b) => parseInt(b, 16)))
  const words = convertBits(bytes, 8, 5, true)
  const checksum = createChecksum("qor", words)
  return `qor1${[...words, ...checksum].map((w) => CHARSET[w]).join("")}`
}

export type QorAddress = {
  address: string
  source: "configured" | "derived"
}

/**
 * Use the deployment-recorded sender when available. Otherwise derive the
 * default mapping and label it so the verifier never presents a guess as fact.
 */
export function expectedQorAddress(evmAddress: string): QorAddress {
  if (LC_QOR1) return { address: LC_QOR1, source: "configured" }
  return { address: evmToQor(evmAddress), source: "derived" }
}
