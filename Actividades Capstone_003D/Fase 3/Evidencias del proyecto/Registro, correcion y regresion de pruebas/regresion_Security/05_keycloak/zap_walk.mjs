// Recorrido por el proxy de ZAP (127.0.0.1:8095), solo http://localhost. Igual al del 02-12 (fase 1)
// más las pantallas del tema: credenciales inválidas y recuperación de contraseña. Sin guardar secretos.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const users = JSON.parse(readFileSync("../infrastructure/keycloak/dev-users/nexuswst-users-0.json", "utf8")).users;
const pw = (e) => users.find((u) => u.username === e).credentials[0].value;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--proxy-server=http://127.0.0.1:8095", "--proxy-bypass-list=<-loopback>"] });
const log = [];
async function toKc(p) {
  for (let a = 0; a < 3; a++) {
    await p.goto("http://localhost/login"); await p.waitForLoadState("networkidle").catch(() => {});
    await p.getByRole("button", { name: "Ingresar" }).click();
    if (await p.waitForURL(/\/auth\/realms\//, { timeout: 45000 }).then(() => true, () => false)) return;
  }
}
async function session(email, routes, extras = false) {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  try {
    for (const r of ["/", "/login"]) await p.goto("http://localhost" + r).catch(() => {});
    await toKc(p);
    if (extras) {
      await p.fill('input[name="username"]', email); await p.fill('input[name="password"]', "ClaveIncorrecta1");
      await p.locator("#kc-form-login button[type=submit]").first().click();
      await p.locator("#credentials-error").waitFor({ timeout: 30000 }).catch(() => {});
      await p.locator('a[href*="reset-credentials"]').first().click(); await p.waitForLoadState("networkidle").catch(() => {});
      await p.fill('input[name="username"]', "no.existe.zap@nexus.local");
      await p.locator('button[type="submit"], input[type="submit"]').first().click(); await p.waitForLoadState("networkidle").catch(() => {});
      await toKc(p);
    }
    await p.fill('input[name="username"]', email); await p.fill('input[name="password"]', pw(email));
    await p.locator("#kc-form-login button[type=submit]").first().click();
    await p.locator(".sidebar").waitFor({ timeout: 120000 });
    for (const r of routes) { await p.goto("http://localhost" + r, { timeout: 120000 }); await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(1500); }
    await p.evaluate(() => fetch("/api/auth/session").then((r) => r.text()));
    await p.locator(".sidebar-user-trigger").click(); await p.getByRole("button", { name: "Cerrar sesión" }).first().click();
    await p.waitForURL(/\/login|\/auth\/realms\//, { timeout: 60000 }).catch(() => {}); await p.waitForLoadState("networkidle").catch(() => {});
    log.push({ email, ok: true, final: p.url().replace(/\?.*/, "") });
  } catch (e) { log.push({ email, ok: false, error: String(e.message).slice(0, 200) }); }
  await ctx.close();
}
await session("jefe@nexus.local", ["/ordenes/todas/listado", "/ordenes/todas/asignacion", "/ordenes/empaque", "/ordenes/retiro", "/productos", "/incidencias", "/"], true);
await session("cliente1@nexus.local", ["/ordenes/todas/listado", "/"]);
await session("admin@nexus.local", ["/clientes", "/configuracion/usuarios", "/integraciones", "/"]);
console.log(JSON.stringify(log));
await b.close();
