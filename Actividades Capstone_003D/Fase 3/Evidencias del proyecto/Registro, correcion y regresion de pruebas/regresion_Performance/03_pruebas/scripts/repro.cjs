// Reproducción controlada de DEF-PERF-01: Home abierto + ráfagas de order.changed por Redis.
// Uso: node repro.cjs <cookieFile> <burstScript> <outJson> [path=/] [observeSeconds=40]
const fs = require("fs");
const { execFileSync, spawn } = require("child_process");
const FRONT = "../../../../../frontend-web";
const { chromium } = require(require.resolve("@playwright/test", { paths: [FRONT] }));
const [cookieFile, burstScript, outJson, path = "/", observe = "40"] = process.argv.slice(2);

(async () => {
  const cookie = fs.readFileSync(cookieFile, "utf8").trim();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: process.env.MOBILE ? { width: 440, height: 956 } : { width: 1280, height: 900 } });
  await ctx.addCookies(cookie.split("; ").map((p) => ({ name: p.slice(0, p.indexOf("=")), value: p.slice(p.indexOf("=") + 1), domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" })));
  const page = await ctx.newPage();
  const t0 = Date.now();
  let phase = "carga";
  const stats = { requests: {}, failed: {}, ws: { carga: 0, rafaga: 0 }, documents: 0, console: [], pageErrors: [] };
  const bump = (o, k) => (o[k] = (o[k] || 0) + 1);
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (r.resourceType() === "document") stats.documents++;
    if (u.pathname.startsWith("/bff/") || u.pathname.startsWith("/api/auth")) bump(stats.requests, `${phase} ${u.pathname}`);
  });
  page.on("requestfailed", (r) => bump(stats.failed, `${phase} ${new URL(r.url()).pathname} ${r.failure()?.errorText}`));
  page.on("websocket", (ws) => { if (ws.url().includes("/api/orders/ws")) stats.ws[phase]++; });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") stats.console.push(`${phase} ${m.type()}: ${m.text().slice(0, 160)}`); });
  page.on("pageerror", (e) => stats.pageErrors.push(`${phase} ${e.message.slice(0, 160)}`));

  await page.goto(`http://localhost${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(5000);
  stats.urlAfterLoad = page.url();
  stats.homeVisible = await page.locator(".home-view").count();
  phase = "rafaga";
  const tb = Date.now();
  execFileSync("sh", [burstScript], { stdio: "inherit" });
  stats.burstSeconds = (Date.now() - tb) / 1000;
  await page.waitForTimeout(Number(observe) * 1000);
  stats.totalSeconds = (Date.now() - t0) / 1000;
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: false }).catch(() => {});
  stats.console = [...new Set(stats.console)].slice(0, 30).concat(stats.console.length > 30 ? [`... (${stats.console.length} total)`] : []);
  stats.consoleCount = stats.console.length;
  const sum = (o, p) => Object.entries(o).filter(([k]) => k.startsWith(p)).reduce((s, [, v]) => s + v, 0);
  stats.totals = { cargaRequests: sum(stats.requests, "carga"), rafagaRequests: sum(stats.requests, "rafaga"), rafagaFailed: sum(stats.failed, "rafaga") };
  fs.writeFileSync(outJson, JSON.stringify(stats, null, 2));
  console.log(JSON.stringify({ totals: stats.totals, ws: stats.ws, documents: stats.documents, url: stats.urlAfterLoad, home: stats.homeVisible, burstSeconds: stats.burstSeconds }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
