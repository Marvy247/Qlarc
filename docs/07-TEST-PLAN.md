# 07 — Test Plan

**Goal:** prove the happy path, every exception path, and the two-lane invariant before
the demo. A judge should see a test suite that tries to break the contract, not a suite
that only confirms it works.

**Current:** 144 Foundry tests — 142 pass and 2 fixture spikes skip with `QORE_EVM_RPC` set,
139 pass and 5 skip without it; 97.73% line
coverage on `LetterOfCredit.sol`, 64.89% branch coverage. The 85% branch stretch target is
not reached; the remaining branches are defensive and unreachable-through-the-ABI paths.
All six states and all ten receipt events are exercised.

---

## 1. Test pyramid

```text
                 ┌──────────────────────────────┐
                 │ Testnet E2E (manual/script)  │  5 seeded LCs + verifier
                 ├──────────────────────────────┤
                 │ Fork tests (Diana)           │  real PQ + CrossVM
                 ├──────────────────────────────┤
                 │ Invariants (stateful fuzz)   │  escrow, terminality, receipts
                 ├──────────────────────────────┤
                 │ Failure lab                  │  adversarial tokens/receipts
                 ├──────────────────────────────┤
                 │ Unit + fuzz                  │  100+ focused tests
                 └──────────────────────────────┘
```

Run order:

```bash
forge fmt --check
forge build
forge test -vvv
forge test --match-test invariant -vvv
forge coverage --ir-minimum --report summary
```

Fork tests are skipped unless `QORE_EVM_RPC` is set. The testnet E2E is a script, not a
CI gate.

---

## 2. Test environment

### 2.1 Contracts under test

- `src/LetterOfCredit.sol`
- `src/libraries/Merkle.sol`
- `src/libraries/Receipts.sol`

### 2.2 Mocks

| Mock | Behaviour |
|---|---|
| `MockPQC` | `verify(pubkey, sig, msg)` returns true iff `valid[keccak256(abi.encode(pubkey, msg))]`; helper `setValid`; optional `setRevert` |
| `MockCrossVM` | stores `lastVm`, `lastTarget`, `lastPayload`, `callCount`; returns `bytes("ok")`; `setFail(true)` returns empty bytes |
| `MockERC20` | mint/approve/transferFrom; optional `setBlocked` |
| `FeeOnTransferERC20` | 1% fee on transfer/transferFrom |
| `ReentrantERC20` | calls a configured target/calldata during transfer |

The mock PQ does **not** implement ML-DSA. It tests the contract's plumbing: length
checks, key lookup, domain separation, role checks, replay, and state. Real ML-DSA
verification is covered by the Diana fork test and the testnet E2E.

### 2.3 Actors

```solidity
address applicant   = address(0xA11CE);
address beneficiary = address(0xB0B);
address issuing     = address(0x1B);
address advising    = address(0x2B);
address arbitrator  = address(0xA4B);
address relayer     = address(0xREL);
```

Each actor registers a key in `setUp()` unless a test is specifically about missing keys.
The test helper signs a digest by calling `mockPQC.setValid(pubkey, digest)`.

### 2.4 Default LC

- `amount = 1_000e6` (1,000.00 fUSD)
- `expiry = block.timestamp + 30 days`
- `arbitrationDeadline = expiry + 5 days + 7 days` (minimum valid)
- `termsHash = keccak256("terms")`
- `nonce = 0`
- `documentCount = 3`, three docs from the golden fixtures
- `docsRoot = 0x45d1e923...`

### 2.5 Time

Use `vm.warp` and `vm.roll`. Never rely on the wall clock. Test exact boundaries:

- `block.timestamp == expiry` → acceptance/presentation allowed.
- `block.timestamp == expiry + 1` → `Expired`.
- `block.timestamp == decisionDeadline` → approval/discrepancy allowed.
- `block.timestamp == decisionDeadline + 1` → `DeadlinePassed`.
- `block.timestamp == arbitrationDeadline` → resolution allowed.
- `block.timestamp == arbitrationDeadline + 1` → timeout allowed.

---

## 3. Unit test suites

### 3.1 `Merkle.t.sol` (12 tests)

