// Regresión de seguridad QA-06 (02-12-2026), tras actualizar Next.js 16.4.6, Go/pgx y agregar
// cabeceras (CSP, X-Frame-Options, nosniff, Referrer-Policy) en next.config.ts.
// Solo lectura sobre los datos: login, navegación, GET al BFF y cierre de sesión. No recarga el seed.
// Nunca guarda contraseñas, cookies, tokens ni el ticket del WebSocket.
// Uso (desde frontend-web):
//   npx playwright test -c ../test/Security/regresion_2026-12-02/playwright/seg.config.ts
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "../../../../frontend-web/node_modules/@playwright/test";
import { BASE, ordersApi, password } from "../../../../frontend-web/e2e/helpers";

// SEG_OUT permite guardar una corrida nueva sin pisar las evidencias anteriores.
const OUT = path.resolve(__dirname, "..", process.env.SEG_OUT ?? "03_pruebas");
const SHOTS = path.join(OUT, "capturas");
const LOG = path.join(OUT, "PW_seg_regresion_observaciones.jsonl");
mkdirSync(SHOTS, { recursive: true });

const note = (id: string, check: string, data: unknown) =>
  appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), id, check, data }) + "\n");
const shot = (page: Page, id: string, name: string) => page.screenshot({ path: path.join(SHOTS, `${id}_${name}.png`) });

// Registra violaciones CSP (evento del navegador y mensajes de consola) y errores de página.
function watch(page: Page) {
  const csp: string[] = [];
  const errors: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
  return { csp, errors };
}

// Igual que login() de e2e/helpers.ts, pero espera a que /login termine de cargar antes del clic.
// Si el clic en «Ingresar» no lleva a Keycloak (login intermitente ya registrado como DEF-PLN-050),
// reintenta una vez y lo deja anotado: no se oculta.
async function login(page: Page, email: string) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await page.goto("/login");
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.getByRole("button", { name: "Ingresar" }).click();
    const reached = await page.waitForURL(/\/auth\/realms\//, { timeout: 30_000 }).then(() => true, () => false);
    if (reached) break;
    note("DEF-PLN-050", "clic en Ingresar no llegó a Keycloak; se reintenta", { email, attempt });
    if (attempt === 2) throw new Error("El login no llegó a Keycloak tras 2 intentos");
  }
  await page.fill('input[name="username"]', email);
  await page.fill('input[name="password"]', password(email));
  await page.locator('#kc-form-login button[type="submit"]').first().click();
  await expect(page.locator(".sidebar")).toBeVisible({ timeout: 90_000 });
}

// URL del WebSocket sin el ticket.
const safeWs = (u: string) => u.replace(/ticket=[^&]+/, "ticket=[omitido]");

test.describe.configure({ mode: "serial" });

test("SEGR-01 login Jefe, navegación, WebSocket y CSP sin violaciones (DEF-SEG-02/03/05/06)", async ({ page }) => {
  const w = watch(page);
  const sockets: { url: string; closedEarly: boolean; frames: number }[] = [];
  page.on("websocket", (ws) => {
    const entry = { url: safeWs(ws.url()), closedEarly: false, frames: 0 };
    sockets.push(entry);
    ws.on("framereceived", () => entry.frames++);
    ws.on("close", () => (entry.closedEarly = true));
  });
  await login(page, "jefe@nexus.local");
  await expect(page).toHaveURL(`${BASE}/`);
  const doc = await page.request.get("/");
  const h = doc.headers();
  note("SEGR-01", "cabeceras documento autenticado", {
    status: doc.status(),
    csp: h["content-security-policy"],
    xfo: h["x-frame-options"],
    nosniff: h["x-content-type-options"],
    referrer: h["referrer-policy"],
  });
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  await shot(page, "SEGR-01", "01_home_jefe");
  const visited: { route: string; url: string }[] = [];
  for (const route of ["/ordenes/todas/listado", "/ordenes/todas/asignacion", "/ordenes/empaque", "/ordenes/retiro", "/productos", "/incidencias", "/"]) {
    await page.goto(route);
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.waitForLoadState("networkidle").catch(() => undefined);
    visited.push({ route, url: page.url().replace(BASE, "") });
  }
  await page.waitForTimeout(4000); // da tiempo al WebSocket de la última vista
  await shot(page, "SEGR-01", "02_home_tras_navegacion");
  const orders = sockets.filter((s) => s.url.includes("/api/orders/ws"));
  const live = orders.filter((s) => !s.closedEarly);
  note("SEGR-01", "navegación, WebSocket y CSP", { visited, sockets: orders, abiertos: live.length, cspViolations: w.csp, pageErrors: w.errors });
  expect(orders.length).toBeGreaterThan(0);
  expect(live.length).toBeGreaterThan(0);
  expect(w.csp).toEqual([]);
});

