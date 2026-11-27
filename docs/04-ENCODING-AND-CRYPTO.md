# 04 — Canonical Encoding and Cryptography

**Purpose:** define every byte that is signed, hashed, or written to the Native lane, so
the contract, the signer, the web app, and the verifier cannot disagree.

**Rule:** if it is not in this document, it is not canonical. Do not invent a second
encoding in the frontend.

---

## 1. Canonical principles

1. **ASCII only** for notes and leaves. No Unicode, no smart quotes, no whitespace.
2. **UTF-8** is used only for the terms JSON; the demo terms are ASCII so UTF-8 and
   ASCII bytes are identical.
3. **Lowercase hex** for addresses and hashes, with `0x` only where specified.
4. **No leading zeros** for decimal integers, except the single character `0`.
5. **Fixed field order.** Do not sort JSON keys at runtime; use the exact order below.
6. **No trailing newline** in the terms JSON or any canonical string unless explicitly
   included in the fixture bytes.
7. **`keccak256`** is Ethereum Keccak-256, not NIST SHA3-256.
8. **ABI encoding** uses Solidity `abi.encode`, never `abi.encodePacked`, for action
   digests and payload hashes. Packed encoding is used only for the Merkle node prefix
   and the receipt JSON bytes, where the layout is fixed.

---

## 2. Terms document

The contract stores only `termsHash`. The full terms JSON is kept off-chain (in the demo,
under `fixtures/terms/`). The applicant and issuing bank both sign the same hash.

### 2.1 Canonical JSON

- One line, no spaces, no newline.
- Keys in the exact order shown.
- Addresses lowercase, `0x` + 40 hex characters.
- `amount` is a **string** of micro-fUSD (6 decimals), to avoid JSON number precision
  issues.
- `expiry` and `arbitrationDeadline` are JSON numbers (Unix seconds).
- `documents` is an array of document-type codes in the agreed order.
- Strings are JSON-escaped with the standard rules; the demo avoids characters that need
  escaping.

```json
{"version":"QLARC-TERMS-1","applicant":"0x1111111111111111111111111111111111111111","beneficiary":"0x2222222222222222222222222222222222222222","issuingBank":"0x3333333333333333333333333333333333333333","advisingBank":"0x4444444444444444444444444444444444444444","arbitrator":"0x5555555555555555555555555555555555555555","amount":"1000000000","currency":"fUSD","expiry":1767225600,"arbitrationDeadline":1768435200,"goods":"1,000 solar inverters","incoterm":"CIF","documents":["COMM_INV","PACK_LIST","BILL_LADING"]}
```

The line above is **513 bytes** including no trailing newline.

### 2.2 Terms hash

```text
termsHash = keccak256(UTF-8 bytes of the canonical JSON)
```

Golden value for the line above:

```text
0x6d2dc750817e3f8bbe3faab0c3d77b19b509a36e121dbc95835ce455f3a67f24
```

If the JSON changes by one byte, the hash changes. The UI must display the hash and the
JSON side by side and verify they match before signing.

---

## 3. Document leaf

### 3.1 Content hash

```text
contentHash = keccak256(raw bytes of the document file)
```

Hash the file exactly as received. Do not parse and re-save a PDF before hashing. For the
demo fixtures, the files are UTF-8 text with a `.pdf` name; their exact bytes are listed
in §8.

### 3.2 Canonical leaf text

```text
QLARC-DOC|1|<lcId>|<index>|<treeSize>|<docType>|<contentHash>|<issuerRole>|<issuedAt>
```

| Field | Encoding | Rules |
|---|---|---|
| `QLARC-DOC` | literal | uppercase |
| `1` | literal | leaf version |
| `lcId` | decimal | `1..2^64-1`, no leading zeros |
| `index` | decimal | `0..treeSize-1`, no leading zeros except `0` |
| `treeSize` | decimal | `1..1024`, no leading zeros |
| `docType` | decimal | `0..7` (see table) |
| `contentHash` | 64 lowercase hex | no `0x` |
| `issuerRole` | decimal | `0..5` (see table) |
| `issuedAt` | decimal | Unix seconds, `<= block.timestamp` |

Doc types:

| Value | Code | Meaning |
|---:|---|---|
| 0 | `COMM_INV` | Commercial invoice |
| 1 | `PACK_LIST` | Packing list |
| 2 | `BILL_LADING` | Bill of lading |
| 3 | `INS_CERT` | Insurance certificate |
| 4 | `CERT_ORIGIN` | Certificate of origin |
| 5 | `INSP_CERT` | Inspection certificate |
| 6 | `DRAFT` | Draft / bill of exchange |
| 7 | `OTHER` | Other |

Issuer roles:

| Value | Meaning |
|---:|---|
| 0 | Applicant |
| 1 | Beneficiary |
| 2 | Issuing bank |
| 3 | Advising bank |
| 4 | Arbitrator |
| 5 | Third party |

### 3.3 Leaf hash and node

```text
leafHash = keccak256(UTF-8 bytes of canonical leaf text)
leafNode = keccak256(0x00 || leafHash)
```