| Test | Expect |
|---|---|
| `test_LeafHash_GoldenVector` | matches `0x7064f23c...` |
| `test_LeafNode_HasZeroPrefix` | `keccak256(0x00 || leaf)` |
| `test_HashPair_SortsChildren` | `hashPair(a,b) == hashPair(b,a)` |
| `test_Verify_ThreeLeafProof0` | true |
| `test_Verify_ThreeLeafProof1` | true |
| `test_Verify_ThreeLeafProof2` | true |
| `test_Verify_SingleLeafEmptyProof` | true |
| `test_Verify_WrongRoot` | false |
| `test_Verify_WrongLeaf` | false |
| `test_Verify_ExtraProofElement` | false |
| `test_Verify_ZeroRootOrLeaf` | false |
| `testFuzz_Verify_ProofLengthCapped` | proof >32 returns false |

### 3.2 `Receipts.t.sol` (18 tests)

| Test | Expect |
|---|---|
| `test_BuildNote_AllEvents` | 10 golden notes match |
| `test_BuildNote_LengthAtMost140` | all valid notes ≤140 |
| `test_BuildNote_MaxFieldsLength` | lcId max, amount max, ts max → 81 bytes |
| `test_BuildNote_RejectsInvalidEvent` | `InvalidNote` |
| `test_BuildNote_RejectsInvalidState` | `InvalidNote` |
| `test_BuildNote_RejectsEventStateMismatch` | `InvalidNote` |
| `test_BuildNote_RejectsZeroLcId` | `InvalidNote` |
| `test_BuildNote_RejectsZeroAmount` | `InvalidNote` |
| `test_BuildNote_RejectsAmountAboveMax` | `InvalidNote` |
| `test_BuildNote_RejectsBadRoot8` | `InvalidNote` |
| `test_BuildNote_RejectsUppercaseRoot` | `InvalidNote` |
| `test_BuildNote_RejectsLeadingZeros` | `InvalidNote` |
| `test_BuildNote_RejectsExtraField` | `InvalidNote` |
| `test_BuildNote_NoteTooLong` | max uint256 amount + max lcId/ts → `NoteTooLong` |
| `test_ValidateNote_AcceptsGolden` | true |
| `test_ValidateNote_RejectsNegativeVectors` | false for every row in §10 of `04-ENCODING` |
| `test_Parse_RoundTrip` | fields match |
| `testFuzz_Note_NeverExceeds140` | valid inputs only |

### 3.3 Key registry (14 tests)

| Test | Expect |
|---|---|
| `test_Register_Success` | key hash, version 1, owner set, event |
| `test_Register_RejectsZeroPubkey` | `InvalidPubkey` |
| `test_Register_RejectsWrongPubkeyLength` | `InvalidPubkey` |
| `test_Register_RejectsWrongSigLength` | `InvalidSignature` |
| `test_Register_RejectsInvalidPossession` | `InvalidSignature` |
| `test_Register_RejectsDuplicateAccount` | `KeyAlreadyRegistered` |
| `test_Register_RejectsDuplicatePubkey` | `KeyInUse` |
| `test_Register_RelayerCannotRegisterForOther` | only `msg.sender` key |
| `test_Rotate_Success` | version 2, old owner cleared, new owner set, event |
| `test_Rotate_RequiresOldKeySig` | `InvalidSignature` |
| `test_Rotate_RejectsWrongOldKey` | `InvalidSignature` |
| `test_Rotate_RejectsNewKeyInUse` | `KeyInUse` |
| `test_Rotate_OldSignatureFailsAfterRotation` | `KeyNotRegistered` |
| `testFuzz_Register_VersionMonotonic` | version increments by 1 |

### 3.4 Create (22 tests)

