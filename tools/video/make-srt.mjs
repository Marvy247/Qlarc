#!/usr/bin/env node
// Build assets/demo/qlarc-demo.srt from tools/video/segments.json.
//
// The segment table is the source of truth for timing: every cue is placed inside
// its segment's target window, split at sentence boundaries, and spaced by word
// count so the text stays roughly in sync with speech. Nothing here invents a
// figure — the narration text is exactly what a human or TTS should say.
//
//   node tools/video/make-srt.mjs [--wpm 150] [--out assets/demo/qlarc-demo.srt]
//
// Exits non-zero if the plan cannot fit the video: speech longer than its segment
// (the voiceover would spill into the next shot) or a total over the hard limit.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1]
}

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "../..")
const WPM = Number(flag("wpm", 150))
const OUT = resolve(ROOT, flag("out", "assets/demo/qlarc-demo.srt"))

const plan = JSON.parse(readFileSync(resolve(ROOT, "tools/video/segments.json"), "utf8"))
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length

const stamp = (seconds) => {
  const ms = Math.round(seconds * 1000)
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const f = ms % 1000
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(f).padStart(3, "0")}`
}

const cues = []
let cursor = 0
let speechTotal = 0
const problems = []

for (const seg of plan.segments) {
  const start = cursor
  const end = cursor + seg.target
  const text = (seg.narration ?? "").trim()
  cursor = end

  if (!text) continue

  const n = words(text)
  const speech = (n / WPM) * 60
  speechTotal += speech
  if (speech > seg.target) {
    problems.push(
      `${seg.id}: ${n} words is ${speech.toFixed(1)}s of speech but the shot is ${seg.target}s — ` +
        `cut words, raise --wpm, or lengthen the segment.`,
    )
  }

  // Split on sentence ends, then pack sentences into cues of at most ~14 words so
  // a caption is never a wall of text.
  const sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()) ?? [text]
  const chunks = []
  let current = ""
  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence}` : sentence
    if (words(candidate) > 14 && current) {
      chunks.push(current)
      current = sentence
    } else {
      current = candidate
    }
  }
  if (current) chunks.push(current)

  const totalWords = chunks.reduce((sum, c) => sum + words(c), 0)
  // Speech sits in the middle 80% of the shot: a beat of silence before and after.
  const pad = Math.min(1.0, seg.target * 0.1)
  const span = seg.target - pad * 2
  let at = start + pad
  for (const chunk of chunks) {
    const share = (words(chunk) / totalWords) * span
    cues.push({ start: at, end: at + share, text: chunk })
    at += share
  }
}

const total = cursor
const lines = []
cues.forEach((cue, i) => {
  lines.push(String(i + 1), `${stamp(cue.start)} --> ${stamp(cue.end)}`, cue.text, "")
})
mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, lines.join("\n"))

console.log(`segments      ${plan.segments.length}`)
console.log(`video length  ${stamp(total)} (${total}s, limit ${plan.video.maxSeconds}s)`)
console.log(`speech        ${speechTotal.toFixed(0)}s at ${WPM} wpm (${((speechTotal / total) * 100).toFixed(0)}% of runtime)`)
console.log(`cues          ${cues.length} -> ${OUT}`)

if (total > plan.video.maxSeconds) {
  problems.push(`total ${total}s exceeds the ${plan.video.maxSeconds}s hard limit`)
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`)
  for (const p of problems) console.error(` - ${p}`)
  process.exit(1)
}
