# 12 — Demo video brief (for an AI assistant, then for a human recording)

Two audiences, one file:

- **§1 is a prompt.** Paste it into Claude Code (or any agent with a browser) if you want a
  machine-made draft before you record your own.
- **§2–§5 are the script.** They work unchanged as your own voiceover sheet.

Hard rules for both: nothing is mocked, no transaction is broadcast, no key is loaded,
and no claim goes beyond what the chain can prove.

---

## 1. Prompt to paste

```text
You are producing a ≤2:55 product demo video for Qlarc, a hackathon submission on the
QoreChain Diana testnet (Cross-VM track). Work in /path/to/qlarc.

App:      https://qlarc.vercel.app
Repo:     https://github.com/Marvy247/Qlarc
Viewport: 1920x1080, no device scale tricks, no dev overlay.

Produce two artifacts:
1. tools/video/record.mjs — a Playwright script that drives the app and records the
   segments described below. Add playwright as a devDependency in tools/video only.
2. assets/demo/qlarc-demo.mp4 — 1920x1080, 30fps, H.264 + AAC, ≤2:55, plus
   assets/demo/qlarc-demo.srt with the narration roughly timed.

Constraints, all non-negotiable:
- Read only. Do not sign, do not broadcast, do not touch .env / .env.local, do not
  install anything outside tools/video, do not modify app source.
- Never display a fabricated hash, amount, address, or state. If a page shows an error
  or an empty state, record it and note it; do not paper over it.
- The numbers to show come from the live app and from deployments/testnet.json. Do not
  re-type them from this brief — read them from the page.
- Wait for data: poll for the dashboard table rows / verifier result before scrolling.
  Framer Motion sections below the fold need ~1s of dwell before they paint.
- Scroll smoothly and slowly (mouse wheel in steps, ~120ms apart). No jump cuts mid-page.
- Keep every shot on screen long enough to read: ≥6s for a data page, ≥4s for a hero.
- If a segment comes out blank or unreadable, re-record it rather than cutting around it.

Segments (target durations, total 2:55):
1. 0:00–0:20  https://qlarc.vercel.app/ — hero, one slow scroll to the "Two lanes, one
   transition" section, stop there. Narration line A.
2. 0:20–0:45  /dashboard — hold on the portfolio table, highlight (hover, no click) the
   settled row and the discrepant row. Narration line B.
3. 0:45–1:10  /lc/1 — top card, then scroll to the Merkle root and the approvals, then to
   the EVM/Native timeline. Narration line C.
4. 1:10–1:35  /verify/1 — hold on "Verified on both lanes", then scroll to the checks.
   Narration line D.
5. 1:35–1:55  /verify/999 — the honest failure. Narration line E.
6. 1:55–2:15  /lc/4 — the discrepant LC: reason hash, arbitration deadline. Line F.
7. 2:15–2:35  /docs — the deployment panel with the contract address and block. Line G.
8. 2:35–2:55  title card rendered in the video script (not a screenshot): Qlarc, the
   guarantee list, and the limitations line. Line H.

Audio: build the narration as AI TTS (or leave the audio track silent and emit the .srt).
Do not clone a real person's voice. Music is optional, must be royalty-free, and must sit
under -20 LUFS so speech stays clear.

Deliverables in your reply: the ffprobe summary (duration, resolution, fps, audio),
the segment list with actual durations, and anything you had to re-record and why.
```

---

## 2. Narration (write once, use for TTS or your own voice)

| # | Line | Words |
|---|---|---:|
| A | "A letter of credit is a promise: the bank pays when the documents match. Qlarc puts that rule where nobody can edit it." | 24 |
| B | "Five letters of credit, five states, all read from the live contract. Five hundred settled, one hundred in dispute, one created and waiting." | 23 |
| C | "Each credit pins five role addresses and their ML-DSA-87 keys. The documents are committed as one Merkle root — and only the leaves the beneficiary chooses are ever revealed." | 30 |
| D | "The verifier is permissionless. It rebuilds the receipt from the EVM events, re-checks the signature from calldata, and matches the Native note by sender — no wallet, no trust." | 29 |
| E | "Ask it about something that doesn't exist and it says so. It never returns a green check it can't prove." | 21 |
| F | "Disputes aren't a dead end. A discrepancy has a reason hash and a deadline, and every waiting state has a deterministic exit — expiry refund, bank silence, or arbitration timeout." | 30 |
| G | "One contract, no owner, no pause, no upgrade, no rescue. Every address and transaction hash on screen is in the repo's deployment manifest." | 26 |
| H | "It proves a signature, an inclusion, and a receipt — not that the goods exist or the bank is solvent. That narrow promise is the honest one." | 26 |

Pace these at ~150 words per minute; the table above lands just under 2:10 of speech,
leaving room to breathe.

---

## 3. On-screen text cards

Only these, and only in the video script's own renderer — never as a fake app screenshot.

- `0:00` — **Qlarc** · Quantum-safe letters of credit
- `2:35` — **One immutable contract.** No owner. No pause. No upgrade. No rescue.
- `2:44` — **Proves:** role signatures, document inclusion, two-lane settlement.
  **Does not prove:** document authenticity, goods, solvency.
- `2:52` — `github.com/Marvy247/Qlarc` · `qlarc.vercel.app`

---

## 4. Technical recipe

```bash
mkdir -p tools/video assets/demo && cd tools/video
npm init -y && npm i -D playwright && npx playwright install chromium
# record.mjs writes one .webm per segment into assets/demo/raw/
cd ../..
# stitch + transcode (segments in numeric order)
ffmpeg -f concat -safe 0 -i assets/demo/segments.txt \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -r 30 \
  -c:a aac -b:a 160k assets/demo/qlarc-demo.mp4
ffprobe -v error -show_entries format=duration:stream=width,height,r_frame_rate \
  -of default=nw=1 assets/demo/qlarc-demo.mp4
```

Playwright recording hints:

- `browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: 'assets/demo/raw', size: { width: 1920, height: 1080 } } })`
- One context per segment, `await context.close()` to flush each file.
- Prefer `page.waitForSelector` on real content (`text=LC-0001`, `text=Verified on both lanes`) over fixed sleeps; keep 1s dwells after scrolls.
- The existing `tools/screenshots/capture.mjs` already encodes the per-page waits — read it first and reuse its selectors.
- Kill the Next dev badge by running against Vercel, not localhost, unless you need `DEMO_MODE`.

---

## 5. QA before uploading

- [ ] Duration ≤ 3:00 (hard limit 2:55 in the edit).
- [ ] 1920×1080, readable at 50% scale — zoom if the table text is small.
- [ ] Every figure on screen matches `deployments/testnet.json` and the live app today.
- [ ] No wallet prompt, no `.env`, no key, no mnemonic, no terminal with secrets.
- [ ] `/verify/999` failure is included and explained — do not cut it for time.
- [ ] Captions match the spoken audio; no auto-caption misreads of "Qlarc", "fUSD", "qday-receipts", "ML-DSA-87".
- [ ] Limitations card present at the end.
- [ ] Uploaded unlisted/public, link pasted into `docs/09-DEMO-AND-SUBMISSION.md` (`VIDEO_URL`).
