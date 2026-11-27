import { concatHex, keccak256, stringToBytes, type Hex } from "viem"

export type DocumentDisclosure = {
  index: number
  treeSize: number
  docType: number
  contentHash: Hex
  issuerRole: number
  issuedAt: bigint | number
  proof: Hex[]
}

/** Canonical leaf text, byte-for-byte identical to `Merkle.leafHash`. */
export function leafText(lcId: bigint, d: DocumentDisclosure): string {
  return [
    "QLARC-DOC",
    "1",
    lcId.toString(),
    d.index.toString(),
    d.treeSize.toString(),
    d.docType.toString(),
    d.contentHash.slice(2).toLowerCase(),
    d.issuerRole.toString(),
    d.issuedAt.toString(),
  ].join("|")
}

export function leafHash(lcId: bigint, d: DocumentDisclosure): Hex {
  return keccak256(stringToBytes(leafText(lcId, d)))
}

export function leafNode(hash: Hex): Hex {
  return keccak256(concatHex(["0x00", hash]))
}

export function hashPair(a: Hex, b: Hex): Hex {
  const [lo, hi] = a.toLowerCase() <= b.toLowerCase() ? [a, b] : [b, a]
  return keccak256(concatHex(["0x01", lo, hi]))
}

export function verifyProof(root: Hex, leaf: Hex, proof: Hex[]): boolean {
  if (root === zero32 || leaf === zero32) return false
  if (proof.length > 32) return false

  let current = leafNode(leaf)
  for (const sibling of proof) {
    if (sibling === zero32) return false
    current = hashPair(current, sibling)
  }
  return current.toLowerCase() === root.toLowerCase()
}

/**
 * Build the Merkle levels for a set of leaf hashes. The root is the last level's
 * only node. This is used by the demo console to preview a presentation bundle.
 */
export function buildTree(leaves: Hex[]): Hex[][] {
  if (leaves.length === 0) return []
  const levels: Hex[][] = [leaves.map((leaf) => leafNode(leaf))]
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1]
    const next: Hex[] = []
    for (let i = 0; i < current.length; i += 2) {
      next.push(
        i + 1 < current.length ? hashPair(current[i], current[i + 1]) : current[i],
      )
    }
    levels.push(next)
  }
  return levels
}

export function merkleRoot(leaves: Hex[]): Hex {
  const levels = buildTree(leaves)
  if (levels.length === 0) return zero32
  return levels[levels.length - 1][0]
}

export function merkleProof(leaves: Hex[], index: number): Hex[] {
  if (index < 0 || index >= leaves.length) return []
  const levels = buildTree(leaves)
  const proof: Hex[] = []
  let position = index
  for (let level = 0; level < levels.length - 1; level++) {
    const nodes = levels[level]
    const sibling = position ^ 1
    if (sibling < nodes.length) proof.push(nodes[sibling])
    position = Math.floor(position / 2)
  }
  return proof
}

export const zero32 =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as const