The `0x00` prefix domain-separates leaves from internal nodes. A leaf hash cannot be
mistaken for a node.

### 3.4 Example

For `lcId = 1`, `index = 0`, `treeSize = 3`, `docType = 0` (commercial invoice),
`contentHash = 0x322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba`,
`issuerRole = 1` (beneficiary), `issuedAt = 1767225600`:

```text
QLARC-DOC|1|1|0|3|0|322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba|1|1767225600
```

```text
leafHash = 0x7064f23ca766655761723f88bba9e51d53bb5955e1258a7b0590a0f58b7a1289
leafNode = 0x00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d
```

---

## 4. Merkle tree

### 4.1 Internal node

```text
node = keccak256(0x01 || min(left, right) || max(left, right))
```

- Sorted pairs make the proof order-independent.
- The `0x01` prefix domain-separates internal nodes from leaves.
- `min`/`max` compare the 32-byte values lexicographically (as unsigned bytes).
- The root is the final node. A single-leaf tree has `root = leafNode`.

### 4.2 Proof

A proof is a bottom-up list of sibling nodes. Verification:

```text
current = leafNode
for sibling in proof:
    current = node(current, sibling)
return current == root
```

The canonical leaf binds `lcId`, `index`, and `treeSize`. A proof from a different LC or
a different tree cannot verify, even if the same document bytes are used.

### 4.3 Three-leaf example

Leaves (in index order):

| Index | File | contentHash | leafHash | leafNode |
|---:|---|---|---|---|
| 0 | `invoice.pdf` | `322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba` | `7064f23ca766655761723f88bba9e51d53bb5955e1258a7b0590a0f58b7a1289` | `00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d` |
| 1 | `packing.pdf` | `a469ada3faf03befaaa631c1be204c1b0a557e97367ec00abed554d9437b76c1` | `b43885beb28dbcb736e59da0bf8ae7c0c6512a12c0108df8943ba869c3fd8b12` | `6f1dbb25330a2d502db314195d73e127fc041e5b80138871e82448f5ef3ba30d` |
| 2 | `bol.pdf` | `9a48c05c5bd820e5399529229d462f917a8a43e0b7efc41e72cf1e5975b36a7d` | `3e723f6700b862002bf982d442f96e1368e345936593c7206d88d67d97a01129` | `1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025` |

Internal node for leaves 0 and 1:

```text
n01 = keccak256(0x01 || min(L0, L1) || max(L0, L1))
    = 0x720dd4977648f2fbde1046415eb5484b70ee538674ab0fe143ac35c4b4c44260
```

Root:

```text
root = keccak256(0x01 || min(n01, L2) || max(n01, L2))
     = 0x45d1e92337b55e447dd5d0154d116a7ffebe0e3d69a221d6054fda38bf144511
```

Proofs:

| Index | Proof (bottom-up) |
|---:|---|
| 0 | `[L1, L2]` = `[6f1dbb..., 1a277e...]` |
| 1 | `[L0, L2]` = `[00514a..., 1a277e...]` |
| 2 | `[n01]` = `[720dd4...]` |

Full values:

```text
proof[0] = [
  0x6f1dbb25330a2d502db314195d73e127fc041e5b80138871e82448f5ef3ba30d,
  0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025
]
proof[1] = [
  0x00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d,
  0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025
]
proof[2] = [
  0x720dd4977648f2fbde1046415eb5484b70ee538674ab0fe143ac35c4b4c44260
]
```

### 4.4 Edge cases

- `treeSize = 1`: proof is empty; `root == leafNode`.
- `treeSize = 2`: proof has one element.
- `treeSize = 3`: one leaf has a one-element proof; two have two-element proofs.
- Maximum `treeSize = 1024`; maximum proof length is 10, but the contract accepts up to
  32 to be future-proof.
- Duplicate document indices are rejected before proof verification.
- A proof with extra elements will produce a different root and fail.
- A proof from a tree with a different `treeSize` fails because `treeSize` is in the leaf.

---

## 5. Receipt note

### 5.1 Canonical format

```text
QLARC1|<lcId>|<event>|<state>|<amount>|<root8>|<timestamp>
```

| Field | Encoding | Rules |
|---|---|---|
| `QLARC1` | literal | note version |
| `lcId` | decimal | `1..2^64-1`, no leading zeros |
| `event` | 4 uppercase letters | see table |
| `state` | 1 uppercase letter | `C A P D S R` |
| `amount` | decimal micro-fUSD | `1..10^15`, no leading zeros |
| `root8` | 8 lowercase hex | first 8 hex chars of the context root, or `00000000` |
| `timestamp` | decimal | Unix seconds, `0..2^64-1`, no leading zeros |

Length must be `<= 140` bytes. With the Qlarc limits (`lcId` uint64, amount ≤1e15,
timestamp uint64), the maximum is 81 bytes; 140 is the external contract limit and is
enforced defensively.

### 5.2 Event and state table

