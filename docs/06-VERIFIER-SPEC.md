# 06 — Two-Lane Verifier Specification

**Purpose:** let anyone check that an LC's EVM state and its Native receipt agree, that
the role signatures are valid, and that disclosed documents are inside the committed
bundle — without trusting the Qlarc web server.

**Route:** `/verify` and `/verify/[id]`
**API:** `GET /api/verify/[id]`
**Mode:** read-only; no private keys, no writes.

---

## 1. What the verifier claims

The verifier may say:

> **Verified on both lanes.** A registered role key signed the action, the disclosed
> documents are inside the committed Merkle root, and the LC contract wrote a matching
> receipt to `qday-receipts` in the same transaction as the state change.

The verifier must not say:

- "The documents are authentic."
- "The goods exist."
- "The bank is solvent."
- "This is legally enforceable."
- "Quantum-proof." Use "quantum-resistant ML-DSA-87 signatures."

The honesty statement is part of the result, not a footnote.

---

## 2. Verification outcomes

| Outcome | Meaning | UI |
|---|---|---|
| `verified` | Every required check passed | Emerald `Verified on both lanes` |
| `partial` | EVM checks passed; Native lane or signature re-check unavailable | Amber `Partially verified` |
| `failed` | Any required check failed | Red `Not verified` |

Required checks:

1. contract state and event sequence;
2. role signature (re-checked from calldata);
3. document inclusion (for disclosed documents);
4. receipt exists;
5. receipt sender is the LC contract's `qor1` address;
6. receipt target is `qday-receipts`;
7. note matches the EVM event;
8. note hash matches `ReceiptAnchored.noteHash`;
9. timestamp matches the EVM block;
10. terminal transfer matches the amount and recipient (for Settled/Refunded).

If the Native lane is down, the result is `partial`, never `verified`. If the PQ
precompile is unavailable for a re-check, the result is `partial`, never `verified`.

---

## 3. Data sources

| Source | Used for | Trust |
|---|---|---|
| EVM RPC `eth_getLogs` | LC events, ERC20 Transfer logs | Trusted for reads; show RPC URL |
| EVM RPC `eth_call` | `getLC`, `getKey`, `keyOwner`, digest views, `pqcVerify` | Trusted for reads |
| EVM RPC `eth_getTransactionByHash` | calldata for signature re-check | Trusted for reads |
| Native REST | `qday-receipts` transactions and notes | Cross-checked against EVM |
| `deployments/testnet.json` | deployment block, contract address, receipts target | Build-time config |
| Explorer | human convenience links | Not proof |

Optional hardening: allow a second EVM RPC and a second Native REST endpoint in env; if
the two disagree, show `partial` and the disagreement. Do not silently pick one.

---

## 4. Address mapping

The LC contract's Native sender is a `qor1...` address. The verifier must confirm the
Native receipt came from that address, not from an arbitrary wallet.

### 4.1 Derivation

Default: Bech32-encode the 20-byte EVM address with HRP `qor`:

```ts
import { bech32 } from "bech32";

export function evmToQor(evmAddress: `0x${string}`): string {
  const bytes = Buffer.from(evmAddress.slice(2), "hex");
  return bech32.encode("qor", bech32.toWords(bytes));
}
```

### 4.2 Spike S4

QoreChain may use a different EVM↔Native mapping (for example, a hash-derived account or
a registry). Confirm on Diana:

1. Deploy a tiny contract that calls `qday-receipts`.
2. Find the Native transaction.
3. Compare its sender to `evmToQor(contractAddress)`.
4. If they differ, record the actual mapping and implement it in `lib/qor.ts`.

If the mapping cannot be derived, the verifier must not claim `verified`; it may show the
observed sender and require an allowlisted mapping from `deployments/testnet.json`
(`lcQorAddress`). A manually recorded address is acceptable for the hackathon **only if**
the deployment script records it and the verifier labels it `Configured sender`.

