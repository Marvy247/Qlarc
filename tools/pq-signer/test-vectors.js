// Cross-language check: recompute the golden vectors with viem and compare.
// Run: node test-vectors.js
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { encodeAbiParameters, keccak256, stringToBytes, hexToBytes } from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(
  readFileSync(join(here, "../../fixtures/golden/encoding.json"), "utf8"),
);

let pass = 0;
const fail = [];
function eq(label, got, want) {
  if (String(got).toLowerCase() === String(want).toLowerCase()) pass++;
  else fail.push(`${label}\n  got  ${got}\n  want ${want}`);
}

const b = (s) => (s.startsWith("0x") ? s : "0x" + s);
const k = (s) => keccak256(stringToBytes(s));

eq("termsHash", k(golden.terms.termsJson), golden.terms.termsHash);

// Leaves and nodes
for (const d of golden.documents.docs) {
  const text = [
    "QLARC-DOC", "1", String(golden.lcId), String(d.index), String(d.treeSize),
    String(d.docType), d.contentHash.slice(2), String(d.issuerRole), String(d.issuedAt),
  ].join("|");
  eq(`leafHash[${d.index}]`, k(text), d.leafHash);
  eq(
    `leafNode[${d.index}]`,
    keccak256(("0x00" + d.leafHash.slice(2))),
    d.leafNode,
  );
}

// Notes
const roots = {
  CREA: golden.terms.termsHash,
  ACCP: "0x" + "00".repeat(32),
  PRES: golden.documents.docsRoot,
  APPR: golden.documents.docsRoot,
  DISC: "0x856a173ebe8ca36d37e450028189c8e39fd3cca779d6604e7960f656e1449499",
  RESL: "0x25276c1cfeb714768f19e4b95358d8071efc5d294189b46a67fd35c2309c79af",
  SETL: golden.documents.docsRoot,
  EXPR: "0x" + "00".repeat(32),
  SILN: golden.documents.docsRoot,
  TOUT: "0x" + "00".repeat(32),
};
for (const n of golden.notes) {
  const root8 = roots[n.event].slice(2, 10);
  const note = `QLARC1|${golden.lcId}|${n.event}|${n.state}|${golden.amount}|${root8}|${golden.timestamp}`;
  eq(`note ${n.event}/${n.state}`, note, n.note);
  eq(`noteHash ${n.event}/${n.state}`, k(note), n.hash);
}

// Digests
const domain = k("QLARC_ACTION_V1");
const actionDigest = (action, lcId, payloadHash) =>
  keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" }, { type: "uint256" }, { type: "address" },
        { type: "bytes32" }, { type: "uint64" }, { type: "bytes32" },
      ],
      [domain, BigInt(golden.chainId), golden.contract, action, BigInt(lcId), payloadHash],
    ),
  );

const createPayload = keccak256(
  encodeAbiParameters(
    [
      { type: "address" }, { type: "address" }, { type: "address" },
      { type: "address" }, { type: "address" }, { type: "uint256" },
      { type: "uint64" }, { type: "uint64" }, { type: "bytes32" }, { type: "uint256" },
    ],
    [
      golden.applicant, golden.beneficiary, golden.issuingBank, golden.advisingBank,
      golden.arbitrator, BigInt(golden.amount), BigInt(golden.expiry),
      BigInt(golden.arbitrationDeadline), golden.terms.termsHash, BigInt(golden.nonce),
    ],
  ),
);
eq("createPayloadHash", createPayload, golden.digests.createPayloadHash);
eq(
  "createDigest",
  actionDigest(k("QLARC_CREATE_V1"), 0, createPayload),
  golden.digests.createDigest,
);

const acceptPayload = keccak256(
  encodeAbiParameters(
    [{ type: "uint64" }, { type: "address" }],
    [BigInt(golden.lcId), golden.beneficiary],
  ),
);
eq("acceptPayloadHash", acceptPayload, golden.digests.acceptPayloadHash);
eq(
  "acceptDigest",
  actionDigest(k("QLARC_ACCEPT_V1"), golden.lcId, acceptPayload),
  golden.digests.acceptDigest,
);