| Event | Meaning | Allowed state(s) | Context root |
|---|---|---|---|
| `CREA` | LC created | `C` | `termsHash` |
| `ACCP` | LC accepted | `A` | `00000000` |
| `PRES` | Documents presented | `P` | `docsRoot` |
| `APPR` | One bank approved | `P` | `docsRoot` |
| `DISC` | Discrepancy raised | `D` | `reasonHash` |
| `RESL` | Arbitrator resolved | `S` or `R` | `resolutionHash` |
| `SETL` | Settled after both approvals | `S` | `docsRoot` |
| `EXPR` | Refunded after expiry | `R` | `00000000` |
| `SILN` | Settled after bank silence | `S` | `docsRoot` |
| `TOUT` | Refunded after arbitration timeout | `R` | `00000000` |

A parser must reject an event/state pair not in this table.

### 5.3 Examples

All examples use `lcId = 1`, `amount = 1000000000` (1,000.00 fUSD), and
`timestamp = 1767225600`.

| Event | State | root8 | Note | keccak256(note) |
|---|---|---|---|---|
| `CREA` | C | `6d2dc750` | `QLARC1|1|CREA|C|1000000000|6d2dc750|1767225600` | `0x962909425711e741863a468a388958bc1883802f0eeaba466c7972f518e804cf` |
| `ACCP` | A | `00000000` | `QLARC1|1|ACCP|A|1000000000|00000000|1767225600` | `0x856447d7082c4dae2ae54e82f2ba0edca0f4fbd94e6f17466d27bb05905b83ec` |
| `PRES` | P | `45d1e923` | `QLARC1|1|PRES|P|1000000000|45d1e923|1767225600` | `0x8eadb2dcdaa11830bfc53c04a7275eb3d4b3dd4b630c89f704e7be787b77b90e` |
| `APPR` | P | `45d1e923` | `QLARC1|1|APPR|P|1000000000|45d1e923|1767225600` | `0x8271a17db0133586795a79c35819c2fa3feefd8368cbce59d2bd34c8b2a8b37c` |
| `DISC` | D | `856a173e` | `QLARC1|1|DISC|D|1000000000|856a173e|1767225600` | `0x6053c4b5712f7a62c980c57c1979d1c840569a507ec4a7642d7ff4cfa23427fc` |
| `RESL` | S | `25276c1c` | `QLARC1|1|RESL|S|1000000000|25276c1c|1767225600` | `0x0f41867987cc5070cb019f065c3b29059ca3ffda055053bbf4a273263f882644` |
| `RESL` | R | `25276c1c` | `QLARC1|1|RESL|R|1000000000|25276c1c|1767225600` | `0xf142baf28bb8b3a209ceb2408db1db879e9241326c8d4d9fec1bd0e2cd3c6aff` |
| `SETL` | S | `45d1e923` | `QLARC1|1|SETL|S|1000000000|45d1e923|1767225600` | `0x61033f9db95ecf67e9a71a2be3a59d35ab546359b410c832952fbcd68971aeb1` |
| `EXPR` | R | `00000000` | `QLARC1|1|EXPR|R|1000000000|00000000|1767225600` | `0xa74f5873fb43b6335efbb5b88b545fd64aff2f98338cd8570d17c2c94f835a8a` |
| `SILN` | S | `45d1e923` | `QLARC1|1|SILN|S|1000000000|45d1e923|1767225600` | `0x84a56753203117f4e235c3cdaf89513d9018226d9a8dda32658ed015a0676334` |
| `TOUT` | R | `00000000` | `QLARC1|1|TOUT|R|1000000000|00000000|1767225600` | `0x33716b606c148015d8d18462a21d266ce066378a9c0406a2c1bc391b3fd45f19` |

### 5.4 CrossVM payload

The payload sent to the CrossVM precompile is exactly:

```json
{"record":{"note":"<note>"}}
```

No spaces, no newline. The note contains only `A-Z`, `a-z`, `0-9`, `|`, `.`, `_`, `-`,
so no JSON escaping is needed. The payload is ASCII bytes.

The precompile call is:

```text
executeCrossVMCall(1, "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8", payload)
```

- `1` = Native VM.
- Target = allowlisted `qday-receipts`.
- Empty/failed return = revert `ReceiptFailed`.

### 5.5 Parser

Reference regular expression (JavaScript):

```js
const NOTE_RE =
  /^QLARC1\|(0|[1-9][0-9]{0,19})\|(CREA|ACCP|PRES|APPR|DISC|RESL|SETL|EXPR|SILN|TOUT)\|([CAPDSR])\|(0|[1-9][0-9]{0,15})\|([0-9a-f]{8})\|(0|[1-9][0-9]{0,19})$/;
```

Additional checks after the regex:

- `lcId >= 1`.
- `amount >= 1 && amount <= 10^15`.
- event/state pair matches §5.2.
- `note.length <= 140`.
- `root8 === "00000000"` or matches the expected context root prefix.

The parser must return a structured object, not a loosely parsed array:

```ts
type ParsedNote = {
  version: "QLARC1";
  lcId: bigint;
  event: "CREA" | "ACCP" | "PRES" | "APPR" | "DISC" | "RESL" | "SETL" | "EXPR" | "SILN" | "TOUT";
  state: "C" | "A" | "P" | "D" | "S" | "R";
  amount: bigint;
  root8: string;
  timestamp: bigint;
  raw: string;
};
```

