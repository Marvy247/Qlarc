# Qlarc

[![Built on QoreChain](https://build.qorechain.io/badge/qlarc.svg)](https://build.qorechain.io/p/qlarc)

**Quantum-safe letters of credit that settle only when the documents, the signatures,
and the receipt all line up — across QoreChain's EVM and Native lanes.**

Qlarc is a Cross-VM trade-finance application for the
[QoreChain Build Before Q-Day hackathon](https://build.qorechain.io). It turns a
multi-party letter of credit into one immutable on-chain agreement, with ML-DSA-87
role signatures, selective document disclosure, atomic fUSD settlement, and a public
two-lane verifier.

> **Track:** Cross-VM · **Network:** QoreChain Diana testnet (EVM chain ID 9800) ·
> **Status:** hackathon build, testnet only
>
> **Live app:** [qlarc.vercel.app](https://qlarc.vercel.app) ·
> **Source:** [github.com/Marvy247/Qlarc](https://github.com/Marvy247/Qlarc)

![Qlarc landing page](assets/screenshots/landing.jpg)

## What it looks like

Every number and hash below was read from the live Diana deployment; nothing is mocked.

| Seeded portfolio | Two-lane verifier |
|---|---|
| ![Portfolio dashboard](assets/screenshots/dashboard.jpg) | ![Verifier: both lanes agree](assets/screenshots/verify-both-lanes.jpg) |
| **Letter of credit detail** | **Digest console (no keys in the browser)** |
| ![Settled LC detail](assets/screenshots/lc-settled.jpg) | ![Prepare an action](assets/screenshots/console.jpg) |

| Discrepancy path | Discrepancy proof | Protocol docs |
|---|---|---|
| ![Discrepant LC](assets/screenshots/lc-discrepant.jpg) | ![Discrepant LC verification](assets/screenshots/verify-discrepant.jpg) | ![Docs page](assets/screenshots/docs.jpg) |

---

## Why this exists

A letter of credit is a promise: the bank pays when a specific set of documents is
presented. In practice the promise is buried in paper, email, and opaque bank portals.
A missing bill of lading, a forged inspection certificate, or a disputed signature can
trap a small exporter's working capital for weeks.

Most "on-chain LC" attempts either:

- trust an oracle to say the documents are fine, or
- move the credit rules into a private server and put only a hash on-chain.

Qlarc keeps the rules on-chain and keeps the documents private. The contract does not
need to see the invoice to enforce who approved it, which document was disclosed, and
whether the payment and its public receipt happened in the same transaction.

## What Qlarc does

1. **Applicant + issuing bank create the credit.** The applicant escrows fUSD. Both
   sign the canonical terms with ML-DSA-87 keys registered to their addresses.
2. **Beneficiary accepts.** The credit becomes active until its expiry.
3. **Beneficiary presents documents.** The full bundle is committed as a Merkle root.
   The beneficiary chooses which documents to disclose on-chain. Each disclosed leaf is
   verified against the root and emitted as `DocumentVerified`.
4. **Both banks approve.** Issuing and advising bank each sign an approval bound to the
   document root. The second approval settles atomically: fUSD moves to the beneficiary
   and a compact receipt is written to `qday-receipts` on the Native lane.
5. **Disputes have a bounded path.** Either bank can raise a discrepancy before the
   decision deadline. The arbitrator resolves it before `arbitrationDeadline`. If the
   arbitrator misses the deadline, the applicant is refunded. If the banks miss the
   decision deadline, the beneficiary can settle by bank silence.
6. **Anyone can verify.** The web verifier reconstructs the expected receipt from EVM
   events, finds the matching Native transaction, re-verifies the PQ signature from
   calldata, and shows both lanes side by side.

## Architecture

```mermaid
flowchart LR
    subgraph Roles["Five ML-DSA-87 roles"]
        A[Applicant]
        B[Beneficiary]
        IB[Issuing bank]
        AB[Advising bank]
        AR[Arbitrator]
    end

    subgraph EVM["QoreChain EVM lane"]
        LC[LetterOfCredit.sol<br/>escrow + state machine]
        PQC[PQ precompile<br/>0x...0a01]
        XVM[CrossVM precompile<br/>0x...0901]
    end

    subgraph Native["QoreChain Native lane"]
        R[qday-receipts<br/>allowlisted contract]
    end

    subgraph Web["Qlarc web app"]
        UI[Next.js dashboard]
        V[Two-lane verifier]
    end

    A -->|create + fund| LC
    IB -->|co-sign create / approve| LC
    B -->|accept / present| LC
    AB -->|approve| LC
    AR -->|resolve| LC
    LC -->|verify signature| PQC
    LC -->|record canonical note| XVM --> R
    LC -->|events + state| V
    R -->|receipt transaction| V
    UI --> V
```

### The two lanes

| Lane | What is stored | Why it matters |
|---|---|---|
| EVM | LC terms hash, parties, amount, state, Merkle root, approvals, dispute outcome, full events | The enforceable rules and the complete audit trail |
| Native | A ≤140-byte canonical note per state transition, written by the LC contract through CrossVM | A public, cross-VM receipt that survives even if a frontend or indexer disappears |

The verifier does not trust either lane alone. It checks that the Native note matches
the EVM event field-for-field, and that the Native sender is the LC contract's `qor1`
address.

## Repository layout

```text
src/LetterOfCredit.sol          single immutable contract
src/libraries/Merkle.sol        domain-separated sorted-pair proofs
src/libraries/Receipts.sol      canonical ≤140-byte note builder/validator
src/interfaces/                 IQorePQC, ICrossVM
test/                           unit, fuzz, invariant, failure-lab, fork tests
script/                         deploy + seed five LCs in five states
tools/pq-signer/                ML-DSA-87 keygen/sign CLI for fixtures and demo
dashboard/                      Next.js app (existing template, rebranded to Qlarc)
deployments/testnet.json        addresses, tx hashes, block numbers
docs/                           product, contract, encoding, frontend, verifier, tests, runbook
```

## Quickstart

### Contracts

```bash
git clone --recursive https://github.com/Marvy247/Qlarc.git qlarc
cd qlarc
# Dependencies are git submodules. If the clone was not recursive:
git submodule update --init --recursive
forge build
forge test -vvv
```

### Web app

```bash
cd dashboard
cp .env.example .env.local
# Optional for the current deployment: the app already defaults to the contract,
# block and qor1 sender recorded in deployments/testnet.json. Override
# NEXT_PUBLIC_LC_ADDRESS, NEXT_PUBLIC_LC_QOR1 and NEXT_PUBLIC_DEPLOYMENT_BLOCK
# only when you deploy a different contract, then:
npm install
npm run dev
```

Open `http://localhost:3000`. The app reads live chain state; without a configured
contract address it shows an explicit "not configured" state instead of fake data.

### Testnet

```bash
cp .env.example .env
# fill DEPLOYER_PRIVATE_KEY, PQC_PRECOMPILE, CROSSVM_PRECOMPILE, RECEIPTS_TARGET, FUSD
forge script script/Deploy.s.sol --rpc-url "$QORE_EVM_RPC" --broadcast
# after filling the role keys and PQ secrets in .env:
node tools/e2e/seed.mjs
```

The full sequence, including faucet, fUSD conversion, PQ key registration, and the
five seeded states, is in [`docs/08-DEPLOYMENT-RUNBOOK.md`](docs/08-DEPLOYMENT-RUNBOOK.md).

## Testnet deployment

| Item | Value |
|---|---|
| Live app | [qlarc.vercel.app](https://qlarc.vercel.app) |
| Network | QoreChain Diana testnet |
| EVM chain ID | `9800` |
| EVM RPC | `https://evm-testnet.qore.host` |
| Native REST | `https://api-testnet.qore.host` |
| Explorer | `https://explore.qore.network` |
| `LetterOfCredit` | [`0x18262cE4C598bC8Ec9953481e564A9dfe0e17e6F`](https://explore.qore.network/address/0x18262cE4C598bC8Ec9953481e564A9dfe0e17e6F) |
| Deployed at block | `10852807` |
| fUSD | [`0x97143B771D34ddb9130b807b135Ae675A5a963CA`](https://explore.qore.network/address/0x97143B771D34ddb9130b807b135Ae675A5a963CA) |
| `qday-receipts` target | `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8` |
| LC contract `qor1` address | `qor1rqnzeex9nz7gajv4xjq72e9fmlswzln0r0g324` |
| Seeded LCs | 5 — IDs `1`–`5`, 930 fUSD total |

Five LCs are seeded across five states, all on the live chain:

| LC | State | Amount |
|---|---:|---:|
| `LC-0001` | Settled | 500 fUSD |
| `LC-0002` | Presented | 200 fUSD |
| `LC-0003` | Accepted | 100 fUSD |
| `LC-0004` | Discrepant | 100 fUSD |
| `LC-0005` | Created | 30 fUSD |

Every address, hash, and ID above comes from `deployments/testnet.json`, which
`tools/e2e/seed.mjs` generates from decoded chain logs. Open `#1`’s entry there for the
five real transaction hashes behind its settlement.

Explorer links and transaction hashes are recorded in
[`deployments/testnet.json`](deployments/testnet.json).

## Contract API at a glance

```solidity
// key registry
function registerPQKey(bytes calldata pubkey, bytes calldata possessionSig) external;
function rotatePQKey(bytes calldata oldPubkey, bytes calldata newPubkey, bytes calldata possessionSig, bytes calldata oldKeySig) external;

// happy path
function createLC(CreateRequest calldata req, PQSignature calldata applicantSig, PQSignature calldata issuingSig) external returns (uint64 lcId);
function acceptLC(uint64 lcId, PQSignature calldata sig) external;
function presentDocuments(uint64 lcId, bytes32 docsRoot, uint32 documentCount, DocumentDisclosure[] calldata disclosed, PQSignature calldata sig) external;
function approveDocuments(uint64 lcId, PQSignature calldata sig) external;

// exception paths
function raiseDiscrepancy(uint64 lcId, bytes32 reasonHash, PQSignature calldata sig) external;
function resolveDiscrepancy(uint64 lcId, uint8 outcome, bytes32 resolutionHash, PQSignature calldata sig) external;

// liveness paths (permissionless, deterministic outcome)
function claimExpiry(uint64 lcId) external;
function claimBankSilence(uint64 lcId) external;
function claimArbitrationTimeout(uint64 lcId) external;

// views
function getLC(uint64 lcId) external view returns (LCView memory);
function actionDigest(bytes32 action, uint64 lcId, bytes32 payloadHash) external view returns (bytes32);
function digestCreate(CreateRequest calldata req) external view returns (bytes32);
function digestPresent(uint64 lcId, bytes32 docsRoot, uint32 count, DocumentDisclosure[] calldata disclosed) external view returns (bytes32);
```

See [`docs/03-CONTRACT-SPEC.md`](docs/03-CONTRACT-SPEC.md) for the full state machine,
events, errors, and invariants.

## What the proof means — and what it does not

**Proven on-chain:**

- the action was authorised by the ML-DSA-87 key currently registered to that role;
- the disclosed document leaf is inside the Merkle root the beneficiary signed;
- both banks approved the same document root;
- the fUSD transfer and the Native receipt were produced by the same EVM transaction;
- the Native note matches the EVM event and came from the LC contract's `qor1` address.

**Not proven on-chain:**

- that the off-chain document is genuine, complete, or issued by the named party;
- that the goods exist, were shipped, or match the invoice;
- that a role address belongs to a real bank or legal entity;
- that the bank is solvent or will honour its off-chain obligations.

Qlarc makes a narrow promise auditable. It does not replace the legal letter of credit,
the document checker, or the banks' identity process. The UI states this explicitly on
the verifier page.

## Security model

- Immutable contract; no owner, pause, upgrade, or governance hook.
- Domain-separated ML-DSA-87 signatures bound to chain ID, contract address, action,
  LC ID, and payload hash.
- Possession proof required at key registration; key rotation requires both the old key
  and the new key.
- Checks-effects-interactions, `nonReentrant`, `SafeERC20`, exact balance-delta checks.
- Merkle leaves bind LC ID, document index, tree size, document type, content hash,
  issuer role, and issue time; sorted-pair nodes are domain-separated.
- Every state transition writes a receipt; a failed receipt reverts the transition.
- Bounded liveness: expiry refund, bank-silence settlement, arbitration timeout refund.
- Document count capped at 1,024; note length capped at 140 bytes.

The detailed threat model and residual risks are in
[`docs/10-RISKS-AND-OPEN-QUESTIONS.md`](docs/10-RISKS-AND-OPEN-QUESTIONS.md).

## Tests

```bash
forge test -vvv                 # unit + fuzz + failure lab + invariants
forge test --match-test invariant -vvv
forge coverage
cd dashboard && npm run typecheck && npm run build
```

Current: **142 passed, 0 failed, 2 skipped (144 total)** on the last full run. The two
skipped cases are fork-only precompile checks that need live node-side state —
unit, fuzzy library vectors, an explicit 6-state × action matrix, six invariants, edge
coverage, and a failure lab covering receipt failure, fee-on-transfer, blocked transfers,
reentrancy, wrong chain ID, invalid Merkle proofs, replayed signatures, and deadline
boundaries. Cross-language golden vectors are checked by
`cd tools/pq-signer && node test-vectors.js` (42 assertions).

The running demo was exercised end to end: every page returns 200, all five
`/api/verify/{1..5}` calls report `verified` / "Verified on both lanes", and all five
`/api/lcs/{1..5}` calls return the expected states.

## Built with

- QoreChain CrossVM precompile (`0x...0901`) and the allowlisted `qday-receipts` contract
- QoreChain PQ precompiles (`pqcVerify` `0x...0a01`, `pqcKeyStatus` `0x...0a02`)
- fUSD (`0x97143B771D34ddb9130b807b135Ae675A5a963CA`)
- Solidity 0.8.28, Foundry, OpenZeppelin v5.1.0
- Next.js 15, React 18, TypeScript, Tailwind CSS, shadcn/ui, Framer Motion, viem
- ML-DSA-87 via the QoreChain PQ precompile and the `tools/pq-signer` CLI

## Team

Solo build — contracts, tests, verifier, dashboard, and docs.

## Screenshots

Regenerate the images in `assets/screenshots/` with the demo running:

```bash
cd tools/screenshots && npm install && node capture.mjs
```

## License

MIT. See [`LICENSE`](LICENSE).

---

**Qlarc** — *documents decide, signatures prove, the chain remembers.*
