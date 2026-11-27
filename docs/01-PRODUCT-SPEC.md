# 01 — Product Specification

**Product:** Qlarc
**Category:** Cross-VM trade finance
**Network:** QoreChain Diana testnet
**Audience:** hackathon judges, trade-finance operators, QoreChain ecosystem users
**Status:** implementation specification

---

## 1. Name and positioning

**Qlarc** = **Q**ore **L**etter of credit with **A**rbitration, **R**eceipts, and
**C**ross-VM proofs.

**Tagline:** *Documents decide. Signatures prove. The chain remembers.*

**One-liner:** Qlarc is a quantum-safe letter of credit that escrows fUSD, verifies
multi-party ML-DSA-87 approvals over a committed document bundle, and settles only when
a matching public receipt is written to QoreChain's Native lane in the same transaction.

**Elevator paragraph:** A letter of credit is a conditional promise: the bank pays when
the right documents arrive. Today that promise lives in email and paper, and a single
missing or disputed document can trap an exporter's working capital. Qlarc puts the
conditions in one immutable contract, lets each party sign with a post-quantum key,
keeps the document bundle private behind a Merkle root, and makes settlement and its
public receipt atomic across QoreChain's EVM and Native lanes. The result is not a
black-box oracle; it is an auditable rulebook that anyone can verify.

---

## 2. The problem

### 2.1 Operational

- A typical LC involves an applicant (importer), beneficiary (exporter), issuing bank,
  advising bank, and sometimes an arbitrator or document checker.
- Documents are presented as PDFs over email or bank portals. Banks manually check
  compliance. Discrepancy rates in trade finance are commonly reported in the tens of
  percent.
- A discrepancy can freeze payment for weeks. Small exporters feel it most.
- The audit trail is fragmented: the bank's portal, the exporter's email, the shipping
  company's system, and the legal file do not share a verifiable log.

### 2.2 Trust

- Existing on-chain trade-finance products often put a hash on-chain but keep the rules
  in a server. The chain becomes a notary, not an enforcer.
- Others use an oracle to attest "documents are compliant." That replaces the bank's
  judgement with a new trusted party.
- Most use ECDSA signatures, which are not resistant to a future quantum adversary.
  Trade documents can have long legal tails; "store now, forge later" matters.

### 2.3 Why now

- QoreChain provides ML-DSA-87 verification as a precompile, so a contract can require
  post-quantum role signatures without implementing lattice cryptography on-chain.
- The CrossVM precompile can write to an allowlisted Native contract atomically, so the
  public receipt does not depend on a separate relayer or indexer.
- `qday-receipts` is explicitly available for Cross-VM builders and accepts a compact
  note, which is exactly the shape of an LC state receipt.

---

## 3. The insight

An LC does not need the chain to read the invoice. It needs the chain to answer four
questions:

1. **Who** authorised this action, with a key that is still valid?
2. **Which document bundle** did they authorise, and can a disclosed document be proven
   to be inside it?
3. **Did both banks** approve the same bundle before the deadline?
4. **Did the payment and its public receipt** happen together?

Qlarc answers those four questions and deliberately refuses to answer "is the document
genuine?" That is the bank's and the legal system's job. The product is honest about the
boundary, which makes the proof stronger, not weaker.

---

## 4. Personas

### 4.1 Maya — exporter / beneficiary

- Runs a 30-person solar-equipment manufacturer.
- Ships to buyers in three countries; each order needs an LC.
- Pain: a typo in a packing list can delay payment by a month.
- Wants: present documents once, see exactly what the bank approved, get paid
  atomically when both banks sign.
- Does not want: her full document bundle public on-chain.

### 4.2 Daniel — importer / applicant

- Buys components from Maya.
- Pain: wires funds and hopes the documents arrive; disputes are slow.
- Wants: funds escrowed, a bounded refund path if the exporter never presents, and a
  neutral arbitrator if documents are disputed.
- Does not want: an admin who can move his escrow.

### 4.3 Priya — issuing-bank operations

- Reviews presentations and signs approvals.
- Pain: she cannot prove later which document root she approved, or that her approval
  was the one that triggered payment.
- Wants: a single digest bound to the LC, document root, and decision; a clear audit
  trail; no ability to be spoofed by a relayer.

