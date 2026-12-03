// RET_10, RET_20, RET_30 (Recíbelo), RET_40, RET_50, RET_60 (con permiso), RET_70, RET_80.
// Reproduce los pasos de retiro.spec.ts con el estado actual de los datos (sin recargar el seed).
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, det, login, note, ordersApi, shot } from "./qa-common";

type Order = { id: number; externalRef: string; status: string; courier: string; incidentKind?: string; label: { status: string } };
type Api = Awaited<ReturnType<typeof ordersApi>>;
const A = "48257769227"; // 2 bultos
const B = "48257769228";

test.describe.serial("Retiro y entrega", () => {
  test("RET_70 (comprobación) las entregadas no quedan en la lista", async ({ browser }) => {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await login(p, "jefe@nexus.local");
    await p.goto("/ordenes/retiro?courier=blueexpress");
    await expect(p.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
    const rows = await p.locator(".dispatch-table tbody tr").allInnerTexts();
    await shot(p, "RET_70", "04_lista_tras_entrega_al_abrir", true);
    note("RET_70", "lista al volver a abrir", { filas: rows.map((r) => r.replace(/\s+/g, " ").slice(0, 80)), contiene227: rows.some((r) => r.includes(A)), contiene228: rows.some((r) => r.includes(B)) });
    await p.context().close();
    expect(rows.some((r) => r.includes(A) || r.includes(B))).toBe(false);
  });

  let page: Page;
  let api: Api;
  let a: Order, b: Order;
  let codesA: string[], codesB: string[];
  const reader = () => page.locator("#dispatch-reader-input");
  const scan = async (code: string) => { await reader().fill(code); await reader().press("Enter"); await page.waitForTimeout(400); };
  const row = (ref: string) => page.locator(".dispatch-table tbody tr", { hasText: `#${ref}` });
  const notice = () => page.locator(".dispatch-reader-notice");

  test.beforeAll(async ({ browser }) => {
    api = await ordersApi("jefe@nexus.local");
    const list = (await api<{ data: Order[] }>("GET", "/v1/orders?status=ready_pickup&limit=200")).body.data;
    a = list.find((o) => o.externalRef === A)!;
    b = list.find((o) => o.externalRef === B)!;
    codesA = a ? (det((await api("GET", `/v1/orders/${a.id}`)).body).packages as { code: string }[]).map((p) => p.code) : [];
    codesB = b ? (det((await api("GET", `/v1/orders/${b.id}`)).body).packages as { code: string }[]).map((p) => p.code) : [];
    page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await login(page, "jefe@nexus.local");
  });
  test.afterAll(async () => page.context().close());

  test("RET_10 couriers y conteo", async () => {
    await page.goto("/ordenes/retiro");
    await page.waitForLoadState("networkidle");
    const couriers = await call(api, "RET_10", "dispatch_couriers", "GET", "/v1/dispatch/couriers");
    const data = (couriers.body as { data: { code: string; orders: number; packages?: number }[] }).data;
    const total = data.reduce((t, q) => t + q.orders, 0);
    const kpi = await page.locator(".kpi strong").first().innerText();
    const cards = await page.locator(".dispatch-courier").allInnerTexts();
    const logos = await page.locator(".dispatch-courier img").count();
    await shot(page, "RET_10", "01_kpi_y_tarjetas_por_courier", true);
    await page.locator(".dispatch-courier", { hasText: "BlueExpress" }).click();
    await expect(page.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
    const subtitle = (await page.locator(".dispatch-list").innerText()).split("\n").find((l) => /órdenes.*bultos/i.test(l));
    await shot(page, "RET_10", "02_blueexpress_ordenes_y_bultos", true);
    note("RET_10", "couriers", { kpi, totalApi: total, tarjetas: cards.map((c) => c.replace(/\s+/g, " ")), logos, subtitulo: subtitle });
    expect(kpi).toBe(String(total));
    expect(subtitle).toBeTruthy();
  });

  test("RET_40 generar manifiesto exige al menos un bulto escaneado", async () => {
    const gen = page.getByRole("button", { name: "Generar manifiesto" });
    const disabled = await gen.isDisabled();
    const rowADisabled = await row(A).locator("input").isDisabled();
    await shot(page, "RET_40", "01_sin_escanear_generar_deshabilitado", true);
    note("RET_40", "sin escaneos", { generarDeshabilitado: disabled, seleccionOrdenSinEscaneoDeshabilitada: rowADisabled });
    expect(disabled).toBe(true);
    expect(rowADisabled).toBe(true);
  });

  test("RET_20 lector de bultos", async () => {
    await scan("NADA-QA-1");
    const foreign = await notice().getAttribute("class");
    await shot(page, "RET_20", "01_codigo_ajeno_rojo");
    await scan(codesA[0]);
    const count = await row(A).locator(".dispatch-count").innerText();
    const marked = await page.locator(".dispatch-tally strong").nth(1).innerText();
    await shot(page, "RET_20", "02_bulto_marcado");
    await scan(codesA[0]);
    const repeated = await notice().getAttribute("class");
    await shot(page, "RET_20", "03_codigo_repetido_amarillo");
    for (const c of codesB) await scan(c);
    note("RET_20", "lector", { codigos: { A: codesA, B: codesB }, ajeno: foreign, contadorA: count, marcados: marked, repetido: repeated, contadorB: await row(B).locator(".dispatch-count").innerText() });
    expect(foreign).toContain("is-error");
    expect(count).toBe(`1/${codesA.length}`);
    expect(repeated).toContain("is-warn");
  });

  test("RET_50 manifiesto en pantalla (dos órdenes, acordeones, 390 px)", async () => {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith("/bff/orders/v1/dispatch/manifests") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Generar manifiesto" }).click(),
    ]);
    const modal = page.locator(".manifest-modal");
    await expect(modal).toBeVisible();
    const header = (await modal.locator("header, .form-modal-head, h2").first().innerText()).replace(/\s+/g, " ");
    const summaries = await modal.locator(".manifest-accordion summary").allInnerTexts();
    await shot(page, "RET_50", "01_modal_manifiesto", true);
    await modal.locator(".manifest-accordion summary", { hasText: "Bultos" }).click();
    const products = await modal.getByRole("region", { name: "Bultos del manifiesto" }).locator(".bundle-products li").allInnerTexts();
    await shot(page, "RET_50", "02_acordeon_bultos", true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    const box = await modal.boundingBox();
    await shot(page, "RET_50", "03_modal_390px");
    await page.setViewportSize({ width: 1440, height: 900 });
    note("RET_50", "manifiesto", { status: res.status(), encabezado: header.slice(0, 300), acordeones: summaries, productosBultos: products.slice(0, 6), caja390: box });
    expect(summaries[0]).toMatch(/Órdenes \(2\)/);
  });

  test("RET_60 despachar igual con bultos faltantes (con permiso)", async () => {
    const modal = page.locator(".manifest-modal");
    const orderRow = modal.getByRole("region", { name: "Órdenes del manifiesto" }).locator("tbody tr", { hasText: A });
    await orderRow.getByRole("button", { name: "Despachar igual" }).click();
    const dlg = page.getByRole("dialog").last();
    await dlg.getByRole("button", { name: "Autorizar despacho" }).click();
    const errorsEmpty = await dlg.locator('[role="alert"], .modal-field-error').allInnerTexts();
    await dlg.getByLabel("Nombre de quien retira").fill("Pedro Conductor QA");
    await dlg.getByLabel(/Observación|Motivo/).fill("abc");
    await dlg.getByRole("button", { name: "Autorizar despacho" }).click();
    const errorsShort = await dlg.locator('[role="alert"], .modal-field-error').allInnerTexts();
    await shot(page, "RET_60", "02_motivo_corto_rechazado");
    await dlg.getByLabel(/Observación|Motivo/).fill("Bulto 2 dañado en bodega (QA)");
    await dlg.getByRole("button", { name: "Autorizar despacho" }).click();
    const authorized = await orderRow.getByRole("button", { name: "Quitar autorización" }).isVisible({ timeout: 10_000 }).catch(() => false);
    await shot(page, "RET_60", "03_autorizado");
    note("RET_60", "con permiso", { erroresVacio: errorsEmpty, erroresMotivoCorto: errorsShort, autorizado: authorized });
    expect(authorized).toBe(true);
  });

  test("RET_70 confirmar entrega", async () => {
    const modal = page.locator(".manifest-modal");
    await modal.getByRole("button", { name: "Confirmar entrega" }).click();
    const confirm = page.getByRole("dialog").last();
    await confirm.getByLabel("Nombre conductor *").fill("");
    await confirm.getByRole("button", { name: "Confirmar entrega" }).click();
    const blocked = await confirm.locator('[role="alert"], .modal-field-error').allInnerTexts();
    const stillOpen = await confirm.isVisible();
    await shot(page, "RET_70", "01_sin_conductor_no_confirma");
    await confirm.getByLabel("Nombre conductor *").fill("Pedro Conductor QA");
    await confirm.getByLabel("RUT", { exact: true }).fill("12.345.678-5");
    await confirm.getByLabel("Patente", { exact: true }).fill("QA12CD");
    await confirm.getByLabel(/Empresa del transporte/).fill("Transportes QA");
    const [res] = await Promise.all([
      page.waitForResponse((r) => /\/bff\/orders\/v1\/dispatch\/manifests\/\d+\/close$/.test(r.url())),
      confirm.getByRole("button", { name: "Confirmar entrega" }).click(),
    ]);
    const summary = page.getByRole("dialog").last();
    const sumText = (await summary.innerText()).replace(/\s+/g, " ");
    await shot(page, "RET_70", "02_resumen_entrega");
    const manifestId = Number(res.url().match(/manifests\/(\d+)\/close/)![1]);
    const closed = await call(api, "RET_70", "manifiesto_cerrado", "GET", `/v1/dispatch/manifests/${manifestId}`);
    const da = det((await call(api, "RET_70", "orden_A_entregada", "GET", `/v1/orders/${a.id}`)).body);
    const db = det((await call(api, "RET_70", "orden_B_entregada", "GET", `/v1/orders/${b.id}`)).body);
    await summary.locator(".form-modal-foot").getByRole("button", { name: "Cerrar" }).click();
    const inList = await row(A).count() + await row(B).count();
    await shot(page, "RET_70", "03_salen_de_la_lista", true);
    note("RET_70", "entrega", { sinConductor: { errores: blocked, dialogoAbierto: stillOpen }, cierre: res.status(), resumen: sumText.slice(0, 600), manifiesto: { status: (closed.body as { status: string }).status, patente: (closed.body as { vehiclePlate: string }).vehiclePlate }, estados: [da.status, db.status], eventosA: (da.events as { type?: string; actor?: unknown; at?: string }[] | undefined)?.slice(-2), filasEnLista: inList });
    expect(res.status()).toBe(200);
    expect([da.status, db.status]).toEqual(["handed_over", "handed_over"]);
    expect(inList).toBe(0);
  });

  test("RET_30 Recíbelo (Buscar en oficina) se puede seleccionar sin etiqueta", async () => {
    // Preparación: la Recíbelo lista del seed (#48257769229) ya fue entregada por la E2E de seguimiento;
    // se empaca la Recíbelo Preparada #48257769215 como Empaque (tomar, 1 bulto, confirmar).
    const emp = await ordersApi("empaque@nexus.local");
    const rec = (await api<{ data: Order[] }>("GET", "/v1/orders?view=all&q=48257769215&limit=5")).body.data[0];
    const take = await call(emp, "RET_30", "prep_tomar_recibelo_215", "POST", `/v1/orders/${rec.id}/packing/take`);
    const pk = await call(emp, "RET_30", "prep_bulto_recibelo_215", "PUT", `/v1/orders/${rec.id}/packages`, { packages: [{}] });
    const fresh = det((await emp("GET", `/v1/orders/${rec.id}`)).body) as Order & { version: number; items: { sku: string; quantity: number }[] };
    const conf = await call(emp, "RET_30", "prep_confirmar_recibelo_215", "POST", `/v1/orders/${rec.id}/packing/confirm`, { items: fresh.items, version: fresh.version });
    note("RET_30", "preparación Recíbelo 215", { tomar: take.status, bultos: pk.status, confirmar: conf.status });
    await page.goto("/ordenes/retiro?courier=recibelo");
    await expect(page.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
    const r = row("48257769215");
    const cls = await r.getAttribute("class").catch(() => null);
    const text = (await r.innerText().catch(() => "")).replace(/\s+/g, " ");
    await shot(page, "RET_30", "02_recibelo_no_bloqueada", true);
    note("RET_30", "Recíbelo", { clase: cls, texto: text });
    expect(cls ?? "").not.toContain("is-blocked");
  });

  test("RET_80 informar problema de cobertura", async () => {
    const list = (await api<{ data: Order[] }>("GET", "/v1/orders?status=ready_pickup&courier=mercadoenvios&limit=50")).body.data;
    const target = list.find((o) => !["48257769225"].includes(o.externalRef))!;
    await page.goto("/ordenes/retiro?courier=mercadoenvios");
    await expect(page.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
    await page.getByRole("button", { name: `Ver orden ${target.externalRef}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Informar problema" }).click();
    const report = page.getByRole("dialog").last();
    await report.locator("select").first().selectOption("courier_cobertura");
    const second = report.locator("select").nth(1);
    if (await second.count()) await second.selectOption({ index: 1 }).catch(() => undefined);
    await report.locator("textarea").fill("QA RET_80: el courier no tiene cobertura en la comuna");
    await shot(page, "RET_80", "01_informar_problema");
    await report.getByRole("button", { name: "Informar" }).click();
    await page.waitForTimeout(1500);
    const toast = await page.locator(".toast").first().innerText().catch(() => "");
    const inList = await row(target.externalRef).count();
    await shot(page, "RET_80", "02_sale_de_la_lista", true);
    const after = det((await call(api, "RET_80", "orden_en_incidencia", "GET", `/v1/orders/${target.id}`)).body) as Order & { incidentLabel?: string };
    note("RET_80", "cobertura", { orden: target.externalRef, toast, enLista: inList, estado: after.status, tipo: after.incidentKind, motivo: after.incidentLabel });
    expect([after.status, after.incidentKind]).toEqual(["incident", "courier_cobertura"]);
    expect(inList).toBe(0);
  });
});
