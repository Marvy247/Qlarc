# 09 — Demo and Submission

**Deadline:** 2 December 2026, 23:59 UTC
**Track:** Cross-VM
**Rule:** every link and hash in the submission must come from `deployments/testnet.json`.
Never invent an address, transaction, or seeded state.

---

## 1. Submission fields

| Field | Value |
|---|---|
| Title | **Qlarc — quantum-safe letters of credit** |
| Tagline | Documents decide. Signatures prove. The chain remembers. |
| Track | Cross-VM |
| Repo | <https://github.com/Marvy247/Qlarc> (public, MIT) |
| Live app | <https://qlarc.vercel.app> |
| Demo video | `<VIDEO_URL>` (≤3:00) |
| Cover | `assets/cover.jpg` (16:9) |
| Contract | `0x18262cE4C598bC8Ec9953481e564A9dfe0e17e6F` (block 10852807) |
| `qor1` address | `qor1rqnzeex9nz7gajv4xjq72e9fmlswzln0r0g324` |
| Seeded LCs | `LC-0001`–`LC-0005`, 930 fUSD total |
| Team | <!-- your name + links --> |

### Kits used (tick only what is genuinely used)

- [x] QoreChain EVM / Solidity
- [x] CrossVM precompile → `qday-receipts`
- [x] PQ precompiles (`pqcVerify`)
- [x] fUSD
- [ ] QoreSeal / QoreSign / other kits — do not tick unless integrated

### Description (short)

> Qlarc turns a multi-party letter of credit into one immutable, document-conditioned
> agreement. Five roles authorise actions with ML-DSA-87 signatures; the beneficiary
> commits a Merkle root over the trade documents and selectively discloses leaves; both
> banks must approve the same root. The second approval releases fUSD and writes a compact
> canonical receipt to `qday-receipts` on the Native lane in the same EVM transaction. A
> public verifier reconstructs each note from events, re-checks role signatures from
> calldata, proves document inclusion, and matches the Native receipt by sender and note.

---

## 2. Demo video (≤3:00)

Record segments separately, then cut. Hard stop at 2:55. A machine-ready prompt plus
narration, cards, ffmpeg recipe, and QA list live in [`12-DEMO-VIDEO-PROMPT.md`](12-DEMO-VIDEO-PROMPT.md).

| Time | Shot | What to say |
|---:|---|---|
| 0:00–0:20 | Landing hero | "A letter of credit pays when documents match. Qlarc makes that rule enforceable on-chain." |
| 0:20–0:45 | Dashboard | Five seeded LCs in five states; point at the settled one and the discrepant one. |
| 0:45–1:10 | LC detail | Parties, fUSD amount, Merkle root, both approvals, EVM/Native timeline. |
| 1:10–1:35 | Verifier (LC 1) | "It re-checks the role signatures from calldata, proves each disclosed document against the root, and matches every note to the Native receipt from the contract's qor1 address." |
| 1:35–1:55 | Verifier (tampered) | Show a failing fixture: changed note, wrong sender, or broken proof. |
| 1:55–2:15 | Discrepancy LC | Reason hash, arbitration deadline, bounded path. |
| 2:15–2:35 | Contract + explorer | Immutable contract, no owner, real tx hashes, both lanes. |
| 2:35–2:55 | Honesty card | "It proves signatures and inclusion, not that the document is genuine." |

**Do not** show a mock transaction, a fake metric, or an unlabelled demo value.

---

## 3. Cover

- File: `assets/cover.jpg` (16:9, 1392×752 or larger).
- Source prompt is recorded in `assets/cover-prompt.txt`.
- Must not contain generated text that claims facts. Keep it abstract: two lanes,
  document, lock, quantum motif, navy/cyan.

---

## 4. AI usage note (Best AI-Native special award)

```text
AI tools were used for implementation assistance (contracts, tests, dashboard, docs) and
for code review. Every AI-generated change was reviewed and verified with the local test
suite (144 Foundry tests, 2 skipped fork-only), the dashboard typecheck/build, and the
golden-vector checks (42 assertions).
No AI tool holds a role key, signs on-chain actions, or submits transactions in the demo.
The ML-DSA-87 signer is a local CLI used by the operator.
```

Adjust to the actual tools used before submitting.

---

## 5. Known limitations to state explicitly

- Hackathon prototype, testnet only, not audited.
- The chain proves signatures and Merkle inclusion, not document authenticity, goods, or
  bank solvency.
- If `qday-receipts` is unavailable, transitions revert by design (atomicity over
  liveness).
- The Native sender is derived unless `NEXT_PUBLIC_LC_QOR1` is configured; label it
  `partial` until Spike S4 is recorded.
- Branch coverage is 64.89%; the 85% stretch target was not reached.

---

## 6. Pre-submit checklist

- [ ] Repo is public and the README renders in incognito.
- [x] `deployments/testnet.json` contains the contract, `qor1`, five seeded LCs, and tx
      hashes.
- [ ] Explorer links resolve for the contract and at least one transaction.
- [x] Verifier passes the five seeded LCs (`/api/verify/1..5` → "Verified on both lanes").
      For the failing shot, open `/verify/999` (honest "LC does not exist" failure).
- [ ] Video is ≤3:00, captions checked, uploaded.
- [ ] Cover is 16:9 and attached.
- [x] Every ticked kit is actually used.
- [ ] Team names and links filled.
- [x] No `.env`, private key, seed phrase, or secret fixture is committed.
- [ ] Submission form submitted before 23:59 UTC.

### Local demo commands

```bash
cd dashboard && npm run dev            # http://localhost:3000
cd ../tools/e2e && node seed.mjs --manifest-only   # refresh manifest from chain logs
```

Screenshots for the submission form and README are in `assets/screenshots/`; regenerate
them with `cd tools/screenshots && node capture.mjs` while the dev server runs.