### 4.4 Omar — arbitrator

- Handles the small percentage of presentations that become disputes.
- Pain: unclear deadlines and no enforceable default.
- Wants: a bounded window, a clear outcome (pay or refund), and a public record.
- Does not want: unlimited discretion or an admin override.

### 4.5 The judge

- Has 10–15 minutes and many projects to review.
- Wants: a clear problem, a live demo, real QoreChain tech, evidence of correctness,
  and no overclaiming.
- Will be convinced by: five LCs in five states, a two-lane receipt that matches, a
  re-verified PQ signature, and a test suite that tries to break the contract.

---

## 5. Jobs to be done

| ID | When... | I want to... | So I can... |
|---|---|---|---|
| J-01 | I am the importer | create an LC with agreed terms and escrow fUSD | commit to pay without handing cash to a middleman |
| J-02 | I am the exporter | accept the LC and see the exact terms hash | start shipping with confidence |
| J-03 | I am the exporter | present a document bundle and disclose only what is needed | satisfy the bank without publishing my full file |
| J-04 | I am the issuing bank | approve or dispute the exact bundle I reviewed | avoid approving a different root |
| J-05 | I am the advising bank | independently approve or dispute | prevent a single bank from moving funds alone |
| J-06 | I am the arbitrator | resolve a dispute before a deadline | give both parties a bounded outcome |
| J-07 | I am any party | recover funds if the other side stalls | avoid indefinite lockup |
| J-08 | I am an observer | verify the EVM state and the Native receipt | trust the result without trusting the UI |
| J-09 | I am the exporter | prove one document was in the bundle | satisfy a specific compliance request without revealing the rest |

---

## 6. User journeys

### 6.1 Happy path — create to settlement

1. **Onboard keys.** Each role registers an ML-DSA-87 public key to its EVM address.
   Registration includes a possession signature.
2. **Create.** Applicant and issuing bank sign the canonical terms. Applicant approves
   fUSD; the contract pulls exactly `amount` into escrow. State: `Created`.
3. **Accept.** Beneficiary signs acceptance before `expiry`. State: `Accepted`.
4. **Present.** Beneficiary builds a Merkle tree over the document bundle, signs the
   root + count + disclosed-set hash, and submits selected disclosures. The contract
   verifies each proof and emits `DocumentVerified`. State: `Presented`.
5. **Approve.** Issuing bank signs approval bound to the root. State stays `Presented`;
   `issuingApproved = true`. Advising bank signs the same root. On the second approval,
   the contract:
   - sets state `Settled`,
   - transfers exactly `amount` fUSD to the beneficiary,
   - writes a `SETL` receipt to `qday-receipts` through CrossVM,
   - emits `LCSettled` and `ReceiptAnchored`.
6. **Verify.** Anyone opens the LC page or `/verify`, sees the EVM event and the Native
   receipt, and re-verifies the signature from calldata.

### 6.2 Discrepancy path

1. After presentation and before `decisionDeadline`, either bank raises a discrepancy
   with a reason hash. State: `Discrepant`.
2. The arbitrator reviews off-chain evidence and calls `resolveDiscrepancy` with
   `PAY` or `REFUND` before `arbitrationDeadline`.
3. `PAY` settles to the beneficiary; `REFUND` returns fUSD to the applicant.
4. If the arbitrator misses `arbitrationDeadline`, anyone can call
   `claimArbitrationTimeout`; the applicant is refunded. State: `Refunded`.

### 6.3 Stalled paths

- **No acceptance / no presentation by expiry:** anyone calls `claimExpiry`; applicant
  is refunded.
- **Banks miss the decision deadline after presentation:** beneficiary (or anyone) calls
  `claimBankSilence`; beneficiary is paid. This prevents a bank from freezing a compliant
  presentation by doing nothing.
- **Receipt failure:** the whole transaction reverts. The state does not advance and the
  fUSD does not move. The action can be retried.

### 6.4 Verification journey

1. User enters an LC ID or opens a shared link.
2. Verifier loads EVM state and events.
3. Verifier reconstructs the expected note for each transition.
4. Verifier finds the Native transaction that wrote the note.
5. Verifier checks sender, target, note fields, and timestamp.
6. Verifier re-runs `pqcVerify` on the signature extracted from calldata.
7. Verifier shows a checklist with pass/fail and the honesty statement.