### 4.3 Sender check

```text
nativeTx.sender == expectedQorAddress
```

If false: `failed`, detail `Native receipt sender does not match the LC contract`.

---

## 5. Verification algorithm

### 5.1 Load

1. Parse `id` from the route (`1`, `LC-0001`, or a `/lc/1` URL).
2. Read `lcCount`; if `id < 1 || id > count`, return `LCNotFound`.
3. `getLC(id)` at the latest block. Record `evmBlock`.
4. `eth_getLogs` for the contract from `deploymentBlock` to latest, filtered by `lcId`
   where indexed. If the RPC limits block ranges, chunk in 10,000-block windows.
5. Fetch Native receipts for this LC (see §6). Record `nativeHeight`.
6. Fetch each relevant transaction's calldata (create, accept, present, approve,
   discrepancy, resolve).

### 5.2 Check contract state

- `state != None`.
- The state is one of the six known values.
- The event sequence is a valid path:
  - `Created` → `Accepted` → `Presented` → (`Settled` | `Discrepant` → (`Settled` |
    `Refunded`)) or `Created`/`Accepted` → `Refunded`.
- `Presented` has `docsRoot != 0`, `documentCount > 0`.
- `Discrepant` has `discrepancyBy != 0`, `reasonHash != 0`.
- `Settled`/`Refunded` is terminal; no later state event.
- Exactly one terminal event.

If any fail: `failed` with the first inconsistency and the two events involved.

### 5.3 Check role signatures

For each action event, map to its transaction and function:

| Event | Function | Signatures |
|---|---|---|
| `LCDCreated` | `createLC` | applicant + issuing bank |
| `LCAccepted` | `acceptLC` | beneficiary |
| `DocumentsPresented` | `presentDocuments` | beneficiary |
| `DocumentsApproved` | `approveDocuments` | one bank |
| `DiscrepancyRaised` | `raiseDiscrepancy` | one bank |
| `DiscrepancyResolved` | `resolveDiscrepancy` | arbitrator |
| `LCSettled` from approvals | `approveDocuments` | second bank |
| `LCSettled` from silence | `claimBankSilence` | none |
| `LCRefunded` from expiry | `claimExpiry` | none |
| `LCRefunded` from timeout | `claimArbitrationTimeout` | none |

Steps for each signature:

1. `tx = eth_getTransactionByHash(txHash)`; get `tx.input`.
2. Decode with the contract ABI (`decodeFunctionData` in viem). If decoding fails, mark
   `partial` with `Calldata unavailable`.
3. Recompute the digest by calling the contract view at the tx block:
   - `digestCreate(req)`
   - `digestAccept(lcId)`
   - `digestPresent(lcId, docsRoot, documentCount, disclosed)`
   - `digestApprove(lcId)`
   - `digestDiscrepancy(lcId, reasonHash)`
   - `digestResolve(lcId, outcome, resolutionHash)`
   Using the view avoids duplicating ABI encoding in the verifier.
4. Extract `PQSignature { pubkey, signature }` from the decoded args.
5. `pubkeyHash = keccak256(pubkey)`.
6. `signer = keyOwner(pubkeyHash)` at the tx block. If zero, `failed` `KeyNotRegistered`.
7. Check `signer` is the expected role for that action:
   - create: applicant and issuing bank (two signatures);
   - accept/present: beneficiary;
   - approve/discrepancy: issuing or advising;
   - resolve: arbitrator.
8. `ok = pqcVerify(pubkey, signature, digest)` via `eth_call` to `0x...0a01`.
9. If `ok == false`, `failed` `InvalidSignature`.
10. If the precompile call itself fails, `partial` `PQ precompile unavailable`; do not
    claim verified.

Historical key note: `keyOwner` must be read at the action's block, not the latest block.
If the RPC is not an archive node, the call may fail. In that case, read the latest key
and show `Key checked at latest block; historical state unavailable` as `partial`.

