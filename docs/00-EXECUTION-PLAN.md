# 00 — Execution Plan

**Project:** Qlarc
**Track:** Cross-VM
**Deadline:** Wednesday 2 December 2026, 23:59 UTC
**Plan created:** Thursday 26 November 2026
**Team:** 4 people (combine roles if fewer)
**Rule:** the contract happy path and the two-lane verifier are never cut.

---

## 1. The one-sentence goal

By **20:00 UTC on 2 December**, a judge can open a public URL, click a seeded letter of
credit, see the EVM state and the Native receipt agree, re-verify the ML-DSA signature,
and watch a 3-minute video that proves the same flow happened on Diana testnet.

Everything else is optional.

---

## 2. Workstreams and ownership

| ID | Workstream | Owner | Primary output |
|---|---|---|---|
| **W1** | Contracts | A | `LetterOfCredit.sol`, libraries, Foundry tests, deploy/seed scripts |
| **W2** | Web app | B | Rebranded `dashboard/`, LC list/detail, create/console, design polish |
| **W3** | Verifier + integration | C | Two-lane verifier, receipt parser, signature re-check, API routes, E2E |
| **W4** | Product, docs, demo | D | README, submission copy, cover, video, judging narrative, QA |

Owners are functions, not names. If the team is 3, D merges into B/C. If the team is 2,
A takes W1+W3 and B takes W2+W4.

**Daily sync:** 09:00 UTC, 20 minutes. Each owner answers:

1. What is green on testnet?
2. What is blocked?
3. What will be cut if the next gate slips?

**Source of truth:** `docs/03-CONTRACT-SPEC.md` for behaviour,
`docs/04-ENCODING-AND-CRYPTO.md` for bytes. No implementation may silently diverge.

---

## 3. Gates

A gate is a hard go/no-go. Do not start the next phase's polish while a gate is red.

### G0 — Ready to build (26 Nov evening)

- [ ] These docs are reviewed and approved by the team.
- [ ] Public GitHub repository created, MIT license added.
- [ ] Four team members have GitHub access.
- [ ] Foundry project scaffolded at the repository root.
- [ ] `dashboard/` runs locally with `npm run dev`.
- [ ] Diana testnet RPC responds: `cast chain-id --rpc-url $QORE_EVM_RPC` returns `9800`.
- [ ] At least two funded EVM accounts for deployment and the demo relayer.
- [ ] Applicant account holds fUSD (faucet + `MsgConvertCoin`).
- [ ] EVM window includes `0x0901` and `0x0a01` (check before every deploy).
- [ ] A `qday-receipts` test call from a wallet succeeds and returns a receipt.

### G1 — Spikes pass (27 Nov, 18:00 UTC)

- [ ] **S1:** `pqcVerify` accepts a known-good ML-DSA-87 signature and rejects a
      tampered one on Diana.
- [ ] **S2:** `pqcKeyStatus` semantics are documented: input, return tuple, whether it
      is keyed by EVM address or public key, and how `possessionProven` behaves.
- [ ] **S3:** CrossVM `executeCrossVMCall(1, receipts, payload)` from a test contract
      writes a note; the note is visible on the Native lane; failure returns empty.
- [ ] **S4:** `qday-receipts` query/indexing path is known: how to find a receipt by
      sender and note, and how the LC contract's `qor1` address is derived.
- [ ] **S5:** Node ML-DSA-87 signer produces a signature accepted by `pqcVerify`.
- [ ] Contract skeleton compiles with `via_ir`.
- [ ] Findings recorded in `docs/10-RISKS-AND-OPEN-QUESTIONS.md`.

**If G1 is red:** stop feature work. The project is not viable without S1/S3/S5.
Escalate to the team and choose the documented fallback before writing the state
machine.

### G2 — Happy path on testnet (28 Nov, 20:00 UTC)

- [ ] `LetterOfCredit.sol` implements create, accept, present, approve ×2, settle.
- [ ] PQ key registration and rotation work.
- [ ] Every transition writes a receipt and reverts on receipt failure.
- [ ] 60+ Foundry tests pass, including the state × action matrix for the happy path.
- [ ] Contract deployed to Diana; address recorded in `deployments/testnet.json`.
- [ ] One LC created, accepted, presented, approved by both banks, settled on testnet.
- [ ] Both the fUSD transfer and the Native receipt are visible on explorers.

