// Cambio REAL de estado (cancelar una orden Pendiente) con el Home abierto: la tarjeta debe actualizarse sola.
const fs = require("fs");
const FRONT = "../../../../../frontend-web";
const { chromium } = require(require.resolve("@playwright/test", { paths: [FRONT] }));
const [cookieFile, outJson] = process.argv.slice(2);
(async () => {
  const cookie = fs.readFileSync(cookieFile, "utf8").trim();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext();
  await ctx.addCookies(cookie.split("; ").map((p) => ({ name: p.slice(0, p.indexOf("=")), value: p.slice(p.indexOf("=") + 1), domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" })));
  const page = await ctx.newPage();
  let docs = 0; page.on("request", (r) => { if (r.resourceType() === "document") docs++; });
  await page.goto("http://localhost/", { waitUntil: "networkidle" });
  const card = page.locator('[data-card="to-validate"] .home-card-value strong');
  await page.waitForFunction(() => /\d/.test(document.querySelector('[data-card="to-validate"] .home-card-value strong')?.textContent ?? ""));
  const before = Number(await card.textContent());
  const target = await page.evaluate(async () => (await (await fetch("/bff/orders/v1/orders?status=pending&limit=1")).json()).data?.[0]?.id);
  const t0 = Date.now();
  const res = await page.evaluate(async (id) => (await fetch(`/bff/orders/v1/orders/${id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "QA Fase 3: verificación de actualización en vivo" }) })).status, target);
  let after = before, ms = null;
  while (Date.now() - t0 < 6000) { after = Number(await card.textContent()); if (after !== before) { ms = Date.now() - t0; break; } await page.waitForTimeout(50); }
  const out = { orden: target, cancelHttp: res, tarjetaAntes: before, tarjetaDespues: after, actualizadaEnMs: ms, recargasDePagina: docs - 1 };
  fs.writeFileSync(outJson, JSON.stringify(out, null, 2)); console.log(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