### 5.4 Check document inclusion

If `DocumentsPresented` exists:

1. Decode `presentDocuments` calldata:
   - `docsRoot`, `documentCount`, `disclosed[]`, `sig`.
2. Check `docsRoot == event.docsRoot`, `documentCount == event.documentCount`.
3. For each `disclosed[i]`:
   - `d.treeSize == documentCount`;
   - `d.index < documentCount`;
   - `d.contentHash != 0`;
   - `d.docType <= 7`, `d.issuerRole <= 5`;
   - `d.issuedAt <= presentation block timestamp`;
   - `Merkle.verify(docsRoot, Merkle.leafHash(lcId, d), d.proof)`.
4. Compare each `DocumentVerified` event to the corresponding disclosure:
   - event `index`, `contentHash`, `docType`, `issuerRole`, `issuedAt` must match.
5. If `disclosed.length == 0`, check `documentCount > 0` and `docsRoot != 0`; the check
   passes with detail `Bundle committed; no documents disclosed`.
6. If calldata is unavailable, verify only the root and event count; mark `partial`.

This proves the disclosed document is in the committed root. It does **not** prove the
file is genuine; if a fixture file is available, hash it and show `File hash matches` as a
separate, clearly labelled check.

### 5.5 Check receipts

For each `ReceiptAnchored` event:

1. `note = event.note`; `noteHash = event.noteHash`.
2. `keccak256(bytes(note)) == noteHash`; else `failed`.
3. Parse the note with the canonical parser; reject invalid.
4. Expected fields:
   - `lcId == event.lcId`;
   - `event == event.eventCode`;
   - `state == stateCode(event state at that block)`;
   - `amount == lc.amount`;
   - `root8 == first 8 hex chars of the context root` (see table in `04-ENCODING`);
   - `timestamp == block.timestamp` of the EVM event.
5. Find a Native receipt with the exact `note` string. If none, `failed` `Receipt missing`.
6. Check `native.sender == expectedQorAddress`; else `failed`.
7. Check `native.target == qday-receipts`; else `failed`.
8. Check `native.note == note`; exact string.
9. If multiple Native receipts match, require the one with the same note and a timestamp
   within the EVM block time ±120 seconds; if still ambiguous, `partial`.

For a transaction with two `ReceiptAnchored` events (`APPR` + `SETL`), verify both notes.
The Native lane may contain one transaction with two messages or two transactions; handle
both.

### 5.6 Check the terminal transfer

For `Settled`:

- Find an ERC20 `Transfer` log in the settlement transaction where:
  - `from == LC contract`;
  - `to == beneficiary`;
  - `value == lc.amount`.
- If no match: `failed` `Settlement transfer not found`.
- If the token is fee-on-transfer, the contract would have reverted; a mismatch here is a
  serious inconsistency.

For `Refunded`:

- `from == LC contract`, `to == applicant`, `value == lc.amount`.

If the terminal event came from arbitration `RESL`, the same tx must contain the transfer.

### 5.7 Optional checks

- `pqcKeyStatus` for each role: show `registered`, `algorithmId`, `possessionProven`.
  This is informational; the contract's possession signature is the hard check.
- Contract source verification on the explorer: show a link; do not block verification.
- `termsHash` match: if the terms JSON is provided, hash it and compare; show
  `Terms hash matches` or `Terms hash mismatch`.
- Document file hash: if a fixture file is provided, hash raw bytes and compare to the
  `contentHash`; show separately from inclusion.

---

## 6. Native receipt lookup

### 6.1 Preferred: `qday-receipts` query

If the contract supports querying by sender/index:

1. Query `count` for the LC contract's `qor1` address.
2. Iterate receipts (or query `latest` and walk back).
3. Parse each `note`; match `QLARC1|<lcId>|`.
4. Stop when all `ReceiptAnchored` notes for the LC are found or the scan limit is
   reached.