---

## 7. Scope

### 7.1 Must have (P0)

| ID | Requirement |
|---|---|
| P-01 | One immutable `LetterOfCredit.sol`; no admin, pause, upgrade, or governance |
| P-02 | Five roles; role addresses fixed per LC at creation |
| P-03 | ML-DSA-87 signature required for create (applicant + issuing bank), accept, present, approve, discrepancy, resolve |
| P-04 | PQ key registration with possession proof; rotation with old + new key |
| P-05 | fUSD escrow with exact-transfer checks |
| P-06 | Six states: Created, Accepted, Presented, Discrepant, Settled, Refunded |
| P-07 | Merkle document bundle with selective disclosure and per-document inclusion proof |
| P-08 | Two-bank approval; second approval settles atomically |
| P-09 | Every state transition writes a canonical ≤140-byte receipt via CrossVM |
| P-10 | Expiry refund, bank-silence settlement, arbitration-timeout refund |
| P-11 | Public two-lane verifier with signature re-check and honesty statement |
| P-12 | Five seeded LCs in five states on Diana |
| P-13 | README, license, cover, ≤3-minute video, `qor1` testnet address |
| P-14 | 100+ Foundry tests, state × action matrix, invariants, failure lab |

### 7.2 Should have (P1)

- Create/console UI for a live demo.
- Gas table for each transition.
- Golden-vector JSON checked into `fixtures/golden/`.
- Explorer source verification.
- A negative verifier case (tampered note) that visibly fails.
- Mobile layout for the dashboard and LC detail.

### 7.3 Could have (P2)

- A sixth Refunded LC.
- Document file upload and local hashing in the browser.
- A "copy proof bundle" button that downloads the event + receipt + signature JSON.
- A small architecture animation on the landing page.
- An `AI_USAGE.md` for the special award.

### 7.4 Will not have (out of scope)

- Real bank onboarding, KYC, or legal enforceability.
- Fiat rails, SWIFT integration, or real shipping data.
- A custom QoreChain Native contract or governance proposal.
- WDT, Aegis, or any target outside `qday-receipts`.
- An oracle that attests document authenticity.
- A token, NFT, DAO, or governance token.
- A rollup or RDK app (QoreTrade is deferred).
- Mainnet deployment.
- A mobile native app.
- An admin recovery path for lost keys.

---

## 8. Functional requirements detail

### 8.1 Roles

| Role | Can do | Cannot do |
|---|---|---|
| Applicant | Create with issuing bank, fund, claim expiry refund, receive arbitration refund | Approve documents, settle alone |
| Beneficiary | Accept, present, receive settlement | Create, approve, resolve |
| Issuing bank | Co-create, approve, raise discrepancy | Settle alone, resolve |
| Advising bank | Approve, raise discrepancy | Create, settle alone, resolve |
| Arbitrator | Resolve discrepancy | Create, approve, move funds outside resolution |

All five addresses must be distinct and non-zero at creation. The applicant and issuing
bank must have registered PQ keys before creation. The other roles must register before
their first signed action; if they do not, the liveness paths still work.

### 8.2 Amounts and time

- fUSD has 6 decimals.
- `amount` must be > 0 and ≤ 1,000,000,000 fUSD (`1e15` micro-units).
- `expiry` must be in the future at creation.
- `arbitrationDeadline` must be ≥ `expiry + DECISION_WINDOW + 7 days`.
- `DECISION_WINDOW` is a constant 5 days.
- All timestamps are Unix seconds.

### 8.3 Documents

- `documentCount` is 1–1,024.
- Each disclosed document has: index, tree size, doc type, content hash, issuer role,
  issued-at, Merkle proof.
- The contract verifies the leaf and proof; it does not store the document.
- The bundle root and disclosed-set hash are signed by the beneficiary.
- The UI shows disclosed documents; undisclosed documents are represented by a count and
  a lock icon.

### 8.4 Receipts

