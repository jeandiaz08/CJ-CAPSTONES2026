// Recorrido de las pantallas de Keycloak (tema nexuswst) y de la app, registrando violaciones CSP
// (aplicadas y Report-Only). Sin contraseñas ni parámetros en la salida.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
const OUT = process.argv[2];
const users = JSON.parse(readFileSync("../infrastructure/keycloak/dev-users/nexuswst-users-0.json", "utf8")).users;
const pw = (e) => users.find((u) => u.username === e).credentials[0].value;
const B = "http://localhost";
const strip = (u) => u.replace(/\?.*/, "");
const b = await chromium.launch({ channel: "chrome", headless: true });
const result = { fecha: new Date().toISOString(), pasos: [], violaciones: [], erroresPagina: [] };
async function ctxPage() {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  p.on("console", (m) => { if (/Content Security Policy|Report Only|Refused to/i.test(m.text())) result.violaciones.push({ url: strip(p.url()), msg: m.text().slice(0, 260) }); });
  p.on("pageerror", (e) => result.erroresPagina.push({ url: strip(p.url()), msg: e.message.slice(0, 200) }));
  return { ctx, p };
}
const step = (n, ok, extra = {}) => result.pasos.push({ paso: n, ok, ...extra });
async function toKeycloak(p) {
  for (let i = 0; i < 3; i++) {
    await p.goto(B + "/login"); await p.waitForLoadState("networkidle").catch(() => {});
    await p.getByRole("button", { name: "Ingresar" }).click();
    if (await p.waitForURL(/\/auth\/realms\//, { timeout: 30000 }).then(() => true, () => false)) return true;
  }
  return false;
}
async function submitLogin(p, user, pass) {
  await p.fill('input[name="username"]', user); await p.fill('input[name="password"]', pass);
  await p.locator('#kc-form-login button[type="submit"], #kc-login').first().click();
}
try {
  // 1. Credenciales inválidas, recuperación de contraseña y confirmación genérica
  let { ctx, p } = await ctxPage();
  step("formulario Keycloak", await toKeycloak(p), { tema: await p.locator("#kc-form-login").isVisible(), microsoft: await p.getByText(/Microsoft/).first().isVisible().catch(() => false) });
  await submitLogin(p, "jefe@nexus.local", "ClaveIncorrecta1");
  step("credenciales inválidas", await p.locator("#credentials-error").waitFor({ timeout: 20000 }).then(() => true, () => false));
  await p.waitForLoadState("networkidle").catch(() => {});
  const reset = p.locator('a[href*="reset-credentials"]').first();
  if (await reset.waitFor({ timeout: 20000 }).then(() => true, () => false)) {
    await reset.click(); await p.waitForLoadState("networkidle").catch(() => {});
    step("pantalla recuperar contraseña", /reset-credentials/.test(p.url()));
    await p.fill('input[name="username"]', "no.existe.seg@nexus.local");
    await p.locator('button[type="submit"], input[type="submit"]').first().click();
    await p.waitForLoadState("networkidle").catch(() => {});
    step("confirmación genérica (revisa tu correo)", true, { url: strip(p.url()), texto: (await p.locator("body").innerText()).slice(0, 120).replace(/\s+/g, " ") });
  } else step("enlace recuperar contraseña", false);
  await ctx.close();
  // 2. Pantalla de error de Keycloak (cliente inexistente)
  ({ ctx, p } = await ctxPage());
  await p.goto(B + "/auth/realms/nexuswst/protocol/openid-connect/auth?client_id=cliente-inexistente&response_type=code&redirect_uri=" + encodeURIComponent(B + "/"));
  await p.waitForLoadState("networkidle").catch(() => {});
  step("pantalla de error del tema", true, { texto: (await p.locator("body").innerText()).slice(0, 100).replace(/\s+/g, " ") });
  await ctx.close();
  // 3. Login completo (Jefe), app, consola de cuenta, confirmación de logout de Keycloak
  ({ ctx, p } = await ctxPage());
  await toKeycloak(p); await submitLogin(p, "jefe@nexus.local", pw("jefe@nexus.local"));
  step("login Jefe → app", await p.locator(".sidebar").waitFor({ timeout: 90000 }).then(() => true, () => false), { url: strip(p.url()) });
  await p.goto(B + "/auth/realms/nexuswst/account"); await p.waitForLoadState("networkidle").catch(() => {}); await p.waitForTimeout(3000);
  step("consola de cuenta de Keycloak", true, { url: strip(p.url()), titulo: await p.title() });
  await p.goto(B + "/auth/realms/nexuswst/protocol/openid-connect/logout"); await p.waitForLoadState("networkidle").catch(() => {});
  const confirm = p.locator('#kc-logout, button[type="submit"], input[type="submit"]').first();
  const hasConfirm = await confirm.count();
  step("pantalla confirmar cierre (Keycloak)", hasConfirm > 0, { url: strip(p.url()) });
  if (hasConfirm) { await confirm.click(); await p.waitForLoadState("networkidle").catch(() => {}); step("cierre confirmado en Keycloak", true, { url: strip(p.url()), texto: (await p.locator("body").innerText()).slice(0, 80).replace(/\s+/g, " ") }); }
  await ctx.close();
  // 4. Login y logout desde la app (Auth.js → end_session con id_token_hint → regreso a /login), cliente1
  ({ ctx, p } = await ctxPage());
  await toKeycloak(p); await submitLogin(p, "cliente1@nexus.local", pw("cliente1@nexus.local"));
  step("login Cliente1 → app", await p.locator(".sidebar").waitFor({ timeout: 90000 }).then(() => true, () => false));
  await p.locator(".sidebar-user-trigger").click(); await p.getByRole("button", { name: "Cerrar sesión" }).first().click();
  step("logout desde la app vuelve a /login", await p.waitForURL(/\/login/, { timeout: 60000 }).then(() => true, () => false), { url: strip(p.url()) });
  await p.goto(B + "/login"); await p.getByRole("button", { name: "Ingresar" }).click();
  step("tras logout, Keycloak pide credenciales (sin SSO residual)", await p.waitForURL(/\/auth\/realms\//, { timeout: 30000 }).then(() => p.locator("#kc-form-login").waitFor({ timeout: 20000 })).then(() => true, () => false));
  await ctx.close();
} catch (e) { result.error = String(e.message).slice(0, 300); }
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ pasos: result.pasos.map((s) => s.paso + ":" + s.ok), violaciones: result.violaciones.length, errores: result.erroresPagina.length, error: result.error }));
await b.close();
