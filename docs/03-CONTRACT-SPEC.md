# 03 — Contract Specification

**Contract:** `src/LetterOfCredit.sol`
**Compiler:** Solidity 0.8.28, `via_ir = true`
**Dependencies:** OpenZeppelin v5.1.0 (`IERC20`, `SafeERC20`, `ReentrancyGuard`)
**Immutability:** no owner, no proxy, no pause, no upgrade, no rescue
**Network:** QoreChain Diana testnet, EVM chain ID 9800

This document is the authoritative behaviour specification. If code and this document
disagree, the code is wrong unless this document is updated first with a written reason.

---

## 1. Constants

```solidity
uint64  constant DECISION_WINDOW          = 5 days;
uint64  constant MIN_ARBITRATION_BUFFER   = 7 days;
uint256 constant MAX_AMOUNT               = 1_000_000_000 * 1e6; // 1e15 micro-fUSD
uint32  constant MAX_DOCUMENTS            = 1_024;
uint32  constant MAX_DISCLOSED            = 32;
uint8   constant MAX_PROOF_LENGTH         = 32;
uint256 constant ML_DSA_87_PUBKEY_LENGTH  = 2_592;
uint256 constant ML_DSA_87_SIG_LENGTH     = 4_627;
uint8   constant TARGET_VM_NATIVE         = 1;
```

Event codes (4 ASCII bytes):

```solidity
bytes4 constant EV_CREATE      = "CREA";
bytes4 constant EV_ACCEPT      = "ACCP";
bytes4 constant EV_PRESENT     = "PRES";
bytes4 constant EV_APPROVE     = "APPR";
bytes4 constant EV_DISCREPANCY = "DISC";
bytes4 constant EV_RESOLVE     = "RESL";
bytes4 constant EV_SETTLE      = "SETL";
bytes4 constant EV_EXPIRY      = "EXPR";
bytes4 constant EV_SILENCE     = "SILN";
bytes4 constant EV_TIMEOUT     = "TOUT";
```

State codes (1 ASCII byte):

```text
C = Created
A = Accepted
P = Presented
D = Discrepant
S = Settled
R = Refunded
```

---

## 2. Enums and structs

```solidity
enum State {
    None,
    Created,
    Accepted,
    Presented,
    Discrepant,
    Settled,
    Refunded
}

enum DocType {
    CommercialInvoice,
    PackingList,
    BillOfLading,
    InsuranceCertificate,
    CertificateOfOrigin,
    InspectionCertificate,
    Draft,
    Other
}

enum IssuerRole {
    Applicant,
    Beneficiary,
    IssuingBank,
    AdvisingBank,
    Arbitrator,
    ThirdParty
}

enum Outcome {
    None,
    Pay,
    Refund
}

enum SettleTrigger {
    BothApproved,
    BankSilence,
    ArbitrationPay
}

enum RefundTrigger {
    Expiry,
    ArbitrationRefund,
    ArbitrationTimeout
}
```

```solidity
struct CreateRequest {
    address applicant;
    address beneficiary;
    address issuingBank;
    address advisingBank;
    address arbitrator;
    uint256 amount;
    uint64  expiry;
    uint64  arbitrationDeadline;
    bytes32 termsHash;
    uint256 nonce;              // applicant's create nonce
}

struct PQSignature {
    bytes pubkey;               // 2,592 bytes, ML-DSA-87
    bytes signature;            // 4,627 bytes, ML-DSA-87
}

struct DocumentDisclosure {
    uint32  index;
    uint32  treeSize;
    uint8   docType;            // DocType ordinal
    bytes32 contentHash;        // keccak256(file bytes)
    uint8   issuerRole;         // IssuerRole ordinal
    uint64  issuedAt;
    bytes32[] proof;            // sorted-pair Merkle proof
}

struct LCView {
    uint64  id;
    address applicant;
    address beneficiary;
    address issuingBank;
    address advisingBank;
    address arbitrator;
    uint256 amount;
    uint64  createdAt;
    uint64  expiry;
    uint64  arbitrationDeadline;
    uint64  presentedAt;
    uint64  decisionDeadline;
    uint64  discrepancyAt;
    uint64  settledAt;
    bytes32 termsHash;
    bytes32 docsRoot;
    bytes32 reasonHash;
    bytes32 resolutionHash;
    address discrepancyBy;
    uint8   state;              // State ordinal
    bool    issuingApproved;
    bool    advisingApproved;
    uint32  documentCount;
    uint32  disclosedCount;
}
```

The internal `LC` struct may pack fields differently. `LCView` is the ABI contract with the
frontend; its field order must not change without updating the ABI and the frontend.

---

## 3. Storage

```solidity
IERC20  private immutable _fUsd;
address private immutable _pqcVerify;
address private immutable _crossVm;
string  private immutable _receiptsTarget;

uint64  private _nextLcId = 1;
mapping(uint64 => LC) private _lcs;
mapping(address => uint256) private _createNonces;

struct PQKey {
    bytes32 pubkeyHash;
    uint64  version;
    uint64  registeredAt;
}
mapping(address => PQKey) private _keys;
mapping(bytes32 => address) private _keyOwner;
```

