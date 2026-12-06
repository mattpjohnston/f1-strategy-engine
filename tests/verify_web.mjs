/* End-to-end Playwright browser regression test for the static F1 Pit-Wall UI & Learn guide. */

import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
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

if (!fs.existsSync(path.join(WEB_DIR, "bundles", "benchmark_manifest.json"))) {
  throw new Error(
    "Missing web/bundles/benchmark_manifest.json. Run: PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/bundles"
  );
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const { chromium } = loadPlaywright();

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const fullPath = path.join(WEB_DIR, rel);
  if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(fullPath).pipe(res);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/`;

const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 920 },
    colorScheme: "dark",
  });
  const page = await context.newPage();

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("requestfailed", (req) => {
    const url = req.url();
    // Allow optional CDN import failures in offline environments cleanly since local Canvas 3D fallback takes over.
    if (url.startsWith("http://127.0.0.1")) {
      failedRequests.push(`${url}: ${req.failure()?.errorText}`);
    }
  });

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  if (pageErrors.length) {
    throw new Error(`Page error on initial load: ${pageErrors.join("; ")}`);
  }
  await page.waitForSelector("#case-tablist button[role='tab']", { timeout: 8000 });
  await page.waitForSelector("#timing-body tr", { timeout: 8000 });
  await page.waitForSelector("#benchmark-body tr", { state: "attached", timeout: 8000 });
  await page.waitForTimeout(350);

  const inspectCurrentTab = async () =>
    page.evaluate(() => {
      const p2Gap = document
        .querySelectorAll("#timing-body tr")[1]
        ?.querySelectorAll("td")[3]
        ?.textContent?.trim();
      const canvas = document.getElementById("track-canvas");
      const hud = document.getElementById("track-hud-canvas");
      // Check pixel content either from WebGL context OR 2D canvas + HUD overlay
      let hudPixels = 0;
      if (hud) {
        const ctx = hud.getContext("2d");
        if (ctx) {
          const data = ctx.getImageData(0, 0, Math.min(hud.width, 400), Math.min(hud.height, 250)).data;
          for (let i = 3; i < data.length; i += 16) {
            if (data[i] > 10) hudPixels++;
          }
        }
      }
      let canvas2dPixels = 0;
      if (canvas) {
        const ctx2 = canvas.getContext("2d");
        if (ctx2) {
          const d2 = ctx2.getImageData(0, 0, Math.min(canvas.width, 400), Math.min(canvas.height, 250)).data;
          for (let i = 0; i < d2.length; i += 16) {
            if (Math.abs(d2[i] - d2[0]) + Math.abs(d2[i + 1] - d2[1]) > 18) canvas2dPixels++;
          }
        }
      }
      const timingTable = document.getElementById("timing-table");
      const timingWrap = timingTable?.closest(".table-wrapper");
      const benchTable = document.querySelector(".benchmark-table");
      const benchWrap = benchTable?.closest(".table-wrapper");
      return {
        title: document.getElementById("case-title")?.textContent?.trim(),
        renderer: document.getElementById("renderer-badge")?.textContent?.trim(),
        lapReadout: document.getElementById("lap-readout")?.textContent?.trim(),
        timingRows: document.querySelectorAll("#timing-body tr").length,
        stintRows: document.querySelectorAll("#stint-rows .stint-row").length,
        storySteps: document.querySelectorAll("#story-steps button").length,
        rejoinPills: document.querySelectorAll("#rejoin-pills button").length,
        p2Gap,
        canvasW: canvas?.width || 0,
        canvasH: canvas?.height || 0,
        renderedSignalPixels: hudPixels + canvas2dPixels,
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
    await page.waitForTimeout(260);
    tabResults.push(await inspectCurrentTab());
  }

  // Test Race Engineer mode expands full 20 cars & raw scorecard
  await page.locator("#case-tablist button[role='tab']").nth(0).click();
  await page.waitForTimeout(240);
  const broadcastRows = await page.locator("#timing-body tr").count();
  await page.click("#view-engineer");
  const engineerRows = await page.locator("#timing-body tr").count();
  const engineerBenchOpen = await page.getAttribute("#raw-benchmark-details", "open");
  const jointVisible = await page.evaluate(() => {
    const panel = document.getElementById("joint-panel");
    return Boolean(panel && !panel.hidden);
  });
  const jointRows = await page.locator("#joint-body tr").count();
  const engineerBenchOverflow = await page.evaluate(() => {
    const bt = document.querySelector(".benchmark-table");
    const bw = bt?.closest(".table-wrapper");
    return bt && bw ? bt.scrollWidth - bw.clientWidth : -1;
  });
  await page.click("#view-broadcast");

  // Click Guided Story step 2 (L14 Chase camera!) & capture Bahrain dark screenshot
  await page.locator("#story-steps button").nth(1).click();
  await page.waitForTimeout(250);
  const chaseLap = await page.textContent("#lap-readout");
  const chasePressed = await page.getAttribute("#cam-chase", "aria-pressed");
  await page.locator("#story-steps button").nth(0).click();
  await page.waitForTimeout(250);

  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "p1_desktop_dark_sakhir.png"),
      fullPage: true,
    });
  }

  // Click What-If pit pill L12 and verify readout updates
  await page.locator("#rejoin-pills button").nth(0).click();
  const rejoinText = await page.textContent("#rejoin-summary");

  // Open a native glossary popover
  await page.click('button[popovertarget="gloss-strictly-causal"]');
  const popOpen = await page.evaluate(
    () => document.getElementById("gloss-strictly-causal")?.matches(":popover-open") || false
  );
  await page.keyboard.press("Escape");

  // Switch to Silverstone wet L18 & toggle light sheet
  await page.locator("#case-tablist button[role='tab']").nth(1).click();
  await page.waitForTimeout(260);
  await page.locator("#story-steps button").nth(0).click();
  await page.waitForTimeout(250);
  await page.click("#theme-toggle");
  await page.waitForTimeout(200);
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "p1_desktop_light_silverstone.png"),
      fullPage: true,
    });
  }
  await page.click("#theme-toggle");

  // Switch to Learn: How it works section and verify all 5 chapters
  await page.click("#nav-learn");
  await page.waitForTimeout(200);
  const learnCount = await page.locator("#learn-chapters details").count();
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "p1_desktop_dark_learn.png"),
      fullPage: true,
    });
  }
  await page.click("#btn-toggle-all-learn");
  const expandAllText = await page.textContent("#btn-toggle-all-learn");
  await page.click("#btn-toggle-all-learn");
  const collapseAllText = await page.textContent("#btn-toggle-all-learn");
  await page.click("#nav-replay");

  // Check 390px mobile overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobileOverflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "p1_mobile_dark.png"),
      fullPage: false,
    });
  }

  const failures = [];
  if (consoleErrors.length) failures.push(`consoleErrors: ${consoleErrors.join("; ")}`);
  if (pageErrors.length) failures.push(`pageErrors: ${pageErrors.join("; ")}`);
  if (failedRequests.length) failures.push(`failedRequests: ${failedRequests.join("; ")}`);
  if (tabsCount !== 4) failures.push(`expected 4 tabs, got ${tabsCount}`);
  if (broadcastRows > 11) failures.push(`broadcast expected <=11 default rows, got ${broadcastRows}`);
  if (engineerRows < 18) failures.push(`engineer expected >=18 rows, got ${engineerRows}`);
  if (engineerBenchOpen === null) failures.push("expected raw-benchmark-details open in engineer view");
  if (!jointVisible || jointRows < 2) {
    failures.push(`expected visible joint-panel with >=2 rows on 2025_sakhir, got visible=${jointVisible}, rows=${jointRows}`);
  }
  if (chaseLap?.trim() !== "14" || chasePressed !== "true") {
    failures.push(`story step 2 failed: lap=${chaseLap}, chase=${chasePressed}`);
  }
  if (!rejoinText?.includes("L12")) failures.push(`rejoin pill click did not update summary: ${rejoinText}`);
  if (!popOpen) failures.push("native glossary popover did not open");
  if (learnCount !== 5) failures.push(`expected 5 Learn chapters, got ${learnCount}`);
  if (!expandAllText?.includes("Collapse")) failures.push(`accordion toggle unexpected text: ${expandAllText}`);
  if (!collapseAllText?.includes("Expand")) failures.push(`accordion toggle 2 unexpected text: ${collapseAllText}`);
  for (const r of tabResults) {
    if (r.storySteps !== 3) failures.push(`${r.title}: expected 3 story steps, got ${r.storySteps}`);
    if (r.rejoinPills < 5) failures.push(`${r.title}: expected >=5 rejoin pills, got ${r.rejoinPills}`);
    if (r.canvasW <= 0 || r.renderedSignalPixels < 25) {
      failures.push(`${r.title}: canvas/HUD rendered blank (${r.renderedSignalPixels})`);
    }
    if (r.timingOverflowPx > 2) failures.push(`${r.title}: timing table overflow ${r.timingOverflowPx}px`);
  }
  if (engineerBenchOverflow > 2) {
    failures.push(`benchmark table overflow ${engineerBenchOverflow}px`);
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
  server.close();
}