**If G2 is red:** cut discrepancy/arbitration from the demo and spend 29 Nov on the
happy path. Do not deploy a second contract to work around a bug; fix and redeploy.

### G3 — Hardened and seeded (29 Nov, 20:00 UTC)

- [ ] 100+ Foundry tests pass.
- [ ] Invariants: escrow balance, terminal immutability, approval ⇒ settled, no double
      spend, receipt hash consistency.
- [ ] Failure lab: receipt failure, fee-on-transfer, reentrancy, invalid proof,
      duplicate document, wrong signer, replayed signature, deadline boundaries.
- [ ] Five LCs seeded in five distinct states: Created, Accepted, Presented,
      Discrepant, Settled. Optional sixth: Refunded.
- [ ] All seed transactions and receipts recorded in `deployments/testnet.json`.
- [ ] Contract source verified on the explorer, or a source link is in the README.

**If G3 is red:** drop the sixth LC and the console. Keep the five states and the
failure lab.

### G4 — Web app + verifier live (30 Nov, 20:00 UTC)

- [ ] `dashboard/` rebranded to Qlarc; no `YourBrand` or template placeholder copy.
- [ ] Landing page tells the story and links to the live app.
- [ ] Dashboard lists the seeded LCs with real chain data.
- [ ] LC detail page shows parties, amount, state, documents, approvals, and a split
      EVM/Native timeline.
- [ ] Verifier checks state, receipt existence, sender, note fields, document inclusion,
      and re-verifies the PQ signature from calldata.
- [ ] Verifier passes all five seeded LCs and clearly shows one negative/tampered case.
- [ ] Mobile layout works; no horizontal scroll on the LC table.
- [ ] `npm run typecheck && npm run build` green.

**If G4 is red:** ship read-only dashboard + verifier. Cut the create/console UI; the
seeded LCs and the video carry the demo.

### G5 — Submission-ready (1 Dec, 20:00 UTC)

- [ ] README complete: story, architecture, live links, testnet addresses, tests,
      security model, limitations, team, license.
- [ ] 16:9 cover exported (PNG + source).
- [ ] 3-minute video draft recorded with the final script.
- [ ] Submission form draft: title, tagline, description, track, kits used, team,
      links, `qor1` address.
- [ ] AI usage note written if AI tools were used (special award).
- [ ] No unlabelled demo data; every metric has a source.

**If G5 is red:** freeze features. Spend 2 Dec on the video and submission only.

### G6 — Submit (2 Dec)

- [ ] **12:00 UTC:** code freeze. Only README/video/submission edits after this.
- [ ] **15:00 UTC:** final video recorded, uploaded, captions checked.
- [ ] **18:00 UTC:** submission form complete in a draft; links tested in incognito.
- [ ] **20:00 UTC:** submit.
- [ ] **20:30 UTC:** confirm confirmation email / dashboard status.
- [ ] **23:59 UTC:** deadline. Do not rely on the last hour.

---

## 4. Day-by-day plan

### Thursday 26 November — foundation

**W1:** scaffold Foundry, pin solc 0.8.28 + OZ 5.1.0, write interfaces and mocks.
**W2:** inventory the dashboard template; list every placeholder string and route.
**W3:** write the receipt parser and canonical note tests in TypeScript (no chain yet).
**W4:** finalise copy deck, demo storyboard, and submission checklist.

**End-of-day:** G0 green. No contract logic beyond interfaces.

### Friday 27 November — spikes and skeleton

**W1:** S1/S2/S3 spikes; `Merkle.sol`, `Receipts.sol`, key registry, create/accept.
**W2:** rebrand Logo, metadata, Navbar, Hero, Footer; build the app shell.
**W3:** S4/S5 spikes; signer CLI; fixture format; verifier skeleton.
**W4:** README first draft; cover concept; video shot list.

**End-of-day:** G1 green. If not, escalate before writing more Solidity.

### Saturday 28 November — happy path

**W1:** present, approve ×2, settle, receipt on every transition; 60+ tests.
**W2:** dashboard overview with real contract reads; LC table; state badges.
**W3:** deploy script; key registration; one full happy-path LC on Diana.
**W4:** record raw screen captures of the happy path for the video.

**End-of-day:** G2 green. One settled LC on testnet.

### Sunday 29 November — hardening and seed

