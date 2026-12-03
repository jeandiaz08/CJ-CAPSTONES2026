// EMP_10..EMP_70, LOG_90 y ORD_50 (ejecución manual asistida con Playwright + API).
// Usa empaque@nexus.local (con Despacho) y el usuario QA sin correo creado en ADM_20.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { apiAs, call, coreApi, det, EVID, login, note, ordersApi, shot } from "./qa-common";

const created = JSON.parse(readFileSync(path.join(EVID, "07_logs", "qa_usuarios_creados.json"), "utf8")) as { bodegaUser: string };
const QA_PASS = process.env.QA_NEW_PASS!;
type Order = { id: number; externalRef: string; status: string; courier: string; priority: boolean; createdAt: string; claimedBy?: number; claimedByName?: string; items?: { sku: string; quantity: number }[]; label: { status: string; strategy: string } };
type Api = Awaited<ReturnType<typeof ordersApi>>;

async function loginAs(page: Page, user: string, pass: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.fill("#username", user);
  await page.fill("#password", pass);
  await page.locator("#kc-login").click();
  await expect(page.locator(".sidebar")).toBeVisible({ timeout: 90_000 });
}
async function newPage(browser: Browser, width = 1440, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  return ctx.newPage();
}
const card = (page: Page, ref: string) => page.locator(".packing-card", { hasText: `#${ref}` });
const toast = (page: Page, text: string | RegExp) => page.locator(".toast", { hasText: text });

async function takeViaUI(page: Page, ref: string) {
  await page.goto("/ordenes/empaque");
  await card(page, ref).click();
  await page.locator(".form-modal").getByRole("button", { name: "Tomar orden" }).click();
  await page.waitForURL(/\/ordenes\/empaque\/\d+/, { timeout: 30_000 });
  await expect(page.locator("#packing-reader-input")).toBeVisible();
}
async function verifyAll(page: Page, items: { sku: string; quantity: number }[]) {
  for (const it of items) for (let i = 0; i < it.quantity; i++) {
    await page.fill("#packing-reader-input", it.sku);
    await page.press("#packing-reader-input", "Enter");
  }
}