---

## 6. Action digests

### 6.1 Domain

```solidity
bytes32 constant ACTION_DOMAIN = keccak256("QLARC_ACTION_V1");
```

```text
actionDigest = keccak256(abi.encode(
    ACTION_DOMAIN,      // bytes32
    block.chainid,      // uint256
    address(this),      // address
    action,             // bytes32
    lcId,               // uint64, padded to 32 bytes
    payloadHash         // bytes32
))
```

`abi.encode` is mandatory. `abi.encodePacked` would allow collisions between different
type layouts.

Action constants:

| Action | Value |
|---|---|
| `ACTION_CREATE` | `keccak256("QLARC_CREATE_V1")` = `0xf60e15c002cbf5bc92a2ae1d06b6888bf0a3fae67433982a0acbe448df435b98` |
| `ACTION_ACCEPT` | `keccak256("QLARC_ACCEPT_V1")` = `0x93e651380379485be4a7655738b63d4bbbb769d724e341a3eab5a62865373f05` |
| `ACTION_PRESENT` | `keccak256("QLARC_PRESENT_V1")` = `0xa1bd85db8e41bf6fe2805afdb8b7667f866f060bed1e5eb9b0aa452bec2443a6` |
| `ACTION_APPROVE` | `keccak256("QLARC_APPROVE_V1")` = `0x87e48381a1145e6dae4e8dab696bece407af055159ee8bdf6ec2bedbb94a1d87` |
| `ACTION_DISCREPANCY` | `keccak256("QLARC_DISCREPANCY_V1")` = `0xc721014693a4c1e38a84305b6e1123c5a213390ec1bb9a13ada749003eb88b13` |
| `ACTION_RESOLVE` | `keccak256("QLARC_RESOLVE_V1")` = `0x3f029411530ceb08f241d07182b2ea4b0a9438b7e5ac4a2000ee5ccc8e95b600` |
| `ACTION_ROTATE_KEY` | `keccak256("QLARC_ROTATE_KEY_V1")` = `0x9b67c6d0e8554539244f270c79b6f843aa09535fbc2ed3c7e096ffb700314771` |
| `KEY_DOMAIN` | `keccak256("QLARC_KEY_POSSESSION_V1")` = `0x41e0e8889fe71c7a203b448258ea8d7925c55537f9a45f8381c022f83406a991` |

### 6.2 Payload hashes

```text
create:
  keccak256(abi.encode(
    address applicant,
    address beneficiary,
    address issuingBank,
    address advisingBank,
    address arbitrator,
    uint256 amount,
    uint64 expiry,
    uint64 arbitrationDeadline,
    bytes32 termsHash,
    uint256 nonce
  ))

accept:
  keccak256(abi.encode(uint64 lcId, address beneficiary))

present:
  keccak256(abi.encode(
    uint64 lcId,
    bytes32 docsRoot,
    uint32 documentCount,
    bytes32 disclosureHash
  ))

approve:
  keccak256(abi.encode(uint64 lcId, bytes32 docsRoot, uint8 decision))  // decision = 1

discrepancy:
  keccak256(abi.encode(uint64 lcId, bytes32 docsRoot, bytes32 reasonHash))

resolve:
  keccak256(abi.encode(
    uint64 lcId,
    bytes32 docsRoot,
    uint8 outcome,          // 1 = Pay, 2 = Refund
    bytes32 resolutionHash
  ))
```

`disclosureHash` is:

```text
keccak256(abi.encode(DocumentDisclosure[] disclosed))
```

where `DocumentDisclosure` is:

```text
(uint32 index, uint32 treeSize, uint8 docType, bytes32 contentHash,
 uint8 issuerRole, uint64 issuedAt, bytes32[] proof)
```

The array order is the order submitted. Changing the order changes the hash and
invalidates the signature.

### 6.3 Create nonce

`CreateRequest.nonce` is the applicant's current `createNonce(applicant)`. It is included
in the payload hash and incremented on success. A replayed create with the same nonce
reverts `InvalidNonce`. The nonce is not a general replay mechanism for other actions;
their state checks provide that.

### 6.4 Key digests

```text
keyPossessionDigest = keccak256(abi.encode(
    KEY_DOMAIN,             // bytes32
    block.chainid,          // uint256
    address(this),          // address
    account,                // address
    pubkeyHash,             // bytes32
    version                 // uint64
))

keyRotationDigest = keccak256(abi.encode(
    ACTION_DOMAIN,          // bytes32
    block.chainid,          // uint256
    address(this),          // address
    ACTION_ROTATE_KEY,      // bytes32
    account,                // address
    oldHash,                // bytes32
    newHash,                // bytes32
    newVersion              // uint64
))
```

The possession signature proves control of the new key. The rotation signature proves
control of the old key. Both are required.

---

## 7. PQ signature envelope

### 7.1 Parameters

