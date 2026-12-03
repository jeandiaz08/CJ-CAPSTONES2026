// ING_10..ING_50, ORD_10..ORD_40, EDI_10..EDI_40 (ejecución manual asistida con Playwright + API).
// Crea solo órdenes propias con prefijo QA-; no recarga el seed.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, det, EVID, login, note, ordersApi, shot, stamp } from "./qa-common";

const DATA = path.resolve(__dirname, "..", "data");
const S = stamp();
type Order = { id: number; externalRef: string; companyId: number; status: string; statusLabel: string; courier: string; editable?: boolean; items?: { sku: string; quantity: number }[] };
type Api = Awaited<ReturnType<typeof ordersApi>>;
const state: { created?: Order; importRefs: string[] } = { importRefs: [] };

async function findByRef(api: Api, ref: string) {
  const res = await api<{ data: Order[] }>("GET", `/v1/orders?view=all&q=${encodeURIComponent(ref)}&limit=20`);
  return res.body.data?.find((o) => o.externalRef === ref);
}

async function openListing(page: Page, query = "") {
  await page.goto(`/ordenes/todas/listado${query}`);
  await expect(page.locator(".orders-list")).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test.describe.serial("Ingreso, consulta y edición de órdenes", () => {
  let page: Page;
  let jefe: Api;
  test.beforeAll(async ({ browser }) => {
    jefe = await ordersApi("jefe@nexus.local");
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page, "jefe@nexus.local");
  });
  test.afterAll(async () => page.close());
  test.beforeEach(async () => {
    if (state.created) return;
    const recent = await jefe<{ data: (Order & { recipientName: string })[] }>("GET", "/v1/orders?view=all&companyId=1&limit=50");
    state.created = recent.body.data.find((o) => o.recipientName?.startsWith("QA ING_10"));
  });

  test("ING_10 crear orden manual", async () => {
    await openListing(page);
    const before = await page.locator(".orders-pagination span").first().innerText();
    await page.getByRole("button", { name: "Nueva orden" }).click();
    const modal = page.locator(".order-form");
    await expect(modal).toBeVisible();
    await page.getByLabel("Cliente *").selectOption({ label: "Empresa Demo Uno SpA" });
    await page.getByLabel("Courier *").selectOption("blueexpress");
    await page.getByLabel("Nombre *").fill(`QA ING_10 ${S}`);
    await page.getByLabel("Teléfono").fill("+56 9 1234 5678");
    await page.getByLabel("Correo").fill("qa.ing10@correo.cl");
    await page.getByLabel("Calle y número *").fill("Av. Providencia 1550");
    await page.getByLabel("Comuna *").fill("Providencia");
    await page.getByLabel("SKU").first().fill("SKU-001");
    await page.getByLabel("Cantidad").first().fill("1");
    await shot(page, "ING_10", "01_formulario_completo");
    await page.getByRole("button", { name: "Crear orden" }).click();
    await expect(page.locator(".toast", { hasText: "Orden creada" })).toBeVisible({ timeout: 30_000 });
    await shot(page, "ING_10", "02_orden_creada_toast_y_detalle");
    await page.waitForTimeout(1500);
    const after = await page.locator(".orders-pagination span").first().innerText();
    const list = await jefe<{ data: Order[] }>("GET", `/v1/orders?view=all&q=${encodeURIComponent(`QA ING_10 ${S}`)}&limit=5`);
    // La búsqueda es por n° de orden: se ubica por la más reciente de la empresa 1 con ese destinatario.
    const recent = await jefe<{ data: (Order & { recipientName: string })[] }>("GET", "/v1/orders?view=all&companyId=1&limit=20");
    const created = recent.body.data.find((o) => o.recipientName === `QA ING_10 ${S}`);
    state.created = created;
    const visibleInList = created ? await page.locator(".orders-table-scroll tbody tr", { hasText: created.externalRef }).count() : 0;
    note("ING_10", "orden creada", { totalAntes: before, totalDespues: after, orden: created && { id: created.id, ref: created.externalRef, estado: created.status }, visibleEnListadoSinRecargar: visibleInList, busquedaPorNombre: list.body.data?.length ?? null });
    expect(created?.externalRef).toMatch(/^NX-/);
    expect(["pending", "validating", "validated"]).toContain(created?.status);
    expect(visibleInList).toBeGreaterThan(0);
    await call(jefe, "ING_10", "detalle_orden_creada", "GET", `/v1/orders/${created!.id}`);
  });

  test("ING_20 validaciones del formulario de orden", async () => {
    await openListing(page);
    await page.getByRole("button", { name: "Nueva orden" }).click();
    await page.getByRole("button", { name: "Crear orden" }).click();
    const empty = await page.locator(".order-form .modal-field-error").allInnerTexts();
    await shot(page, "ING_20", "01_obligatorios_vacios");
    await page.getByLabel("Cliente *").selectOption({ label: "Empresa Demo Uno SpA" });
    await page.getByLabel("Courier *").selectOption("blueexpress");
    await page.getByLabel("Nombre *").fill("x".repeat(130));
    const nameLen = (await page.getByLabel("Nombre *").inputValue()).length;
    await page.getByLabel("Teléfono").fill("abc123");
    await page.getByLabel("Correo").fill("correo-invalido");
    await page.getByLabel("Calle y número *").fill("Calle " + "y".repeat(994) + " 123");
    const addrLen = (await page.getByLabel("Calle y número *").inputValue()).length;
    await page.getByLabel("Comuna *").fill("Comuna Inventada QA");
    await page.getByLabel("SKU").first().fill("SKU-001");
    await page.getByLabel("Cantidad").first().fill("0");
    await page.getByRole("button", { name: "Crear orden" }).click();
    const formatErrors = await page.locator(".order-form .modal-field-error").allInnerTexts();
    await shot(page, "ING_20", "02_formato_invalido_y_cantidad_0", true);
    await page.getByLabel("Nombre *").fill("QA ING_20");
    await page.getByLabel("Teléfono").fill("");
    await page.getByLabel("Correo").fill("");
    await page.getByLabel("Comuna *").fill("Providencia");
    await page.getByLabel("Cantidad").first().fill("-1");
    await page.getByRole("button", { name: "Crear orden" }).click();
    const negative = await page.locator(".order-form .modal-field-error").allInnerTexts();
    await page.getByLabel("Cantidad").first().fill("1");
    await page.getByLabel("SKU").first().fill("SKU-NO-EXISTE-QA");
    await page.getByRole("button", { name: "Crear orden" }).click();
    await expect(page.locator(".order-form .modal-field-error").first()).toBeVisible();
    const skuErrors = await page.locator(".order-form .modal-field-error").allInnerTexts();
    await shot(page, "ING_20", "03_sku_inexistente", true);
    await page.getByRole("button", { name: /Cancelar|Cerrar/ }).first().click().catch(() => page.keyboard.press("Escape"));
    // Servidor: dirección de 1000 caracteres (sin ítems, para que no se cree ninguna orden).
    const server = await call(jefe, "ING_20", "servidor_direccion_1000_caracteres_sin_items", "POST", "/v1/orders", {
      companyId: 1, courier: "blueexpress", recipientName: "QA ING_20", addressLine: "Calle " + "y".repeat(990) + " 123", commune: "Providencia", items: [],
    });
    const serverName = await call(jefe, "ING_20", "servidor_nombre_121_caracteres_sin_items", "POST", "/v1/orders", {
      companyId: 1, courier: "blueexpress", recipientName: "x".repeat(121), addressLine: "Av. Matta 100", commune: "Providencia", items: [],
    });
    note("ING_20", "validaciones", { obligatoriosVacios: empty, largoNombreEscrito130: nameLen, largoDireccionEscrita1000: addrLen, formatoInvalido: formatErrors, cantidadNegativa: negative, skuInexistente: skuErrors, servidorDireccion1000: server, servidorNombre121: serverName });
  });

  test("ING_30 carga masiva con filas inválidas", async () => {
    await openListing(page);
    await page.getByRole("button", { name: "Excel acciones" }).click();
    await page.getByRole("menuitem", { name: "Importar órdenes (Excel)" }).click().catch(async () => page.getByText("Importar órdenes (Excel)").click());
    await page.getByLabel("Cliente *").selectOption({ label: "Empresa Demo Uno SpA" });
    await page.locator('.form-modal input[type="file"]').setInputFiles(path.join(DATA, "QA_ING30_carga_5_filas_3_validas_2_invalidas.xlsx"));
    await shot(page, "ING_30", "01_importar_archivo");
    await page.getByRole("button", { name: "Importar" }).click();
    const result = page.locator(".form-modal, .modal", { hasText: "Resultado de la importación" }).last();
    await expect(result).toBeVisible({ timeout: 60_000 });
    await shot(page, "ING_30", "02_resultado_importacion", true);
    const text = (await result.innerText()).replace(/\s+/g, " ");
    note("ING_30", "resultado UI", { texto: text });
    await page.keyboard.press("Escape");
  });

  test("ING_40 descarga de plantilla de importación (UI)", async () => {
    await openListing(page);
    await page.getByRole("button", { name: "Excel acciones" }).click();
    await page.getByText("Importar órdenes (Excel)").click();
    await page.getByLabel("Cliente *").selectOption({ label: "Empresa Demo Uno SpA" });
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar plantilla" }).click()]);
    const file = path.join(EVID, "04_http", `ING_40_plantilla_descargada_${download.suggestedFilename()}`);
    await download.saveAs(file);
    await shot(page, "ING_40", "01_descargar_plantilla");
    note("ING_40", "descarga UI", { archivo: path.relative(EVID, file), nombre: download.suggestedFilename() });
    await page.keyboard.press("Escape");
  });

  test("ING_50 adjuntar documentos", async () => {
    const id = state.created!.id;
    const form = (name: string, type: string) => {
      const fd = new FormData();
      fd.set("file", new Blob([readFileSync(path.join(DATA, name))], { type }), name);
      fd.set("kind", "factura");
      return fd;
    };
    const pdf = await call(jefe, "ING_50", "subir_pdf_1MB", "POST", `/v1/orders/${id}/documents`, form("QA_ING50_factura_1MB.pdf", "application/pdf"));
    const exe = await call(jefe, "ING_50", "subir_exe", "POST", `/v1/orders/${id}/documents`, form("QA_ING50_programa.exe", "application/octet-stream"));
    const big = await call(jefe, "ING_50", "subir_pdf_11MB", "POST", `/v1/orders/${id}/documents`, form("QA_ING50_documento_11MB.pdf", "application/pdf"));
    const docs = await call(jefe, "ING_50", "documentos_de_la_orden", "GET", `/v1/orders/${id}/documents`);
    // Interfaz: el FileDrop del formulario rechaza .exe y > 10 MB antes de enviar.
    await openListing(page);
    await page.getByRole("button", { name: "Nueva orden" }).click();
    const input = page.locator('.order-form input[type="file"]');
    await input.setInputFiles(path.join(DATA, "QA_ING50_programa.exe"));
    const uiExe = await page.locator(".order-form").getByText(/Formato no permitido/).innerText().catch(() => null);
    await shot(page, "ING_50", "01_ui_rechaza_exe");
    await input.setInputFiles(path.join(DATA, "QA_ING50_documento_11MB.pdf"));
    const uiBig = await page.locator(".order-form").getByText(/supera|máximo|grande/i).first().innerText().catch(() => null);
    await shot(page, "ING_50", "02_ui_rechaza_11MB");
    await page.keyboard.press("Escape");
    await openListing(page, `?q=${state.created!.externalRef}`);
    await page.getByRole("button", { name: `Ver detalle de orden ${id}` }).click();
    await expect(page.locator(".orders-detail-panel")).toContainText("Bultos y documentos");
    await shot(page, "ING_50", "03_detalle_con_pdf_asociado", true);
    note("ING_50", "documentos", { pdf: pdf.status, exe: exe.status, exeBody: exe.body, big: big.status, bigBody: big.body, documentos: docs.body, uiExe, uiBig });
  });

  test("ORD_10 listado, paginación, filtros en URL y KPIs", async () => {
    await openListing(page);
    await shot(page, "ORD_10", "01_listado_inicial");
    const total = await page.locator(".orders-pagination span").first().innerText();
    await page.getByRole("button", { name: "Siguiente" }).click();
    await expect(page).toHaveURL(/page=1/);
    await page.waitForLoadState("networkidle");
    await shot(page, "ORD_10", "02_pagina_2");
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await page.getByLabel("Courier", { exact: true }).selectOption("blueexpress");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await page.waitForLoadState("networkidle");
    const urlFiltered = page.url();
    const rowsFiltered = await page.locator(".orders-table-scroll tbody tr").allInnerTexts();
    await page.reload();
    await page.waitForLoadState("networkidle");
    const urlAfterReload = page.url();
    const filterLabel = await page.getByRole("button", { name: /^Filtros/ }).innerText();
    await shot(page, "ORD_10", "03_filtro_courier_tras_recarga");
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await page.locator(".orders-kpis button, .orders-kpis .kpi", { hasText: "Incidencias" }).first().click();
    await page.waitForLoadState("networkidle");
    const urlKpi = page.url();
    const kpiStatuses = await page.locator(".orders-table-scroll tbody tr .badge").allInnerTexts();
    await shot(page, "ORD_10", "04_kpi_incidencias");
    note("ORD_10", "listado", { total, urlFiltered, filasFiltradasMuestra: rowsFiltered.slice(0, 5), todasBlueExpress: rowsFiltered.every((r) => r.includes("BlueExpress")), urlAfterReload, filterLabel, urlKpi, estadosTrasKpi: [...new Set(kpiStatuses)] });
    expect(urlAfterReload).toContain("courier=blueexpress");
    expect(urlKpi).toContain("status=incident");
  });

  test("ORD_30 detalle e historial (#48257769227)", async () => {
    await openListing(page, "?q=48257769227");
    await page.locator(".order-number", { hasText: "48257769227" }).first().click();
    const panel = page.locator(".orders-detail-panel");
    await expect(panel).toContainText("Historial de estados");
    await shot(page, "ORD_30", "01_detalle_orden", true);
    const detailText = (await panel.innerText()).replace(/\s+/g, " ");
    await panel.getByRole("button", { name: "Ver todo" }).click();
    const modal = page.locator(".modal", { hasText: "Historial de estados" }).last();
    await expect(modal).toBeVisible();
    await shot(page, "ORD_30", "02_historial_ver_todo");
    note("ORD_30", "detalle", { detalle: detailText.slice(0, 1500), historial: (await modal.innerText()).replace(/\s+/g, " ").slice(0, 1500) });
    await page.keyboard.press("Escape");
  });

  test("ORD_40 exportar listado filtrado por courier", async () => {
    await openListing(page, "?courier=starken");
    await page.getByRole("button", { name: "Excel acciones" }).click();
    await page.getByText("Exportar por filtros").click();
    await shot(page, "ORD_40", "01_exportar_por_filtros");
    await page.getByLabel("Desde *").fill("2025-01-01");
    await page.getByLabel("Hasta *").fill("2026-12-31");
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.locator(".form-modal").getByRole("button", { name: "Exportar" }).click()]);
    const file = path.join(EVID, "04_http", `ORD_40_export_jefe_starken_${download.suggestedFilename()}`);
    await download.saveAs(file);
    note("ORD_40", "export jefe", { archivo: path.relative(EVID, file) });
  });

  test("EDI_10 editar orden editable", async () => {
    const id = state.created!.id;
    await openListing(page, `?q=${state.created!.externalRef}`);
    await page.getByRole("button", { name: `Ver detalle de orden ${id}` }).click();
    await page.locator(".orders-detail-panel").getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Calle y número *").fill("Av. Providencia 2020");
    await page.getByLabel(/Motivo del cambio/).fill("QA EDI_10: cambio de dirección");
    await shot(page, "EDI_10", "01_editar_con_motivo");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.locator(".toast", { hasText: "actualizada" })).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shot(page, "EDI_10", "02_guardado", true);
    const detail = await call(jefe, "EDI_10", "detalle_tras_editar", "GET", `/v1/orders/${id}`);
    await page.locator(".orders-detail-panel").getByRole("button", { name: "Ver todo" }).click();
    const modal = page.locator(".modal", { hasText: "Historial de estados" }).last();
    await shot(page, "EDI_10", "03_historial_cambio");
    note("EDI_10", "edición", { historial: (await modal.innerText()).replace(/\s+/g, " ").slice(0, 1500), estado: det(detail.body).status });
    await page.keyboard.press("Escape");
  });

  test("EDI_20 editar orden ya enviada a preparación", async () => {
    // No hay órdenes «En preparación» (picking) en la base; se usa una Preparada (picked) del seed.
    const o = await findByRef(jefe, "48257769213");
    await openListing(page, "?q=48257769213");
    await page.locator(".order-number", { hasText: "48257769213" }).first().click();
    const edit = page.locator(".orders-detail-panel").getByRole("button", { name: "Editar" });
    const disabled = await edit.isDisabled();
    const title = await edit.getAttribute("title");
    await shot(page, "EDI_20", "01_editar_deshabilitado", true);
    const res = await call(jefe, "EDI_20", "patch_orden_preparada", "PATCH", `/v1/orders/${o!.id}`, { destination: { recipientName: "QA EDI_20", recipientPhone: "", recipientEmail: "", addressLine: "Av. Matta 100", commune: "Santiago", regionCode: "RM" }, reason: "QA EDI_20" });
    note("EDI_20", "edición bloqueada", { estado: o?.status, botonDeshabilitado: disabled, title, patch: res });
    expect(disabled).toBe(true);
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});