- `_nextLcId` starts at 1; `lcCount()` returns `_nextLcId - 1`.
- `_keyOwner[pubkeyHash]` is the address that registered the key. It enforces one owner
  per public key and lets a relayer identify the signer from the signature.
- `_createNonces[applicant]` prevents replay of a signed create request.

---

## 4. Constructor

```solidity
constructor(
    address pqcVerify_,
    address crossVm_,
    string memory receiptsTarget_,
    address fUsd_
)
```

Requirements:

- `pqcVerify_ != address(0)`, `crossVm_ != address(0)`, `fUsd_ != address(0)`.
- `bytes(receiptsTarget_).length != 0`.
- `receiptsTarget_` begins with `qor1` (defensive check; the allowlist is enforced by
  QoreChain).
- No other configuration. All values immutable.

The constructor does **not** take `pqcKeyStatus`. The contract's key registry uses a
possession signature verified by `pqcVerify`. The web app queries `pqcKeyStatus`
directly for display; it is not a security dependency of the contract. This avoids
shipping on an unconfirmed address-mapping assumption. See `10-RISKS`.

For transparency, the immutable configuration is exposed through four read-only
getters. They do not change the state machine and cannot mutate anything:

```solidity
function pqcVerify() external view returns (address);
function crossVm() external view returns (address);
function fUsd() external view returns (address);
function receiptsTarget() external view returns (string memory);
```

---

## 5. Key registry

### 5.1 `registerPQKey`

```solidity
function registerPQKey(
    bytes calldata pubkey,
    bytes calldata possessionSig
) external;
```

Behaviour:

1. Reject if `_keys[msg.sender].pubkeyHash != 0` → `KeyAlreadyRegistered`.
2. Reject if `pubkey.length != 2_592` → `InvalidPubkey`.
3. Reject if `possessionSig.length != 4_627` → `InvalidSignature`.
4. `pubkeyHash = keccak256(pubkey)`; reject zero → `InvalidPubkey`.
5. Reject if `_keyOwner[pubkeyHash] != address(0)` → `KeyInUse`.
6. `digest = keyPossessionDigest(msg.sender, pubkeyHash, 0)`.
7. Reject if `!IQorePQC(_pqcVerify).pqcVerify(pubkey, possessionSig, digest)` →
   `InvalidSignature`.
8. Store `_keys[msg.sender] = PQKey(pubkeyHash, 1, uint64(block.timestamp))`.
9. Store `_keyOwner[pubkeyHash] = msg.sender`.
10. Emit `PQKeyRegistered(msg.sender, pubkeyHash, 1)`.

The possession signature is the role's proof that it controls the private key. It is
signed over the key-possession digest, which includes the chain ID, contract address,
the role address, the public-key hash, and the version. It cannot be replayed on another
chain or contract.

### 5.2 `rotatePQKey`

```solidity
function rotatePQKey(
    bytes calldata oldPubkey,
    bytes calldata newPubkey,
    bytes calldata possessionSig,
    bytes calldata oldKeySig
) external;
```

> **Deviation (documented 26 Nov 2026):** `oldPubkey` is an added parameter. The
> contract stores only the old key hash, so it cannot verify `oldKeySig` without the
> old public key. `oldPubkey` is length-checked and must hash to the stored
> `pubkeyHash`; the signature is then verified with `pqcVerify`. This is the only
> API difference from the original draft.

Behaviour:

1. Require an existing key → `KeyNotRegistered`.
2. Validate lengths and hashes as above; require `keccak256(oldPubkey) == storedHash`.
3. Reject if `_keyOwner[newHash] != address(0)` → `KeyInUse`.
4. `newVersion = _keys[msg.sender].version + 1`.
5. `possessionDigest = keyPossessionDigest(msg.sender, newHash, newVersion)`; verify
   `possessionSig`.
6. `rotationDigest = keyRotationDigest(msg.sender, oldHash, newHash, newVersion)`;
   verify `oldKeySig` against the old key.
7. Clear `_keyOwner[oldHash]`; set `_keyOwner[newHash] = msg.sender`.
8. Update `_keys[msg.sender]`.
9. Emit `PQKeyRotated(msg.sender, oldHash, newHash, newVersion)`.

After rotation, signatures made with the old key fail because `_keyOwner[oldHash]` is
zero. A signed action created before rotation but submitted after rotation is rejected.
The UI must warn about this.

### 5.3 `getKey`

```solidity
function getKey(address account)
    external
    view
    returns (bytes32 pubkeyHash, uint64 version, uint64 registeredAt);
```

### 5.4 `keyOwner`

```solidity
function keyOwner(bytes32 pubkeyHash) external view returns (address);
```

---

## 6. LC creation

### 6.1 `createLC`

```solidity
function createLC(
    CreateRequest calldata req,
    PQSignature calldata applicantSig,
    PQSignature calldata issuingSig
) external returns (uint64 lcId);
```

The caller may be anyone (a relayer). Authority comes from the two signatures.

Validation, in order:

1. `nonReentrant`.
2. All five addresses non-zero → `ZeroAddress`.
3. All five addresses distinct → `DuplicateRole`.
4. `req.amount > 0 && req.amount <= MAX_AMOUNT` → `InvalidAmount`.
5. `req.expiry > block.timestamp` → `InvalidExpiry`.
6. `req.arbitrationDeadline >= req.expiry + DECISION_WINDOW + MIN_ARBITRATION_BUFFER`
   → `InvalidDeadline`. Use checked arithmetic; an overflow reverts.