| Test | Expect |
|---|---|
| `test_Create_Success` | state Created, escrow, nonce 1, event, CREA note |
| `test_Create_RelayerCanSubmit` | success with `relayer` as `msg.sender` |
| `test_Create_SequentialIds` | IDs 1, 2, 3 |
| `test_Create_RejectsZeroAddress` | `ZeroAddress` |
| `test_Create_RejectsDuplicateRoles` | `DuplicateRole` |
| `test_Create_RejectsZeroAmount` | `InvalidAmount` |
| `test_Create_RejectsAmountAboveMax` | `InvalidAmount` |
| `test_Create_AcceptsMaxAmount` | success; note ≤140 |
| `test_Create_RejectsPastExpiry` | `InvalidExpiry` |
| `test_Create_RejectsExpiryNow` | `InvalidExpiry` |
| `test_Create_RejectsShortArbitrationDeadline` | `InvalidDeadline` |
| `test_Create_AcceptsExactMinDeadline` | success |
| `test_Create_RejectsZeroTermsHash` | `InvalidTerms` |
| `test_Create_RejectsWrongNonce` | `InvalidNonce` |
| `test_Create_RejectsReplayedNonce` | `InvalidNonce` |
| `test_Create_RejectsWrongApplicantSig` | `NotRole` |
| `test_Create_RejectsWrongIssuingSig` | `NotRole` |
| `test_Create_RejectsUnregisteredKey` | `KeyNotRegistered` |
| `test_Create_RejectsTamperedAmount` | `InvalidSignature` |
| `test_Create_RejectsFeeOnTransferFunding` | `InvalidTransfer` |
| `test_Create_RejectsMissingAllowance` | ERC20 revert |
| `test_Create_ReceiptFailureReverts` | `ReceiptFailed`; no state, no funds |

### 3.5 Accept (10 tests)

| Test | Expect |
|---|---|
| `test_Accept_Success` | state Accepted, ACCP note, event |
| `test_Accept_AtExactExpiry` | success |
| `test_Accept_AfterExpiry` | `Expired` |
| `test_Accept_WrongState` | `InvalidState` |
| `test_Accept_WrongSigner` | `NotRole` |
| `test_Accept_UnregisteredKey` | `KeyNotRegistered` |
| `test_Accept_Replay` | `InvalidState` |
| `test_Accept_Relayer` | success |
| `test_Accept_ReceiptFailureReverts` | `ReceiptFailed` |
| `test_Accept_TamperedLcId` | `InvalidSignature` |

### 3.6 Present (28 tests)

| Test | Expect |
|---|---|
| `test_Present_ThreeDocs` | state Presented, root, count 3, 3 events, PRES note |
| `test_Present_ZeroDisclosures` | success; count 3, disclosed 0 |
| `test_Present_OneDocEmptyProof` | success; tree size 1 |
| `test_Present_MaxDisclosures32` | success |
| `test_Present_Rejects33Disclosures` | `TooManyDisclosures` |
| `test_Present_Accepts1024Count` | success with 1 disclosed |
| `test_Present_RejectsZeroCount` | `InvalidDocumentCount` |
| `test_Present_RejectsCountAbove1024` | `InvalidDocumentCount` |
| `test_Present_RejectsZeroRoot` | `InvalidRoot` |
| `test_Present_RejectsWrongTreeSize` | `InvalidTreeSize` |
| `test_Present_RejectsIndexOutOfRange` | `InvalidIndex` |
| `test_Present_RejectsInvalidProof` | `InvalidProof` |
| `test_Present_RejectsDuplicateIndex` | `DuplicateDocument` |
| `test_Present_RejectsZeroContentHash` | `InvalidContentHash` |
| `test_Present_RejectsDocType8` | `InvalidDocType` |
| `test_Present_RejectsIssuerRole6` | `InvalidIssuerRole` |
| `test_Present_RejectsFutureIssuedAt` | `InvalidIssuedAt` |
| `test_Present_RejectsProofAbove32` | `InvalidProof` |
| `test_Present_AtExactExpiry` | success |
| `test_Present_AfterExpiry` | `Expired` |
| `test_Present_WrongState` | `InvalidState` |
| `test_Present_WrongSigner` | `NotRole` |
| `test_Present_TamperedRoot` | `InvalidSignature` |
| `test_Present_TamperedDisclosure` | `InvalidSignature` |
| `test_Present_ReorderedDisclosures` | `InvalidSignature` |
| `test_Present_Relayer` | success |
| `test_Present_ReceiptFailureReverts` | `ReceiptFailed` |
| `testFuzz_Present_ProofVerification` | random valid/invalid proofs |

### 3.7 Approve (22 tests)

