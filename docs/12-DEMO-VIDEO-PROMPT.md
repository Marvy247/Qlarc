# 12 — Demo video brief (for an AI assistant, then for a human recording)

Two audiences, one file:

- **§1 is a prompt.** Paste it into Claude Code or any agent running inside this clone with
  network access and a browser. It is not a chat-sandbox job: recording needs the repo, the
  live app, and Chromium.
- **§2–§6 are the script and the pipeline.** They work unchanged for a hand-recorded video.

Hard rules for both: nothing is mocked, no transaction is broadcast, no key is loaded, and
no claim goes beyond what the chain can prove.

The plan, the timing, and the guard rails live in files, not prose:

| File | Role |
|---|---|
| `tools/video/segments.json` | single source of truth: shot, URL, action, narration, target seconds |
| `tools/video/make-srt.mjs` | builds `assets/demo/qlarc-demo.srt`, fails if speech overruns a shot or the total |
| `tools/video/stitch.sh` | normalizes each raw clip to its exact target length at 30fps, gates blanks, concatenates, verifies |

---

## 1. Prompt to paste

```text
You are producing a ≤2:55 product demo video for Qlarc, a hackathon submission on the
QoreChain Diana testnet (Cross-VM track). Work in this checkout.

App:      https://qlarc.vercel.app
Repo:     https://github.com/Marvy247/Qlarc
Plan:     tools/video/segments.json  (8 segments, 175s total; do not edit it to fit footage)

Deliverables:
1. tools/video/record.mjs — Playwright script that drives the app and writes
   assets/demo/raw/<segment-id>.webm, one file per segment, 1920x1080.
2. assets/demo/qlarc-demo.mp4 and .srt produced by tools/video/make-srt.mjs and
   tools/video/stitch.sh (both already exist — read them first; do not rewrite them).

Constraints, all non-negotiable:
- Read only. Do not sign, do not broadcast, do not touch .env / .env.local, do not modify
  app source. New dependencies go in tools/video only.
- Never display a fabricated hash, amount, address, or state. If a page shows an error or
  an empty state, record it and say so; do not paper over it.
- Narration must not state a number that is not visible on screen at that moment. The
  lines in segments.json are deliberately count-free for that reason — do not "improve"
  them by inserting figures.
- Wait for content, not for time: poll for the table rows or the verifier verdict before
  scrolling. Framer Motion sections below the fold need ~1s of dwell to paint.
- Scroll in small steps (~120ms apart), no jump cuts mid-page, ≥6s on any data page.
- If stitch.sh reports a segment as blank or missing, re-record that segment. Do not pass
  --allow-blank, and do not work around the gate.

Audio: TTS or a silent track plus the .srt. No cloned real voices. Any music must be
royalty-free and below -20 LUFS so speech stays clear.

In your reply: the ffprobe summary, the per-segment durations stitch.sh printed, the
make-srt.mjs report (total length, speech seconds, cue count), and every segment you had
to re-record and why. If a step could not be run, say which and stop — do not describe a
video you did not produce.
```

---

## 2. Narration

The eight lines total **318 words ≈ 127s at 150 wpm**, which is 73% of the 175s runtime
(measured by `make-srt.mjs`, not estimated). That is deliberate: a demo with continuous speech is
hard to follow while you are reading a table. If you want it denser, drop `--wpm` in
`make-srt.mjs` to 130 and regenerate the SRT — do not add figures to the lines.

| # | Segment | Line | Words |
|---|---|---|---:|
| A | 01-hero | "A letter of credit is a promise: the bank pays the exporter when the documents match. In practice that promise lives in paper, email, and portals. Qlarc puts the rule where nobody can quietly edit it — one immutable contract on QoreChain." | 42 |
| B | 02-dashboard | "This is the portfolio, read live from the contract. Every credit sits in a different state: one settled, one presented, one accepted, one in dispute, one waiting. No database, no indexer — the chain is the source of truth, and this page can only read it." | 46 |
| C | 03-lc-detail | "Inside a credit: five role addresses, each with a post-quantum key registered on-chain. The documents are committed as a single Merkle root, and only the leaves the beneficiary chooses are ever revealed. Both banks approved the same root before a cent moved." | 42 |
| D | 04-verify-pass | "The verifier is permissionless. It rebuilds the expected receipt from the EVM events, finds the matching Native transaction, checks the sender, and re-checks the ML-DSA-87 signature straight from calldata — no wallet, no relayer, nobody's word for it." | 38 |
| E | 05-verify-fail | "Now ask it about a letter that does not exist. It says so, plainly. Every result on this site is either backed by two lanes of evidence, or it is not a pass." | 33 |
| F | 06-discrepancy | "Disputes are not a dead end. A discrepancy carries a reason hash and a deadline, and every waiting state has a deterministic exit — expiry refund, bank silence, or arbitration timeout. Funds do not lock because one party stops answering." | 40 |
| G | 07-contract | "One contract, no owner, no pause, no upgrade, no rescue. Every address and transaction hash on screen is in the repository's deployment manifest. Open the explorer and compare — that is the whole point." | 34 |
| H | 08-close | "It proves a signature, an inclusion, and a receipt from the same transaction. It does not prove the goods exist, or that a bank is solvent. That narrow promise is the honest one — and it is enforced by code you can read." | 43 |