| Item | Value |
|---|---|
| Algorithm | ML-DSA-87 (FIPS 204, Dilithium5 parameter set) |
| Public key length | 2,592 bytes |
| Signature length | 4,627 bytes |
| Message | the 32-byte action/key digest |
| Signature encoding | raw bytes (not DER) |
| Public key encoding | raw bytes |
| Context string | empty by default; confirm with Spike S1 |

### 7.2 Signing rule

```text
signature = ML-DSA-87.Sign(privateKey, digestBytes)
```

The digest is the message. Do **not** hash it again in the signer. The contract calls:

```solidity
IQorePQC(PQC_VERIFY).pqcVerify(pubkey, signature, digest)
```

If the precompile's ML-DSA implementation uses a non-empty context string, the signer
must use the same context. Record the exact context in `10-RISKS-AND-OPEN-QUESTIONS.md`
after Spike S1. Do not add a custom Qlarc context unless the precompile supports it and
the contract passes it consistently.

### 7.3 Why no nonce for approvals/disputes/resolutions

- `approveDocuments` can be called once per bank; the flag check rejects a replay.
- `raiseDiscrepancy` moves the state to `Discrepant`; a replay reverts `InvalidState`.
- `resolveDiscrepancy` moves the state to a terminal state; a replay reverts.
- `acceptLC` and `presentDocuments` move the state forward; a replay reverts.
- `createLC` uses the applicant nonce because it has no prior LC state to consume.
- All digests include chain ID and contract address, so cross-chain/cross-contract replay
  fails.

---

## 8. Golden vectors

The canonical fixture lives at `fixtures/golden/encoding.json`. The values below are the
source of truth for the Solidity and TypeScript tests.

### 8.1 Inputs

```json
{
  "chainId": 9800,
  "contract": "0x1234567890123456789012345678901234567890",
  "lcId": 1,
  "applicant": "0x1111111111111111111111111111111111111111",
  "beneficiary": "0x2222222222222222222222222222222222222222",
  "issuingBank": "0x3333333333333333333333333333333333333333",
  "advisingBank": "0x4444444444444444444444444444444444444444",
  "arbitrator": "0x5555555555555555555555555555555555555555",
  "amount": "1000000000",
  "expiry": 1767225600,
  "arbitrationDeadline": 1768435200,
  "nonce": 0,
  "timestamp": 1767225600
}
```

### 8.2 Terms

```json
{
  "termsJson": "{\"version\":\"QLARC-TERMS-1\",\"applicant\":\"0x1111111111111111111111111111111111111111\",\"beneficiary\":\"0x2222222222222222222222222222222222222222\",\"issuingBank\":\"0x3333333333333333333333333333333333333333\",\"advisingBank\":\"0x4444444444444444444444444444444444444444\",\"arbitrator\":\"0x5555555555555555555555555555555555555555\",\"amount\":\"1000000000\",\"currency\":\"fUSD\",\"expiry\":1767225600,\"arbitrationDeadline\":1768435200,\"goods\":\"1,000 solar inverters\",\"incoterm\":\"CIF\",\"documents\":[\"COMM_INV\",\"PACK_LIST\",\"BILL_LADING\"]}",
  "termsHash": "0x6d2dc750817e3f8bbe3faab0c3d77b19b509a36e121dbc95835ce455f3a67f24"
}
```

### 8.3 Documents

```json
{
  "documentCount": 3,
  "docs": [
    {
      "index": 0,
      "treeSize": 3,
      "docType": 0,
      "issuerRole": 1,
      "issuedAt": 1767225600,
      "file": "fixtures/docs/invoice.pdf",
      "fileBytesUtf8": "QLARC demo commercial invoice\n",
      "contentHash": "0x322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba",
      "leafText": "QLARC-DOC|1|1|0|3|0|322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba|1|1767225600",
      "leafHash": "0x7064f23ca766655761723f88bba9e51d53bb5955e1258a7b0590a0f58b7a1289",
      "leafNode": "0x00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d",
      "proof": [
        "0x6f1dbb25330a2d502db314195d73e127fc041e5b80138871e82448f5ef3ba30d",
        "0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025"
      ]
    },
    {
      "index": 1,
      "treeSize": 3,
      "docType": 1,
      "issuerRole": 1,
      "issuedAt": 1767225600,
      "file": "fixtures/docs/packing.pdf",
      "fileBytesUtf8": "QLARC demo packing list\n",
      "contentHash": "0xa469ada3faf03befaaa631c1be204c1b0a557e97367ec00abed554d9437b76c1",
      "leafText": "QLARC-DOC|1|1|1|3|1|a469ada3faf03befaaa631c1be204c1b0a557e97367ec00abed554d9437b76c1|1|1767225600",
      "leafHash": "0xb43885beb28dbcb736e59da0bf8ae7c0c6512a12c0108df8943ba869c3fd8b12",
      "leafNode": "0x6f1dbb25330a2d502db314195d73e127fc041e5b80138871e82448f5ef3ba30d",
      "proof": [
        "0x00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d",
        "0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025"
      ]
    },
    {
      "index": 2,
      "treeSize": 3,
      "docType": 2,
      "issuerRole": 1,
      "issuedAt": 1767225600,
      "file": "fixtures/docs/bol.pdf",
      "fileBytesUtf8": "QLARC demo bill of lading\n",
      "contentHash": "0x9a48c05c5bd820e5399529229d462f917a8a43e0b7efc41e72cf1e5975b36a7d",
      "leafText": "QLARC-DOC|1|1|2|3|2|9a48c05c5bd820e5399529229d462f917a8a43e0b7efc41e72cf1e5975b36a7d|1|1767225600",
      "leafHash": "0x3e723f6700b862002bf982d442f96e1368e345936593c7206d88d67d97a01129",
      "leafNode": "0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025",
      "proof": [
        "0x720dd4977648f2fbde1046415eb5484b70ee538674ab0fe143ac35c4b4c44260"
      ]
    }
  ],
  "n01": "0x720dd4977648f2fbde1046415eb5484b70ee538674ab0fe143ac35c4b4c44260",
  "docsRoot": "0x45d1e92337b55e447dd5d0154d116a7ffebe0e3d69a221d6054fda38bf144511",
  "disclosureHash": "0xb31f72d166eb0841453b5cd0e842152c8c0407a3b49f0b805aae06d2ba97e0af"
}
```

