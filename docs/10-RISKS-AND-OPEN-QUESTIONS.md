# 10 — Risks and Open Questions

**Status:** implementation is complete against the written spec and green locally with
mocks. The four spikes below still require Diana testnet confirmation before the
deployment claims in the README can be filled in truthfully.

---

## 1. Confirmed by local tests

- Canonical leaf text, leaf/node hashing, sorted-pair nodes, and the three-leaf golden
  proof match `04-ENCODING-AND-CRYPTO.md`.
- All eleven golden receipt notes and their `keccak256` hashes match.
- All action payload hashes and digests match the golden vectors (also recomputed
  independently in `tools/pq-signer/test-vectors.js`).
- 144 Foundry tests: 142 pass with a Diana fork RPC (2 fixture spikes skipped), and 139
  pass with 5 skipped when `QORE_EVM_RPC` is unset. Unit, fuzz, failure lab, six
  invariants, and an explicit state × action matrix.
- The PQ precompiles answer on Diana: `pqcKeyStatus(address)` returns
  `(bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)` keyed by EVM
  address, a registered ML-DSA-87 key reports `algorithmId == 1` and a 2,592-byte public
  key, and `pqcVerify` answers `false` for malformed input without reverting
  (`tools/e2e/probe.mjs`).
- The dashboard typechecks and builds (`npm run typecheck && npm run build`).

## 2. Spikes still open (testnet)

### S1 — `pqcVerify` message convention

The contract passes the 32-byte digest as the raw `message` (no second hash). The
`tools/pq-signer` CLI signs the digest directly with `@noble/post-quantum` ML-DSA-87.
If QoreChain's precompile uses a non-empty context string or a different message
framing, both the signer and `docs/04` must be updated together. **Not yet proven on
Diana.**

### S2 — `pqcKeyStatus` semantics — **resolved on Diana**

The contract deliberately does **not** depend on `pqcKeyStatus`; the key registry uses a
possession signature verified by `pqcVerify`. The display query is now confirmed:
`pqcKeyStatus` is keyed by **EVM address** (a `0x` address, not `qor1`, not a key hash)
and returns `(bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)`.
A registered ML-DSA-87 key reports `algorithmId == 1` (dilithium5) and a 2,592-byte public
key; an unregistered address reports `false, 0, 0x, false` instead of reverting. Checked
by `node tools/e2e/probe.mjs` on 27 November 2026.

### S3 — CrossVM return encoding

`_writeReceipt` treats an empty return as failure (`ReceiptFailed`). If the precompile
returns ABI-encoded empty bytes or an error code on failure, `_writeReceipt` must be
updated. If it reverts on failure, behaviour is already correct.

### S4 — `qday-receipts` sender and query schema

The verifier now implements the two-lane comparison: `dashboard/lib/native.ts` scans
Native REST transactions sent by the LC contract's `qor1` address, and
`dashboard/lib/qor.ts` either uses `NEXT_PUBLIC_LC_QOR1` or derives the default bech32
mapping. The **derivation** and the REST query response shape are still unconfirmed on
Diana. Until S4 is recorded, a derived sender is labelled `partial` in the UI, and a
missing receipt is not treated as a hard failure. The EVM-lane, signature, document
inclusion, and terminal-transfer checks are independent of this spike.

### S5 — precompiles cannot be tested from a forge fork

QoreChain's PQ and CrossVM precompiles are **node-side and stateless**: `/cosmos/evm/vm/v1/params`
lists them under `active_static_precompiles`, and nothing is deployed at `0x...0a01`,
`0x...0a02`, or `0x...0901`, so `extcodesize` is 0 and a fork call returns empty data. The
precompiles answer only against a running node. Presence and framing are therefore proven
by `tools/e2e/probe.mjs` (RPC), and `test/fork/CrossVM.fork.t.sol` asserts only what a fork
can see: chain ID, the fUSD contract, and the fact that the precompile addresses carry no
code. Do not add `extcodesize` assertions for precompiles again.

## 3. Deliberate deviations

1. **`rotatePQKey` takes `oldPubkey`.** The contract stores only the old key hash, so it
   cannot verify the old-key signature otherwise. Documented in `03-CONTRACT-SPEC.md`.
2. **The verifier's Native sender may be derived.** The REST comparison is wired, but if
   `NEXT_PUBLIC_LC_QOR1` is unset the sender comes from the default bech32 mapping and is
   labelled `partial`. Set the recorded `qor1` address after deployment to make it a
   confirmed check.
3. **`Merkle` and `Receipts` are linked libraries, not inlined code.** With `via_ir`, the
   optimizer, and `optimizer_runs = 200`, `LetterOfCredit` compiled to 26,507 bytes of
   runtime code and Diana rejected the deployment with `max code size exceeded` (EIP-170
   limit 24,576; `cast estimate --create` reproduces it). Making `Merkle.leafHash`,
   `Merkle.verify`, `Receipts.buildNote`, and `Receipts.validateNote` `public` moves that
   code into two deployed libraries and brings the contract to **21,455 bytes**, leaving
   3,121 bytes of margin. Behaviour and the contract ABI are unchanged; the LC now reaches
   the libraries through `DELEGATECALL`, which `AGENTS.md` otherwise forbids for
   hand-written code. The libraries take no storage, hold no state, and are as immutable as
   the LC, so the trust story is unchanged — but a deployment needs three CREATEs, and
   `script/Deploy.s.sol` must link the library addresses (Foundry does this automatically).
4. **An EVM window that narrows targets cannot deploy.** `allowedTargets` (and
   `nativeOnly`) make the EVM lane refuse contract creation, so the deployer needs an
   unrestricted window for the three CREATEs. Any target-narrowed window is for later
   transitions, not for deployment.

## 4. Residual risks

- Atomic receipts make the LC depend on `qday-receipts` liveness: if the Native lane is
  unavailable, no transition can advance. This is intentional for the hackathon and
  documented in `02-ARCHITECTURE.md`.
- The chain proves signatures and Merkle inclusion, not document authenticity, goods, or
  bank solvency. The UI and README repeat this.
- fUSD is assumed to be a standard, non-rebasing 6-decimal ERC20. Fee-on-transfer and
  blocked-transfer behaviour is tested to revert rather than silently mis-account.
- No audit. This is a hackathon prototype; do not call it "fully audited" or
  "battle-tested".

## 5. Deployment checklist

- [ ] S1/S3/S4 confirmed on Diana and recorded here.
- [ ] `script/Deploy.s.sol` broadcast; address in `deployments/testnet.json`.
- [ ] Five PQ keys registered; five LCs seeded in five states.
- [ ] One settled LC with both lanes visible.
- [ ] Verifier run against all five seeded LCs; one tampered case fails.
- [ ] README testnet table filled from `deployments/testnet.json` only.