test("SEGR-02 impresión de PDF en iframe blob: (printPdf) no bloqueada por la CSP", async ({ page }) => {
  const w = watch(page);
  await login(page, "jefe@nexus.local");
  const result = await page.evaluate(async () => {
    const violations: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => violations.push(`${e.violatedDirective} ${e.blockedURI}`));
    // PDF mínimo válido de una página (mismo mecanismo que printPdf en services/api.ts).
    const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
    const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    const loaded = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), 8000);
      iframe.onload = () => {
        clearTimeout(t);
        resolve(true);
      };
      iframe.src = url;
      document.body.append(iframe);
    });
    await new Promise((r) => setTimeout(r, 1000));
    let printable = false;
    try {
      printable = typeof iframe.contentWindow?.print === "function";
    } catch {
      printable = false;
    }
    iframe.remove();
    URL.revokeObjectURL(url);
    return { loaded, printable, violations };
  });
  note("SEGR-02", "iframe blob: PDF", { ...result, consoleCsp: w.csp });
  expect(result.loaded).toBe(true);
  expect(result.printable).toBe(true);
  expect(result.violations).toEqual([]);
  expect(w.csp).toEqual([]);
});

test("SEGR-03 anti-clickjacking: /login no se puede encuadrar desde otro origen (DEF-SEG-03)", async ({ page }) => {
  const w = watch(page);
  // Documento de otro origen (about:blank) que intenta encuadrar la app.
  await page.setContent(`<iframe id="f" src="${BASE}/login" width="600" height="400"></iframe>`);
  await page.waitForTimeout(4000);
  const frame = page.frames().find((f) => f !== page.mainFrame());
  const frameUrl = frame?.url() ?? "(sin frame)";
  const rendered = frame ? await frame.evaluate(() => document.body?.innerText?.length ?? 0).catch(() => -1) : -1;
  await shot(page, "SEGR-03", "01_intento_encuadre");
  note("SEGR-03", "intento de encuadre", { frameUrl, renderedChars: rendered, consoleCsp: w.csp });
  expect(frameUrl.startsWith(`${BASE}/login`) && rendered > 0).toBe(false);
});