7. `req.termsHash != bytes32(0)` → `InvalidTerms`.
8. `req.nonce == _createNonces[req.applicant]` → `InvalidNonce`.
9. Resolve and verify `applicantSig` against `req.applicant`; verify `issuingSig`
   against `req.issuingBank`. Both must be registered and valid.
10. Increment `_createNonces[req.applicant]`.
11. Assign `lcId = _nextLcId++`.
12. Store the LC with `state = Created`, `createdAt = block.timestamp`.
13. Pull fUSD:
    - `before = _fUsd.balanceOf(address(this))`
    - `_fUsd.safeTransferFrom(req.applicant, address(this), req.amount)`
    - `after = _fUsd.balanceOf(address(this))`
    - require `after - before == req.amount` → `InvalidTransfer`.
14. Write the `CREA` receipt with `state = C`, `amount`, `contextRoot = termsHash`,
    `timestamp = block.timestamp`.
15. Emit `LCDCreated` and `ReceiptAnchored`.
16. Return `lcId`.

If any step reverts, the nonce increment, the LC storage, the token pull, and the Native
receipt all revert.

### 6.2 `createNonce`

```solidity
function createNonce(address applicant) external view returns (uint256);
```

The signer must use this value in `CreateRequest.nonce`. The UI fetches it before
preparing the signature.

---

## 7. Acceptance

### 7.1 `acceptLC`

```solidity
function acceptLC(uint64 lcId, PQSignature calldata sig) external;
```

1. `nonReentrant`.
2. Load LC; require `state == Created` → `InvalidState`.
3. Require `block.timestamp <= expiry` → `Expired`.
4. Verify `sig` against `beneficiary` → `NotRole` / `InvalidSignature`.
5. Set `state = Accepted`.
6. Write `ACCP` receipt with `state = A`, `contextRoot = 0`.
7. Emit `LCAccepted` and `ReceiptAnchored`.

The caller may be anyone. The beneficiary's signature is the acceptance.

---

## 8. Document presentation

### 8.1 `presentDocuments`

```solidity
function presentDocuments(
    uint64 lcId,
    bytes32 docsRoot,
    uint32 documentCount,
    DocumentDisclosure[] calldata disclosed,
    PQSignature calldata sig
) external;
```

1. `nonReentrant`.
2. Load LC; require `state == Accepted` → `InvalidState`.
3. Require `block.timestamp <= expiry` → `Expired`.
4. Require `docsRoot != 0` → `InvalidRoot`.
5. Require `documentCount >= 1 && documentCount <= MAX_DOCUMENTS` →
   `InvalidDocumentCount`.
6. Require `disclosed.length <= MAX_DISCLOSED` → `TooManyDisclosures`.
7. Verify `sig` against `beneficiary`.
8. Compute `disclosureHash = keccak256(abi.encode(disclosed))`.
9. Recompute the digest with `(lcId, docsRoot, documentCount, disclosureHash)`; verify.
10. For each disclosure:
    - `d.treeSize == documentCount` → `InvalidTreeSize`.
    - `d.index < documentCount` → `InvalidIndex`.
    - `d.proof.length <= MAX_PROOF_LENGTH` → `InvalidProof`.
    - `d.contentHash != 0` → `InvalidContentHash`.
    - `d.docType <= uint8(DocType.Other)` → `InvalidDocType`.
    - `d.issuerRole <= uint8(IssuerRole.ThirdParty)` → `InvalidIssuerRole`.
    - `d.issuedAt <= block.timestamp` → `InvalidIssuedAt`.
    - Reject duplicate indices → `DuplicateDocument`.
    - `Merkle.verify(docsRoot, Merkle.leafHash(lcId, d), d.proof)` → `InvalidProof`.
11. Set `state = Presented`, `docsRoot`, `documentCount`, `disclosedCount`,
    `presentedAt = block.timestamp`,
    `decisionDeadline = block.timestamp + DECISION_WINDOW`.
12. Assert `decisionDeadline < arbitrationDeadline` → `InvalidDeadline` (defensive).
13. Write `PRES` receipt with `state = P`, `contextRoot = docsRoot`.
14. Emit `DocumentsPresented`, one `DocumentVerified` per disclosure, and
    `ReceiptAnchored`.

A presentation with `disclosed.length == 0` is allowed: the beneficiary commits to a
bundle without revealing any document on-chain. The banks must then rely on off-chain
review. The UI should show a warning and encourage at least the invoice and bill of
lading.

### 8.2 Merkle leaf

The exact leaf encoding is in `04-ENCODING-AND-CRYPTO.md`. The library function is:

```solidity
function leafHash(
    uint64 lcId,
    uint32 index,
    uint32 treeSize,
    uint8 docType,
    bytes32 contentHash,
    uint8 issuerRole,
    uint64 issuedAt
) internal pure returns (bytes32);
```

The leaf binds the LC, the position, the tree size, the document type, the content hash,
the issuer role, and the issue time. A proof from a different LC or tree does not verify.

### 8.3 Duplicate protection

`disclosed.length <= 32`, so the duplicate check is a bounded nested loop:

```solidity
for (uint256 i = 0; i < disclosed.length; i++) {
    for (uint256 j = i + 1; j < disclosed.length; j++) {
        if (disclosed[i].index == disclosed[j].index) revert DuplicateDocument();
    }
}
```

This is O(32²) worst case and cannot be used to exhaust gas.

---

## 9. Bank approvals and settlement

### 9.1 `approveDocuments`

```solidity
function approveDocuments(uint64 lcId, PQSignature calldata sig) external;
```

1. `nonReentrant`.
2. Load LC; require `state == Presented` → `InvalidState`.
3. Require `block.timestamp <= decisionDeadline` → `DeadlinePassed`.
4. Resolve the signer from `sig`; require `signer == issuingBank || signer ==
   advisingBank` → `NotRole`.
5. If `signer == issuingBank`:
   - require `!issuingApproved` → `AlreadyApproved`;
   - set `issuingApproved = true`.
6. If `signer == advisingBank`:
   - require `!advisingApproved` → `AlreadyApproved`;
   - set `advisingApproved = true`.
7. Write an `APPR` receipt with `state = P`, `contextRoot = docsRoot`.
8. Emit `DocumentsApproved(lcId, signer, bankRole)` and `ReceiptAnchored`.
9. If both flags are now true:
   - call `_settle(lcId, SettleTrigger.BothApproved, EV_SETTLE)`.
   - `_settle` writes the `SETL` receipt with `state = S`, transfers fUSD, and emits
     `LCSettled` + `ReceiptAnchored`.

The second approval therefore produces two Native notes in one EVM transaction: `APPR`
(state P) and `SETL` (state S). This is intentional: the audit trail shows each bank's
approval and the settlement. If either receipt fails, the whole transaction reverts.

### 9.2 Approval digest

The digest binds `(lcId, docsRoot, decision = 1)`. It does not include the bank address
because the signer is recovered from the public key and checked against the LC's role
addresses. A signature from a different bank cannot be substituted.

### 9.3 `_settle`

```solidity
function _settle(uint64 lcId, SettleTrigger trigger, bytes4 eventCode) internal;
```

Preconditions:

- `state == Presented` (both approvals, bank silence) or `state == Discrepant`
  (arbitration pay).
- `amount` is still escrowed.

Effects, in order:

1. Set `state = Settled`, `settledAt = block.timestamp`.
2. `before = _fUsd.balanceOf(beneficiary)`.
3. `_fUsd.safeTransfer(beneficiary, amount)`.
4. `after = _fUsd.balanceOf(beneficiary)`.
5. Require `after - before == amount` → `InvalidTransfer`.
6. Write the receipt with `state = S`, `contextRoot = docsRoot` (or `resolutionHash`
   for `RESL`; see the context-root table in `04-ENCODING`).
7. Emit `LCSettled(lcId, beneficiary, amount, docsRoot, uint8(trigger))` and
   `ReceiptAnchored`.

State is set before the token transfer (CEI). If the transfer or receipt fails, the
whole transaction reverts and the state returns to its previous value.

### 9.4 `_refund`

```solidity
function _refund(uint64 lcId, RefundTrigger trigger, bytes4 eventCode) internal;
```

Preconditions:

- `state == Created` or `Accepted` (expiry), or `state == Discrepant` (arbitration
  refund/timeout).

Effects:

1. Set `state = Refunded`, `settledAt = 0`.
2. Transfer `amount` to `applicant`, exact delta check.
3. Write the receipt with `state = R`, `contextRoot = 0` (or `resolutionHash` for
   `RESL`).
4. Emit `LCRefunded(lcId, applicant, amount, uint8(trigger))` and `ReceiptAnchored`.

---

## 10. Discrepancy and arbitration

### 10.1 `raiseDiscrepancy`

```solidity
function raiseDiscrepancy(
    uint64 lcId,
    bytes32 reasonHash,
    PQSignature calldata sig
) external;
```

1. `nonReentrant`.
2. Load LC; require `state == Presented` → `InvalidState`.
3. Require `block.timestamp <= decisionDeadline` → `DeadlinePassed`.
4. Require `reasonHash != 0` → `InvalidReason`.
5. Resolve signer; require issuing or advising bank → `NotRole`.
6. Reject if that bank already approved → `AlreadyApproved`.
7. Set `state = Discrepant`, `discrepancyBy = signer`,
   `reasonHash = reasonHash`, `discrepancyAt = block.timestamp`.
8. Write `DISC` receipt with `state = D`, `contextRoot = reasonHash`.
9. Emit `DiscrepancyRaised` and `ReceiptAnchored`.

If one bank approved and the other raises a discrepancy, the LC enters `Discrepant`.
The approval flag remains for audit but cannot settle; the arbitrator decides.

### 10.2 `resolveDiscrepancy`

```solidity
function resolveDiscrepancy(
    uint64 lcId,
    Outcome outcome,
    bytes32 resolutionHash,
    PQSignature calldata sig
) external;
```