| Test | Expect |
|---|---|
| `test_Approve_IssuingFirst` | flag true, APPR note, state P |
| `test_Approve_AdvisingFirst` | flag true, APPR note, state P |
| `test_Approve_SecondSettles` | state S, transfer, APPR + SETL notes, events |
| `test_Approve_TriggerBothApproved` | `LCSettled.trigger == 0` |
| `test_Approve_RejectsNonBank` | `NotRole` |
| `test_Approve_RejectsUnregisteredKey` | `KeyNotRegistered` |
| `test_Approve_RejectsDuplicate` | `AlreadyApproved` |
| `test_Approve_AtExactDecisionDeadline` | success |
| `test_Approve_AfterDecisionDeadline` | `DeadlinePassed` |
| `test_Approve_WrongState` | `InvalidState` |
| `test_Approve_AfterDiscrepancy` | `InvalidState` |
| `test_Approve_AfterSettled` | `InvalidState` |
| `test_Approve_TamperedRoot` | `InvalidSignature` |
| `test_Approve_TamperedLcId` | `InvalidSignature` |
| `test_Approve_Relayer` | success |
| `test_Approve_ReceiptFailureReverts` | `ReceiptFailed` |
| `test_Approve_TransferFailureReverts` | state remains P |
| `test_Approve_FeeOnTransferPayoutReverts` | `InvalidTransfer` |
| `test_Approve_ReentrantTokenReverts` | reentrancy guard |
| `test_Approve_ExactAmount` | beneficiary delta == amount |
| `test_Approve_SecondBankSignatureBoundToRoot` | old root sig fails |
| `test_Approve_TwoBanksSeparateTxs` | flags and settlement |

### 3.8 Discrepancy and arbitration (22 tests)

| Test | Expect |
|---|---|
| `test_Discrepancy_Issuing` | state D, DISC note, reasonHash, event |
| `test_Discrepancy_Advising` | state D |
| `test_Discrepancy_AfterOneApproval` | state D; flag remains |
| `test_Discrepancy_RejectsZeroReason` | `InvalidReason` |
| `test_Discrepancy_RejectsNonBank` | `NotRole` |
| `test_Discrepancy_RejectsAlreadyApprovedBank` | `AlreadyApproved` |
| `test_Discrepancy_AtExactDecisionDeadline` | success |
| `test_Discrepancy_AfterDecisionDeadline` | `DeadlinePassed` |
| `test_Discrepancy_WrongState` | `InvalidState` |
| `test_Discrepancy_Replay` | `InvalidState` |
| `test_Resolve_Pay` | state S, transfer, RESL S note, event |
| `test_Resolve_Refund` | state R, refund, RESL R note, event |
| `test_Resolve_RejectsNonArbitrator` | `NotRole` |
| `test_Resolve_RejectsInvalidOutcome` | `InvalidOutcome` |
| `test_Resolve_RejectsZeroResolution` | `InvalidResolution` |
| `test_Resolve_AtExactArbitrationDeadline` | success |
| `test_Resolve_AfterArbitrationDeadline` | `DeadlinePassed` |
| `test_Resolve_WrongState` | `InvalidState` |
| `test_Resolve_Replay` | `InvalidState` |
| `test_Resolve_ReceiptFailureReverts` | `ReceiptFailed` |
| `test_Resolve_TamperedOutcome` | `InvalidSignature` |
| `test_Resolve_TransferFailureReverts` | state remains D |

### 3.9 Liveness (16 tests)

| Test | Expect |
|---|---|
| `test_Expiry_Created` | refund, state R, EXPR note |
| `test_Expiry_Accepted` | refund |
| `test_Expiry_AtExactExpiry` | `DeadlineNotPassed` |
| `test_Expiry_BeforeExpiry` | `DeadlineNotPassed` |
| `test_Expiry_Presented` | `InvalidState` |
| `test_Expiry_Discrepant` | `InvalidState` |
| `test_Expiry_Terminal` | `InvalidState` |
| `test_Expiry_Relayer` | success |
| `test_Expiry_ReceiptFailureReverts` | `ReceiptFailed` |
| `test_Silence_AfterDeadline` | settle, state S, SILN note |
| `test_Silence_AtExactDeadline` | `DeadlineNotPassed` |
| `test_Silence_BeforeDeadline` | `DeadlineNotPassed` |
| `test_Silence_WithOneApproval` | settle |
| `test_Silence_Discrepant` | `InvalidState` |
| `test_Timeout_AfterDeadline` | refund, state R, TOUT note |
| `test_Timeout_AtExactDeadline` | `DeadlineNotPassed` |

