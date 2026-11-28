# AGENTS.md — Build Qlarc

This file is the operating contract for any coding agent working in this repository.
Read it before touching code. Then read the documents in `docs/` in the order listed
below. If a document and this file disagree, the more specific document wins, except
for the non-negotiable rules in this file.

## 1. What is being built

**Qlarc** is a quantum-safe, document-conditioned letter-of-credit settlement
application for QoreChain's Cross-VM track.

- One immutable Solidity contract, `src/LetterOfCredit.sol`, escrows fUSD.
- Five roles authorise actions with ML-DSA-87 signatures verified by QoreChain's
  PQ precompile: applicant, beneficiary, issuing bank, advising bank, arbitrator.
- The beneficiary commits a document bundle as a Merkle root and selectively
  discloses individual documents. The contract verifies each disclosed leaf.
- Both banks must approve. The second approval settles atomically to the beneficiary.
- Every LC state transition writes a compact canonical receipt to the allowlisted
  `qday-receipts` Native contract through the CrossVM precompile.
- A public web verifier checks the EVM lane and the Native lane and explains exactly
  what the proof does and does not establish.

The web app lives in `dashboard/` and keeps that directory name. Rebrand the template
to Qlarc; do not create a second frontend.

## 2. Read order

1. `docs/00-EXECUTION-PLAN.md` — dates, gates, cut lines.
2. `docs/01-PRODUCT-SPEC.md` — users, journeys, scope, copy.
3. `docs/02-ARCHITECTURE.md` — components, trust boundaries, data flow.
4. `docs/03-CONTRACT-SPEC.md` — the authoritative contract API and state machine.
5. `docs/04-ENCODING-AND-CRYPTO.md` — canonical bytes, digests, golden vectors.
6. `docs/05-FRONTEND-SPEC.md` — template modification map and UI behaviour.
7. `docs/06-VERIFIER-SPEC.md` — two-lane verification algorithm.
8. `docs/07-TEST-PLAN.md` — required tests and acceptance thresholds.
9. `docs/08-DEPLOYMENT-RUNBOOK.md` — testnet deployment and seeding.
10. `docs/09-DEMO-AND-SUBMISSION.md` — video, cover, submission copy.
11. `docs/10-RISKS-AND-OPEN-QUESTIONS.md` — unknowns and honest limitations.
12. `docs/11-TASK-BOARD.md` — granular tasks, owners, dependencies.
13. `docs/12-DEMO-VIDEO-PROMPT.md` — demo video prompt, narration, cards, QA.

## 3. Non-negotiable rules

1. **Do not add an admin key, owner, pause, upgrade proxy, or governance hook.**
   The contract is immutable. If a feature needs an admin, it is out of scope.
2. **Do not add roles or states without updating `03-CONTRACT-SPEC.md` first.**
   The five roles and six states are fixed for this hackathon.
3. **Every LC state transition must write a Native-lane receipt in the same
   transaction.** If the receipt call fails, the whole transaction reverts. There is
   no silent settlement.
4. **No off-chain trust claims.** The chain proves that a registered role key signed a
   digest, that disclosed documents are in the committed Merkle root, and that a
   matching receipt exists. It does not prove a document is genuine, goods exist, or a
   bank is solvent. Use the honesty language in `docs/06-VERIFIER-SPEC.md`.
5. **Never commit private keys, seed phrases, `.env` files, or generated signatures
   containing private material.** Only public keys and signatures may be committed as
   fixtures.
6. **Only use allowlisted QoreChain targets.** The only Native target is the
   `qday-receipts` contract named in `docs/02-ARCHITECTURE.md`. Do not call WDT, Aegis,
   or arbitrary contracts from the LC.
7. **Do not fake data in the UI.** Demo data must be labelled `Demo` or `Seeded`.
   Metrics must come from the chain or from `deployments/testnet.json`.
8. **Do not claim QoreTrade, a rollup, or an RDK app is built.** Qlarc is the entry.
9. **Keep the happy path boring.** Create → accept → present → approve ×2 → settle must
   be green before discrepancy, arbitration, or polish is attempted.
10. **Every contract change requires a test change.** If a state transition or encoding
    changes, update the golden vectors and the state × action matrix in the same commit.

## 4. Repository layout

