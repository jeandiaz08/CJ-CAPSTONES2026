// LOG_10, LOG_30, LOG_40, LOG_60, LOG_70, LOG_80, NAV_10, NAV_20, NAV_30 (ejecución manual asistida con Playwright).
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { BASE, login, note, ordersApi, password, saveHttp, shot } from "./qa-common";

async function keycloakForm(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/\/auth\/realms\//);
  await expect(page.locator("#kc-form-login")).toBeVisible();
}

test.describe("Inicio de sesión", () => {
  test("LOG_10 inicio de sesión con correo (Jefe de Operaciones)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await keycloakForm(page);
    await shot(page, "LOG_10", "01_formulario_keycloak");
    await page.fill("#username", "jefe@nexus.local");
    await page.fill("#password", password("jefe@nexus.local"));
    await page.locator("#kc-login").click();
    await expect(page.locator(".sidebar")).toBeVisible({ timeout: 90_000 });
    await expect(page).toHaveURL(`${BASE}/`);
    const user = (await page.locator(".sidebar-user-trigger").innerText()).replace(/\s+/g, " ");
    const alerts = await page.locator('[role="alert"]').allInnerTexts();
    await shot(page, "LOG_10", "02_home_jefe");
    note("LOG_10", "home y menú tras login", { url: page.url(), user, alerts, pageErrors: errors });
    expect(user).toContain("Jefe de Operaciones");
    expect(alerts.filter((t) => t.trim())).toEqual([]);
  });

  test("LOG_30 credenciales inválidas", async ({ page }) => {
    await keycloakForm(page);
    await page.fill("#username", "jefe@nexus.local");
    await page.fill("#password", "ClaveIncorrecta1");
    await page.locator("#kc-login").click();
    const wrongPass = page.locator("#credentials-error");
    await expect(wrongPass).toBeVisible();
    const msgWrongPass = (await wrongPass.innerText()).trim();
    await shot(page, "LOG_30", "01_correo_existente_clave_incorrecta");
    await page.fill("#username", "no.existe.qa@nexus.local");
    await page.fill("#password", "ClaveIncorrecta1");
    await page.locator("#kc-login").click();
    await expect(page.locator("#credentials-error")).toBeVisible();
    const msgUnknown = (await page.locator("#credentials-error").innerText()).trim();
    await shot(page, "LOG_30", "02_correo_no_registrado");
    const cookies = (await page.context().cookies()).map((c) => c.name).filter((n) => /authjs|next-auth/i.test(n));
    note("LOG_30", "mensajes y sesión", { msgWrongPass, msgUnknown, mismoMensaje: msgWrongPass === msgUnknown, cookiesDeSesionNext: cookies, url: page.url() });
    expect(msgWrongPass).toBe(msgUnknown);
    expect(cookies.filter((n) => /session-token/.test(n))).toEqual([]);
    await page.goto("/ordenes/todas/listado");
    await expect(page).toHaveURL(/\/login|\/auth\/realms\//);
  });

  test("LOG_40 validaciones del formulario de inicio", async ({ page }) => {
    await keycloakForm(page);
    await page.locator("#kc-login").click(); // ambos vacíos
    const user = await page.locator("#username").evaluate((el: HTMLInputElement) => ({ missing: el.validity.valueMissing, msg: el.validationMessage }));
    const stayed = /\/auth\/realms\//.test(page.url());
    await shot(page, "LOG_40", "01_campos_vacios");
    await page.fill("#username", "jefe@nexus.local");
    await page.locator("#kc-login").click(); // contraseña vacía
    const pass = await page.locator("#password").evaluate((el: HTMLInputElement) => ({ missing: el.validity.valueMissing, msg: el.validationMessage }));
    await shot(page, "LOG_40", "02_contrasena_vacia");
    await page.fill("#username", "   jefe@nexus.local   ");
    await page.fill("#password", password("jefe@nexus.local"));
    await page.locator("#kc-login").click();
    const trimmed = await page.locator(".sidebar").isVisible({ timeout: 60_000 }).catch(() => false) || (await page.locator(".sidebar").waitFor({ timeout: 60_000 }).then(() => true).catch(() => false));
    await shot(page, "LOG_40", "03_usuario_con_espacios");
    note("LOG_40", "validaciones", { usuarioVacio: user, contrasenaVacia: pass, noSeEnvio: stayed, ingresoConEspacios: trimmed, url: page.url() });
    expect(user.missing).toBe(true);
    expect(pass.missing).toBe(true);
    expect(trimmed).toBe(true);
  });

  test("LOG_60 botón Continuar con Microsoft sin configuración", async ({ page }) => {
    await keycloakForm(page);
    const btn = page.locator(".auth-microsoft-button");
    const count = await btn.count();
    const info = count ? { visible: await btn.isVisible(), disabled: await btn.isDisabled(), tag: await btn.evaluate((e) => e.tagName), text: (await btn.innerText()).trim() } : null;
    await shot(page, "LOG_60", "01_login_sin_proveedor_microsoft");
    note("LOG_60", "botón Microsoft sin proveedor configurado", { presente: count > 0, info });
  });

  test("LOG_70 ruta protegida sin sesión", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: BASE });
    const page = await ctx.newPage();
    await page.goto("/ordenes/todas/listado");
    await page.waitForLoadState("networkidle");
    await shot(page, "LOG_70", "01_redireccion_sin_sesion");
    const bff = await page.request.get("/bff/orders/v1/orders?limit=5");
    const api = await page.request.get("/api/orders/v1/orders?limit=5");
    const bffBody = await bff.text();
    const apiBody = await api.text();
    saveHttp("LOG_70", "bff_sin_sesion", { method: "GET", path: "/bff/orders/v1/orders?limit=5" }, { status: bff.status(), body: bffBody.slice(0, 500) });
    saveHttp("LOG_70", "api_sin_token", { method: "GET", path: "/api/orders/v1/orders?limit=5" }, { status: api.status(), body: apiBody.slice(0, 500) });
    note("LOG_70", "sin sesión", { url: page.url(), bff: bff.status(), api: api.status() });
    expect(page.url()).toMatch(/\/login|\/auth\/realms\//);
    expect(bff.status()).toBe(401);
    expect(api.status()).toBe(401);
    await ctx.close();
  });

  test("LOG_80 cerrar sesión", async ({ page }) => {
    await login(page, "jefe@nexus.local");
    await page.goto("/ordenes/todas/listado");
    await expect(page.locator(".sidebar")).toBeVisible();
    await page.getByRole("button", { name: "Menú de usuario" }).click();
    await page.locator(".user-popover").getByRole("button", { name: "Cerrar sesión" }).click();
    await page.waitForURL(/\/login/, { timeout: 60_000 });
    await shot(page, "LOG_80", "01_tras_cerrar_sesion");
    await page.goBack();
    await page.waitForLoadState("networkidle");
    const afterBack = page.url();
    const sidebarAfterBack = await page.locator(".sidebar").isVisible();
    await shot(page, "LOG_80", "02_boton_atras");
    // Sesión de Keycloak cerrada: «Ingresar» vuelve a pedir credenciales (no entra solo).
    await page.goto("/login");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.waitForURL((u) => /\/auth\/realms\//.test(u.href) || u.pathname === "/", { timeout: 60_000 });
    const kcForm = await page.locator("#kc-form-login").isVisible({ timeout: 10_000 }).catch(() => false) || (await page.locator("#kc-form-login").waitFor({ timeout: 10_000 }).then(() => true).catch(() => false));
    await shot(page, "LOG_80", "03_keycloak_pide_credenciales");
    note("LOG_80", "logout", { afterBack, sidebarAfterBack, keycloakPideCredenciales: kcForm, url: page.url() });
    expect(sidebarAfterBack).toBe(false);
    expect(kcForm).toBe(true);
  });
});

