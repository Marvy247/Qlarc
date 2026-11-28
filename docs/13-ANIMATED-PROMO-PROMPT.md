# 13 — Paste prompt for an animated promo (no repo access)

For Claude on the web, which cannot read this repository. Everything it needs is inside the
prompt below: facts, copy, timing, and the constraint that it must not fake the app. It
produces one HTML file you screen-record; it cannot render an mp4 itself.

The prompt was used once. Its output is in the repo root (`qlarc-promo.html`,
`qlarc-promo.srt`) and the rendered draft is `assets/demo/qlarc-promo.mp4`:
1920x1080, 30fps, exactly 175s, silent, captions burned in.

Re-render after any edit to the HTML with `node tools/video/render-promo.mjs` — headless
Chrome seeks every frame via the page's `?t=` hook and pipes them into ffmpeg, so nothing
drops or drifts. Takes ~15 minutes. Add `--no-captions` for a clean plate to lay a
voiceover under, and `FROM=`/`TO=` to test a single scene in seconds.

If the seeded portfolio changes (a sixth LC, a redeploy), update the two numbers the prompt
allows — "five states" and the contract address — before pasting.

---

```text
Build a self-contained animated product video (motion graphics) for a hackathon project.
You have no access to the codebase, so everything you need is stated here. Do not invent
anything beyond it.

DELIVERABLE
- One file: qlarc-promo.html. No build step, no CDN, no external fonts, images or network
  requests. Must run by double-clicking in Chrome.
- Fixed 1920x1080 stage, letterboxed and centred in any window (scale with CSS transform).
- Duration exactly 175 seconds, silent, no audio track.
- Also output qlarc-promo.srt: the narration lines below as 8 cues, timed to the scene
  boundaries, so a voiceover can be added later.

THE PRODUCT (all true; use only these facts)
Qlarc is a quantum-safe letter of credit system on QoreChain's Diana testnet, Cross-VM track.
- One immutable smart contract escrows fUSD. It has no owner, no pause, no upgrade, no rescue.
- Five roles — applicant, beneficiary, issuing bank, advising bank, arbitrator — authorise
  actions with ML-DSA-87 post-quantum signatures.
- Trade documents are committed as a single Merkle root; only the leaves the beneficiary
  chooses are disclosed on-chain.
- Both banks must approve the same document root. The second approval releases fUSD and
  writes a compact receipt to the Native lane (qday-receipts) in the same EVM transaction.
- A public verifier checks both lanes: it rebuilds the expected receipt from EVM events,
  finds the Native transaction, checks the sender, and re-checks the signature from
  calldata. No wallet required.
- It proves: a registered role signed, a document is inside the committed root, and the
  transfer and receipt came from one transaction. It does NOT prove the document is
  genuine, that goods exist, or that a bank is solvent.
- Live app: qlarc.vercel.app · Source: github.com/Marvy247/Qlarc
- Contract on Diana: 0x18262cE4C598bC8Ec9953481e564A9dfe0e17e6F
- The testnet portfolio holds credits in five different states: created, accepted,
  presented, settled, discrepant.

HARD CONSTRAINTS
- Do NOT draw a fake app UI, dashboard, table, chart, terminal, browser window, or
  screenshot. This video is typography and diagrams only. Represent the product with
  abstract shapes: a locked box, two lanes, a document hash, a checkmark, a receipt.
- Do NOT display any number, hash, address or statistic that is not in the list above.
  No invented transactions, APRs, user counts, percentages or "trusted by" logos.
- Do NOT show a QoreChain logo you cannot verify; write the name in type instead.
- Keep every claim inside the "proves / does not prove" pair above.

VISUAL SYSTEM
- Palette: deep navy #0b1220 background, off-white #e8eef6 type, cyan #64d2ff accent,
  amber #ffb454 only for the discrepant/blocked state, muted slate #64748b for secondary.
- Type: system sans (Helvetica/Arial/system-ui). Headline 72-96px, subline 32-40px,
  body never under 28px. High contrast; readable at 50% scale.
- Motion: slow and mechanical, not flashy. Eases of 400-700ms, entrances from 12-20px
  offset with opacity, no bouncing, no spinning, no particle storms, no zoom punches.
  One idea on screen at a time; hold each finished frame for at least 2 seconds.
- Diagram style: 2px strokes, generous negative space, thin connecting lines that draw
  themselves (stroke-dashoffset), simple geometric glyphs. No 3D, no glow soup.
- Persistent bottom-left wordmark "Qlarc" at 20px, 40% opacity, after the first scene.

SCENES (exact on-screen copy; do not paraphrase, do not add sentences)
1. 0:00-0:20  Headline: "Letters of credit settle on proof."
              Subline: "Documents decide. Signatures prove. The chain remembers."
              Visual: a sealed document slides into a locked box; the box snaps shut.
2. 0:20-0:45  Headline: "Every credit, in one contract."
              Subline: "Created · Accepted · Presented · Settled · Discrepant"
              Visual: five state chips appear left to right; one turns amber and holds.
3. 0:45-1:10  Headline: "Documents decide."
              Subline: "One Merkle root. Only the leaves you choose are revealed."
              Visual: six document leaves fold into a root hash; two leaves expand out
              while the rest stay dimmed as hidden.
4. 1:10-1:35  Headline: "Two lanes, one transaction."
              Subline: "EVM state and the Native receipt move together, or neither moves."
              Visual: two horizontal lanes; a block lands on both at the same instant, then
              a receipt chip travels the lower lane.
5. 1:35-1:55  Headline: "Ask it something false."
              Subline: "The verifier says no. It never fakes a pass."
              Visual: a checkmark tries to draw, is struck through, replaced by a plain
              "no" frame. Do not depict an app screen.
6. 1:55-2:15  Headline: "Disputes have exits."
              Subline: "Expiry refund · bank silence · arbitration timeout"
              Visual: three labelled doors appear from a paused amber node.
7. 2:15-2:35  Headline: "No owner. No pause. No upgrade. No rescue."
              Subline: "0x18262cE4C598bC8Ec9953481e564A9dfe0e17e6F on QoreChain Diana"
              Visual: an empty keyhole with a line struck through it; the address fades up
              beneath in monospace 24px.
8. 2:35-2:55  Headline: "A narrow promise, kept."
              Subline: "Proves signatures, inclusion and settlement. Not goods, not solvency."
              Then: "qlarc.vercel.app · github.com/Marvy247/Qlarc" holding 6 seconds.

IMPLEMENTATION
- Drive the whole piece from one clock: a single requestAnimationFrame loop setting
  document.root.style.setProperty('--t', seconds). Every scene reads --t (or a JS
  timeline) so seeking is exact and there is no animation drift.
- Controls: SPACE play/pause, R restart, F fullscreen, and support ?t=SECONDS for seeking
  so a specific frame can be captured. Show a thin progress bar only in the last 200px,
  bottom, 1px, 30% opacity.
- Optional: a "captions" toggle that shows a 2-line caption of the narration for each scene.
- No scene may be empty at any t: if a scene ends, its final frame holds until the next
  begins.

NARRATION (for the .srt; also use as captions if enabled)
1. "A letter of credit is a promise the bank pays when the documents match. Qlarc puts that rule where nobody can quietly edit it."
2. "Every credit sits in its own state, and the contract is the only source of truth."
3. "The documents are committed as one Merkle root, and only the leaves the beneficiary chooses are ever revealed."
4. "The second approval releases funds and writes the Native receipt in the same transaction. If one fails, both fail."
5. "Ask the verifier about something that does not exist and it says so."
6. "A discrepancy carries a reason and a deadline, and every waiting state has a deterministic exit."
7. "One contract, no owner, no pause, no upgrade, no rescue."
8. "It proves a signature, an inclusion and a receipt, not that the goods exist or that a bank is solvent. That narrow promise is the honest one."

OUTPUT FORMAT
- The complete qlarc-promo.html in one code block.
- The complete qlarc-promo.srt in a second code block, cues 1-8 matching the scene times.
- Then a short table: scene, in, out, and what animates.
- Then three lines on how to record it (e.g. OBS or QuickTime at 1080p, or
  chrome --headless --screenshot for stills).
- If you cannot produce a working file, say so instead of describing one.
```
