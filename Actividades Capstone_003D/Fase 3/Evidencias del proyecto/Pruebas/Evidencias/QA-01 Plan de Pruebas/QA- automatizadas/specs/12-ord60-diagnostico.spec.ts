// ORD_60 (repetición con diagnóstico): detener y reiniciar Órdenes y medir cuándo vuelve «En vivo» sin recargar,
// si el BFF responde y si una recarga lo restablece.
import { execSync } from "node:child_process";
import path from "node:path";
import { expect, test } from "../../../frontend-web/node_modules/@playwright/test";
import { login, note, shot } from "./qa-common";

const ROOT = path.resolve(__dirname, "..", "..", "..");

test("ORD_60 repetición con diagnóstico", async ({ page }) => {
  test.setTimeout(12 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const ws: string[] = [];
  page.on("websocket", (s) => { ws.push(`${new Date().toISOString()} abre ${s.url().replace(/ticket=[^&]+/, "ticket=***")}`); s.on("close", () => ws.push(`${new Date().toISOString()} cierra`)); });
  const tickets: string[] = [];
  page.on("response", (r) => { if (r.url().includes("/ws-ticket")) tickets.push(`${new Date().toISOString()} ws-ticket ${r.status()}`); });
  page.on("requestfailed", (r) => { if (r.url().includes("/ws-ticket")) tickets.push(`${new Date().toISOString()} ws-ticket FALLÓ ${r.failure()?.errorText}`); });
  await login(page, "jefe@nexus.local");
  await page.goto("/ordenes/todas/listado");
  await expect(page.getByText("En vivo")).toBeVisible();
  execSync("docker compose stop orders", { cwd: ROOT, stdio: "ignore" });
  const tStop = Date.now();
  await expect(page.getByText("Reconectando…")).toBeVisible({ timeout: 60_000 });
  const msAviso = Date.now() - tStop;
  await page.waitForTimeout(Number(process.env.QA_WAIT_BEFORE_START ?? 10_000)); // 0 = misma secuencia que el primer intento
  execSync("docker compose start orders", { cwd: ROOT, stdio: "ignore" });
  const tStart = Date.now();
  let healthyMs = -1;
  for (let i = 0; i < 60; i++) {
    if (execSync("docker inspect -f {{.State.Health.Status}} nexuswst-orders-1").toString().trim() === "healthy") { healthyMs = Date.now() - tStart; break; }
    await page.waitForTimeout(2000);
  }
  const bff: { ms: number; status: number }[] = [];
  let liveMs = -1;
  for (let i = 0; i < 72; i++) { // hasta 6 min
    if (await page.getByText("En vivo").isVisible()) { liveMs = Date.now() - tStart; break; }
    if (i % 6 === 0) bff.push({ ms: Date.now() - tStart, status: await page.evaluate(async () => (await fetch("/bff/orders/v1/orders?limit=1")).status) });
    await page.waitForTimeout(5000);
  }
  await shot(page, "ORD_60", "R1_tras_esperar_sin_recargar");
  let afterReload: boolean | null = null;
  if (liveMs < 0) {
    await page.reload();
    afterReload = await page.getByText("En vivo").isVisible({ timeout: 30_000 }).catch(() => false) || (await page.getByText("En vivo").waitFor({ timeout: 30_000 }).then(() => true).catch(() => false));
    await shot(page, "ORD_60", "R2_tras_recargar");
  }
  note("ORD_60", `repetición con diagnóstico (espera antes de reiniciar: ${process.env.QA_WAIT_BEFORE_START ?? 10_000} ms)`, { msHastaAviso: msAviso, msHastaHealthy: healthyMs, msHastaEnVivoSinRecargar: liveMs, bffDuranteEspera: bff, enVivoTrasRecargar: afterReload, ws, tickets: tickets.slice(-12) });
});