The counts above are displayed, never spoken. Where a figure would strengthen a line
(for example the escrowed amount on the settled credit), put it on screen as the page's own
text and let the eye do the work — that is why the lines stay count-free as the portfolio
grows.

---

## 3. Cards

Rendered offline and cut in — never a screenshot of the app, never a mock-up of a page
that does not exist. `stitch.sh` concatenates whatever you drop in as segment video, so the
card can be an HTML page recorded by Playwright, or `ffmpeg drawtext`:

```bash
# 20s title card, 1920x1080, matching the stitch profile
ffmpeg -f lavfi -i color=c=0x0b1220:s=1920x1080:r=30:d=20 \
  -vf "drawtext=text='Qlarc':fontsize=96:fontcolor=white:x=(w-text_w)/2:y=380,\
drawtext=text='One immutable contract. No owner. No pause. No upgrade. No rescue.':fontsize=34:fontcolor=0x9fb3c8:x=(w-text_w)/2:y=520,\
drawtext=text='github.com/Marvy247/Qlarc - qlarc.vercel.app':fontsize=30:fontcolor=0x64d2ff:x=(w-text_w)/2:y=600" \
  -c:v libx264 -pix_fmt yuv420p -crf 20 -t 20 assets/demo/raw/08-close.webm
```

Sequencing inside the 20-second close (segment `08-close`), so no card gets less than five
seconds:

| In-segment | Show |
|---:|---|
| 0–5s | **Qlarc** — quantum-safe letters of credit |
| 5–10s | **Proves:** role signatures · document inclusion · two-lane settlement |
| 10–15s | **Does not prove:** document authenticity · goods · bank solvency |
| 15–20s | `github.com/Marvy247/Qlarc` · `qlarc.vercel.app` |

The hero has no full-screen card. If you want the title over shot 01, render it as a
lower-third PNG with alpha and overlay it in the edit — an opaque card would hide the
product it is introducing.

---

## 4. Pipeline

```bash
# 1. record (agent or screen capture), one file per segment id
ls assets/demo/raw/            # 01-hero.webm ... 08-close.webm

# 2. subtitles from the plan; fails if a line overruns its shot or the total exceeds 175s
node tools/video/make-srt.mjs                  # -> assets/demo/qlarc-demo.srt
node tools/video/make-srt.mjs --wpm 130        # denser delivery

# 3. normalize each clip to its exact target, gate blanks, concatenate, verify
tools/video/stitch.sh                          # -> assets/demo/qlarc-demo.mp4
tools/video/stitch.sh --audio narration.wav    # mux a TTS/voice track
```

Why `stitch.sh` instead of a plain concat: Playwright's per-context webm files vary in
length and frame rate, so a bare `concat` drifts and the 2:55 cap fails. Each clip is
first forced to `-t <target>` at 30fps with `tpad=stop_mode=clone` (so a short clip holds
its last frame instead of shrinking the timeline), then the normalized files are
concatenated with `-c copy`. Total runtime is therefore the sum in `segments.json`, every
run.

The blank gate samples a frame every half second and flags a segment when more than 40%
of samples have `YMAX - YMIN < 30` — a white page with nothing painted, or a dead frame.
It also flags clips that are more than half black. A missing clip fails the run. Tested
against synthetic clips: a blank white segment reports `flat=40/40` and the script exits 1
without producing a video; a normal clip reports `flat=0`.

Cards are not captions: the SRT carries narration only, so burn cards into segment video
or overlay them in the edit.

---

## 5. QA before uploading

Mechanical, from the scripts:

- [ ] `make-srt.mjs` printed `video length 00:02:55` and exited 0.
- [ ] `stitch.sh` printed no `MISSING` and no `BLANK`, and its final `ffprobe` shows 1920×1080, `30/1`, duration ≤ 175s.
- [ ] `assets/demo/qlarc-demo.srt` cue count matches what you intended (22 cues for the current plan).

Human, still required:

- [ ] Every figure on screen matches `deployments/testnet.json` and the live app today.
- [ ] No wallet prompt, no `.env`, no key, no mnemonic, no terminal with secrets.
- [ ] `/verify/999` failure included and explained — do not cut it for time.
- [ ] Cards legible at 50% scale; no card under 5s.
- [ ] Captions match the audio; check the auto-caption spelling of "Qlarc", "fUSD", "qday-receipts", "ML-DSA-87", "QoreChain".
- [ ] Limitations card present at the end.
- [ ] Uploaded unlisted/public, link pasted into `docs/09-DEMO-AND-SUBMISSION.md` (`VIDEO_URL`).

---

## 6. What this pipeline does not do

- It does not drive the browser for you. `record.mjs` is the agent's job; the selectors are
  unverified until someone runs it against `tools/screenshots/capture.mjs` and the live app.
- It does not judge whether a shot *looks* good — only that it has content and the right
  length.
- It does not synthesize narration. The SRT is text and timing; TTS or your voice is a
  separate step, and a machine voice should be disclosed in the AI-usage note.
