// ASG_20, ASG_30, ASG_40, INC_10, INC_20, EDI_30 + ORD_50, ORD_60, NAV_40, NAV_50, RET_50, ADM_40, ADM_50, ADM_60, ADM_80.
import { execSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Browser, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, coreApi, det, login, note, ordersApi, shot, stamp } from "./qa-common";

const ROOT = path.resolve(__dirname, "..", "..", "..");
const S = stamp();
type Order = { id: number; externalRef: string; status: string; statusLabel: string; courier: string; priority: boolean; prevStatus?: string; incidentLabel?: string; incidentKind?: string; assignmentSituation?: string | null; addressLine?: string };
type Api = Awaited<ReturnType<typeof ordersApi>>;

async function page(browser: Browser, w = 1440, h = 900) { return (await browser.newContext({ viewport: { width: w, height: h } })).newPage(); }
async function qaImported(api: Api) {
  const r = await api<{ data: Order[] }>("GET", "/v1/orders?view=all&q=QA-ING30&limit=50");
  return r.body.data;
}

test.describe("Operación", () => {
  let jefe: Api;
  test.beforeAll(async () => { jefe = await ordersApi("jefe@nexus.local"); });

  test("ASG_20 orden sin regla visible en Asignación", async ({ browser }) => {
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    const api = await call(jefe, "ASG_20", "asignacion_sin_regla", "GET", "/v1/orders?view=asignacion&situation=sin_regla&limit=5");
    await p.goto("/ordenes/todas/asignacion?situation=sin_regla");
    await p.waitForLoadState("networkidle");
    await shot(p, "ASG_20", "01_asignacion_sin_regla", true);
    const rows = await p.locator(".orders-table-scroll tbody tr").allInnerTexts();
    const first = (api.body as { data: Order[] }).data[0];
    if (first) {
      await p.locator(".order-number", { hasText: first.externalRef }).first().click();
      await p.waitForTimeout(1000);
      await p.locator(".orders-table-scroll tbody tr", { hasText: first.externalRef }).locator("input[type=checkbox]").check();
    }
    const assignBtn = p.getByRole("button", { name: /Asignar a ola/ });
    const canAssign = await assignBtn.isEnabled().catch(() => false);
    await shot(p, "ASG_20", "02_seleccion_asignar_a_mano", true);
    note("ASG_20", "sin regla", { totalApi: (api.body as { total: number }).total, filasUI: rows.slice(0, 5), botonAsignarHabilitado: canAssign });
    await p.context().close();
    expect((api.body as { total: number }).total).toBeGreaterThan(0);
    expect(rows.every((r) => /Sin regla/.test(r))).toBe(true);
  });

  test("ASG_30 prioridad de una orden", async ({ browser }) => {
    const imported = (await qaImported(jefe)).filter((o) => o.status === "validated");
    const target = imported[0];
    const res = await call(jefe, "ASG_30", "enviar_primero_a_la_cola", "POST", `/v1/orders/${target.id}/priority`, { priority: true, reason: "QA ASG_30: cliente urgente" });
    const queue = await call(jefe, "ASG_30", "cola_asignacion_orden", "GET", "/v1/orders?view=asignacion&limit=200");
    const list = (queue.body as { data: Order[] }).data;
    const sameCourier = list.filter((o) => o.courier === target.courier);
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    await p.goto(`/ordenes/todas/listado?q=${target.externalRef}`);
    await p.locator(".order-number", { hasText: target.externalRef }).first().click();
    await p.locator(".orders-detail-panel").getByRole("button", { name: "Ver todo" }).click();
    const hist = (await p.locator(".modal", { hasText: "Historial de estados" }).last().innerText()).replace(/\s+/g, " ");
    await shot(p, "ASG_30", "01_estrella_e_historial", true);
    note("ASG_30", "prioridad", { orden: target.externalRef, status: res.status, prioridad: det(res.body).priority, posicionEnCola: list.findIndex((o) => o.id === target.id), primerasMismoCourier: sameCourier.slice(0, 5).map((o) => `${o.externalRef}${o.priority ? "★" : ""}`), historial: hist.slice(0, 800) });
    await p.context().close();
    expect(res.status).toBe(200);
    expect(sameCourier[0]?.id).toBe(target.id);
  });

  test("ASG_40 cortes por courier y «Fuera de corte»", async ({ browser }) => {
    const created = await call(jefe, "ASG_40", "crear_corte_hora_pasada", "POST", "/v1/cutoffs", { name: `QA corte ${S}`, cutoffTime: "09:30", couriers: [{ code: "starken", arrivalTime: "09:45" }, { code: "chilexpress", arrivalTime: "09:50" }] });
    const id = (created.body as { id: number }).id;
    const list = await call(jefe, "ASG_40", "cortes_tras_crear", "GET", "/v1/cutoffs");
    await new Promise((r) => setTimeout(r, 6000)); // el motor recalcula cada 5 s
    const out = await call(jefe, "ASG_40", "fuera_de_corte", "GET", "/v1/orders?view=asignacion&situation=fuera_corte&limit=200");
    const outOrders = (out.body as { data: Order[] }).data;
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    await p.goto("/ordenes/todas/asignacion?situation=fuera_corte");
    await p.waitForLoadState("networkidle");
    await shot(p, "ASG_40", "01_corte_y_fuera_de_corte", true);
    await p.context().close();
    const del = id ? await call(jefe, "ASG_40", "desactivar_corte_qa", "DELETE", `/v1/cutoffs/${id}`) : null;
    note("ASG_40", "cortes", { crear: created.status, corte: (list.body as { data: unknown[] }).data, fueraDeCorte: (out.body as { total: number }).total, couriersFuera: [...new Set(outOrders.map((o) => o.courier))], desactivadoAlFinal: del?.status });
    expect(created.status).toBe(201);
    expect(outOrders.some((o) => ["starken", "chilexpress"].includes(o.courier))).toBe(true);
  });

  test("INC_10 listado de incidencias", async ({ browser }) => {
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    await p.goto("/ordenes/todas/listado?status=incident");
    await p.waitForLoadState("networkidle");
    await shot(p, "INC_10", "01_listado_incidencias", true);
    const rows = await p.locator(".orders-table-scroll tbody tr").allInnerTexts();
    await p.locator(".order-number").first().click();
    await p.waitForTimeout(1200);
    const detail = (await p.locator(".orders-detail-panel").innerText()).replace(/\s+/g, " ");
    await shot(p, "INC_10", "02_detalle_motivo_y_estado_previo", true);
    const kind = await call(jefe, "INC_10", "filtro_incident_kind_datos", "GET", "/v1/orders?status=incident&incident_kind=datos&limit=50");
    note("INC_10", "incidencias", { filas: rows.length, estados: [...new Set(rows.map((r) => r.split("\n").find((x) => /Incidencia/.test(x))))], detalle: detail.slice(0, 900), filtroDatos: (kind.body as { data: Order[] }).data.map((o) => `${o.externalRef}:${o.incidentKind}:${o.prevStatus}`) });
    await p.context().close();
  });

  test("INC_20 resolver incidencia por dirección (#48257769234)", async ({ browser }) => {
    const before = (await jefe<{ data: Order[] }>("GET", "/v1/orders?view=all&q=48257769234&limit=5")).body.data[0];
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    await p.goto("/ordenes/todas/listado?q=48257769234");
    await p.locator(".order-number", { hasText: "48257769234" }).first().click();
    await p.locator(".orders-detail-panel").getByRole("button", { name: "Resolver incidencia" }).click();
    const dlg = p.locator(".form-modal").last();
    await shot(p, "INC_20", "01_resolver_incidencia");
    await dlg.getByText("Corregir dirección", { exact: true }).click();
    await dlg.locator("input").filter({ hasNot: dlg.locator("[type=radio]") }).first().waitFor();
    const addr = dlg.getByLabel(/^Dirección/).first();
    await addr.fill("Irarrázaval 3450 depto 12");
    await dlg.getByLabel(/Observaciones de la resolución/).fill("QA INC_20: dirección corregida con el cliente");
    await shot(p, "INC_20", "02_correccion_direccion");
    await dlg.getByRole("button", { name: "Resolver" }).click();
    await p.waitForTimeout(2500);
    await shot(p, "INC_20", "03_resuelta", true);
    const after = await call(jefe, "INC_20", "orden_tras_resolver", "GET", `/v1/orders/${before.id}`);
    const a = det(after.body) as Order;
    await p.locator(".orders-detail-panel").getByRole("button", { name: "Ver todo" }).click().catch(() => undefined);
    const hist = (await p.locator(".modal", { hasText: "Historial de estados" }).last().innerText().catch(() => "")).replace(/\s+/g, " ");
    await shot(p, "INC_20", "04_historial");
    note("INC_20", "resolver", { antes: { estado: before.status, previo: before.prevStatus, direccion: before.addressLine }, despues: { estado: a.status, direccion: a.addressLine }, historial: hist.slice(0, 900) });
    await p.context().close();
    expect(a.status).not.toBe("incident");
  });

  test("EDI_30 + ORD_50 cancelar orden y verla cambiar en vivo en otra ventana", async ({ browser }) => {
    const target = (await qaImported(jefe)).find((o) => o.status === "validated" && !o.priority)!;
    const watcher = await page(browser);
    await login(watcher, "jefe@nexus.local");
    await watcher.goto(`/ordenes/todas/listado?q=${target.externalRef}`);
    await expect(watcher.locator(".orders-table-scroll tbody tr", { hasText: target.externalRef })).toBeVisible();
    await expect(watcher.getByText("En vivo")).toBeVisible();
    const actor = await page(browser);
    await login(actor, "admin@nexus.local");
    await actor.goto(`/ordenes/todas/listado?q=${target.externalRef}`);
    await actor.locator(".order-number", { hasText: target.externalRef }).first().click();
    await actor.locator(".orders-detail-panel").getByRole("button", { name: "Cancelar" }).click();
    const dlg = actor.locator(".form-modal, .modal").last();
    await dlg.locator("textarea").fill("QA EDI_30: el cliente desistió de la compra");
    await shot(actor, "EDI_30", "01_motivo_cancelacion");
    await dlg.getByRole("button", { name: "Continuar" }).click();
    await actor.getByRole("button", { name: "Sí, cancelar orden" }).click();
    const t0 = Date.now();
    await shot(actor, "EDI_30", "02_cancelada");
    let gone = -1;
    for (let i = 0; i < 40; i++) {
      if ((await watcher.locator(".orders-table-scroll tbody tr", { hasText: target.externalRef }).count()) === 0) { gone = Date.now() - t0; break; }
      await watcher.waitForTimeout(250);
    }
    await shot(watcher, "ORD_50", "01_otra_ventana_sin_recargar");
    const tray = await call(jefe, "EDI_30", "bandeja_no_incluye", "GET", `/v1/orders?q=${target.externalRef}&limit=5`);
    const reg = await call(jefe, "EDI_30", "registro_incluye", "GET", `/v1/orders/registry?q=${target.externalRef}&limit=5`);
    await watcher.goto(`/ordenes/registro?q=${target.externalRef}`);
    await watcher.waitForLoadState("networkidle");
    await watcher.locator("tbody tr", { hasText: target.externalRef }).first().click().catch(() => undefined);
    await watcher.waitForTimeout(1200);
    await shot(watcher, "EDI_30", "03_registro_cerrada_por_y_motivo", true);
    note("EDI_30", "cancelación", { orden: target.externalRef, enBandeja: (tray.body as { data: Order[] }).data.length, registro: (reg.body as { data?: unknown[]; items?: unknown[] }) });
    note("ORD_50", "en vivo", { orden: target.externalRef, msHastaDesaparecerEnOtraVentana: gone });
    await watcher.context().close();
    await actor.context().close();
    expect((tray.body as { data: Order[] }).data.length).toBe(0);
    expect(gone).toBeGreaterThanOrEqual(0);
  });

  test("ORD_60 conexión perdida y reconexión (servicio de Órdenes detenido)", async ({ browser }) => {
    test.setTimeout(6 * 60_000);
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    await p.goto("/ordenes/todas/listado");
    await expect(p.getByText("En vivo")).toBeVisible();
    await shot(p, "ORD_60", "01_en_vivo");
    execSync("docker compose stop orders", { cwd: ROOT, stdio: "ignore" });
    const t0 = Date.now();
    let reconnecting = false;
    for (let i = 0; i < 60 && !reconnecting; i++) { reconnecting = await p.getByText("Reconectando…").isVisible(); if (!reconnecting) await p.waitForTimeout(1000); }
    const tDown = Date.now() - t0;
    await shot(p, "ORD_60", "02_reconectando");
    execSync("docker compose start orders", { cwd: ROOT, stdio: "ignore" });
    const t1 = Date.now();
    let live = false;
    for (let i = 0; i < 180 && !live; i++) { live = await p.getByText("En vivo").isVisible(); if (!live) await p.waitForTimeout(1000); }
    const tUp = Date.now() - t1;
    await shot(p, "ORD_60", "03_reconectado");
    const rows = await p.locator(".orders-table-scroll tbody tr").count();
    note("ORD_60", "reconexión", { avisoReconectando: reconnecting, msHastaAviso: tDown, reconectoSolo: live, msHastaEnVivo: tUp, filasTrasReconectar: rows });
    await p.context().close();
    expect(reconnecting).toBe(true);
    expect(live).toBe(true);
  });
});