- Every transition writes one note.
- Note format is fixed in `04-ENCODING-AND-CRYPTO.md`.
- Note length must be ≤140 bytes.
- The note is emitted in `ReceiptAnchored` and written to `qday-receipts`.
- If the write fails, the transition reverts.

### 8.5 Liveness

| Situation | Function | Caller | Outcome |
|---|---|---|---|
| Created/Accepted past expiry | `claimExpiry` | anyone | refund applicant |
| Presented past decision deadline, no dispute | `claimBankSilence` | anyone | pay beneficiary |
| Discrepant past arbitration deadline | `claimArbitrationTimeout` | anyone | refund applicant |

No admin is needed because the outcomes are deterministic.

---

## 9. UX principles

1. **State first.** The LC state and amount are the largest elements on the page.
2. **Two lanes, one truth.** The timeline is split into EVM and Native lanes; matching
   events are visually paired.
3. **Show the bytes.** Every hash, note, and signature has a copy button and an explorer
   link. Judges should be able to inspect, not just trust.
4. **Say what is not proven.** The honesty banner is part of the product, not a footnote.
5. **No dead ends.** Every empty state explains the next action; every error names the
   contract error and the fix.
6. **Demo data is labelled.** A seeded LC has a `Seeded` badge; a mock has a `Mock`
   badge.
7. **Accessible by default.** Keyboard navigation, visible focus, contrast ≥ WCAG AA,
   reduced-motion support.

---

## 10. Copy deck

### 10.1 Landing page

**Eyebrow:** `CROSS-VM · QUANTUM-SAFE TRADE FINANCE`

**Headline:** `Letters of credit that settle themselves.`

**Subhead:** `Qlarc escrows fUSD, verifies ML-DSA-87 approvals over a private document
bundle, and writes a public receipt to QoreChain's Native lane in the same transaction
that pays the exporter.`

**Primary CTA:** `Open the live dashboard`
**Secondary CTA:** `Verify an LC`

**Three proof points:**

- `Two banks, one root` — settlement needs both approvals bound to the same document
  Merkle root.
- `Selective disclosure` — prove one document is in the bundle without publishing the
  rest.
- `Two lanes, one receipt` — the fUSD transfer and the Native receipt are atomic.

**Honesty line:** `Qlarc proves who signed and what was committed. It does not prove the
goods exist or that a document is genuine.`

### 10.2 Dashboard

- Title: `Letter-of-credit desk`
- Subtitle: `Live on QoreChain Diana · five seeded credits`
- Cards: `Escrowed`, `Active`, `Settled`, `In dispute`
- Table empty state: `No letters of credit yet. Seed the demo or create one.`
- Lane status: `EVM lane`, `Native lane`, `Receipts matched`
- Activity empty state: `No receipts yet. The first state transition will appear here.`

### 10.3 LC detail

- Header: `LC-0001 · 1,000.00 fUSD`
- State badge: `Created`, `Accepted`, `Presented`, `Discrepant`, `Settled`, `Refunded`
- Sections: `Parties`, `Terms`, `Documents`, `Approvals`, `Timeline`, `Proof`
- Action labels: `Accept credit`, `Present documents`, `Approve bundle`, `Raise
  discrepancy`, `Resolve dispute`, `Claim expiry`, `Claim bank silence`, `Claim timeout`
- Honesty banner: `This page proves role signatures and document inclusion. It does not
  prove the documents are authentic or the goods exist.`

### 10.4 Verifier

- Title: `Verify an LC`
- Input label: `LC ID or share link`
- Button: `Verify on both lanes`
- Result: `Verified on both lanes` / `Not verified`
- Checks: `Contract state`, `Role signature`, `Document inclusion`, `Receipt exists`,
  `Receipt sender`, `Note matches event`, `Timestamp matches`
- Disclaimer: `Verification is cryptographic and procedural. It is not a legal opinion
  or a guarantee of payment.`

### 10.5 Error messages

| Contract error | UI message |
|---|---|
| `InvalidState` | `This action is not available in the current state.` |
| `Expired` | `The credit expired before this action.` |
| `DeadlinePassed` | `The deadline for this action has passed.` |
| `DeadlineNotPassed` | `This action is not available until the deadline.` |
| `KeyNotRegistered` | `This role has not registered a PQ key yet.` |
| `InvalidSignature` | `The PQ signature did not verify for this action.` |
| `InvalidProof` | `A disclosed document is not inside the committed bundle.` |
| `ReceiptFailed` | `The Native receipt failed, so the transaction was reverted. Retry when the lane is available.` |
| `InvalidTransfer` | `The token moved a different amount than expected.` |