### 3.10 Failure lab (20 tests)

| Test | Expect |
|---|---|
| `test_ReceiptFail_Create` | revert; no LC, no escrow |
| `test_ReceiptFail_Accept` | revert; state Created |
| `test_ReceiptFail_Present` | revert; state Accepted |
| `test_ReceiptFail_Approve` | revert; flag unchanged |
| `test_ReceiptFail_Settle` | revert; state Presented, no transfer |
| `test_ReceiptFail_Refund` | revert; state unchanged |
| `test_NoteTooLong` | revert before CrossVM call |
| `test_FeeOnTransfer_Funding` | `InvalidTransfer` |
| `test_FeeOnTransfer_Payout` | `InvalidTransfer` |
| `test_Reentrant_Funding` | reentrancy guard |
| `test_Reentrant_Payout` | reentrancy guard |
| `test_Replay_Create` | `InvalidNonce` |
| `test_Replay_Approve` | `AlreadyApproved` |
| `test_Replay_Discrepancy` | `InvalidState` |
| `test_Replay_Resolve` | `InvalidState` |
| `test_RotatedKey_OldSignature` | `KeyNotRegistered` |
| `test_WrongChainId` | `InvalidSignature` |
| `test_WrongContractAddress` | `InvalidSignature` |
| `test_BlockedRecipient` | transfer revert; state unchanged |
| `test_ZeroAddresses` | `ZeroAddress` |

### 3.11 State × action matrix (72 cells)

Implement a table-driven test that sets up each state and calls each action. At minimum:

- `createLC`: only `None` succeeds; all other states revert.
- `acceptLC`: only `Created` succeeds (before expiry).
- `presentDocuments`: only `Accepted` succeeds (before expiry).
- `approveDocuments`: only `Presented` succeeds (before decision deadline).
- `raiseDiscrepancy`: only `Presented` succeeds (before decision deadline).
- `resolveDiscrepancy`: only `Discrepant` succeeds (before arbitration deadline).
- `claimExpiry`: only `Created`/`Accepted` after expiry.
- `claimBankSilence`: only `Presented` after decision deadline.
- `claimArbitrationTimeout`: only `Discrepant` after arbitration deadline.
- `registerPQKey`: any state, only if not registered.
- `rotatePQKey`: any state, only if registered.

Use a helper `_setupState(State target)` that walks the LC through the required
transactions and warps time. Each cell asserts either success or the exact custom error.
This suite is the fastest way to catch a missing state guard.

---

## 4. Invariant tests

`test/Invariants.t.sol` uses a handler with five actors and bounded actions.

### 4.1 Handler actions

```solidity
function create(uint256 amount, uint64 expiry, uint64 arbDeadline) external;
function accept() external;
function present(uint32 count, uint32 disclosed) external;
function approveIssuing() external;
function approveAdvising() external;
function dispute() external;
function resolve(uint8 outcome) external;
function claimExpiry() external;
function claimSilence() external;
function claimTimeout() external;
function warp(uint64 delta) external;
```

The handler signs with the mock PQ, mints fUSD to the applicant, approves the contract, and
tracks ghost variables.

### 4.2 Invariants

```solidity
function invariant_EscrowSolvency() public;
function invariant_TerminalImmutable() public;
function invariant_ApprovalsImplySettled() public;
function invariant_ExactlyOneTerminalEvent() public;
function invariant_KeyOwnershipConsistent() public;
function invariant_NonceMonotonic() public;
function invariant_ReceiptHashMatchesNote() public;
function invariant_NoNativeBalance() public;
```

Details:

1. **Escrow solvency:** `fUsd.balanceOf(lc) == sum(active LC amounts)`. Use a ghost sum.
2. **Terminal immutability:** snapshot each terminal LC's state, amount, roots; after any
   action, unchanged.