### 8.4 Action digests

```json
{
  "createPayloadHash": "0xa9e13bc6152cbc626852bfd9558bfb9faf37054c66580adc04928968fddd058b",
  "createDigest": "0x6a808e207ba3b4be5e65d18a5dbd12dba043f8822efa203fd4d4ac203a3abc4e",
  "acceptPayloadHash": "0x589892b2e661d5aaf70ac5ffe3f590b1da3ad25a75dd986d12ef90e4d0457370",
  "acceptDigest": "0x95319b14532306cf740e41722b0b0728d54c1f28ab088f74eb4bada6ce959825",
  "presentPayloadHash": "0x0ffc0ccdfada57ade0cd5c76291016c90c0bd251e1c7212e1683119a2d24f04e",
  "presentDigest": "0xa037a40526e3377358541528d91de825dd50c443559ddb017deac4d39e511b9b",
  "approvePayloadHash": "0x49567dc3c7ae2e25da766f16330cd183a0085fc8ce7270eeac03819b74600e17",
  "approveDigest": "0xd86ff96e8443340ffbb21382c513050701b0f72ed0d8da62bbd454b99f58a873",
  "discrepancyPayloadHash": "0xd7a8d9026f37a812786e38a3a2528c3ddaf6fbd46f56176163285c2935763f8f",
  "discrepancyDigest": "0x771ce7552d401a5edc85d3dda2c3d82b8ee4662c1ab660f649da0095322ec658",
  "resolvePayloadHash": "0xd94f8f8197df78561ea8046205752beb3d07c67694e7e67f32ecd8a9567c47bf",
  "resolveDigest": "0x212d0bdc9e4871b5dc9f7593e4028806edbee84069fb4fc6e1eb0ed579115c3c"
}
```

Inputs for these vectors:

- `reasonHash = keccak256("late shipment") =
  0x856a173ebe8ca36d37e450028189c8e39fd3cca779d6604e7960f656e1449499`
- `resolutionHash = keccak256("resolution: pay after corrected B/L") =
  0x25276c1cfeb714768f19e4b95358d8071efc5d294189b46a67fd35c2309c79af`
- `outcome = 1` (Pay)
- `approve decision = 1`

### 8.5 Key digests

```json
{
  "pubkeyHash": "0xabababababababababababababababababababababababababababababababab",
  "keyPossessionDigest": "0x02f1ba54e5d6eb81413ea53e1ac1613fa6f317651e28f386273403237afb4d0a",
  "oldPubkeyHash": "0xabababababababababababababababababababababababababababababababab",
  "newPubkeyHash": "0xcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd",
  "newVersion": 2,
  "keyRotationDigest": "0x5715f186e111980fb1a08c594eb224d09d217f9d86d92c8b1741cfcc2736ae3f"
}
```

### 8.6 Notes