**W1:** discrepancy, arbitration, expiry, bank silence, timeout; invariants; failure lab.
**W2:** LC detail page; document list; approval panel; timeline.
**W3:** seed five LCs; verifier checks all five; negative case.
**W4:** README technical sections; testnet table; gas table.

**End-of-day:** G3 green. Five states live.

### Monday 30 November — verifier and polish

**W1:** gas optimisation only if it does not change semantics; final contract review.
**W2:** create/console UI; responsive polish; empty/error states; accessibility pass.
**W3:** two-lane verifier UI; signature re-check; explorer links; API caching.
**W4:** video script table read; cover production; submission copy.

**End-of-day:** G4 green. A stranger can understand a seeded LC without narration.

### Tuesday 1 December — submission assets

**W1:** final test run, coverage report, deployment JSON audit.
**W2:** landing page copy, demo section, honesty banner; final visual QA.
**W3:** end-to-end test on a clean browser; fix only blockers.
**W4:** record video, edit to ≤3:00, captions, upload; final README.

**End-of-day:** G5 green. Everything except the final submit is done.

### Wednesday 2 December — freeze and submit

- 09:00 final stand-up; only blockers.
- 12:00 code freeze.
- 13:00 final link check: repo public, README renders, video unlisted/public, app live,
  explorer links resolve, `qor1` address copied correctly.
- 15:00 record final video if the draft has a defect.
- 18:00 submission draft complete.
- 20:00 submit.
- 20:30 verify confirmation.

---

## 5. Cut lines

### Never cut

- Immutable contract with no admin.
- PQ signature verification on every role action.
- Merkle inclusion verification for disclosed documents.
- Both-bank approval before settlement.
- Native receipt in the same transaction as settlement.
- Five seeded LCs.
- Two-lane verifier with the honesty statement.
- Public repo, README, license, video, testnet address.

### Cut in this order if behind

1. Create/console UI (use seeded LCs + CLI for the demo).
2. Landing page animations and extra sections.
3. Sixth (Refunded) LC.
4. Gas table and coverage badge.
5. Discrepancy demo (keep contract tests; show the state in the dashboard).
6. Selective disclosure UI (keep the contract feature; show one disclosed doc).
7. Mobile polish below 380px.

### Never do to save time

- Do not fake a transaction hash or explorer link.
- Do not label a mock as a testnet deployment.
- Do not add an admin key to "fix" a stuck LC.
- Do not skip the receipt call to make settlement cheaper.
- Do not claim the chain proves document authenticity.

---

## 6. Risk buffers

| Risk | Buffer |
|---|---|
| Precompile ABI differs from docs | S1/S2 on Day 1; fallback documented in `10-RISKS` |
| CrossVM receipt schema differs | S3/S4 on Day 1; indexer fallback |
| No reliable ML-DSA signer | S5 on Day 1; use a Rust/WASM signer or QoreChain wallet |
| EVM window closed | Deploy by 28 Nov; retry window; record locally if needed |
| Testnet instability | Keep a local Anvil deployment with mocks for the video backup |
| Team member unavailable | Cross-train W1/W3 and W2/W4; docs are the handoff |
| Video overruns | Script is timed; record segments separately; hard cut at 2:55 |

---

## 7. Daily scoreboard

Post in the team channel every evening:

```text
Date:
Gate:            green / amber / red
Tests:           X passing / Y total
Testnet LCs:     Created X · Accepted X · Presented X · Discrepant X · Settled X
Verifier:        X/5 seeded LCs pass
Web build:       green / red
Blocked by:
Cut tomorrow if still red:
```

A gate is green only when every checkbox is true and the evidence link is in
`deployments/testnet.json` or the PR.

---

## 8. Definition of winning

The judge should be able to answer these five questions in under three minutes:

1. **What is it?** A letter of credit that settles on documents, with PQ signatures and
   a cross-VM receipt.
2. **Why QoreChain?** PQ precompiles make role signatures quantum-resistant; CrossVM
   makes the public receipt possible in the same transaction as settlement.
3. **Does it work?** Five LCs in five states on Diana; one full settlement with both
   lanes visible.
4. **Is it safe?** Immutable, no admin, domain-separated signatures, Merkle proofs,
   exact-transfer checks, bounded liveness, 100+ tests.
5. **Is it honest?** The verifier states exactly what is and is not proven.

If any answer is missing, fix that before adding another feature.