test.describe("Perfil Cliente", () => {
  test("ORD_20 aislamiento por empresa (Cliente)", async ({ page }) => {
    const cli = await ordersApi("cliente1@nexus.local");
    const list = await cli<{ data: Order[]; total: number }>("GET", "/v1/orders?view=all&limit=200");
    const companies = [...new Set(list.body.data.map((o) => o.companyId))];
    const foreign = await call(cli, "ORD_20", "cliente1_get_orden_otra_empresa_4732", "GET", "/v1/orders/4732");
    const foreignDocs = await call(cli, "ORD_20", "cliente1_get_documentos_otra_empresa_4732", "GET", "/v1/orders/4732/documents");
    await login(page, "cliente1@nexus.local");
    await page.goto("/ordenes/todas/listado");
    await page.waitForLoadState("networkidle");
    await shot(page, "ORD_20", "01_listado_cliente1");
    const clientsInTable = [...new Set(await page.locator(".orders-table-scroll tbody tr .client-name").allInnerTexts())];
    await page.goto("/ordenes/4732");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    const leaked = await page.getByText("48257769227").count();
    await shot(page, "ORD_20", "02_url_orden_otra_empresa");
    note("ORD_20", "aislamiento", { totalCliente1: list.body.total, empresasEnApi: companies, empresasEnTabla: clientsInTable, ordenAjena: foreign.status, cuerpo: foreign.body, documentosAjenos: foreignDocs.status, urlFinal: page.url(), refAjenaVisible: leaked });
    expect(companies).toEqual([1]);
    expect([403, 404]).toContain(foreign.status);
    expect(leaked).toBe(0);
  });

  test("ORD_40 exportar como Cliente (solo su empresa)", async ({ page }) => {
    await login(page, "cliente1@nexus.local");
    await page.goto("/ordenes/todas/listado");
    await page.getByRole("button", { name: "Excel acciones" }).click();
    await page.getByText("Exportar por filtros").click();
    await page.getByLabel("Desde *").fill("2025-01-01");
    await page.getByLabel("Hasta *").fill("2026-12-31");
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.locator(".form-modal").getByRole("button", { name: "Exportar" }).click()]);
    const file = path.join(EVID, "04_http", `ORD_40_export_cliente1_${download.suggestedFilename()}`);
    await download.saveAs(file);
    await shot(page, "ORD_40", "02_export_cliente1");
    note("ORD_40", "export cliente1", { archivo: path.relative(EVID, file) });
  });

  test("EDI_40 Cliente no cancela una orden que ya pasó la preparación", async () => {
    const cli = await ordersApi("cliente1@nexus.local");
    const list = await cli<{ data: Order[] }>("GET", "/v1/orders?view=all&limit=200");
    const advanced = list.body.data.find((o) => ["picking", "picked", "packing", "ready_pickup", "handed_over"].includes(o.status));
    const res = advanced ? await call(cli, "EDI_40", `cliente1_cancelar_orden_${advanced.status}`, "POST", `/v1/orders/${advanced.id}/cancel`, { reason: "QA EDI_40" }) : null;
    note("EDI_40", "cliente cancela orden avanzada", { orden: advanced && { id: advanced.id, ref: advanced.externalRef, estado: advanced.status }, respuesta: res });
    writeFileSync(path.join(EVID, "07_logs", "EDI_40_nota.txt"), "Empresa Demo Uno (cliente1) no tiene órdenes En preparación; se usó la orden más avanzada disponible.\n");
    expect(res?.status).toBeGreaterThanOrEqual(400);
  });
});
