/* End-to-end Playwright browser regression test for the 3-route TanStack Start + Solid 2.0 + StyleX + WebGPU + Rust/WASM UI. */

import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const WEB_DIR = path.join(REPO_ROOT, "web");
const require = createRequire(import.meta.url);

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_CORE_PATH, "playwright", "playwright-core"].filter(
    Boolean
  );
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch {
      // Try next resolution path.
    }
  }
  const cacheLinks = path.join(os.homedir(), "Library", "Caches", "ms-playwright", ".links");
  if (fs.existsSync(cacheLinks)) {
    for (const entry of fs.readdirSync(cacheLinks)) {
      const target = fs.readFileSync(path.join(cacheLinks, entry), "utf8").trim();
      if (target && fs.existsSync(target)) {
        return require(target);
      }
    }
  }
  throw new Error(
    "Playwright not found. Set PLAYWRIGHT_CORE_PATH or install playwright / playwright-core."
  );
}

const args = process.argv.slice(2);
const ssIdx = args.indexOf("--screenshots");
const screenshotDir = ssIdx >= 0 && args[ssIdx + 1] ? path.resolve(args[ssIdx + 1]) : null;
if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });

if (!fs.existsSync(path.join(WEB_DIR, "public", "bundles", "benchmark_manifest.json"))) {
  throw new Error(
    "Missing web/public/bundles/benchmark_manifest.json. Run `PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/public/bundles` first."
  );
}
if (!fs.existsSync(path.join(WEB_DIR, "dist", "client"))) {
  throw new Error("Missing web/dist/client. Run `cd web && pnpm build` first.");
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Keep polling until server listens.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const { chromium } = loadPlaywright();
const port = await getFreePort();
const previewProc = spawn(
  "pnpm",
  ["exec", "vite", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  {
    cwd: WEB_DIR,
    stdio: ["ignore", "pipe", "pipe"],
  }
);

const browser = await chromium.launch({ headless: true });

try {
  await waitForHttp(`http://127.0.0.1:${port}/`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("requestfailed", (req) =>
    failedRequests.push(`${req.url()} (${req.failure()?.errorText})`)
  );

  // 1. Platform Guide (/): orient new learner & verify track selection + live 3D canvas
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
  await page.waitForSelector("h1");
  await page.waitForSelector("#renderer-badge", { timeout: 10000 });
  await page.waitForFunction(
    () => !document.getElementById("renderer-badge")?.textContent?.includes("Initializing"),
    { timeout: 10000 }
  );
  await page.getByRole("button", { name: /F1 Race Strategy/i }).click();

  // Mobile 390px overflow check on Guide
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(180);
  const mobileOverflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  await page.setViewportSize({ width: 1440, height: 900 });

  // 2. Navigate to Lab 1 (/labs/pit-strategy): glossary popover, Engineer toggle, blind prediction + Rust/WASM verification
  await page.click("#nav-lab1");
  await page.waitForSelector("#learn-chapters", { timeout: 10000 });
  const learnCount = await page.locator("#learn-chapters > section[data-learn-chapter]").count();

  await page.click('button[popovertarget="pop-causal"]');
  const popOpen = await page.evaluate(
    () => document.getElementById("pop-causal")?.matches(":popover-open") || false
  );
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Engineer", exact: true }).click();
  await page.getByRole("button", { name: "Plain English", exact: true }).click();

  await page.locator("#pit-wall-scenarios button").nth(4).click();
  await page.waitForSelector("#pf-verdict-box", { timeout: 6000 });
  await page.waitForSelector("#btn-verify-learn-wasm", { timeout: 8000 });
  await page.click("#btn-verify-learn-wasm");
  await page.waitForSelector("#learn-wasm-results", { timeout: 10000 });

  // 3. Navigate to Pit Wall (/pit-wall): 4 GP tabs, 3 deck tabs, WASM sweep, theme reload persistence
  await page.click("#nav-pitwall");
  await page.waitForSelector("#timing-body tr", { timeout: 10000 });
  await page.waitForFunction(
    () => !document.getElementById("renderer-badge")?.textContent?.includes("Initializing"),
    { timeout: 10000 }
  );

  const tabsCount = await page.locator("#case-tablist button[role='tab']").count();
  const broadcastRows = await page.locator("#timing-body tr").count();
  await page.click("#view-engineer");
  const engineerRows = await page.locator("#timing-body tr").count();
  await page.click("#view-broadcast");

  // Jump to story beat 2 (L14 Chase camera)
  await page.locator("#story-steps button").nth(1).click();
  await page.waitForTimeout(220);
  const lapText = await page.textContent("#lap-readout");

  // Simulator tab -> live WASM sweep
  await page.click("#tab-simulator");
  await page.waitForSelector("#btn-run-wasm", { timeout: 8000 });
  await page.click("#btn-run-wasm");
  await page.waitForSelector("#wasm-results", { timeout: 10000 });
  const wasmLatency = await page.textContent("#wasm-latency");

  // Evidence tab -> benchmark manifest table
  await page.click("#tab-evidence");
  await page.waitForSelector("#benchmark-body tr", { timeout: 8000 });
  const benchmarkRows = await page.locator("#benchmark-body tr").count();

  // Check Silverstone tab switches cleanly
  await page.locator("#case-tablist button[role='tab']").nth(1).click();
  await page.waitForTimeout(300);

  // Check theme toggle persistence across reload
  const themeBtn = page.locator("#theme-toggle");
  const initialThemeLabel = await themeBtn.innerText();
  const targetScheme = initialThemeLabel.includes("Dark Slate") ? "dark" : "light";
  await themeBtn.click();
  await page.waitForTimeout(150);

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("#case-tablist", { timeout: 10000 });
  const reloadedScheme = await page.evaluate(() => document.documentElement.dataset.theme);

  if (screenshotDir) {
    await page.screenshot({ path: path.join(screenshotDir, "pitwall_smoke.png") });
  }

  const failures = [];
  if (consoleErrors.length) failures.push(`consoleErrors: ${consoleErrors.join("; ")}`);
  if (pageErrors.length) failures.push(`pageErrors: ${pageErrors.join("; ")}`);
  if (failedRequests.length) failures.push(`failedRequests: ${failedRequests.join("; ")}`);
  if (tabsCount !== 4) failures.push(`expected 4 GP tabs, got ${tabsCount}`);
  if (learnCount !== 5) failures.push(`expected 5 Lab 1 chapters, got ${learnCount}`);
  if (!popOpen) failures.push("native popover did not open on /labs/pit-strategy");
  if (broadcastRows > 12) failures.push(`expected <=12 broadcast rows, got ${broadcastRows}`);
  if (engineerRows < 18) failures.push(`expected >=18 engineer rows, got ${engineerRows}`);
  if (!lapText?.includes("Lap 14")) failures.push(`expected Lap 14 on story step 2, got ${lapText}`);
  if (!wasmLatency || !/\d+(\.\d+)?\s*ms/.test(wasmLatency)) {
    failures.push(`WASM sandbox missing ms latency: ${wasmLatency}`);
  }
  if (benchmarkRows !== 7) failures.push(`expected 7 benchmark rows, got ${benchmarkRows}`);
  if (reloadedScheme !== targetScheme) {
    failures.push(`theme did not persist across reload: expected ${targetScheme}, got ${reloadedScheme}`);
  }
  if (mobileOverflow.scrollW > mobileOverflow.clientW + 1) {
    failures.push(`mobile overflow ${mobileOverflow.scrollW} > ${mobileOverflow.clientW}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: failures.length === 0,
        tabsCount,
        learnCount,
        popOpen,
        broadcastRows,
        engineerRows,
        benchmarkRows,
        wasmLatency: wasmLatency?.trim(),
        reloadedScheme,
        mobileOverflow,
      },
      null,
      2
    )
  );

  if (failures.length) {
    console.error("WEB VERIFICATION FAILED:", failures);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  previewProc.kill("SIGTERM");
  setTimeout(() => {
    if (!previewProc.killed) previewProc.kill("SIGKILL");
  }, 1500).unref();
}