```text
.
├── AGENTS.md
├── README.md
├── LICENSE                      # MIT, added before submission
├── foundry.toml
├── remappings.txt
├── .gitignore
├── .env.example
├── src/
│   ├── LetterOfCredit.sol       # the only production contract
│   ├── libraries/
│   │   ├── Merkle.sol
│   │   └── Receipts.sol
│   ├── interfaces/
│   │   ├── IQorePQC.sol
│   │   └── ICrossVM.sol
│   └── mocks/
│       ├── MockPQC.sol
│       ├── MockCrossVM.sol
│       ├── MockERC20.sol
│       ├── FeeOnTransferERC20.sol
│       └── ReentrantERC20.sol
├── test/
│   ├── LetterOfCredit.t.sol
│   ├── Merkle.t.sol
│   ├── Receipts.t.sol
│   ├── Invariants.t.sol
│   ├── FailureLab.t.sol
│   └── fork/CrossVM.fork.t.sol
├── script/
│   ├── Deploy.s.sol
│   └── Seed.s.sol
├── tools/
│   └── pq-signer/               # Node CLI: keygen, sign, canonical JSON
├── fixtures/
│   ├── terms/
│   ├── docs/
│   ├── signatures/
│   └── golden/
├── deployments/
│   └── testnet.json
├── dashboard/                   # existing Next.js template, rebranded to Qlarc
└── docs/
```

## 5. Build commands

Run from the repository root unless noted.

```bash
# Solidity
forge fmt
forge build
forge test -vvv
forge test --match-test Invariant -vvv
forge coverage

# Frontend
cd dashboard
npm install
npm run typecheck
npm run lint
npm run build
npm run dev

# Local full stack (after deployment)
anvil
forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast
```

The contract compiles with `solc 0.8.28`, `via_ir = true`, and OpenZeppelin v5.1.0.
Do not change these without a written reason in `docs/10-RISKS-AND-OPEN-QUESTIONS.md`.

## 6. Definition of done

A task is done only when all of the following are true:

- The code compiles with zero warnings that indicate a real issue.
- New behaviour has a test that fails before the change and passes after it.
- The relevant document in `docs/` is updated.
- `forge test` is green.
- `cd dashboard && npm run typecheck && npm run build` is green if the task touches the
  web app.
- No secret, fake metric, or unlabelled mock is introduced.
- The change is committed with a message that names the task ID from
  `docs/11-TASK-BOARD.md`.

## 7. Handling unknowns

The four unknowns that can invalidate the plan are listed in
`docs/10-RISKS-AND-OPEN-QUESTIONS.md`:

1. exact `pqcKeyStatus` ABI and whether it is keyed by EVM address or public key;
2. exact CrossVM return encoding and failure signal;
3. exact `qday-receipts` query schema and sender-to-`qor1` mapping;
4. availability of a reliable ML-DSA-87 signer in Node/browser.

Each must be resolved by a **spike** on Day 1, not by guessing. A spike is a small,
committed script or test that proves the behaviour on Diana testnet and records the
result in `docs/10-RISKS-AND-OPEN-QUESTIONS.md`. If a spike fails, use the documented
fallback; do not silently weaken the contract.

## 8. Coding conventions

### Solidity

- Solidity `0.8.28`, `via_ir = true`.
- Custom errors, not revert strings.
- Checks-effects-interactions; `nonReentrant` on every external state-changing
  function.
- `SafeERC20` and exact balance-delta checks for fUSD.
- Domain-separated PQ digests exactly as specified in `04-ENCODING-AND-CRYPTO.md`.
- Events must contain enough data for the verifier to reconstruct the receipt without
  calling an indexer.
- No `selfdestruct`, `delegatecall`, `tx.origin`, or unbounded loops. The one exception is
  the compiler-generated `DELEGATECALL` into the linked `Merkle` and `Receipts` libraries,
  which is required to fit under the EIP-170 limit; see `docs/10` §3.3. Do not add a
  hand-written `delegatecall`.
- Document count is capped at 1,024; Merkle proof length is capped at 32.

### TypeScript / Next.js

- TypeScript strict; no `any` in new code unless isolated and justified.
- Server components fetch chain data; client components handle interaction.
- All chain addresses and ABIs live in `dashboard/lib/contract.ts`; no magic strings in
  components.
- All user-visible hashes link to the QoreChain explorer.
- Use the existing shadcn/ui primitives and Tailwind tokens; do not add a second UI kit.
- Use `lucide-react` icons; keep the template's Geist fonts.
- Every loading, empty, error, and success state must be designed, not left blank.

## 9. Commit style

```text
<task-id>: <imperative summary>

- what changed
- why
- tests run
```

Example: `C-04: add Merkle inclusion verification for disclosed documents`.

## 10. When in doubt

Prefer the smaller, provable feature over the impressive-sounding one. The winning
entry is not the one with the most contracts; it is the one where a judge can click a
link, see both lanes agree, and believe the result.