1. `nonReentrant`.
2. Load LC; require `state == Discrepant` → `InvalidState`.
3. Require `block.timestamp <= arbitrationDeadline` → `DeadlinePassed`.
4. Require `resolutionHash != 0` → `InvalidResolution`.
5. Require `outcome == Outcome.Pay || outcome == Outcome.Refund` → `InvalidOutcome`.
6. Verify `sig` against `arbitrator` → `NotRole`.
7. Set `resolutionHash = resolutionHash`.
8. If `Pay`: `_settle(lcId, SettleTrigger.ArbitrationPay, EV_RESOLVE)`.
9. If `Refund`: `_refund(lcId, RefundTrigger.ArbitrationRefund, EV_RESOLVE)`.
10. Emit `DiscrepancyResolved(lcId, arbitrator, uint8(outcome), resolutionHash)`.
    `_settle`/`_refund` also emit their terminal event and `ReceiptAnchored`.

The `RESL` note has `state = S` for pay and `state = R` for refund, and
`contextRoot = resolutionHash`.

---

## 11. Liveness functions

### 11.1 `claimExpiry`

```solidity
function claimExpiry(uint64 lcId) external;
```

- `nonReentrant`.
- Require `state == Created || state == Accepted` → `InvalidState`.
- Require `block.timestamp > expiry` → `DeadlineNotPassed`.
- `_refund(lcId, RefundTrigger.Expiry, EV_EXPIRY)`.
- Callable by anyone; funds go to the applicant.

If the beneficiary has presented, this function is unavailable. The bank-silence and
arbitration paths handle that case.

### 11.2 `claimBankSilence`

```solidity
function claimBankSilence(uint64 lcId) external;
```

- `nonReentrant`.
- Require `state == Presented` → `InvalidState`.
- Require `block.timestamp > decisionDeadline` → `DeadlineNotPassed`.
- `_settle(lcId, SettleTrigger.BankSilence, EV_SILENCE)`.
- Callable by anyone; funds go to the beneficiary.

This is the beneficiary's protection against a bank that neither approves nor disputes.
A discrepancy raised before the deadline changes the state to `Discrepant`, so this
function cannot be used to bypass arbitration.

### 11.3 `claimArbitrationTimeout`

```solidity
function claimArbitrationTimeout(uint64 lcId) external;
```

- `nonReentrant`.
- Require `state == Discrepant` → `InvalidState`.
- Require `block.timestamp > arbitrationDeadline` → `DeadlineNotPassed`.
- `_refund(lcId, RefundTrigger.ArbitrationTimeout, EV_TIMEOUT)`.
- Callable by anyone; funds go to the applicant.

The timeout default is refund, which is conservative: the applicant's money does not
remain locked because an arbitrator disappeared.

---

## 12. Receipt writing

```solidity
function _writeReceipt(
    uint64 lcId,
    bytes4 eventCode,
    uint8 stateCode,
    uint256 amount,
    bytes32 contextRoot
) internal;
```

1. `note = Receipts.buildNote(lcId, eventCode, stateCode, amount, contextRoot,
   uint64(block.timestamp))`.
2. Reject if `bytes(note).length > 140` → `NoteTooLong` (the library also enforces).
3. `payload = abi.encodePacked('{"record":{"note":"', bytes(note), '"}}')`.
4. `result = ICrossVM(_crossVm).executeCrossVMCall(TARGET_VM_NATIVE, _receiptsTarget,
   payload)`.
5. If `_receiptSucceeded(result)` is false → `ReceiptFailed`.
6. Emit `ReceiptAnchored(lcId, eventCode, keccak256(bytes(note)), note)`.

`_receiptSucceeded` is implemented according to Spike S3. The default is
`result.length != 0`; if the precompile returns ABI-encoded empty bytes on failure, the
spike records the exact check and the helper is updated.

The note is ASCII and contains no JSON metacharacters, so no escaping is required. The
charset is validated by `Receipts.buildNote`.

Context-root mapping:

| Event | State | Context root |
|---|---|---|
| `CREA` | C | `termsHash` |
| `ACCP` | A | `bytes32(0)` |
| `PRES` | P | `docsRoot` |
| `APPR` | P | `docsRoot` |
| `DISC` | D | `reasonHash` |
| `RESL` (pay) | S | `resolutionHash` |
| `RESL` (refund) | R | `resolutionHash` |
| `SETL` | S | `docsRoot` |
| `EXPR` | R | `bytes32(0)` |
| `SILN` | S | `docsRoot` |
| `TOUT` | R | `bytes32(0)` |

The note format is in `04-ENCODING-AND-CRYPTO.md`.

---

## 13. Signature verification

### 13.1 `PQSignature`

```solidity
struct PQSignature {
    bytes pubkey;
    bytes signature;
}
```

- `pubkey.length == 2_592`.
- `signature.length == 4_627`.
- `pubkeyHash = keccak256(pubkey)`.
- `signer = _keyOwner[pubkeyHash]`; zero → `KeyNotRegistered`.
- `IQorePQC(_pqcVerify).pqcVerify(pubkey, signature, digest)` must return true.

The digest is a 32-byte value. It is passed to `pqcVerify` as the **message**. The signer
must sign the 32-byte digest directly with ML-DSA-87; do not hash it again in the signer.
If Spike S1 shows the precompile expects a different message convention, update this
section and the golden vectors before changing the contract.

### 13.2 Action digests

