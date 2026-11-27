// Capture README screenshots from the running demo (http://localhost:3000).
// Usage: node capture.mjs
import puppeteer from "puppeteer-core"
import { mkdir } from "node:fs/promises"
import path from "node:path"

const BASE = process.env.BASE_URL ?? "http://localhost:3000"
const OUT = path.resolve("../../assets/screenshots")
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome"

const shots = [
  { name: "landing", path: "/", wait: 2500, viewportOnly: true },
  { name: "dashboard", path: "/dashboard", wait: 2500 },
  { name: "lc-settled", path: "/lc/1", wait: 2500 },
  { name: "lc-discrepant", path: "/lc/4", wait: 2500 },
  { name: "verify-both-lanes", path: "/verify/1", wait: 2500 },
  { name: "verify-discrepant", path: "/verify/4", wait: 2500 },
  { name: "console", path: "/console", wait: 1500, action: "load-lc" },
  { name: "docs", path: "/docs", wait: 2000 },
]

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"],
})

await mkdir(OUT, { recursive: true })

for (const shot of shots) {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 2 })
  await page.goto(`${BASE}${shot.path}`, { waitUntil: "networkidle0", timeout: 120_000 })
  await new Promise((r) => setTimeout(r, shot.wait))

  if (shot.action === "load-lc") {
    const input = await page.$("input")
    await input.type("1")
    const buttons = await page.$$("button")
    for (const b of buttons) {
      const label = await page.evaluate((el) => el.textContent, b)
      if (label?.trim() === "Load") {
        await b.click()
        break
      }
    }
    await new Promise((r) => setTimeout(r, 8000))
  }

  const file = path.join(OUT, `${shot.name}.png`)
  await page.screenshot({ path: file, fullPage: !shot.viewportOnly })
  const title = await page.title()
  console.log(`saved ${shot.name}.png  (${title})`)
  await page.close()
}

await browser.close()
console.log("done ->", OUT)