Spike S4 records the exact query JSON and response shape. Do not hardcode a guessed
schema; put it behind `lib/receipts-source.ts` with an interface:

```ts
interface ReceiptSource {
  byLcId(lcId: bigint): Promise<Receipt[]>;
  byNote(note: string): Promise<Receipt | null>;
}
```

### 6.2 Fallback: REST transaction scan

If queries are unavailable:

1. Fetch transactions to the `qday-receipts` contract from the LC's `qor1` address.
2. Parse `MsgExecuteContract` (or the QoreChain equivalent) messages.
3. Decode the `record` payload JSON; extract `note`.
4. Match exact note strings.
5. Record the Native tx hash, height, sender, target.

For five LCs, this is small. Cache the scan for 30 seconds. If the REST endpoint paginates,
follow `pagination.next_key`.

### 6.3 Fallback: local index

If neither query nor REST filtering works, fetch the latest N transactions to the
receipts contract and index them in memory. N = 500 for the demo. Label the result
`Indexed from recent transactions`; if a note is older than the window, `partial`.

### 6.4 No receipt

If no Native receipt is found, the result is `failed` `Receipt missing`. Never mark
`verified` based only on the EVM event. The EVM event is a claim; the Native receipt is
the second lane.

---

## 7. Signature re-check details

### 7.1 Decoding

Use the ABI in `dashboard/lib/contract.ts`. The relevant function signatures:

```solidity
createLC((address,address,address,address,address,uint256,uint64,uint64,bytes32,uint256),(bytes,bytes),(bytes,bytes))
acceptLC(uint64,(bytes,bytes))
presentDocuments(uint64,bytes32,uint32,((uint32,uint32,uint8,bytes32,uint8,uint64,bytes32[])[]),(bytes,bytes))
approveDocuments(uint64,(bytes,bytes))
raiseDiscrepancy(uint64,bytes32,(bytes,bytes))
resolveDiscrepancy(uint64,uint8,bytes32,(bytes,bytes))
```

`viem` decodes tuples into objects/arrays. Be explicit about the order; do not rely on
object key names for tuple arrays.

### 7.2 Digest views

Call the contract at the transaction's block:

```ts
const digest = await client.readContract({
  address: LC_ADDRESS,
  abi: LC_ABI,
  functionName: "digestPresent",
  args: [lcId, docsRoot, documentCount, disclosed],
  blockNumber: tx.blockNumber,
});
```

If the block is pruned, fall back to local encoding and compare to the golden vector; mark
`partial` if the local encoding differs from the contract's current ABI.

### 7.3 Precompile call

```ts
const ok = await client.readContract({
  address: PQC_VERIFY,
  abi: IQorePQC_ABI,
  functionName: "verify",
  args: [pubkey, signature, digest],
});
```

- `digest` is a 32-byte hex string; do not convert it to UTF-8.
- If the call reverts, try a raw `eth_call` with `encodeFunctionData`.
- If the precompile returns `false`, the signature is invalid.
- If the precompile is unreachable, `partial`.

### 7.4 Key at the action block

```ts
const owner = await client.readContract({
  address: LC_ADDRESS,
  abi: LC_ABI,
  functionName: "keyOwner",
  args: [keccak256(pubkey)],
  blockNumber: tx.blockNumber,
});
```

If `owner` is zero, the key was not registered at that block. If the key was rotated
later, this still returns the historical owner (archive node required). If archive reads
are unavailable, use the latest owner and label the check `Current key` + `partial`.

---

## 8. API response

