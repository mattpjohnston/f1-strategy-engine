/* End-to-end Playwright browser regression test for the TanStack Start + Solid 2.0 + StyleX + WebGPU + Rust/WASM Pit-Wall UI. */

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
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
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

  // 1. Story Monograph home (/): full-bleed 3D floodlit stage + Learn chapters + WASM PF check
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
  await page.waitForSelector("#hero-stage");
  await page.waitForSelector("#renderer-badge");
  await page.waitForFunction(
    () => !document.getElementById("renderer-badge")?.textContent?.includes("Initializing"),
    { timeout: 10000 }
  );
  await page.waitForTimeout(350);
  const learnCount = await page.locator("#learn-chapters > section[data-learn-chapter]").count();

  // Commit blind Pit-Wall decision + verify in Rust/WASM inside Story Studio
  await page.locator("#pit-wall-scenarios button").nth(4).click();
  await page.waitForSelector("#pf-verdict-box", { timeout: 6000 });
  await page.click("#btn-verify-learn-wasm");
  await page.waitForSelector("#learn-wasm-results", { timeout: 10000 });

  // Mobile 390px overflow check on Monograph
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobileOverflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  await page.setViewportSize({ width: 1440, height: 960 });

  // 2. Navigate to Dedicated Live Pit Wall (/pit-wall)
  await page.click("#nav-pitwall");
  await page.waitForSelector("#timing-body tr", { timeout: 10000 });
  await page.waitForFunction(
    () => !document.getElementById("renderer-badge")?.textContent?.includes("Initializing"),
    { timeout: 10000 }
  );
  await page.waitForTimeout(350);

  const inspectCurrentTab = async () =>
    await page.evaluate(() => {
      const glCanvas = document.querySelector("canvas");
      const allCanvases = [...document.querySelectorAll("canvas")];
      const hudCanvas = allCanvases[allCanvases.length - 1];
      let hudPixels = 0;
      if (hudCanvas) {
        const hctx = hudCanvas.getContext("2d");
        if (hctx && hudCanvas.width > 0 && hudCanvas.height > 0) {
          const data = hctx.getImageData(0, 0, hudCanvas.width, hudCanvas.height).data;
          for (let i = 3; i < data.length; i += 160) {
            if (data[i] > 10) hudPixels++;
          }
        }
      }
      const timingTable = document.querySelector("#timing-body")?.closest("table");
      const timingWrap = timingTable?.closest(".table-wrapper");
      const benchTable = document.querySelector(".benchmark-table");
      const benchWrap = benchTable?.closest(".table-wrapper");
      const title = document.querySelector("#case-tablist button[aria-selected='true']")?.textContent;
      const p2Gap = document.querySelectorAll("#timing-body tr")?.[1]?.children?.[4]?.textContent;
      return {
        hasHeroStage: Boolean(document.getElementById("hero-stage")),
        hasScrollProgress: Boolean(document.getElementById("scroll-progress")),
        title: title?.trim(),
        renderer: document.getElementById("renderer-badge")?.textContent?.trim() || "missing",
        lapReadout: document.getElementById("lap-readout")?.textContent?.trim(),
        timingRows: document.querySelectorAll("#timing-body tr").length,
        stintRows: document.querySelectorAll("#stint-rows > div").length,
        storySteps: document.querySelectorAll("#story-steps button").length,
        rejoinPills: document.querySelectorAll("#rejoin-pills button").length,
        p2Gap: p2Gap?.trim(),
        canvasW: glCanvas?.width || 0,
        canvasH: glCanvas?.height || 0,
        renderedSignalPixels: hudPixels,
        benchmarkRows: document.querySelectorAll("#benchmark-body tr").length,
        timingOverflowPx:
          timingTable && timingWrap ? timingTable.scrollWidth - timingWrap.clientWidth : -1,
        benchmarkOverflowPx:
          benchTable && benchWrap ? benchTable.scrollWidth - benchWrap.clientWidth : -1,
      };
    });

  const tabsCount = await page.locator("#case-tablist button[role='tab']").count();
  const tabResults = [];
  for (let i = 0; i < tabsCount; i++) {
    await page.locator("#case-tablist button[role='tab']").nth(i).click();
    await page.waitForTimeout(300);
    tabResults.push(await inspectCurrentTab());
  }

  // Switch back to Sakhir, test Broadcast vs Engineer + joint strategy table
  await page.locator("#case-tablist button[role='tab']").nth(0).click();
  await page.waitForTimeout(250);
  const broadcastRows = await page.locator("#timing-body tr").count();
  await page.click("#view-engineer");
  const engineerRows = await page.locator("#timing-body tr").count();
  const engineerBenchOpen = await page.getAttribute("#raw-benchmark-details", "open");
  const jointVisible = await page.evaluate(() => Boolean(document.getElementById("joint-panel")));
  const jointRows = await page.locator("#joint-body tr").count();
  await page.click("#view-broadcast");

  // Story beat 2 (L14 Chase camera) + reset to L11
  await page.locator("#story-steps button").nth(1).click();
  await page.waitForTimeout(240);
  const chaseLap = await page.textContent("#lap-readout");
  const chasePressed = await page.getAttribute("#cam-chase", "aria-pressed");
  await page.locator("#story-steps button").nth(0).click();
  await page.waitForTimeout(240);

  // Trigger real in-browser Rust/WASM 20-car Monte Carlo Web Worker sweep
  await page.click("#btn-run-wasm");
  await page.waitForSelector("#wasm-results", { timeout: 10000 });
  const wasmLatency = await page.textContent("#wasm-latency");

  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "m3_desktop_dark_sakhir.png"),
      fullPage: true,
    });
  }

  // Click What-If pit pill L12 & test popover
  await page.locator("#rejoin-pills button").nth(0).click();
  const rejoinText = await page.textContent("#rejoin-summary");

  await page.click('button[popovertarget="gloss-strictly-causal"]');
  const popOpen = await page.evaluate(
    () => document.getElementById("gloss-strictly-causal")?.matches(":popover-open") || false
  );
  await page.keyboard.press("Escape");

  // Silverstone Light sheet check
  await page.locator("#case-tablist button[role='tab']").nth(1).click();
  await page.waitForTimeout(260);
  await page.locator("#story-steps button").nth(0).click();
  await page.waitForTimeout(240);
  await page.click("#theme-toggle");
  await page.waitForTimeout(200);
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "m3_desktop_light_silverstone.png"),
      fullPage: true,
    });
  }
  await page.click("#theme-toggle");

  // Quick dark reset before report
  await page.click("#nav-story");
  await page.waitForSelector("#hero-stage");

  const failures = [];
  if (consoleErrors.length) failures.push(`consoleErrors: ${consoleErrors.join("; ")}`);
  if (pageErrors.length) failures.push(`pageErrors: ${pageErrors.join("; ")}`);
  if (failedRequests.length) failures.push(`failedRequests: ${failedRequests.join("; ")}`);
  if (tabsCount !== 4) failures.push(`expected 4 tabs, got ${tabsCount}`);
  if (broadcastRows > 11) failures.push(`broadcast expected <=11 rows, got ${broadcastRows}`);
  if (engineerRows < 18) failures.push(`engineer expected >=18 rows, got ${engineerRows}`);
  if (engineerBenchOpen === null) failures.push("expected raw-benchmark-details open in engineer view");
  if (!jointVisible || jointRows < 2) {
    failures.push(`expected joint-panel >=2 rows, got visible=${jointVisible}, rows=${jointRows}`);
  }
  if (chaseLap?.trim() !== "14" || chasePressed !== "true") {
    failures.push(`story step 2 failed: lap=${chaseLap}, chase=${chasePressed}`);
  }
  if (!wasmLatency || !/\d+(\.\d+)?\s*ms/.test(wasmLatency)) {
    failures.push(`WASM sandbox did not report ms timing: ${wasmLatency}`);
  }
  if (!rejoinText?.includes("L12")) failures.push(`rejoin pill click failed: ${rejoinText}`);
  if (!popOpen) failures.push("native glossary popover did not open");
  if (learnCount !== 5) failures.push(`expected 5 Learn chapters, got ${learnCount}`);
  for (const r of tabResults) {
    if (!r.hasHeroStage) failures.push(`${r.title}: missing hero-stage`);
    if (!r.hasScrollProgress) failures.push(`${r.title}: missing scroll-progress`);
    if (r.storySteps !== 3) failures.push(`${r.title}: expected 3 story steps, got ${r.storySteps}`);
    if (r.rejoinPills < 5) failures.push(`${r.title}: expected >=5 rejoin pills, got ${r.rejoinPills}`);
    if (r.canvasW <= 0 || r.renderedSignalPixels < 20) {
      failures.push(`${r.title}: blank HUD/canvas (${r.renderedSignalPixels})`);
    }
    if (r.timingOverflowPx > 2) failures.push(`${r.title}: timing table overflow ${r.timingOverflowPx}`);
  }
  if (mobileOverflow.scrollW > mobileOverflow.clientW + 1) {
    failures.push(`mobile overflow ${mobileOverflow.scrollW} > ${mobileOverflow.clientW}`);
  }

  console.log(
    JSON.stringify(
      {
        tabsCount,
        tabResults,
        broadcastRows,
        engineerRows,
        jointVisible,
        jointRows,
        wasmLatency: wasmLatency?.trim(),
        chaseLap: chaseLap?.trim(),
        chasePressed,
        popOpen,
        learnCount,
        mobileOverflow,
        consoleErrors,
        pageErrors,
        failedRequests,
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
}