const disclosureHash = keccak256(
  encodeAbiParameters(
    [
      {
        type: "tuple[]",
        components: [
          { name: "index", type: "uint32" },
          { name: "treeSize", type: "uint32" },
          { name: "docType", type: "uint8" },
          { name: "contentHash", type: "bytes32" },
          { name: "issuerRole", type: "uint8" },
          { name: "issuedAt", type: "uint64" },
          { name: "proof", type: "bytes32[]" },
        ],
      },
    ],
    [
      golden.documents.docs.map((d) => ({
        index: d.index,
        treeSize: d.treeSize,
        docType: d.docType,
        contentHash: d.contentHash,
        issuerRole: d.issuerRole,
        issuedAt: BigInt(d.issuedAt),
        proof: d.proof,
      })),
    ],
  ),
);
eq("disclosureHash", disclosureHash, golden.documents.disclosureHash);

const presentPayload = keccak256(
  encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }, { type: "uint32" }, { type: "bytes32" }],
    [BigInt(golden.lcId), golden.documents.docsRoot, golden.documents.documentCount, disclosureHash],
  ),
);
eq("presentPayloadHash", presentPayload, golden.digests.presentPayloadHash);
eq(
  "presentDigest",
  actionDigest(k("QLARC_PRESENT_V1"), golden.lcId, presentPayload),
  golden.digests.presentDigest,
);

const docsRoot = golden.documents.docsRoot;
const approvePayload = keccak256(
  encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }, { type: "uint8" }],
    [BigInt(golden.lcId), docsRoot, 1],
  ),
);
eq("approvePayloadHash", approvePayload, golden.digests.approvePayloadHash);
eq(
  "approveDigest",
  actionDigest(k("QLARC_APPROVE_V1"), golden.lcId, approvePayload),
  golden.digests.approveDigest,
);

const reasonHash = k("late shipment");
const discrepancyPayload = keccak256(
  encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }, { type: "bytes32" }],
    [BigInt(golden.lcId), docsRoot, reasonHash],
  ),
);
eq("discrepancyPayloadHash", discrepancyPayload, golden.digests.discrepancyPayloadHash);
eq(
  "discrepancyDigest",
  actionDigest(k("QLARC_DISCREPANCY_V1"), golden.lcId, discrepancyPayload),
  golden.digests.discrepancyDigest,
);

const resolutionHash = k("resolution: pay after corrected B/L");
const resolvePayload = keccak256(
  encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }, { type: "uint8" }, { type: "bytes32" }],
    [BigInt(golden.lcId), docsRoot, 1, resolutionHash],
  ),
);
eq("resolvePayloadHash", resolvePayload, golden.digests.resolvePayloadHash);
eq(
  "resolveDigest",
  actionDigest(k("QLARC_RESOLVE_V1"), golden.lcId, resolvePayload),
  golden.digests.resolveDigest,
);

// Key digests
const keyDomain = k("QLARC_KEY_POSSESSION_V1");
const keyPossession = keccak256(
  encodeAbiParameters(
    [
      { type: "bytes32" }, { type: "uint256" }, { type: "address" },
      { type: "address" }, { type: "bytes32" }, { type: "uint64" },
    ],
    [
      keyDomain, BigInt(golden.chainId), golden.contract,
      "0x00000000000000000000000000000000000000aa", golden.keys.pubkeyHash, 0n,
    ],
  ),
);
// The golden account is not published, so only print for reference.
console.log("keyPossessionDigest(sample account) =", keyPossession);

const rotate = keccak256(
  encodeAbiParameters(
    [
      { type: "bytes32" }, { type: "uint256" }, { type: "address" },
      { type: "bytes32" }, { type: "address" }, { type: "bytes32" },
      { type: "bytes32" }, { type: "uint64" },
    ],
    [
      domain, BigInt(golden.chainId), golden.contract, k("QLARC_ROTATE_KEY_V1"),
      "0x00000000000000000000000000000000000000aa", golden.keys.oldPubkeyHash,
      golden.keys.newPubkeyHash, BigInt(golden.keys.newVersion),
    ],
  ),
);
console.log("keyRotationDigest(sample account) =", rotate);

if (fail.length === 0) {
  console.log(`\nAll ${pass} golden vectors match.`);
} else {
  console.error(`\n${pass} matched, ${fail.length} failed:`);
  for (const f of fail) console.error(f);
  process.exit(1);
}