```ts
type VerificationResult = {
  lcId: string;
  status: "verified" | "partial" | "failed";
  verified: boolean;
  summary: string;
  checkedAt: number;
  evm: {
    chainId: number;
    block: number;
    contract: `0x${string}`;
    rpc: string;
  };
  native: {
    height: number;
    rest: string;
    receiptsTarget: string;
    lcQorAddress: string;
  };
  checks: VerificationCheck[];
  signature: {
    checked: boolean;
    actions: Array<{
      action: string;
      txHash: `0x${string}`;
      signer: `0x${string}`;
      expectedRole: string;
      digest: `0x${string}`;
      valid: boolean;
      block: number;
    }>;
  };
  documents: {
    root: `0x${string}`;
    count: number;
    disclosed: number;
    verified: number;
    items: Array<{
      index: number;
      contentHash: `0x${string}`;
      proofValid: boolean;
      fileHashMatches?: boolean;
    }>;
  };
  receipts: Receipt[];
  honesty: string;
};
```

`checks` is the primary UI contract. `signature`, `documents`, and `receipts` are
expandable details.

Check IDs and labels:

| ID | Label | Required |
|---|---|---|
| `state` | Contract state | yes |
| `sequence` | Event sequence | yes |
| `signature` | Role signature | yes |
| `documents` | Document inclusion | yes |
| `receipt-exists` | Receipt exists | yes |
| `receipt-sender` | Receipt sender | yes |
| `receipt-target` | Receipt target | yes |
| `note-match` | Note matches event | yes |
| `note-hash` | Note hash | yes |
| `timestamp` | Timestamp matches | yes |
| `transfer` | Terminal transfer | yes for terminal |
| `pq-key` | PQ key status | optional |
| `terms` | Terms hash | optional |
| `file-hash` | Document file hash | optional |

---

## 9. UI specification

### 9.1 Input

- Label `LC ID or share link`.
- Accept `1`, `LC-0001`, `https://.../lc/1`, `https://.../verify/1`.
- Button `Verify on both lanes`.
- Recent chips: `LC-0001` … `LC-0005`.
- Helper: `Read-only. No wallet needed.`

### 9.2 Result header

- Status icon + `Verified on both lanes` / `Partially verified` / `Not verified`.
- Subline: `LC-0001 · 1,000.00 fUSD · Settled`.
- Meta: EVM block, Native height, checked at, RPC host.
- `Share` copies `/verify/1`.
- `Re-run` button.

### 9.3 Checks

Each row:

- status icon: emerald check, amber minus, red x, slate skip;
- label;
- one-line detail;
- expand chevron.

Expanded:

- expected vs actual (mono, copy);
- tx hash link;
- block number;
- raw JSON.

Order: state, sequence, signature, documents, receipt exists, sender, target, note match,
note hash, timestamp, transfer, optional checks.

### 9.4 Diff view

For a note mismatch:

- expected note (from EVM event) and actual note (from Native receipt) side by side;
- character-level highlight of the first difference;
- copy buttons;
- `The Native receipt does not match the EVM event. Do not trust this LC.`

### 9.5 Proof panel

- `What this proves`: four bullets.
- `What this does not prove`: three bullets.
- `Raw data`: JSON download.

### 9.6 Honesty statement

Use exactly:

> Qlarc verifies that a registered role key signed a specific digest, that disclosed
> documents are inside the committed Merkle root, and that a matching receipt was written
> to `qday-receipts` by the LC contract. It does not verify that the off-chain documents
> are genuine, that the goods exist, or that a bank is solvent. This is not a legal
> opinion.

---

## 10. Failure modes and display

| Failure | Status | Display |
|---|---|---|
| LC does not exist | failed | `LC-9999 does not exist on this contract.` |
| EVM RPC unreachable | partial | `EVM lane unavailable. Showing cached data from block N.` |
| Native REST unreachable | partial | `Native lane unavailable. EVM state shown; receipt not verified.` |
| Receipt missing | failed | `EVM state says settled, but no Native receipt was found.` |
| Note mismatch | failed | Diff view + red banner |
| Wrong sender | failed | `Receipt came from a different qor1 address.` |
| Wrong target | failed | `Receipt was written to a different contract.` |
| Signature invalid | failed | `The PQ signature did not verify for this action.` |
| Precompile unavailable | partial | `Signature re-check unavailable; the contract verified it at tx time.` |
| Proof invalid | failed | `A disclosed document is not inside the committed root.` |
| Transfer missing | failed | `No matching fUSD transfer in the settlement transaction.` |
| Ambiguous receipt | partial | `Multiple receipts match; showing the closest.` |
| Old key after rotation | pass/fail per block | `Key was valid at block N; current key is different.` |