3. **Approvals imply settled:** no LC has both flags true and a non-terminal state.
4. **Exactly one terminal event:** count `LCSettled` + `LCRefunded` per LC == 1 for
   terminal LCs.
5. **Key ownership:** for every registered account, `keyOwner(getKey(account).pubkeyHash)
   == account`; for every rotated-away hash, owner == 0.
6. **Nonce monotonic:** `createNonce(applicant)` equals the number of successful creates
   for that applicant.
7. **Receipt hash:** every `ReceiptAnchored` note hash equals `keccak256(note)` and note
   length ≤140.
8. **No native balance:** `address(lc).balance == 0`.

Run:

```bash
forge test --match-contract Invariants -vvv
```

Config:

```toml
[profile.invariant]
runs = 256
depth = 100
fail_on_revert = false
```

`fail_on_revert = false` is intentional: the handler performs invalid actions; the
invariants must still hold.

---

## 5. Fuzz tests

| Target | Bounds |
|---|---|
| `create` amount | `0..MAX_AMOUNT+1` |
| `create` expiry | `now-1..now+365d` |
| `create` arbitration deadline | `expiry..expiry+365d` |
| `present` document count | `0..1025` |
| `present` disclosed length | `0..33` |
| `present` proof length | `0..33` |
| `present` index | `0..count+1` |
| `present` docType | `0..8` |
| `present` issuerRole | `0..6` |
| `present` issuedAt | `now-1y..now+1d` |
| `receipt` lcId | `0..type(uint64).max` |
| `receipt` amount | `0..type(uint256).max` |
| `receipt` timestamp | `0..type(uint64).max` |
| `merkle` proof | random 32-byte siblings |
| `key` version | `0..type(uint64).max` |

Fuzz assertions:

- no panic/revert other than the documented custom error;
- note length ≤140 for valid LC inputs;
- a valid proof always verifies;
- a tampered leaf/proof never verifies;
- the contract never transfers more than `amount`.

---

## 6. Fork tests

`test/fork/CrossVM.fork.t.sol`, skipped unless `QORE_EVM_RPC` is set.

| Test | What it proves |
|---|---|
| `test_Fork_PQVerify` | real ML-DSA-87 signature accepted by `0x...0a01`; tampered signature rejected |
| `test_Fork_PQKeyStatus` | `pqcKeyStatus` semantics; record the tuple |
| `test_Fork_CrossVMReceipt` | a test contract writes a note to `qday-receipts`; note visible on Native lane |
| `test_Fork_QorMapping` | LC contract's Native sender matches the derived `qor1` address |
| `test_Fork_FullHappyPath` | deploy real LC, register five keys, create/accept/present/approve/settle, assert receipt |
| `test_Fork_ReceiptFailure` | only if a failure can be forced; otherwise skip with a reason |

Use pre-generated signatures from `fixtures/signatures/`; Foundry cannot sign ML-DSA.
If a precompile is unavailable in the fork environment, `vm.skip(true)` with a clear
reason. Do not let a fork skip masquerade as a pass in the README; report skipped tests.

```bash
QORE_EVM_RPC=https://evm-testnet.qore.host \
  forge test --match-path 'test/fork/*' -vvv
```

---

## 7. Testnet E2E

`tools/e2e/seed.mjs`:

1. Load `deployments/testnet.json`.
2. Register five PQ keys if not registered.
3. Create an LC with the golden terms; wait for the CREA receipt.
4. Accept; wait for ACCP.
5. Present three documents; wait for PRES + 3 `DocumentVerified`.
6. Approve with issuing; wait for APPR.
7. Approve with advising; wait for APPR + SETL + fUSD transfer.
8. Fetch the Native receipts; assert exact notes and sender.
9. Run the verifier logic against the LC; assert `verified`.
10. Write tx hashes, block numbers, and receipt heights to `deployments/testnet.json`.

This is the same path the video records. Run it at least twice: once for the happy path,
once for the discrepancy path.

---

## 8. Frontend tests

### 8.1 Unit

- `receipts.test.ts`: parse all golden notes; reject all negative vectors.
- `merkle.test.ts`: leaf/proof against golden values.
- `format.test.ts`: fUSD 6 decimals, addresses, hashes, deadlines.
- `errors.test.ts`: every custom error maps to a UI message.
- `verifier.test.ts`: fixtures produce `verified`, `partial`, `failed`.