```solidity
bytes32 constant ACTION_DOMAIN = keccak256("QLARC_ACTION_V1");

function actionDigest(
    bytes32 action,
    uint64 lcId,
    bytes32 payloadHash
) public view returns (bytes32) {
    return keccak256(abi.encode(
        ACTION_DOMAIN,
        block.chainid,
        address(this),
        action,
        lcId,
        payloadHash
    ));
}
```

Action constants:

```solidity
bytes32 constant ACTION_CREATE      = keccak256("QLARC_CREATE_V1");
bytes32 constant ACTION_ACCEPT      = keccak256("QLARC_ACCEPT_V1");
bytes32 constant ACTION_PRESENT     = keccak256("QLARC_PRESENT_V1");
bytes32 constant ACTION_APPROVE     = keccak256("QLARC_APPROVE_V1");
bytes32 constant ACTION_DISCREPANCY = keccak256("QLARC_DISCREPANCY_V1");
bytes32 constant ACTION_RESOLVE     = keccak256("QLARC_RESOLVE_V1");
bytes32 constant ACTION_ROTATE_KEY  = keccak256("QLARC_ROTATE_KEY_V1");
bytes32 constant KEY_DOMAIN         = keccak256("QLARC_KEY_POSSESSION_V1");
```

Payload hashes:

```solidity
create:      keccak256(abi.encode(
                 req.applicant, req.beneficiary, req.issuingBank, req.advisingBank,
                 req.arbitrator, req.amount, req.expiry, req.arbitrationDeadline,
                 req.termsHash, req.nonce
             ));
accept:      keccak256(abi.encode(lcId, lc.beneficiary));
present:     keccak256(abi.encode(lcId, docsRoot, documentCount, disclosureHash));
approve:     keccak256(abi.encode(lcId, docsRoot, uint8(1))); // 1 = approve
discrepancy: keccak256(abi.encode(lcId, docsRoot, reasonHash));
resolve:     keccak256(abi.encode(lcId, docsRoot, outcome, resolutionHash));
```

`create` uses `lcId = 0` in `actionDigest` because the ID is assigned during the call.
The applicant nonce prevents replay.

Key digests:

```solidity
keyPossessionDigest(account, pubkeyHash, version) =
    keccak256(abi.encode(
        KEY_DOMAIN, block.chainid, address(this), account, pubkeyHash, version
    ));

keyRotationDigest(account, oldHash, newHash, newVersion) =
    keccak256(abi.encode(
        ACTION_DOMAIN, block.chainid, address(this), ACTION_ROTATE_KEY,
        account, oldHash, newHash, newVersion
    ));
```

### 13.3 Digest helper views

The contract exposes helpers so the frontend and signer do not re-implement encoding:

```solidity
function digestCreate(CreateRequest calldata req) external view returns (bytes32);
function digestAccept(uint64 lcId) external view returns (bytes32);
function digestPresent(
    uint64 lcId,
    bytes32 docsRoot,
    uint32 documentCount,
    DocumentDisclosure[] calldata disclosed
) external view returns (bytes32);
function digestApprove(uint64 lcId) external view returns (bytes32);
function digestDiscrepancy(uint64 lcId, bytes32 reasonHash) external view returns (bytes32);
function digestResolve(uint64 lcId, Outcome outcome, bytes32 resolutionHash)
    external view returns (bytes32);
function digestKeyPossession(address account, bytes32 pubkeyHash, uint64 version)
    external view returns (bytes32);
function digestKeyRotation(address account, bytes32 oldHash, bytes32 newHash, uint64 newVersion)
    external view returns (bytes32);
```

`digestPresent` computes the same `disclosureHash` as `presentDocuments`. The signer
must use the exact `DocumentDisclosure[]` it will submit.

---

## 14. Views

```solidity
function lcCount() external view returns (uint64);
function getLC(uint64 lcId) external view returns (LCView memory);
function createNonce(address applicant) external view returns (uint256);
function getKey(address account)
    external view returns (bytes32 pubkeyHash, uint64 version, uint64 registeredAt);
function keyOwner(bytes32 pubkeyHash) external view returns (address);
```

`getLC` reverts `LCNotFound` for `lcId == 0`, `lcId >= _nextLcId`, or `state == None`.
The frontend uses `lcCount()` and `getLC(1..count)`.

---

## 15. Events

```solidity
event LCDCreated(
    uint64 indexed lcId,
    address indexed applicant,
    address indexed beneficiary,
    address issuingBank,
    address advisingBank,
    address arbitrator,
    uint256 amount,
    uint64 expiry,
    uint64 arbitrationDeadline,
    bytes32 termsHash
);

event LCAccepted(uint64 indexed lcId, address indexed beneficiary);

event DocumentsPresented(
    uint64 indexed lcId,
    address indexed beneficiary,
    bytes32 docsRoot,
    uint32 documentCount,
    uint32 disclosedCount,
    bytes32 disclosureHash
);

event DocumentVerified(
    uint64 indexed lcId,
    uint32 indexed index,
    bytes32 contentHash,
    uint8 docType,
    uint8 issuerRole,
    uint64 issuedAt
);

event DocumentsApproved(uint64 indexed lcId, address indexed bank, uint8 bankRole);

event DiscrepancyRaised(
    uint64 indexed lcId,
    address indexed bank,
    bytes32 reasonHash
);

event DiscrepancyResolved(
    uint64 indexed lcId,
    address indexed arbitrator,
    uint8 outcome,
    bytes32 resolutionHash
);

event LCSettled(
    uint64 indexed lcId,
    address indexed beneficiary,
    uint256 amount,
    bytes32 docsRoot,
    uint8 trigger
);

event LCRefunded(
    uint64 indexed lcId,
    address indexed applicant,
    uint256 amount,
    uint8 trigger
);

event ReceiptAnchored(
    uint64 indexed lcId,
    bytes4 indexed eventCode,
    bytes32 noteHash,
    string note
);

event PQKeyRegistered(address indexed account, bytes32 pubkeyHash, uint64 version);

event PQKeyRotated(
    address indexed account,
    bytes32 oldPubkeyHash,
    bytes32 newPubkeyHash,
    uint64 version
);
```