test("SEGR-04 aislamiento multicliente y permisos vía BFF (cliente1)", async ({ page }) => {
  const w = watch(page);
  // Orden ajena: el administrador busca una orden de otra empresa (API de desarrollo, solo lectura).
  const admin = await ordersApi("admin@nexus.local");
  const all = await admin<{ data: { id: number; companyId: number }[] }>("GET", "/v1/orders?limit=200&offset=0");
  await login(page, "cliente1@nexus.local");
  const r = await page.evaluate(async () => {
    const get = async (p: string) => {
      const res = await fetch(p, { cache: "no-store" });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };
    const me = await get("/bff/core/v1/auth/me");
    const list = await get("/bff/orders/v1/orders?limit=200&offset=0");
    const internal = await get("/bff/core/v1/profiles?scope=internal&limit=20&offset=0");
    return {
      me: { status: me.status, role: me.body.role, companies: me.body.companies },
      list: { status: list.status, companies: [...new Set((list.body.data ?? []).map((o: { companyId: number }) => o.companyId))], count: (list.body.data ?? []).length },
      internalStatus: internal.status,
    };
  });
  const own = new Set<number>(r.me.companies);
  const foreign = all.body.data.find((o) => !own.has(o.companyId));
  const ownOrder = all.body.data.find((o) => own.has(o.companyId));
  const detail = await page.evaluate(async (ids) => {
    const st = async (id?: number) => (id ? (await fetch(`/bff/orders/v1/orders/${id}`, { cache: "no-store" })).status : null);
    return { own: await st(ids.own), foreign: await st(ids.foreign) };
  }, { own: ownOrder?.id, foreign: foreign?.id });
  note("SEGR-04", "aislamiento y permisos", { ...r, ordenPropia: ownOrder, ordenAjena: foreign, detalle: detail, consoleCsp: w.csp });
  expect(r.me.role).toBe("cliente");
  expect(r.list.status).toBe(200);
  expect(r.list.companies.every((c: number) => own.has(c))).toBe(true);
  expect(r.internalStatus).toBe(403);
  expect(foreign).toBeTruthy();
  expect(detail.own).toBe(200);
  expect([403, 404]).toContain(detail.foreign);
  expect(w.csp).toEqual([]);
});

test("SEGR-05 sesión sin tokens expuestos y cierre de sesión (Keycloak + Auth.js)", async ({ page, context }) => {
  const w = watch(page);
  await login(page, "admin@nexus.local");
  const session = await page.evaluate(async () => (await fetch("/api/auth/session")).json());
  const keys = JSON.stringify(session);
  const cookiesBefore = (await context.cookies()).filter((c) => /authjs/.test(c.name)).map((c) => ({ name: c.name, httpOnly: c.httpOnly, sameSite: c.sameSite, secure: c.secure }));
  await page.locator(".sidebar-user-trigger").click();
  await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
  await page.waitForURL(/\/login|\/auth\/realms\//, { timeout: 60_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  const afterLogoutUrl = page.url().replace(/\?.*/, "?[parámetros omitidos]");
  const cookiesAfter = (await context.cookies()).filter((c) => /authjs\.session-token/.test(c.name)).map((c) => c.name);
  await page.goto("/ordenes/todas/listado");
  await page.waitForURL(/\/login|\/auth\/realms\//);
  await shot(page, "SEGR-05", "01_tras_cierre_ruta_protegida");
  note("SEGR-05", "sesión y cierre", {
    sessionKeys: Object.keys(session),
    contieneTokens: /access_token|refresh_token|id_token|accessToken|refreshToken|idToken/.test(keys),
    cookiesAntes: cookiesBefore,
    urlTrasCierre: afterLogoutUrl,
    cookiesSesionTrasCierre: cookiesAfter,
    rutaProtegidaTrasCierre: page.url().replace(/\?.*/, "?[parámetros omitidos]"),
    consoleCsp: w.csp,
  });
  expect(/access_token|refresh_token|id_token|accessToken|refreshToken|idToken/.test(keys)).toBe(false);
  expect(cookiesBefore.every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);
  expect(cookiesAfter).toEqual([]);
  expect(w.csp).toEqual([]);
});

test("SEGR-06 Empaque y Administrador: módulos propios sin violaciones CSP", async ({ browser }) => {
  const results: unknown[] = [];
  for (const [user, routes] of [
    ["empaque@nexus.local", ["/ordenes/empaque", "/"]],
    ["admin@nexus.local", ["/clientes", "/configuracion/usuarios", "/integraciones", "/"]],
  ] as const) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const w = watch(page);
    await login(page, user);
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator(".sidebar")).toBeVisible();
      await page.waitForLoadState("networkidle").catch(() => undefined);
    }
    await shot(page, "SEGR-06", user.split("@")[0]);
    results.push({ user, routes, cspViolations: w.csp, pageErrors: w.errors });
    expect(w.csp).toEqual([]);
    await ctx.close();
  }
  note("SEGR-06", "módulos por perfil", results);
});