### 8.2 Component

- `StateBadge` renders all six states with text + icon.
- `LCTable` renders five seeded LCs and an empty state.
- `DocumentRow` shows proof valid/invalid and expands.
- `Timeline` pairs EVM/Native items and shows a mismatch.
- `VerifyResult` shows the summary and honesty statement.
- `DiffView` highlights the first differing character.

### 8.3 E2E (Playwright)

| Test | Expect |
|---|---|
| `landing.spec.ts` | hero, CTAs, live stats or labelled fallback |
| `dashboard.spec.ts` | five seeded LCs, metrics, lane status |
| `lc-detail.spec.ts` | parties, docs, approvals, timeline, proof panel |
| `verify.spec.ts` | LC 1 verifies; tampered fixture fails |
| `mobile.spec.ts` | 360px nav, table cards, no horizontal scroll |
| `console.spec.ts` | demo signer labels; create form validates |

If Playwright is too heavy for the deadline, implement the unit tests and a manual QA
checklist; do not skip the verifier fixtures.

---

## 9. Coverage and acceptance

| Gate | Target |
|---|---|
| Foundry tests | 142 passing, 0 failing, 2 skipped with a fork RPC; 139 / 0 / 5 without |
| Line coverage `src/` | ≥90% (actual 97.73% on the contract) |
| Branch coverage `src/` | current 64.89%; 85% stretch target not reached |
| States reached | all 6 |
| Events emitted | all 10 receipt codes |
| Actions covered | all 11 in the matrix |
| Note boundary | 140-byte rejection tested |
| Deadlines | exact and +1 second for every deadline |
| Tokens | standard, fee-on-transfer, reentrant, blocked |
| Receipts | success and failure for every transition |
| Fork | PQ + CrossVM + full path (or documented skip) |
| Frontend | typecheck + build green |
| E2E | 5 seeded LCs verified; 1 tampered fixture fails |

Generate a coverage report:

```bash
forge coverage --ir-minimum --report summary --report lcov
```

Do not chase 100% coverage. A tested revert is more valuable than an untested getter.

---

## 10. CI

`.github/workflows/ci.yml`:

```yaml
name: ci
on: [push, pull_request]
jobs:
  contracts:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: foundry-rs/foundry-toolchain@v1
      - run: forge fmt --check
      - run: forge build
      - run: forge test -vvv
      - run: forge coverage --ir-minimum --report summary
  web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm, cache-dependency-path: dashboard/package-lock.json }
      - run: cd dashboard && npm ci
      - run: cd dashboard && npm run typecheck
      - run: cd dashboard && npm run build
```

No secrets in CI. Fork tests are skipped unless the repository has a testnet RPC secret;
do not put a private key in CI.

---

## 11. Manual QA checklist

- [ ] `forge test` green from a clean clone.
- [ ] `cd dashboard && npm ci && npm run typecheck && npm run build` green.
- [ ] Five seeded LCs open and render.
- [ ] LC 1 (Settled) shows the fUSD transfer and Native receipt.
- [ ] LC 4 (Discrepant) shows the reason hash and arbitration deadline.
- [ ] Verify page passes LC 1 and fails a tampered fixture.
- [ ] Explorer links resolve for the contract and one EVM tx.
- [ ] Native receipt link resolves and the note matches.
- [ ] Mobile 360px: no horizontal scroll; timeline readable.
- [ ] Keyboard: tab through the verifier; focus visible.
- [ ] Reduced motion: no parallax or shader loop.
- [ ] No `YourBrand`, placeholder copy, or fake metric remains.
- [ ] README testnet table matches `deployments/testnet.json`.
- [ ] Video shows a real tx hash, not a mock.

---

## 12. What "tested" means for the submission

In the README, report:

- total Foundry tests and pass count;
- coverage percentages (actual, not rounded up);
- fork tests run/skipped with reasons;
- five seeded LCs and their states;
- verifier result for each;
- one known limitation that the tests do not cover (e.g., real bank identity).

Do not write "fully audited" or "battle-tested." Write "hackathon prototype, 100+ tests,
not audited." That honesty is part of the quality score.