```json
{
  "notes": [
    {"event":"CREA","state":"C","note":"QLARC1|1|CREA|C|1000000000|6d2dc750|1767225600","hash":"0x962909425711e741863a468a388958bc1883802f0eeaba466c7972f518e804cf"},
    {"event":"ACCP","state":"A","note":"QLARC1|1|ACCP|A|1000000000|00000000|1767225600","hash":"0x856447d7082c4dae2ae54e82f2ba0edca0f4fbd94e6f17466d27bb05905b83ec"},
    {"event":"PRES","state":"P","note":"QLARC1|1|PRES|P|1000000000|45d1e923|1767225600","hash":"0x8eadb2dcdaa11830bfc53c04a7275eb3d4b3dd4b630c89f704e7be787b77b90e"},
    {"event":"APPR","state":"P","note":"QLARC1|1|APPR|P|1000000000|45d1e923|1767225600","hash":"0x8271a17db0133586795a79c35819c2fa3feefd8368cbce59d2bd34c8b2a8b37c"},
    {"event":"DISC","state":"D","note":"QLARC1|1|DISC|D|1000000000|856a173e|1767225600","hash":"0x6053c4b5712f7a62c980c57c1979d1c840569a507ec4a7642d7ff4cfa23427fc"},
    {"event":"RESL","state":"S","note":"QLARC1|1|RESL|S|1000000000|25276c1c|1767225600","hash":"0x0f41867987cc5070cb019f065c3b29059ca3ffda055053bbf4a273263f882644"},
    {"event":"RESL","state":"R","note":"QLARC1|1|RESL|R|1000000000|25276c1c|1767225600","hash":"0xf142baf28bb8b3a209ceb2408db1db879e9241326c8d4d9fec1bd0e2cd3c6aff"},
    {"event":"SETL","state":"S","note":"QLARC1|1|SETL|S|1000000000|45d1e923|1767225600","hash":"0x61033f9db95ecf67e9a71a2be3a59d35ab546359b410c832952fbcd68971aeb1"},
    {"event":"EXPR","state":"R","note":"QLARC1|1|EXPR|R|1000000000|00000000|1767225600","hash":"0xa74f5873fb43b6335efbb5b88b545fd64aff2f98338cd8570d17c2c94f835a8a"},
    {"event":"SILN","state":"S","note":"QLARC1|1|SILN|S|1000000000|45d1e923|1767225600","hash":"0x84a56753203117f4e235c3cdaf89513d9018226d9a8dda32658ed015a0676334"},
    {"event":"TOUT","state":"R","note":"QLARC1|1|TOUT|R|1000000000|00000000|1767225600","hash":"0x33716b606c148015d8d18462a21d266ce066378a9c0406a2c1bc391b3fd45f19"}
  ]
}
```

---

## 9. Reference implementations

### 9.1 Solidity Merkle leaf

```solidity
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

function leafHash(
    uint64 lcId,
    uint32 index,
    uint32 treeSize,
    uint8 docType,
    bytes32 contentHash,
    uint8 issuerRole,
    uint64 issuedAt
) internal pure returns (bytes32) {
    string memory text = string.concat(
        "QLARC-DOC|1|",
        Strings.toString(lcId),
        "|",
        Strings.toString(index),
        "|",
        Strings.toString(treeSize),
        "|",
        Strings.toString(docType),
        "|",
        _hex32(contentHash),
        "|",
        Strings.toString(issuerRole),
        "|",
        Strings.toString(issuedAt)
    );
    return keccak256(bytes(text));
}
```

`_hex32` must return 64 lowercase hex characters with no `0x`. Use a fixed nibble table:

```solidity
bytes16 constant HEX = "0123456789abcdef";

function _hex32(bytes32 value) internal pure returns (string memory) {
    bytes memory out = new bytes(64);
    for (uint256 i = 0; i < 32; i++) {
        uint8 b = uint8(value[i]);
        out[i * 2] = HEX[b >> 4];
        out[i * 2 + 1] = HEX[b & 0x0f];
    }
    return string(out);
}
```

Do not use `Strings.toHexString(uint256(contentHash), 32)` without stripping `0x`; it
returns a `0x` prefix.

### 9.2 Solidity Merkle verify

```solidity
function verify(bytes32 root, bytes32 leaf, bytes32[] calldata proof)
    internal
    pure
    returns (bool)
{
    if (root == bytes32(0) || leaf == bytes32(0)) return false;
    if (proof.length > 32) return false;
    bytes32 current = keccak256(abi.encodePacked(bytes1(0x00), leaf));
    for (uint256 i = 0; i < proof.length; i++) {
        bytes32 sibling = proof[i];
        if (sibling == bytes32(0)) return false;
        current = current < sibling
            ? keccak256(abi.encodePacked(bytes1(0x01), current, sibling))
            : keccak256(abi.encodePacked(bytes1(0x01), sibling, current));
    }
    return current == root;
}
```

The contract passes `Merkle.leafHash(...)` as `leaf`, not the canonical text.

### 9.3 TypeScript leaf and digest

```ts
import { encodeAbiParameters, keccak256, stringToBytes, type Hex } from "viem";

export function documentLeafText(args: {
  lcId: bigint;
  index: number;
  treeSize: number;
  docType: number;
  contentHash: Hex;
  issuerRole: number;
  issuedAt: bigint;
}): string {
  const hash = args.contentHash.slice(2).toLowerCase();
  return [
    "QLARC-DOC", "1", args.lcId.toString(), String(args.index),
    String(args.treeSize), String(args.docType), hash,
    String(args.issuerRole), args.issuedAt.toString(),
  ].join("|");
}

export function leafHash(args: Parameters<typeof documentLeafText>[0]): Hex {
  return keccak256(stringToBytes(documentLeafText(args)));
}

export function actionDigest(args: {
  chainId: bigint;
  contract: Hex;
  action: Hex;
  lcId: bigint;
  payloadHash: Hex;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" }, { type: "uint256" }, { type: "address" },
        { type: "bytes32" }, { type: "uint64" }, { type: "bytes32" },
      ],
      [
        keccak256(stringToBytes("QLARC_ACTION_V1")),
        args.chainId,
        args.contract,
        args.action,
        args.lcId,
        args.payloadHash,
      ],
    ),
  );
}
```