Never hide a failure behind a green summary. If any required check fails, the summary is
red even if nine other checks pass.

---

## 11. Caching and performance

- Cache a verification result for 30 seconds, keyed by `lcId + latestBlock + nativeHeight`.
- `eth_getLogs` chunk size: 10,000 blocks; back off on RPC errors.
- Parallelise independent fetches:
  - EVM LC + logs + Native receipts + tx calldata.
- Do not re-fetch all logs for every check; fetch once per request.
- For the dashboard list, verify only the summary (state + receipt count); full
  verification runs on the LC/verify page.
- Target: <2s cached, <5s cold for five LCs.

---

## 12. Security considerations

1. **RPC trust.** A malicious RPC can lie about logs and state. Show the RPC URL; allow a
   second endpoint; if endpoints disagree, `partial`.
2. **Native REST trust.** A malicious REST endpoint can hide or fake a receipt. Cross-check
   the note hash and sender; optionally query a second endpoint.
3. **Explorer links are not proof.** They are convenience. The checks use raw RPC data.
4. **No server database.** The verifier reads the chain every time (with a short cache).
   There is no Qlarc-controlled copy that can diverge.
5. **No private keys.** The verifier never signs.
6. **Reorgs.** Wait for 5 EVM confirmations and 5 Native blocks before marking a fresh
   result `verified`; show `Confirming` otherwise.
7. **Calldata availability.** Some RPCs prune old transactions. If calldata is missing,
   `partial`, not `verified`.
8. **Signature context.** If the PQ precompile uses a context string, the verifier must
   pass the same context. Record it in Spike S1.
9. **Key rotation.** Historical checks need archive state. If unavailable, label
   `Current key` and `partial`.
10. **Receipt replay.** A valid receipt from another LC must not match because the note
    includes the LC ID. A receipt from another contract must not match because the sender
    check fails.

---

## 13. Test vectors for the verifier

Create fixtures in `fixtures/verify/`:

| Fixture | Expected |
|---|---|
| `valid-settled.json` | `verified`, all checks pass |
| `valid-discrepant-refund.json` | `verified`, RESL refund path |
| `missing-receipt.json` | `failed`, receipt exists |
| `note-tampered.json` | `failed`, note hash/match |
| `wrong-sender.json` | `failed`, sender |
| `wrong-target.json` | `failed`, target |
| `invalid-proof.json` | `failed`, documents |
| `invalid-signature.json` | `failed`, signature |
| `expired-partial.json` | `partial`, Native unavailable |
| `old-key.json` | historical pass, current key differs |

The UI must render each fixture without crashing and with the correct status.

---

## 14. Verifier definition of done

- [ ] A judge can enter `1` and see a result without a wallet.
- [ ] Every `ReceiptAnchored` event is paired with a Native receipt or marked missing.
- [ ] The note is parsed, not string-compared only.
- [ ] The PQ signature is re-checked from calldata, not trusted from an event.
- [ ] The signer is checked against the LC role at the action block.
- [ ] Disclosed document proofs are recomputed, not trusted from an event.
- [ ] The terminal fUSD transfer is checked.
- [ ] A tampered fixture visibly fails with a diff.
- [ ] A Native outage yields `partial`, never `verified`.
- [ ] The honesty statement is always visible.
- [ ] The result is shareable at `/verify/[id]`.
- [ ] The verifier works on mobile at 360px.