---

## 11. Success metrics

### 11.1 Hackathon acceptance

- Five LCs in five states on Diana, all visible in the dashboard.
- One settled LC with a matching Native receipt and explorer links.
- One discrepant LC with a resolved outcome or a visible timeout path.
- Verifier passes 5/5 seeded LCs and fails a tampered fixture.
- 100+ Foundry tests, zero failures.
- `npm run typecheck` and `npm run build` green.
- Video ≤3:00, audio intelligible, captions.
- Public repo, MIT license, README with testnet addresses and `qor1` address.

### 11.2 Quality targets

| Metric | Target |
|---|---|
| Core contract line coverage | ≥90% |
| Branch coverage on state machine | ≥85% |
| Gas for create (2 PQ verifies + receipt) | < 600k |
| Gas for settle (transfer + receipt) | < 350k |
| Note length | ≤140 bytes for every transition |
| Lighthouse performance (landing) | ≥90 |
| Lighthouse accessibility | ≥95 |
| Mobile width | 360px without horizontal scroll |
| Verifier latency (cached) | < 2s |

Targets are goals, not claims. Report actual numbers in the README.

---

## 12. Competitive differentiation

| Project type | What they do | Qlarc difference |
|---|---|---|
| Haven Ledger | Document/escrow flow with Foundry tests and rollback | Qlarc adds selective disclosure, two-bank bound approvals, and a canonical Native receipt per transition |
| Cross-VM Escrow | Escrow across lanes | Qlarc conditions release on a document Merkle root and PQ role signatures, not just a depositor signature |
| QoreVest / VestCross | Vesting and cross-VM asset movement | Qlarc is a trade-finance state machine, not a vesting schedule |
| QoreRollup | Live RDK rollup | Qlarc is an application, not infrastructure; it uses CrossVM rather than competing with the rollup |
| Generic LC dApps | Hash-on-chain, rules off-chain | Qlarc keeps the state machine and approvals on-chain and proves document inclusion |

Do not name competitors in the video unless the comparison is factual and generous. The
goal is to show a distinct mechanism, not to attack another team.

---

## 13. Demo narrative

The 3-minute story is in `09-DEMO-AND-SUBMISSION.md`. The product narrative is:

1. **Maya has a buyer, a bank, and a deadline.** Show the problem in one sentence.
2. **The credit is one object.** Show the LC detail page: parties, amount, state, terms
   hash.
3. **Documents are private but provable.** Show three documents, two disclosed, one
   locked; show the Merkle proof check.
4. **Two banks, one root.** Show both approvals and the exact digest each signed.
5. **Settlement is atomic.** Show the fUSD transfer and the Native receipt side by side.
6. **Disputes are bounded.** Show the discrepant LC and the timeout rule.
7. **Anyone can check.** Run the verifier, show the signature re-check, read the honesty
   line.

---

## 14. Open product questions

| Question | Default decision | Owner |
|---|---|---|
| Should the create form support all five roles in one browser session? | Yes, demo mode only; label keys as demo | W2 |
| Should documents be uploaded or only hashed? | Hash locally; store files in `fixtures/docs` for the demo | W3 |
| Should the verifier show the full note or a decoded view? | Both: decoded fields plus raw note | W3 |
| Should the dashboard show a fiat value? | No; fUSD only, no price oracle | W2 |
| Should the landing page include a live LC counter? | Yes, from the contract; label "Diana testnet" | W2 |
| Should the app support wallet connection? | Optional; the demo relayer is permissionless and clearly labelled | W2 |
| Should the UI expose key rotation? | Contract yes; UI only in console if time | W2 |

---

## 15. Product definition of done

A stranger can land on the site, understand the problem in 20 seconds, open a seeded LC,
see the two lanes agree, run the verifier, read what is not proven, and find the repo and
the video. If any of those steps requires a narrator, the product is not done.
