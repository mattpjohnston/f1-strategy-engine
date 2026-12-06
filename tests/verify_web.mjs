/* End-to-end Playwright browser regression test for the static F1 Pit-Wall UI. */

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
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH,
    "playwright",
    "playwright-core",
  ].filter(Boolean);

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
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  page.on("requestfailed", (req) => failedRequests.push(`${req.url()}: ${req.failure()?.errorText}`));

  await page.goto(baseUrl, { waitUntil: "networkidle" });
  if (pageErrors.length) {
    throw new Error(`Page error on initial load: ${pageErrors.join("; ")}`);
  }
  await page.waitForSelector("#case-tablist button[role='tab']", { timeout: 8000 });
  await page.waitForSelector("#timing-body tr", { timeout: 8000 });
  await page.waitForSelector("#benchmark-body tr", { timeout: 8000 });
  await page.waitForTimeout(250);

  const inspectCurrentTab = async () =>
    page.evaluate(() => {
      const p2Gap = document
        .querySelectorAll("#timing-body tr")[1]
        ?.querySelectorAll("td")[3]
        ?.textContent?.trim();
      const canvas = document.getElementById("track-canvas");
      let canvasNonBgPixels = 0;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const w = Math.min(canvas.width, 400);
          const h = Math.min(canvas.height, 250);
          const data = ctx.getImageData(0, 0, w, h).data;
          const r0 = data[0];
          const g0 = data[1];
          const b0 = data[2];
          for (let i = 0; i < data.length; i += 16) {
            if (
              Math.abs(data[i] - r0) + Math.abs(data[i + 1] - g0) + Math.abs(data[i + 2] - b0) >
              18
            ) {
              canvasNonBgPixels++;
            }
          }
        }
      }
      const benchTable = document.querySelector(".benchmark-table");
      const benchWrap = benchTable?.closest(".table-wrapper");
      const timingTable = document.getElementById("timing-table");
      const timingWrap = timingTable?.closest(".table-wrapper");
      return {
        title: document.getElementById("case-title")?.textContent?.trim(),
        lapReadout: document.getElementById("lap-readout")?.textContent?.trim(),
        timingRows: document.querySelectorAll("#timing-body tr").length,
        stintRows: document.querySelectorAll("#stint-rows .stint-row").length,
        p2Gap,
        canvasW: canvas?.width || 0,
        canvasH: canvas?.height || 0,
        canvasNonBgPixels,
        benchmarkRows: document.querySelectorAll("#benchmark-body tr").length,
        benchmarkOverflowPx:
          benchTable && benchWrap ? benchTable.scrollWidth - benchWrap.clientWidth : -1,
        timingOverflowPx:
          timingTable && timingWrap ? timingTable.scrollWidth - timingWrap.clientWidth : -1,
        scoredSvgChildren: document.getElementById("scored-chart")?.children.length || 0,
        regretSvgChildren: document.getElementById("regret-chart")?.children.length || 0,
      };
    });

  const tabsCount = await page.locator("#case-tablist button[role='tab']").count();
  const tabResults = [];
  for (let i = 0; i < tabsCount; i++) {
    await page.locator("#case-tablist button[role='tab']").nth(i).click();
    await page.waitForTimeout(220);
    tabResults.push(await inspectCurrentTab());
  }

  // Test interactions on Tab 0 (2025 Sakhir) & Tab 3 (2026 Mexico City)
  await page.locator("#case-tablist button[role='tab']").nth(0).click();
  await page.waitForTimeout(220);
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "desktop_dark_sakhir.png"),
      fullPage: true,
    });
  }

  // Top-down camera toggle and zoom
  await page.click("#cam-top");
  const topPressed = await page.getAttribute("#cam-top", "aria-pressed");
  await page.click("#cam-3d");

  // Scrub to lap 30 and back to decision lap
  await page.locator("#lap-slider").evaluate((el) => {
    el.value = "30";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const scrubbedLap = await page.textContent("#lap-readout");
  await page.click("#btn-decision-lap");

  // Switch sensitivity radio option
  const sensBtns = page.locator("#sensitivity-list button");
  if ((await sensBtns.count()) > 1) {
    await sensBtns.nth(1).click();
  }
  const sensDetail = await page.textContent("#sensitivity-detail");

  // Switch to Tab 3 (2026 Mexico City) & capture dark screenshot
  await page.locator("#case-tablist button[role='tab']").nth(3).click();
  await page.waitForTimeout(250);
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "desktop_dark_mexico.png"),
      fullPage: true,
    });
  }

  // Switch to Tab 1 (2025 Silverstone) and toggle Light sheet
  await page.locator("#case-tablist button[role='tab']").nth(1).click();
  await page.waitForTimeout(200);
  await page.click("#theme-toggle");
  await page.waitForTimeout(200);
  const lightMeta = await page.getAttribute('meta[name="color-scheme"]', "content");
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "desktop_light_silverstone.png"),
      fullPage: true,
    });
  }

  // Toggle back to dark & test 390px mobile layout
  await page.click("#theme-toggle");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const mobileOverflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }));
  if (screenshotDir) {
    await page.screenshot({
      path: path.join(screenshotDir, "mobile_dark.png"),
      fullPage: false,
    });
  }

  const failures = [];
  if (consoleErrors.length) failures.push(`consoleErrors: ${consoleErrors.join("; ")}`);
  if (pageErrors.length) failures.push(`pageErrors: ${pageErrors.join("; ")}`);
  if (failedRequests.length) failures.push(`failedRequests: ${failedRequests.join("; ")}`);
  if (tabsCount !== 4) failures.push(`expected 4 tabs, got ${tabsCount}`);
  for (const r of tabResults) {
    if (r.timingRows < 18) failures.push(`${r.title}: expected >=18 timing rows, got ${r.timingRows}`);
    if (r.stintRows < 6) failures.push(`${r.title}: expected >=6 stint rows, got ${r.stintRows}`);
    if (!r.p2Gap || r.p2Gap === "+90.0s" || r.p2Gap.includes("L")) {
      failures.push(`${r.title}: bad P2 gap ${r.p2Gap}`);
    }
    if (r.canvasW <= 0 || r.canvasNonBgPixels < 40) {
      failures.push(`${r.title}: canvas blank/insufficient pixels (${r.canvasNonBgPixels})`);
    }
    if (r.benchmarkRows !== 6) failures.push(`expected 6 benchmark rows, got ${r.benchmarkRows}`);
    if (r.benchmarkOverflowPx > 2)
      failures.push(`desktop benchmark overflows by ${r.benchmarkOverflowPx}px`);
    if (r.timingOverflowPx > 2)
      failures.push(`${r.title}: desktop timing tower overflows by ${r.timingOverflowPx}px`);
  }
  if (topPressed !== "true") failures.push(`cam-top aria-pressed expected true, got ${topPressed}`);
  if (scrubbedLap?.trim() !== "30") failures.push(`scrubbedLap expected 30, got ${scrubbedLap}`);
  if (lightMeta !== "light") failures.push(`theme toggle failed, got ${lightMeta}`);
  if (mobileOverflow.scrollW > mobileOverflow.clientW + 1) {
    failures.push(`mobile overflow ${mobileOverflow.scrollW} > ${mobileOverflow.clientW}`);
  }

  console.log(
    JSON.stringify(
      {
        tabsCount,
        tabResults,
        topPressed,
        scrubbedLap: scrubbedLap?.trim(),
        sensDetail: sensDetail?.slice(0, 120),
        lightMeta,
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