### 9.4 TypeScript note parser

```ts
const NOTE_RE =
  /^QLARC1\|(0|[1-9][0-9]{0,19})\|(CREA|ACCP|PRES|APPR|DISC|RESL|SETL|EXPR|SILN|TOUT)\|([CAPDSR])\|(0|[1-9][0-9]{0,15})\|([0-9a-f]{8})\|(0|[1-9][0-9]{0,19})$/;

const ALLOWED: Record<string, string[]> = {
  CREA: ["C"], ACCP: ["A"], PRES: ["P"], APPR: ["P"], DISC: ["D"],
  RESL: ["S", "R"], SETL: ["S"], EXPR: ["R"], SILN: ["S"], TOUT: ["R"],
};

export function parseNote(raw: string) {
  if (raw.length > 140) throw new Error("note too long");
  const m = NOTE_RE.exec(raw);
  if (!m) throw new Error("invalid note");
  const [, lcId, event, state, amount, root8, timestamp] = m;
  if (!ALLOWED[event]?.includes(state)) throw new Error("invalid event/state");
  const lc = BigInt(lcId);
  const amt = BigInt(amount);
  if (lc < 1n) throw new Error("invalid lcId");
  if (amt < 1n || amt > 10n ** 15n) throw new Error("invalid amount");
  return {
    version: "QLARC1" as const,
    lcId: lc,
    event,
    state,
    amount: amt,
    root8,
    timestamp: BigInt(timestamp),
    raw,
  };
}
```

---

## 10. Negative vectors

These must fail in both Solidity and TypeScript tests.

| Vector | Expected |
|---|---|
| `QLARC1|01|PRES|P|1|00000000|1` | reject: leading zero lcId |
| `QLARC1|1|PRES|P|01|00000000|1` | reject: leading zero amount |
| `QLARC1|1|PRES|P|1|ABCDEF12|1` | reject: uppercase root |
| `QLARC1|1|PRES|X|1|00000000|1` | reject: invalid state |
| `QLARC1|1|CREA|S|1|00000000|1` | reject: event/state mismatch |
| `QLARC1|1|PRES|P|1|00000000|1|extra` | reject: too many fields |
| `QLARC1|1|PRES|P|0|00000000|1` | reject: zero amount |
| `QLARC1|0|PRES|P|1|00000000|1` | reject: zero lcId |
| 141-byte note | reject: too long |
| leaf with `lcId = 2` | different hash; proof fails |
| leaf with `index = 1` for the index-0 document | different hash; proof fails |
| leaf with `treeSize = 4` | different hash; proof fails |
| leaf with tampered `contentHash` | different hash; proof fails |
| proof from a different tree | fails |
| proof with an extra sibling | fails |
| duplicate `index` in `disclosed` | revert `DuplicateDocument` |
| `issuedAt > block.timestamp` | revert `InvalidIssuedAt` |
| signature over a different `lcId` | `InvalidSignature` |
| signature over a different chain ID | `InvalidSignature` |
| signature over a different contract address | `InvalidSignature` |
| replayed create with the same nonce | `InvalidNonce` |
| old key after rotation | `KeyNotRegistered` |
| zero `docsRoot` | `InvalidRoot` |
| zero `reasonHash` | `InvalidReason` |
| zero `resolutionHash` | `InvalidResolution` |

---

## 11. Cross-language test plan

1. **Solidity:** `test/GoldenVectors.t.sol` reads `fixtures/golden/encoding.json` and
   asserts every hash, leaf, proof, note, and digest.
2. **TypeScript:** `tools/pq-signer/test-vectors.ts` computes the same values with
   `viem` and compares them to the JSON.
3. **Frontend:** `dashboard/lib/receipts.test.ts` parses every note in the JSON and
   rejects every negative vector.
4. **End-to-end:** the verifier fetches a real testnet event, reconstructs the note,
   and compares it to the Native receipt.

If two implementations disagree, the golden JSON wins and both are fixed. Never update
the JSON to match a buggy implementation.

---

## 12. Validation checklist

- [ ] Terms JSON is one line, exact key order, no trailing newline.
- [ ] `termsHash` matches the golden value.
- [ ] Every document hash is over raw file bytes.
- [ ] Leaf text uses decimal ordinals, not names.
- [ ] Leaf hash is over UTF-8 bytes of the leaf text.
- [ ] Leaf node has the `0x00` prefix.
- [ ] Internal nodes have the `0x01` prefix and sorted children.
- [ ] Proofs are bottom-up.
- [ ] `index` and `treeSize` are bound in the leaf.
- [ ] Note fields are ASCII, lowercase where required, no leading zeros.
- [ ] Event/state pair is valid.
- [ ] Note length ≤140.
- [ ] CrossVM payload has no whitespace and no escaping.
- [ ] Action digest uses `abi.encode`, not `encodePacked`.
- [ ] Create digest uses `lcId = 0` and includes the nonce.
- [ ] Signature message is the 32-byte digest, not a hash of it.
- [ ] Key possession and rotation digests include the account and version.
- [ ] Every golden value has a test in Solidity and TypeScript.