test.describe.serial("Empaque", () => {
  let api: Api;
  let jefe: Api;
  let queue: Order[];
  test.beforeAll(async () => {
    api = await ordersApi("empaque@nexus.local");
    jefe = await ordersApi("jefe@nexus.local");
    const r = await api<{ data: Order[] }>("GET", "/v1/packing/queue");
    queue = (r.body.data ?? []).filter((o) => o.status === "picked"); // se recalcula en EMP_10
  });

  test("EMP_10 cola de empaque: solo Preparadas, prioridad y antigüedad, chips por courier", async ({ browser }) => {
    const page = await newPage(browser);
    await login(page, "empaque@nexus.local");
    await page.goto("/ordenes/empaque");
    await expect(page.locator(".packing-grid")).toBeVisible();
    const res = await call(api, "EMP_10", "cola_packing_queue", "GET", "/v1/packing/queue");
    const fullQueue = ((res.body as { data?: Order[] }).data ?? (res.body as Order[]));
    queue = fullQueue.filter((o) => o.status === "picked"); // «Por empacar»; las En empaque van a «Mi empaque»
    await expect(page.locator(".packing-card").first()).toBeVisible();
    const uiRefs = (await page.locator(".packing-card").allInnerTexts()).map((t) => t.match(/#(\S+)/)?.[1]);
    const all = await jefe<{ data: Order[] }>("GET", "/v1/orders?view=all&status=picked&limit=100");
    await shot(page, "EMP_10", "01_cola_por_empacar", true);
    const sorted = [...queue].sort((a, b) => Number(b.priority) - Number(a.priority) || Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const chip = page.locator(".packing-chip", { hasText: "BlueExpress" });
    await chip.click();
    await expect(page).toHaveURL(/courier=blueexpress/);
    const chipRefs = (await page.locator(".packing-card").allInnerTexts()).map((t) => t.match(/#(\S+)/)?.[1]);
    await shot(page, "EMP_10", "02_chip_blueexpress");
    note("EMP_10", "cola", {
      estadosApiCola: [...new Set(fullQueue.map((o) => o.status))], refsApi: queue.map((o) => o.externalRef), ordenEsperado: sorted.map((o) => o.externalRef),
      ordenUI: uiRefs, preparadasTotales: all.body.data.length, chipBlueExpress: chipRefs, couriersChip: [...new Set(queue.filter((o) => chipRefs.includes(o.externalRef)).map((o) => o.courier))],
    });
    expect(uiRefs).toEqual(sorted.map((o) => o.externalRef)); // la UI muestra solo Preparadas, en el orden esperado
    await page.context().close();
  });

  test("EMP_20 tomar orden en simultáneo", async ({ browser }) => {
    const target = queue.find((o) => o.courier === "blueexpress")!;
    const a = await newPage(browser);
    const b = await newPage(browser);
    await login(a, "empaque@nexus.local");
    await loginAs(b, created.bodegaUser, QA_PASS);
    for (const p of [a, b]) { await p.goto("/ordenes/empaque"); await card(p, target.externalRef).click(); await expect(p.locator(".form-modal")).toBeVisible(); }
    await shot(b, "EMP_20", "01_usuario_b_ve_la_misma_orden");
    await a.locator(".form-modal").getByRole("button", { name: "Tomar orden" }).click();
    await a.waitForURL(/\/ordenes\/empaque\/\d+/, { timeout: 30_000 });
    await b.locator(".form-modal").getByRole("button", { name: "Tomar orden" }).click();
    const warned = await toast(b, "Otra persona ya tomó esta orden").isVisible({ timeout: 10_000 }).catch(() => false) || (await toast(b, "Otra persona ya tomó esta orden").waitFor({ timeout: 10_000 }).then(() => true).catch(() => false));
    await shot(b, "EMP_20", "02_usuario_b_aviso");
    await b.waitForTimeout(2000);
    const stillThere = await card(b, target.externalRef).count();
    await shot(a, "EMP_20", "03_usuario_a_trabajando");
    const detail = await call(jefe, "EMP_20", "orden_tomada", "GET", `/v1/orders/${target.id}`);
    note("EMP_20", "toma simultánea", { orden: target.externalRef, avisoAlSegundo: warned, tarjetaSigueEnB: stillThere, tomadaPor: det(detail.body).claimedByName, estado: det(detail.body).status });
    await b.context().close();
    // La página A sigue para EMP_30..EMP_50.
    (globalThis as unknown as { qaA: Page; qaTarget: Order }).qaA = a;
    (globalThis as unknown as { qaTarget: Order }).qaTarget = det(detail.body);
    expect(warned).toBe(true);
    expect(stillThere).toBe(0);
  });

  test("EMP_30 lector por SKU", async () => {
    const { qaA: a, qaTarget: t } = globalThis as unknown as { qaA: Page; qaTarget: Order };
    const items = t.items!;
    const notice = a.locator(".packing-reader-notice");
    await a.fill("#packing-reader-input", items[0].sku);
    await a.press("#packing-reader-input", "Enter");
    const first = { text: await notice.innerText(), cls: await notice.getAttribute("class"), contador: await a.locator(".packing-counter span").first().innerText() };
    await shot(a, "EMP_30", "01_lectura_suma_1");
    await a.fill("#packing-reader-input", "SKU-AJENO-QA");
    await a.press("#packing-reader-input", "Enter");
    const foreign = { text: await notice.innerText(), cls: await notice.getAttribute("class"), color: await notice.evaluate((e) => getComputedStyle(e).color) };
    await shot(a, "EMP_30", "02_sku_ajeno_rojo");
    for (let i = 1; i < items[0].quantity; i++) { await a.fill("#packing-reader-input", items[0].sku); await a.press("#packing-reader-input", "Enter"); }
    await a.fill("#packing-reader-input", items[0].sku);
    await a.press("#packing-reader-input", "Enter");
    const exceeded = { text: await notice.innerText(), cls: await notice.getAttribute("class") };
    await shot(a, "EMP_30", "03_cantidad_excedida");
    note("EMP_30", "lector", { items, primera: first, ajeno: foreign, excedida: exceeded });
    expect(foreign.cls).toContain("is-error");
    expect(exceeded.cls).toContain("is-warn");
  });

  test("EMP_40 + EMP_50 finalizar empaque y etiqueta (BlueExpress)", async () => {
    const { qaA: a, qaTarget: t } = globalThis as unknown as { qaA: Page; qaTarget: Order };
    const confirmBtn = a.getByRole("button", { name: "Confirmar Empaque" });
    const disabledPartial = await confirmBtn.isDisabled();
    await a.reload();
    await expect(a.locator("#packing-reader-input")).toBeVisible();
    // completa lo que falte de cada SKU
    for (const it of t.items!) {
      const counter = a.locator(".packing-product", { hasText: `SKU: ${it.sku}` }).locator(".packing-counter strong");
      let n = Number(await counter.innerText());
      while (n < it.quantity) { await a.fill("#packing-reader-input", it.sku); await a.press("#packing-reader-input", "Enter"); n++; }
    }
    const packagesBefore = Number(await a.locator('output[aria-labelledby="packing-packages-label"]').innerText());
    const disabledNoPackages = packagesBefore === 0 ? await confirmBtn.isDisabled() : null;
    await shot(a, "EMP_40", "01_todo_verificado_sin_bulto");
    if (packagesBefore === 0) await a.getByRole("button", { name: "Agregar un bulto" }).click();
    await expect(a.locator('output[aria-labelledby="packing-packages-label"]')).not.toHaveText("0");
    // EMP_50: etiqueta antes de confirmar
    const labelBtn = a.locator(".packing-label button");
    await labelBtn.click();
    await a.waitForTimeout(2500);
    const labelAfterFirst = { boton: await labelBtn.innerText(), estado: await a.locator(".packing-data div", { hasText: "Estado etiqueta" }).locator("dd").innerText() };
    await shot(a, "EMP_50", "01_blueexpress_primer_intento");
    await expect(confirmBtn).toBeEnabled();
    await shot(a, "EMP_40", "02_confirmar_habilitado");
    await confirmBtn.click();
    await a.waitForURL(/\/ordenes\/empaque(\?|$)/, { timeout: 30_000 });
    const finishToast = await a.locator(".toast").first().innerText().catch(() => "");
    await shot(a, "EMP_40", "03_tras_confirmar");
    const after = await call(jefe, "EMP_40", "orden_tras_confirmar", "GET", `/v1/orders/${t.id}`);
    const body = det(after.body) as Order & { packages?: { code: string }[] };
    note("EMP_40", "finalizar", { deshabilitadoParcial: disabledPartial, deshabilitadoSinBulto: disabledNoPackages, bultosAntes: packagesBefore, toast: finishToast, estado: body.status, bultos: body.packages?.map((p) => p.code) });
    note("EMP_50", "BlueExpress primer intento", labelAfterFirst);
    (globalThis as unknown as { qaReady: Order }).qaReady = body;
    expect(body.status).toBe("ready_pickup");
    expect(body.packages?.every((p) => /^NX-/.test(p.code))).toBe(true);
  });

  test("RET_30 orden sin etiqueta bloqueada en Retiro (recién empacada, etiqueta pendiente)", async ({ browser }) => {
    const ready = (globalThis as unknown as { qaReady: Order }).qaReady;
    const now = det((await jefe("GET", `/v1/orders/${ready.id}`)).body) as Order;
    const p = await newPage(browser);
    await login(p, "jefe@nexus.local");
    await p.goto(`/ordenes/retiro?courier=${ready.courier}`);
    await expect(p.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
    const row = p.locator(".dispatch-table tbody tr", { hasText: `#${ready.externalRef}` });
    const cls = await row.getAttribute("class");
    const text = (await row.innerText()).replace(/\s+/g, " ");
    const checkboxDisabled = await row.locator("input").isDisabled();
    await shot(p, "RET_30", "01_orden_etiqueta_pendiente_bloqueada", true);
    note("RET_30", "sin etiqueta", { orden: ready.externalRef, etiqueta: now.label.status, clase: cls, texto: text, seleccionDeshabilitada: checkboxDisabled });
    await p.context().close();
    if (now.label.status === "pending") {
      expect(cls).toContain("is-blocked");
      expect(checkboxDisabled).toBe(true);
    }
  });

  test("EMP_50 etiqueta: aviso cuando llega (reintento del simulador) y Recíbelo «Buscar en oficina»", async ({ browser }) => {
    test.setTimeout(9 * 60_000);
    const ready = (globalThis as unknown as { qaReady: Order }).qaReady;
    // Recíbelo
    const rec = queue.find((o) => o.courier === "recibelo")!;
    const p = await newPage(browser);
    await login(p, "empaque@nexus.local");
    await takeViaUI(p, rec.externalRef);
    const labelState = await p.locator(".packing-data div", { hasText: "Estado etiqueta" }).locator("dd").innerText();
    const printButtons = await p.locator(".packing-label button").count();
    await shot(p, "EMP_50", "02_recibelo_buscar_en_oficina");
    await p.getByRole("button", { name: "Soltar orden" }).click();
    await p.locator(".modal, .form-modal").last().getByRole("button", { name: "Soltar orden" }).click();
    await p.waitForURL(/\/ordenes\/empaque(\?|$)/);
    // BlueExpress: esperar al reintento (LABEL_RETRY_EVERY=5m) y comprobar el estado y el aviso.
    let label = "";
    for (let i = 0; i < 16; i++) {
      const o = await jefe<Order>("GET", `/v1/orders/${ready.id}`);
      label = det(o.body).label.status;
      if (label === "ready") break;
      await new Promise((r) => setTimeout(r, 30_000));
    }
    const notices = await call(api, "EMP_50", "notificaciones_empaque", "GET", "/v1/notifications?limit=20");
    const labelNotice = JSON.stringify(notices.body).includes(ready.externalRef);
    await p.goto("/ordenes/empaque");
    await p.locator(".notification-bell > button").click();
    await shot(p, "EMP_50", "03_campana_etiqueta_disponible");
    const print = await call(jefe, "EMP_50", "imprimir_etiqueta_lista", "POST", `/v1/orders/${ready.id}/label`);
    note("EMP_50", "etiquetas", { recibelo: { orden: rec.externalRef, estadoEtiqueta: labelState, botonesImprimir: printButtons }, blueexpressTrasReintento: label, avisoEnNotificaciones: labelNotice, imprimir: { status: print.status, document: (print.body as { document?: { filename: string } }).document?.filename } });
    await p.context().close();
    expect(printButtons).toBe(0);
    expect(label).toBe("ready");
  });

  test("EMP_60 reportar diferencia", async ({ browser }) => {
    const target = queue.filter((o) => o.courier === "mercadoenvios")[0];
    const p = await newPage(browser);
    await login(p, "empaque@nexus.local");
    await takeViaUI(p, target.externalRef);
    await p.getByRole("button", { name: "Informar otro problema" }).click();
    const dlg = p.locator(".modal, .form-modal").last();
    await dlg.locator("select").first().selectOption("diferencia_empaque").catch(() => undefined);
    await dlg.locator("textarea").fill("QA EMP_60: falta 1 unidad en la ubicación");
    await shot(p, "EMP_60", "01_informar_diferencia");
    await dlg.getByRole("button", { name: /Informar|Confirmar|Continuar/ }).last().click();
    await p.waitForURL(/\/ordenes\/empaque(\?|$)/, { timeout: 30_000 });
    await p.waitForTimeout(1500);
    const inQueue = await card(p, target.externalRef).count();
    await shot(p, "EMP_60", "02_sale_de_la_cola");
    const d = await call(jefe, "EMP_60", "orden_en_incidencia", "GET", `/v1/orders/${target.id}`);
    const o = det(d.body) as Order & { incidentLabel?: string; lastError?: string; prevStatus?: string };
    note("EMP_60", "diferencia", { orden: target.externalRef, estado: o.status, motivo: o.incidentLabel, prev: o.prevStatus, enCola: inQueue });
    await p.context().close();
    expect(o.status).toBe("incident");
    expect(inQueue).toBe(0);
  });

  test("EMP_70 Mi empaque en tablet (768 px)", async ({ browser }) => {
    const target = queue.filter((o) => o.courier === "mercadoenvios")[1];
    const p = await newPage(browser, 768, 1024);
    await login(p, "empaque@nexus.local");
    await takeViaUI(p, target.externalRef);
    const small = await p.locator(".packing-work button:visible").evaluateAll((els) => els.map((e) => ({ t: (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) })).filter((b) => b.h < 48 || b.w < 48));
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    await shot(p, "EMP_70", "01_tablet_768_inicio", true);
    const dd = await jefe<Order>("GET", `/v1/orders/${target.id}`);
    await verifyAll(p, det(dd.body).items!);
    await p.mouse.wheel(0, 2000);
    const readerVisible = await p.locator("#packing-reader-input").isVisible();
    const readerInViewport = await p.locator("#packing-reader-input").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
    if (Number(await p.locator('output[aria-labelledby="packing-packages-label"]').innerText()) === 0) await p.getByRole("button", { name: "Agregar un bulto" }).click();
    await shot(p, "EMP_70", "02_tablet_768_verificado", true);
    await p.getByRole("button", { name: "Confirmar Empaque" }).click();
    await p.waitForURL(/\/ordenes\/empaque(\?|$)/, { timeout: 30_000 });
    const after = await jefe<Order>("GET", `/v1/orders/${target.id}`);
    note("EMP_70", "tablet", { orden: target.externalRef, botonesMenoresA48px: small, scrollHorizontal: overflow, lectorVisibleTrasDesplazar: readerVisible, lectorEnPantallaTrasDesplazar: readerInViewport, estadoFinal: det(after.body).status });
    await p.context().close();
    expect(det(after.body).status).toBe("ready_pickup");
  });

  test("RET_60 sin permiso Despacho: no ve Retiro y la API responde 403", async ({ browser }) => {
    const u = await newPage(browser);
    await loginAs(u, created.bodegaUser, QA_PASS);
    const menuRetiro = await u.locator('.nav-submenu a[href="/ordenes/retiro"]').count();
    await u.goto("/ordenes/retiro");
    await u.waitForLoadState("networkidle");
    await u.waitForTimeout(1500);
    const url = u.url();
    const dispatchVisible = await u.locator(".dispatch-list").count();
    await shot(u, "RET_60", "01_empaque_sin_despacho_url_retiro");
    await u.context().close();
    const api2 = await apiAs(created.bodegaUser, QA_PASS, "orders");
    const couriers = await call(api2, "RET_60", "sin_despacho_get_dispatch_couriers", "GET", "/v1/dispatch/couriers");
    const gen = await call(api2, "RET_60", "sin_despacho_generar_manifiesto", "POST", "/v1/dispatch/manifests", { courier: "blueexpress" });
    const close = await call(api2, "RET_60", "sin_despacho_cerrar_despachar_igual", "POST", "/v1/dispatch/manifests/1/close", { pickerName: "QA sin permiso" });
    note("RET_60", "sin permiso", { menuRetiro, url, listaRetiroVisible: dispatchVisible, apiCouriers: couriers.status, apiGenerar: gen.status, apiCerrar: close.status });
    expect(dispatchVisible).toBe(0);
    expect(gen.status).toBe(403);
    expect(close.status).toBe(403);
  });

  test("LOG_90 usuario deshabilitado con sesión abierta y orden tomada", async ({ browser }) => {
    const target = queue.filter((o) => o.courier === "mercadoenvios")[2] ?? queue.find((o) => o.courier === "recibelo")!;
    const u = await newPage(browser);
    await loginAs(u, created.bodegaUser, QA_PASS);
    await takeViaUI(u, target.externalRef);
    await shot(u, "LOG_90", "01_usuario_qa_con_orden_tomada");
    const core = await coreApi("admin@nexus.local");
    const list = await core<{ data: { id: number; username?: string }[] }>("GET", `/v1/profiles?scope=internal&q=${encodeURIComponent(created.bodegaUser)}`);
    const id = list.body.data.find((x) => x.username === created.bodegaUser)!.id;
    const dis = await call(core, "LOG_90", "admin_deshabilita_usuario", "POST", `/v1/profiles/${id}/disable?scope=internal`, { reason: "QA LOG_90: usuario deshabilitado con sesión abierta" });
    await u.waitForTimeout(3000);
    // Siguiente acción del usuario deshabilitado: registrar un bulto / recargar.
    const resp = u.waitForResponse((r) => r.url().includes("/packages") || r.url().includes("/v1/"), { timeout: 20_000 }).catch(() => null);
    await u.getByRole("button", { name: "Agregar un bulto" }).click().catch(() => undefined);
    const r = await resp;
    await u.waitForTimeout(2000);
    await shot(u, "LOG_90", "02_accion_tras_deshabilitar");
    await u.reload();
    await u.waitForLoadState("networkidle");
    await u.waitForTimeout(2000);
    await shot(u, "LOG_90", "03_recarga_tras_deshabilitar");
    const urlAfter = u.url();
    await u.context().close();
    // Volver a entrar
    const again = await newPage(browser);
    await again.goto("/login");
    await again.getByRole("button", { name: "Ingresar" }).click();
    await again.fill("#username", created.bodegaUser);
    await again.fill("#password", QA_PASS);
    await again.locator("#kc-login").click();
    await again.waitForLoadState("networkidle");
    const loginMsg = (await again.locator("#credentials-error, .auth-feedback, [role=alert]").first().innerText().catch(() => "")).trim();
    const entered = await again.locator(".sidebar").isVisible().catch(() => false);
    await shot(again, "LOG_90", "04_reingreso_rechazado");
    await again.context().close();
    const o = await call(jefe, "LOG_90", "orden_tras_deshabilitar", "GET", `/v1/orders/${target.id}`);
    const q = await call(api, "LOG_90", "cola_tras_deshabilitar", "GET", "/v1/packing/queue");
    const ob = det(o.body) as Order;
    const inQueue = JSON.stringify(q.body).includes(`"externalRef":"${target.externalRef}"`);
    note("LOG_90", "deshabilitado", { orden: target.externalRef, deshabilitar: dis.status, accionSiguiente: r ? { url: r.url().replace(/^https?:\/\/[^/]+/, ""), status: r.status() } : null, urlTrasRecargar: urlAfter, reingreso: { entro: entered, mensaje: loginMsg }, ordenEstado: ob.status, tomadaPor: ob.claimedByName ?? null, claimedBy: ob.claimedBy ?? null, vuelveACola: inQueue });
    expect(entered).toBe(false);
  });
});