test.describe("Diseño", () => {
  const WIDTHS = [1440, 1024, 768, 390, 360];
  const SCREENS: [string, string, string][] = [
    ["jefe@nexus.local", "/", "home"], ["jefe@nexus.local", "/ordenes/todas/listado", "todas"], ["jefe@nexus.local", "/ordenes/todas/asignacion", "asignacion"],
    ["jefe@nexus.local", "/ordenes/retiro", "retiro"], ["jefe@nexus.local", "/ordenes/registro", "registro"],
    ["empaque@nexus.local", "/ordenes/empaque", "empaque"], ["empaque@nexus.local", "/ordenes/empaque?tab=mine", "mi_empaque"],
  ];
  test("NAV_40 diseño responsivo", async ({ browser }) => {
    test.setTimeout(15 * 60_000);
    const results: Record<string, unknown>[] = [];
    for (const user of ["jefe@nexus.local", "empaque@nexus.local"]) {
      const p = await page(browser);
      await login(p, user);
      for (const [u, url, name] of SCREENS.filter((s) => s[0] === user)) {
        for (const w of WIDTHS) {
          await p.setViewportSize({ width: w, height: 900 });
          await p.goto(url);
          await p.waitForLoadState("networkidle");
          await p.waitForTimeout(800);
          const m = await p.evaluate(() => {
            const doc = document.documentElement;
            const table = document.querySelector(".orders-table-scroll, .dispatch-table, table")?.closest("[class*=scroll]") as HTMLElement | null;
            return { pageOverflow: doc.scrollWidth > doc.clientWidth + 1, scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, tableScrolls: table ? table.scrollWidth >= table.clientWidth : null };
          });
          await shot(p, "NAV_40", `${name}_${w}px`);
          results.push({ usuario: u, pantalla: name, ancho: w, ...m });
        }
      }
      await p.context().close();
    }
    note("NAV_40", "responsivo", results);
    expect(results.filter((r) => r.pageOverflow)).toEqual([]);
  });

  test("NAV_50 consistencia visual", async ({ browser }) => {
    const p = await page(browser);
    await login(p, "jefe@nexus.local");
    const out: Record<string, unknown> = {};
    for (const url of ["/ordenes/todas/listado", "/ordenes/registro", "/ordenes/retiro", "/ordenes/empaque"]) {
      await p.goto(url);
      await p.waitForLoadState("networkidle");
      await p.waitForTimeout(800);
      out[url] = await p.evaluate(() => {
        const fonts = new Set<string>();
        document.querySelectorAll("body, h1, h2, button, td, th, input, .badge").forEach((e) => fonts.add(getComputedStyle(e).fontFamily.split(",")[0].replace(/"/g, "")));
        const badges: Record<string, string> = {};
        document.querySelectorAll(".badge").forEach((b) => { const t = (b as HTMLElement).innerText.trim(); if (t && !badges[t]) badges[t] = `${getComputedStyle(b).backgroundColor} / ${getComputedStyle(b).color}`; });
        const btn = (sel: string) => { const e = document.querySelector(sel); return e ? `${getComputedStyle(e).backgroundColor} r=${getComputedStyle(e).borderRadius}` : null; };
        return { fuentes: [...fonts], badges, botonPrimario: btn(".btn.order-primary, .btn.primary"), botonSecundario: btn(".btn.ghost"), botonExcel: btn(".btn.excel") };
      });
      await shot(p, "NAV_50", url.replace(/\//g, "_").slice(1));
    }
    note("NAV_50", "estilos computados", out);
    await p.context().close();
  });

});

test.describe("Administración de catálogo", () => {
  const rut = () => {
    const body = String(77000000 + Math.floor(Math.random() * 999999));
    let s = 0, m = 2;
    for (let i = body.length - 1; i >= 0; i--) { s += Number(body[i]) * m; m = m === 7 ? 2 : m + 1; }
    const dv = 11 - (s % 11);
    return `${body}-${dv === 11 ? "0" : dv === 10 ? "K" : dv}`;
  };
  test("ADM_40 + ADM_50 empresa con ola, producto con SKU único y uso en una orden", async ({ browser }) => {
    const admin = await coreApi("admin@nexus.local");
    const name = `QA Empresa ${S}`;
    const c = await call(admin, "ADM_40", "crear_empresa_con_ola", "POST", "/v1/companies", { name, taxId: rut(), email: "qa@empresa.cl", phone: "+56 9 1234 5678", waveCode: "PM", wmsCode: `QA${S.slice(-4)}` });
    const company = c.body as { id: number; waveCode: string };
    const edit = await call(admin, "ADM_40", "editar_empresa", "PATCH", `/v1/companies/${company.id}`, { name: `${name} editada`, waveCode: "AM" });
    const sku = `QA-ART-${S}`;
    const prod = await call(admin, "ADM_50", "crear_producto", "POST", "/v1/products", { companyId: company.id, sku, description: "Artículo QA", type: "simple", waveCode: null });
    const dup = await call(admin, "ADM_50", "sku_repetido_misma_empresa", "POST", "/v1/products", { companyId: company.id, sku, description: "Otro", type: "simple", waveCode: null });
    const other = await call(admin, "ADM_50", "mismo_sku_otra_empresa", "POST", "/v1/products", { companyId: 1, sku, description: "Mismo SKU en otra empresa", type: "simple", waveCode: null });
    const ord = await call(await ordersApi("jefe@nexus.local"), "ADM_50", "orden_con_producto_nuevo", "POST", "/v1/orders", { companyId: company.id, courier: "starken", recipientName: "QA ADM_50", addressLine: "Av. Matta 100", commune: "Santiago", items: [{ sku, quantity: 1 }] });
    const off = await call(admin, "ADM_40", "deshabilitar_empresa", "POST", `/v1/companies/${company.id}/disable`, { reason: "QA ADM_40: término de contrato de prueba" });
    const kept = await call(admin, "ADM_40", "empresa_deshabilitada_conserva_datos", "GET", `/v1/companies/${company.id}`);
    const orders = await call(await ordersApi("jefe@nexus.local"), "ADM_40", "historial_ordenes_empresa_deshabilitada", "GET", `/v1/orders?view=all&companyId=${company.id}&limit=10`);
    const p = await page(browser);
    await login(p, "admin@nexus.local");
    await p.goto(`/clientes/administracion?tab=empresas`);
    await p.waitForLoadState("networkidle");
    await shot(p, "ADM_40", "01_empresas", true);
    await p.context().close();
    note("ADM_40", "empresa", { crear: c.status, ola: company.waveCode, editar: edit.status, olaTrasEditar: (edit.body as { waveCode: string }).waveCode, deshabilitar: off.status, conservada: kept.body, ordenesConservadas: (orders.body as { total: number }).total });
    note("ADM_50", "producto", { crear: prod.status, repetido: dup.status, repetidoCampo: dup.body, otraEmpresa: other.status, ordenConProducto: ord.status });
    expect(c.status).toBe(201);
    expect(prod.status).toBe(201);
    expect(dup.status).toBe(409);
    expect(ord.status).toBe(201);
  });

  test("ADM_60 kit de productos en pantalla (AO-KIT-01)", async ({ browser }) => {
    const p = await page(browser);
    await login(p, "admin@nexus.local");
    await p.goto("/productos?q=AO-KIT-01");
    await p.waitForLoadState("networkidle");
    await p.locator("tbody tr", { hasText: "AO-KIT-01" }).first().click();
    await p.waitForTimeout(1200);
    const panel = (await p.locator(".clients-panel, .products-panel, aside").last().innerText()).replace(/\s+/g, " ");
    await shot(p, "ADM_60", "01_panel_kit", true);
    const api = await call(await coreApi("admin@nexus.local"), "ADM_60", "componentes_kit", "GET", "/v1/products/2258/components");
    note("ADM_60", "kit", { panel: panel.slice(0, 700), componentes: api.body, mencionaStockNumerico: /stock:\s*\d/i.test(panel) });
    await p.context().close();
  });

  test("ADM_80 credenciales de integración no aparecen en listados ni en el registro", async () => {
    const admin = await ordersApi("admin@nexus.local");
    const list = await call(admin, "ADM_80", "listado_integraciones", "GET", "/v1/integrations?limit=50");
    const act = await call(admin, "ADM_80", "registro_acciones_integraciones", "GET", "/v1/activity?q=secreto&limit=50");
    const text = JSON.stringify(list.body) + JSON.stringify(act.body);
    const leaked = /"(secret|webhookSecret|signingSecret)"\s*:\s*"[A-Za-z0-9_\-]{16,}"/.test(text);
    note("ADM_80", "secretos", { listado: list.status, items: ((list.body as { data?: unknown[] }).data ?? []).length, secretoEnClaro: leaked, muestra: ((list.body as { data?: unknown[] }).data ?? [])[0] });
    expect(leaked).toBe(false);
  });
});
