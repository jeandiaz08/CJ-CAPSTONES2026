// Frescura tras la agrupación: ¿hay una recarga DESPUÉS del último aviso de la ráfaga?
const fs = require("fs");
const { execFileSync } = require("child_process");
const FRONT = "../../../../../frontend-web";
const { chromium } = require(require.resolve("@playwright/test", { paths: [FRONT] }));
const [cookieFile, path, outJson] = process.argv.slice(2);
(async () => {
  const cookie = fs.readFileSync(cookieFile, "utf8").trim();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext();
  await ctx.addCookies(cookie.split("; ").map((p) => ({ name: p.slice(0, p.indexOf("=")), value: p.slice(p.indexOf("=") + 1), domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" })));
  const page = await ctx.newPage();
  const times = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/bff/orders/v1/orders")) times.push([Date.now(), u.pathname]); });
  await page.goto(`http://localhost${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(4000);
  const out = [];
  for (const n of [1, 500]) {
    times.length = 0;
    const t0 = Date.now();
    execFileSync("sh", ["-c", `MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'head -n ${n} /tmp/burst_import_0.txt | redis-cli -a "$REDIS_PASSWORD" --no-auth-warning > /dev/null'`]);
    const t1 = Date.now();
    await page.waitForTimeout(3000);
    const rel = times.map(([t, p]) => [t - t1, p]);
    out.push({ avisos: n, publicacionMs: t1 - t0, solicitudes: rel.length, primeraTrasUltimoAvisoMs: rel.filter(([d]) => d >= 0).map(([d]) => d)[0] ?? null, ultimaTrasUltimoAvisoMs: rel.length ? rel[rel.length - 1][0] : null, detalle: rel });
  }
  fs.writeFileSync(outJson, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.map(({ detalle, ...r }) => r)));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
