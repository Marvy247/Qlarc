#!/usr/bin/env node
// Render qlarc-promo.html to a frame-accurate 1920x1080/30fps mp4.
//
// The page has a ?t= seek hook, so every frame is rendered at an exact
// timestamp instead of screen-captured in real time. Nothing can drop a
// frame or drift, and the output length matches the narration SRT.
//
// Needs google-chrome (already installed) and ffmpeg. No npm packages.
//
//   node tools/video/render-promo.mjs                       # assets/demo/qlarc-promo.mp4
//   node tools/video/render-promo.mjs --no-captions         # clean plate, captions in the SRT
//   FROM=90 TO=95 node tools/video/render-promo.mjs --out /tmp/slice.mp4
//
// The render has no audio, so the narration captions are burned in by default;
// pass --no-captions for a clean plate to lay a voiceover under.
//
// Env: FPS (30), WIDTH/HEIGHT (1920/1080), CHROME, FROM, TO (seconds).

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const FPS = Number(process.env.FPS || 30);
const W = Number(process.env.WIDTH || 1920);
const H = Number(process.env.HEIGHT || 1080);
const DUR = 175;
const CAPTIONS = !argv.includes("--no-captions");
const FROM = Number(process.env.FROM || 0);
const TO = Number(process.env.TO || DUR);
const PAGE = resolve(root, "qlarc-promo.html");
const OUT = resolve(root, argOf("out", "assets/demo/qlarc-promo.mp4"));
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const PORT = Number(process.env.PORT || 9333);
const PROFILE = "/tmp/qlarc-record-profile";

if (!existsSync(PAGE)) {
  console.error(`missing ${PAGE}`);
  process.exit(1);
}
if (!(FROM >= 0 && TO <= DUR && TO > FROM)) {
  console.error(`bad range ${FROM}..${TO} (video is ${DUR}s)`);
  process.exit(1);
}

const frames = Math.round((TO - FROM) * FPS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function httpJson(path) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// --- tiny CDP client over the page target's websocket --------------------
class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      const slot = this.pending.get(msg.id);
      if (!slot) return;
      this.pending.delete(msg.id);
      msg.error ? slot.reject(new Error(JSON.stringify(msg.error))) : slot.resolve(msg.result);
    });
  }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", () => rej(new Error(`cannot connect ${url}`)), { once: true });
    });
    return new CDP(ws);
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`${method} timed out`));
      }, 30000);
    });
  }
  close() {
    this.ws.close();
  }
}

// --- ffmpeg sink ----------------------------------------------------------
function startEncoder(out) {
  mkdirSync(dirname(out), { recursive: true });
  rmSync(out, { force: true });
  const ff = spawn(
    "ffmpeg",
    [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
      "-vf", `scale=${W}:${H}:flags=lanczos,format=yuv420p`,
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-r", String(FPS), "-movflags", "+faststart",
      out,
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const done = new Promise((res, rej) => {
    ff.on("error", rej);
    ff.on("close", (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited ${code}`))));
  });
  return { ff, done };
}

const write = (stream, buf) =>
  new Promise((res, rej) => {
    if (stream.write(buf)) return res();
    stream.once("drain", res);
    stream.once("error", rej);
  });

// --- main -----------------------------------------------------------------
rmSync(PROFILE, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--force-device-scale-factor=1",
    `--window-size=${W},${H}`,
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${PORT}`,
    "--remote-allow-origins=*",
    `file://${PAGE}?t=0`,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

const cleanup = () => {
  try { chrome.kill("SIGKILL"); } catch {}
  rmSync(PROFILE, { recursive: true, force: true });
};
process.on("exit", cleanup);

let page;
for (let i = 0; i < 100; i++) {
  try {
    const list = await httpJson("/json/list");
    page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (page) break;
  } catch {}
  await sleep(100);
}
if (!page) {
  console.error("chrome did not expose a page target");
  cleanup();
  process.exit(1);
}

const cdp = await CDP.open(page.webSocketDebuggerUrl);
await cdp.send("Page.enable");
await cdp.send("Runtime.enable");
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: W, height: H, deviceScaleFactor: 1, mobile: false,
});

// The page starts paused when ?t= is present, so the rAF loop just re-renders.
const ready = await cdp.send("Runtime.evaluate", {
  expression: `(() => {
    const st = document.getElementById('stage');
    if (typeof window.seek !== 'function' || !st) return 'no-seek-hook';
    dispatchEvent(new Event('resize')); // re-fit the stage to the emulated viewport
    const r = st.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height);
  })()`,
  returnByValue: true,
});
if (ready.result.value !== `${W}x${H}`) {
  console.error(`stage is ${ready.result.value}, expected ${W}x${H} (seek hook: ${ready.result.value === "no-seek-hook" ? "missing" : "ok"})`);
  cleanup();
  process.exit(1);
}

if (CAPTIONS) {
  // The page only toggles captions on the "c" key, and the caption div is
  // painted by the rAF render loop, so wait a paint before checking it.
  const show = await cdp.send("Runtime.evaluate", {
    expression: `new Promise(r => {
      dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
      requestAnimationFrame(() => requestAnimationFrame(() =>
        r(getComputedStyle(document.getElementById('cap')).display)));
    })`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (show.result.value === "none") {
    console.error("captions did not turn on (page hook changed); rerun with --no-captions");
    cleanup();
    process.exit(1);
  }
}

const { ff, done } = startEncoder(OUT);
console.log(`recording ${FROM}s..${TO}s -> ${frames} frames @ ${FPS}fps, ${W}x${H}, captions ${CAPTIONS ? "on" : "off"}`);

const started = Date.now();
for (let n = 0; n < frames; n++) {
  const t = FROM + n / FPS;
  // Seek, then wait two paints so the DOM change is on screen before capture.
  await cdp.send("Runtime.evaluate", {
    expression: `new Promise(r => { window.seek(${t.toFixed(4)}); requestAnimationFrame(() => requestAnimationFrame(() => r(1))) })`,
    awaitPromise: true,
    returnByValue: true,
  });
  const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  await write(ff.stdin, Buffer.from(shot.data, "base64"));
  if (n % 150 === 0 || n === frames - 1) {
    const el = (Date.now() - started) / 1000;
    process.stdout.write(`  ${n + 1}/${frames} frames, ${el.toFixed(0)}s elapsed\n`);
  }
}

ff.stdin.end();
await done;
cdp.close();
cleanup();

const probe = spawn("ffprobe", [
  "-v", "error", "-select_streams", "v:0",
  "-show_entries", "stream=width,height,r_frame_rate,nb_frames:format=duration",
  "-of", "default=nw=1", OUT,
]);
let info = "";
probe.stdout.on("data", (d) => (info += d));
await new Promise((r) => probe.on("close", r));
console.log(info.trim());
console.log(`wrote ${OUT} in ${((Date.now() - started) / 1000).toFixed(0)}s`);
