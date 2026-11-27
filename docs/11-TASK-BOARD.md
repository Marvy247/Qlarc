# 11 — Task Board

Status at the end of the current implementation pass. IDs are used in commit messages.

## Done

| ID | Task | Evidence |
|---|---|---|
| C-01 | Foundry scaffold, solc 0.8.28, OZ 5.1.0, via-IR | `foundry.toml`, `forge build` |
| C-02 | `Merkle.sol` canonical leaf, node, sorted pairs, proofs | `test/Merkle.t.sol` |
| C-03 | `Receipts.sol` build/validate, 140-byte bound | `test/Receipts.t.sol` |
| C-04 | Interfaces and mocks (PQC, CrossVM, ERC20 variants) | `src/interfaces`, `src/mocks` |
| C-05 | Key registry with possession proof and rotation | `test/LetterOfCredit.t.sol` |
| C-06 | Create, accept, present with Merkle inclusion | `test/LetterOfCredit.t.sol` |
| C-07 | Approvals, atomic settle, exact-delta transfer | `test/LetterOfCredit.t.sol` |
| C-08 | Discrepancy, arbitration pay/refund, liveness exits | `test/LetterOfCredit.t.sol` |
| C-09 | Receipt on every transition, revert on failure | `test/FailureLab.t.sol` |
| C-10 | Failure lab: fee-on-transfer, blocked recipient, reentrancy, wrong chain | `test/FailureLab.t.sol` |
| C-11 | Invariants: escrow, approvals, presentation, nonce, key ownership | `test/Invariants.t.sol` |
| C-12 | Explicit state × action matrix | `test/StateMatrix.t.sol` |
| C-13 | Edge coverage: constructor guards, advising paths, replay | `test/CoverageEdges.t.sol` |
| C-14 | Diana fork skeleton (skips without RPC) | `test/fork/CrossVM.fork.t.sol` |
| D-01 | Deploy script | `script/Deploy.s.sol` |
| D-02 | ML-DSA-87 keygen/sign/verify CLI | `tools/pq-signer/index.js` |
| D-03 | Cross-language golden-vector check (42 vectors) | `tools/pq-signer/test-vectors.js` |
| D-04 | Seed runner for Diana (needs keys) | `tools/e2e/seed.mjs` |
| W-01 | Dashboard rebrand and Qlarc story | `dashboard/components/landing/*` |
| W-02 | Chain config, ABI, receipt parser, formatting | `dashboard/lib/*` |
| W-03 | Two-lane verifier (EVM, signatures, docs, Native REST) | `dashboard/lib/verify.ts`, `/verify/[id]` |
| W-04 | Read-only dashboard, LC detail, verifier | `dashboard/app/{dashboard,lc,verify}` |
| W-05 | Docs route, console, API endpoints, loading/error states | `dashboard/app/{docs,console,api}` |
| W-06 | Typecheck and production build | `npm run typecheck && npm run build` |
| W-07 | 16:9 cover | `assets/cover.jpg` |
| W-08 | Submission copy and demo script | `docs/09-DEMO-AND-SUBMISSION.md` |

## Open

| ID | Task | Blocked by |
|---|---|---|
| S-01 | Confirm `pqcVerify` message framing on Diana | funded testnet account |
| S-02 | Confirm CrossVM return encoding on Diana | funded testnet account |
| S-03 | Confirm the `qor1` mapping and Native query schema | funded testnet account |
| D-05 | Deploy, register five keys, seed five LCs, fill `deployments/testnet.json` | funded accounts + S-01..S-03 |
| W-09 | Replace derived `qor1` with the recorded address in production config | D-05 |
| W-10 | 3-minute video recording and upload | D-05 |
| W-11 | Branch coverage above the 85% stretch target | remaining defensive branches |