// Ítems visibles del menú (nombre + deshabilitado), con los submenús desplegados.
async function menu(page: Page) {
  const out: Record<string, string> = {};
  const entries = page.locator(".sidebar-nav > div");
  const n = await entries.count();
  for (let i = 0; i < n; i++) {
    const el = entries.nth(i).locator(".nav-link").first();
    const name = (await el.innerText()).trim();
    const disabled = (await el.getAttribute("aria-disabled")) === "true";
    out[name] = disabled ? "Próximamente" : "Sí";
    if ((await el.getAttribute("aria-expanded")) !== null) {
      if ((await el.getAttribute("aria-expanded")) === "false") await el.click();
      for (const sub of await entries.nth(i).locator(".nav-sublink").all()) {
        const subName = (await sub.innerText()).replace(/^•\s*/, "").replace(/\d+$/, "").trim();
        out[`${name} › ${subName}`] = (await sub.getAttribute("aria-disabled")) === "true" ? "Próximamente" : "Sí";
      }
    }
  }
  return out;
}

test.describe("Navegación", () => {
  for (const email of ["admin@nexus.local", "admin.lectura@nexus.local", "jefe@nexus.local", "empaque@nexus.local", "cliente1@nexus.local"]) {
    test(`NAV_10 menú por perfil: ${email}`, async ({ page }) => {
      await login(page, email);
      const items = await menu(page);
      await shot(page, "NAV_10", `menu_${email.split("@")[0].replace(".", "_")}`, true);
      note("NAV_10", `menú visible ${email}`, items);
    });
  }

  test("NAV_20 URL no autorizada (Cliente en /ordenes/empaque)", async ({ page }) => {
    await login(page, "cliente1@nexus.local");
    await page.goto("/ordenes/empaque");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    const url = page.url();
    const packingVisible = await page.getByRole("heading", { name: "Empaque" }).isVisible().catch(() => false);
    await shot(page, "NAV_20", "01_cliente_url_empaque");
    const api = await ordersApi("cliente1@nexus.local");
    const queue = await api("GET", "/v1/packing/queue");
    const take = await api("POST", "/v1/orders/1/packing/take");
    saveHttp("NAV_20", "cliente_packing_queue", { method: "GET", path: "/v1/packing/queue" }, queue);
    saveHttp("NAV_20", "cliente_packing_take", { method: "POST", path: "/v1/orders/1/packing/take" }, take);
    note("NAV_20", "cliente en /ordenes/empaque", { url, packingVisible, apiQueue: queue.status, apiTake: take.status });
    expect(packingVisible).toBe(false);
    expect([401, 403, 404]).toContain(queue.status);
  });

  test("NAV_30 menú colapsable e ítems deshabilitados (Jefe)", async ({ page }) => {
    await login(page, "jefe@nexus.local");
    await shot(page, "NAV_30", "01_menu_expandido");
    await page.getByRole("button", { name: "Colapsar menú" }).click();
    await expect(page.locator(".sidebar")).toHaveClass(/collapsed/);
    const width = await page.locator(".sidebar").evaluate((e) => e.getBoundingClientRect().width);
    await shot(page, "NAV_30", "02_menu_colapsado");
    await page.getByRole("button", { name: "Expandir menú" }).click();
    await expect(page.locator(".sidebar")).not.toHaveClass(/collapsed/);
    const before = page.url();
    const ayuda = page.locator('.nav-link.is-disabled[aria-label="Ayuda"]');
    const ayudaDisabled = await ayuda.count();
    if (ayudaDisabled) await ayuda.click({ force: true });
    await page.waitForTimeout(800);
    const configuracion = await page.locator(".sidebar-nav .nav-link", { hasText: "Configuración" }).count();
    await shot(page, "NAV_30", "03_ayuda_deshabilitada");
    note("NAV_30", "colapsar y deshabilitados", { anchoColapsado: width, ayudaDeshabilitada: ayudaDisabled > 0, urlAntes: before, urlDespuesClicAyuda: page.url(), configuracionVisibleParaJefe: configuracion > 0 });
    expect(page.url()).toBe(before);
  });
});