`bankRole`: `1 = issuing`, `2 = advising`.
`SettleTrigger`: `0 = BothApproved`, `1 = BankSilence`, `2 = ArbitrationPay`.
`RefundTrigger`: `0 = Expiry`, `1 = ArbitrationRefund`, `2 = ArbitrationTimeout`.
`Outcome`: `1 = Pay`, `2 = Refund`.

The verifier must be able to reconstruct the receipt from events alone. Do not remove a
field from `ReceiptAnchored` or `DocumentsPresented` without updating the verifier.

---

## 16. Errors

```solidity
error ZeroAddress();
error DuplicateRole();
error InvalidAmount();
error InvalidExpiry();
error InvalidDeadline();
error InvalidTerms();
error InvalidNonce();
error InvalidTarget();
error InvalidPubkey();
error InvalidSignature();
error KeyAlreadyRegistered();
error KeyNotRegistered();
error KeyInUse();
error LCNotFound();
error InvalidState();
error NotRole();
error Expired();
error DeadlinePassed();
error DeadlineNotPassed();
error AlreadyApproved();
error AlreadySettled();
error InvalidRoot();
error InvalidDocumentCount();
error TooManyDisclosures();
error InvalidTreeSize();
error InvalidIndex();
error InvalidProof();
error DuplicateDocument();
error InvalidContentHash();
error InvalidDocType();
error InvalidIssuerRole();
error InvalidIssuedAt();
error InvalidReason();
error InvalidResolution();
error InvalidOutcome();
error InvalidTransfer();
error ReceiptFailed();
error NoteTooLong();
error InvalidNote();
error Reentrancy();
```

OpenZeppelin's `ReentrancyGuard` uses its own `ReentrancyGuardReentrantCall` error in
v5.1.0; the custom `Reentrancy` error is reserved for a local guard if needed. Prefer
OZ and document the actual error name in the UI mapping.

---

## 17. Access control matrix

| Function | Applicant | Beneficiary | Issuing bank | Advising bank | Arbitrator | Anyone |
|---|---:|---:|---:|---:|---:|---:|
| `registerPQKey` | self | self | self | self | self | self |
| `rotatePQKey` | self | self | self | self | self | self |
| `createLC` | signs | — | signs | — | — | may relay |
| `acceptLC` | — | signs | — | — | — | may relay |
| `presentDocuments` | — | signs | — | — | — | may relay |
| `approveDocuments` | — | — | signs | signs | — | may relay |
| `raiseDiscrepancy` | — | — | signs | signs | — | may relay |
| `resolveDiscrepancy` | — | — | — | — | signs | may relay |
| `claimExpiry` | receives | — | — | — | — | calls |
| `claimBankSilence` | — | receives | — | — | — | calls |
| `claimArbitrationTimeout` | receives | — | — | — | — | calls |

"Signs" means the role's ML-DSA key must sign the action digest. The EVM sender is
irrelevant except for key registration, which is self-service.

---

## 18. State × action matrix

Legend: `OK` = allowed; `—` = reverts `InvalidState`; `†` = allowed only before the
relevant deadline; `‡` = allowed only after the relevant deadline.

| Action | None | Created | Accepted | Presented | Discrepant | Settled | Refunded |
|---|---:|---:|---:|---:|---:|---:|---:|
| `createLC` | OK | — | — | — | — | — | — |
| `acceptLC` | — | OK† | — | — | — | — | — |
| `presentDocuments` | — | — | OK† | — | — | — | — |
| `approveDocuments` | — | — | — | OK† | — | — | — |
| `raiseDiscrepancy` | — | — | — | OK† | — | — | — |
| `resolveDiscrepancy` | — | — | — | — | OK† | — | — |
| `claimExpiry` | — | OK‡ | OK‡ | — | — | — | — |
| `claimBankSilence` | — | — | — | OK‡ | — | — | — |
| `claimArbitrationTimeout` | — | — | — | — | OK‡ | — | — |
| `registerPQKey` | OK | OK | OK | OK | OK | OK | OK |
| `rotatePQKey` | — | OK | OK | OK | OK | OK | OK |

`registerPQKey` is independent of LC state. `rotatePQKey` requires an existing key.

---

## 19. Invariants

These are enforced in code where possible and tested in `Invariants.t.sol`.

1. **Escrow solvency.** For every non-terminal LC, its `amount` is held by the contract.
   `fUsd.balanceOf(address(this)) == Σ amount` over LCs in Created, Accepted, Presented,
   Discrepant. (Assumes no unrelated tokens are sent to the contract; the invariant test
   uses a dedicated token.)
2. **Terminal immutability.** Once `Settled` or `Refunded`, no function changes the
   state, roles, amount, or roots.
3. **Approval implies settlement.** `issuingApproved && advisingApproved` is never true
   in a non-terminal state, because the second approval settles in the same transaction.
4. **Discrepancy consistency.** `state == Discrepant` implies `discrepancyBy != 0`,
   `reasonHash != 0`, `resolutionHash == 0`.
5. **Presentation consistency.** `state == Presented` implies `docsRoot != 0`,
   `documentCount > 0`, `decisionDeadline > presentedAt`.
6. **Pre-presentation emptiness.** `state == Created || state == Accepted` implies
   `docsRoot == 0` and `presentedAt == 0`.
7. **Settlement consistency.** `state == Settled` implies `settledAt != 0`,
   `docsRoot != 0`, and the beneficiary received `amount`.
8. **Refund consistency.** `state == Refunded` implies the applicant received `amount`.
9. **Receipt integrity.** Every `ReceiptAnchored` has `noteHash == keccak256(bytes(note))`
   and `bytes(note).length <= 140`.
10. **Single terminal event.** Each LC emits exactly one of `LCSettled` or `LCRefunded`.
11. **Key ownership.** For every registered account `a`, `keyOwner[_keys[a].pubkeyHash]
    == a`; for every rotated-away key, `keyOwner[oldHash] == 0`.
12. **Nonce monotonicity.** A successful create increments the applicant's nonce by
    exactly one; a replayed create reverts.
13. **Role immutability.** The five role addresses are fixed at creation and never
    changed.
14. **No native balance.** The contract never accepts native QOR; `address(this).balance
    == 0` in normal operation.

---

## 20. Gas targets

These are estimates to validate, not claims. Measure on Diana and record actuals in the
README.

| Function | Main costs | Target |
|---|---|---:|
| `registerPQKey` | 1 PQ verify + 2 storage writes | < 120k |
| `createLC` | 2 PQ verifies + token pull + 1 receipt | < 600k |
| `acceptLC` | 1 PQ verify + 1 receipt | < 250k |
| `presentDocuments` (3 docs) | 1 PQ verify + 3 proofs + 1 receipt | < 350k |
| `approveDocuments` (first) | 1 PQ verify + 1 receipt | < 250k |
| `approveDocuments` (second) | 1 PQ verify + transfer + 2 receipts | < 450k |
| `raiseDiscrepancy` | 1 PQ verify + 1 receipt | < 250k |
| `resolveDiscrepancy` | 1 PQ verify + transfer + 1 receipt | < 400k |
| `claimExpiry` | transfer + 1 receipt | < 250k |
| `claimBankSilence` | transfer + 1 receipt | < 250k |
| `claimArbitrationTimeout` | transfer + 1 receipt | < 250k |

If a target is exceeded by more than 30%, profile before optimising. Do not change
semantics for gas.

---

## 21. Implementation order

Build in this order; each step must compile and have tests before the next:

1. Interfaces, mocks, `Merkle.sol`, `Receipts.sol`, golden-vector tests.
2. Key registry (`registerPQKey`, `rotatePQKey`, views).
3. `createLC` + `createNonce` + escrow + CREA receipt.
4. `acceptLC` + ACCP receipt.
5. `presentDocuments` + Merkle verification + PRES receipt.
6. `approveDocuments` + APPR + SETL + transfer.
7. `raiseDiscrepancy` + DISC.
8. `resolveDiscrepancy` + RESL pay/refund.
9. `claimExpiry`, `claimBankSilence`, `claimArbitrationTimeout`.
10. Invariants, failure lab, fork test.
11. Gas measurement and docs.

Do not implement the exception paths before the happy path is green on testnet.

---

## 22. Review checklist

Before deployment, a reviewer who did not write the contract must confirm:

- [ ] No admin, owner, pause, upgrade, `delegatecall`, or `selfdestruct`.
- [ ] Every external state-changing function has `nonReentrant`.
- [ ] State is written before token transfers and CrossVM calls.
- [ ] Every token movement checks the exact balance delta.
- [ ] Every signed action uses the correct domain, action constant, LC ID, and payload
      hash.
- [ ] The signer is resolved from the public key, not from `msg.sender`.
- [ ] A relayer cannot change the payload without invalidating the signature.
- [ ] A replayed create is rejected by the nonce.
- [ ] A replayed approval/discrepancy/resolution is rejected by state or flags.
- [ ] A rotated-away key cannot authorise an action.
- [ ] Merkle leaves bind LC ID, index, tree size, doc type, content hash, issuer role,
      and issuedAt.
- [ ] Duplicate document indices are rejected.
- [ ] `issuedAt` cannot be in the future.
- [ ] Every transition writes a receipt and reverts on failure.
- [ ] Every note is ≤140 bytes; the boundary is tested.
- [ ] Every deadline boundary (`<=` vs `>`) is tested.
- [ ] Terminal states are immutable.
- [ ] Liveness functions are permissionless and pay the correct party.
- [ ] Events contain enough data for the verifier.
- [ ] The ABI in `dashboard/lib/contract.ts` matches the compiled contract.
