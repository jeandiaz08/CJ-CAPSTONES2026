// ASG_20 y ASG_40 con la ventana de operación abierta temporalmente desde la interfaz (Jefe de Operaciones).
// Registra la configuración original y la restaura al final (por la UI; si algo falla, por API).
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, det, login, note, ordersApi, saveHttp, shot } from "./qa-common";

type Api = Awaited<ReturnType<typeof ordersApi>>;
type Order = { id: number; externalRef: string; status: string; courier: string; waveId?: string; assignmentSituation?: string | null };
const CUT_NAME = "QA ASG_40";

async function openCutoffs(page: Page) {
  await page.goto("/ordenes/todas/asignacion");
  await page.getByRole("button", { name: /Configurar asignaciones/ }).click();
  await page.getByText("Configurar cortes").click();
  await expect(page.locator(".form-modal", { hasText: "Configurar cortes" })).toBeVisible();
  await page.waitForTimeout(800);
  return page.locator(".form-modal", { hasText: "Configurar cortes" });
}
async function situation(api: Api, id: number) {
  return det((await api("GET", `/v1/orders/${id}`)).body) as Order;
}

test("ASG_20 y ASG_40 con ventana de operación temporal", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const jefe = await ordersApi("jefe@nexus.local");
  const op0 = await call(jefe, "ASG_00", "config_original_operacion", "GET", "/v1/ops-settings/operation");
  const dl0 = await call(jefe, "ASG_00", "config_original_hora_limite", "GET", "/v1/ops-settings/assignment-deadline");
  const cut0 = await call(jefe, "ASG_00", "config_original_cortes", "GET", "/v1/cutoffs");
  const original = { operacion: op0.body, horaLimite: dl0.body, cortes: cut0.body };
  note("ASG_00", "configuración original", original);
  const origOp = (op0.body as { data?: Record<string, unknown> }).data ?? (op0.body as Record<string, unknown>);
  const origDl = (dl0.body as { data?: Record<string, unknown> }).data ?? (dl0.body as Record<string, unknown>);
  let cutId: number | undefined;
  const steps: Record<string, unknown> = {};
  await login(page, "jefe@nexus.local");
  try {
    // 1) Abrir la ventana desde la UI
    let modal = await openCutoffs(page);
    await shot(page, "ASG_00", "01_config_original_ui");
    await modal.getByLabel("Inicio de operación").fill("00:00");
    await modal.getByRole("button", { name: "Guardar horario" }).click();
    await page.waitForTimeout(1200);
    await modal.getByLabel("Hora límite del último corte").fill("23:59");
    await modal.getByRole("button", { name: "Guardar hora límite" }).click();
    await page.waitForTimeout(1200);
    // 2) Corte nuevo a una hora ya pasada con dos couriers
    await modal.getByRole("button", { name: "Agregar corte" }).click();
    const form = page.locator(".form-modal", { hasText: "Nuevo corte" });
    await form.getByLabel("Nombre").fill(CUT_NAME);
    await form.getByLabel("Hora de corte *").fill("00:20");
    const sel = form.locator('select[aria-label="Courier"]');
    const arr = form.locator('input[aria-label="Hora de llegada"]');
    if ((await sel.count()) === 0) await form.getByRole("button", { name: "Agregar courier" }).click();
    await sel.nth(0).selectOption("chilexpress");
    await arr.nth(0).fill("00:30");
    await form.getByRole("button", { name: "Agregar courier" }).click();
    await sel.nth(1).selectOption("starken");
    await arr.nth(1).fill("00:35");
    await shot(page, "ASG_40", "01_nuevo_corte_dos_couriers");
    await form.getByRole("button", { name: "Crear corte" }).click();
    await expect(form).toHaveCount(0, { timeout: 15_000 });
    await page.waitForTimeout(800);
    await shot(page, "ASG_00", "02_ventana_abierta_y_corte_creado");
    const op1 = await call(jefe, "ASG_00", "config_temporal_operacion", "GET", "/v1/ops-settings/operation");
    const dl1 = await call(jefe, "ASG_00", "config_temporal_hora_limite", "GET", "/v1/ops-settings/assignment-deadline");
    const cut1 = await call(jefe, "ASG_40", "cortes_con_corte_qa", "GET", "/v1/cutoffs");
    cutId = ((cut1.body as { data: { id: number; name: string | null }[] }).data.find((c) => c.name === CUT_NAME))?.id;
    steps.configTemporal = { operacion: op1.body, horaLimite: dl1.body, corteQa: cutId };
    expect(cutId, "el corte QA se guardó").toBeTruthy();
    await page.keyboard.press("Escape");

    // 3) Órdenes de prueba creadas después del corte de las 00:20
    const mk = (courier: string, name: string) => call(jefe, courier === "starken" ? "ASG_20" : "ASG_40", `crear_orden_${courier}`, "POST", "/v1/orders",
      { companyId: 1, courier, recipientName: name, addressLine: "Av. Matta 100", commune: "Santiago", items: [{ sku: "SKU-001", quantity: 1 }] });
    const sOrder = (await mk("starken", "QA ASG_20 sin regla")).body as Order;
    const cOrder = (await mk("chilexpress", "QA ASG_40 fuera de corte")).body as Order;
    let s = await situation(jefe, sOrder.id), c = await situation(jefe, cOrder.id);
    for (let i = 0; i < 30 && (s.assignmentSituation !== "sin_regla" || c.status !== "validated"); i++) {
      await page.waitForTimeout(2000);
      s = await situation(jefe, sOrder.id);
      c = await situation(jefe, cOrder.id);
    }
    saveHttp("ASG_20", "orden_starken_situacion", { method: "GET", path: `/v1/orders/${sOrder.id}` }, { status: 200, body: s });
    saveHttp("ASG_40", "orden_chilexpress_situacion", { method: "GET", path: `/v1/orders/${cOrder.id}` }, { status: 200, body: c });
    steps.ordenes = { asg20: { ref: s.externalRef, estado: s.status, situacion: s.assignmentSituation }, asg40: { ref: c.externalRef, estado: c.status, situacion: c.assignmentSituation } };

    // 4) ASG_20 en la UI: «Sin regla» y asignación manual
    await page.goto(`/ordenes/todas/asignacion?situation=sin_regla&q=${s.externalRef}`);
    await page.waitForLoadState("networkidle");
    const row = page.locator(".orders-table-scroll tbody tr", { hasText: s.externalRef });
    await expect(row).toBeVisible();
    steps.filaSinRegla = (await row.innerText()).replace(/\s+/g, " ");
    await shot(page, "ASG_20", "01_situacion_sin_regla", true);
    await row.locator("input[type=checkbox]").check();
    await page.getByRole("button", { name: /Asignar a ola de Invas/ }).click();
    const am = page.locator(".form-modal", { hasText: "Asignar a ola de Invas" });
    await expect(am).toBeVisible();
    const waveSel = am.getByLabel("Ola de Invas *");
    await expect(waveSel.locator("option").nth(1)).toBeAttached({ timeout: 15_000 });
    await waveSel.selectOption({ index: 1 });
    steps.olaElegida = await waveSel.locator("option:checked").innerText();
    await shot(page, "ASG_20", "02_asignar_a_mano");
    await am.getByRole("button", { name: /Asignar 1|Sí, asignar 1/ }).click();
    await page.waitForTimeout(2500);
    await shot(page, "ASG_20", "03_resultado_asignacion");
    const s2 = await situation(jefe, sOrder.id);
    await call(jefe, "ASG_20", "orden_tras_asignar_a_mano", "GET", `/v1/orders/${sOrder.id}`);
    steps.trasAsignar = { estado: s2.status, ola: s2.waveId, situacion: s2.assignmentSituation };

    // 5) ASG_40 en la UI: «Fuera de corte»
    await page.goto(`/ordenes/todas/asignacion?situation=fuera_corte&q=${c.externalRef}`);
    await page.waitForLoadState("networkidle");
    const crow = page.locator(".orders-table-scroll tbody tr", { hasText: c.externalRef });
    await expect(crow).toBeVisible();
    steps.filaFueraCorte = (await crow.innerText()).replace(/\s+/g, " ");
    await shot(page, "ASG_40", "02_situacion_fuera_de_corte", true);
    const all = await call(jefe, "ASG_40", "fuera_de_corte_por_courier", "GET", "/v1/orders?view=asignacion&situation=fuera_corte&limit=200");
    steps.fueraDeCortePorCourier = Object.entries(((all.body as { data: Order[] }).data).reduce((m, o) => ({ ...m, [o.courier]: (m[o.courier] ?? 0) + 1 }), {} as Record<string, number>));
    steps.totalFueraDeCorte = (all.body as { total: number }).total;
  } finally {
    // 6) Restaurar la configuración original (UI y comprobación por API)
    const restore: Record<string, unknown> = {};
    try {
      await page.keyboard.press("Escape").catch(() => undefined);
      const modal = await openCutoffs(page);
      if (cutId) {
        await modal.getByRole("button", { name: `Desactivar ${CUT_NAME}` }).click();
        await page.getByRole("button", { name: "Desactivar corte" }).click();
        await page.waitForTimeout(1200);
      }
      await modal.getByLabel("Hora límite del último corte").fill(String(origDl.assignmentDeadline ?? "12:00"));
      await modal.getByRole("button", { name: "Guardar hora límite" }).click().catch(() => undefined);
      await page.waitForTimeout(1200);
      await modal.getByLabel("Inicio de operación").fill(String(origOp.operationStart ?? "06:30"));
      await modal.getByRole("button", { name: "Guardar horario" }).click().catch(() => undefined);
      await page.waitForTimeout(1200);
      await shot(page, "ASG_00", "03_config_restaurada_ui");
      restore.ui = "ok";
    } catch (e) {
      restore.ui = `falló: ${(e as Error).message.slice(0, 200)}`;
    }
    const editable = (b: unknown) => { const d = ((b as { data?: Record<string, unknown> }).data ?? b) as Record<string, unknown>; return JSON.stringify([d.operationStart, d.operationDays, d.priorityOverridesDeadline, d.assignmentDeadline]); };
    const op2 = await call(jefe, "ASG_00", "config_restaurada_operacion", "GET", "/v1/ops-settings/operation");
    restore.uiDejoIgualOperacion = editable(op2.body) === editable(op0.body);
    if (!restore.uiDejoIgualOperacion) restore.apiOperacion = (await call(jefe, "ASG_00", "restaurar_operacion_api", "PUT", "/v1/ops-settings/operation", { operationStart: origOp.operationStart, operationDays: origOp.operationDays, priorityOverridesDeadline: origOp.priorityOverridesDeadline })).status;
    const dl2 = await call(jefe, "ASG_00", "config_restaurada_hora_limite", "GET", "/v1/ops-settings/assignment-deadline");
    if (JSON.stringify(dl2.body) !== JSON.stringify(dl0.body)) restore.apiHoraLimite = (await call(jefe, "ASG_00", "restaurar_hora_limite_api", "PUT", "/v1/ops-settings/assignment-deadline", { assignmentDeadline: origDl.assignmentDeadline })).status;
    const cuts = (await jefe<{ data: { id: number }[] }>("GET", "/v1/cutoffs")).body.data;
    if (cutId && cuts.some((c) => c.id === cutId)) restore.apiCorte = (await call(jefe, "ASG_00", "desactivar_corte_api", "DELETE", `/v1/cutoffs/${cutId}`)).status;
    const op3 = await call(jefe, "ASG_00", "config_final_operacion", "GET", "/v1/ops-settings/operation");
    const dl3 = await call(jefe, "ASG_00", "config_final_hora_limite", "GET", "/v1/ops-settings/assignment-deadline");
    const cut3 = await call(jefe, "ASG_00", "config_final_cortes", "GET", "/v1/cutoffs");
    restore.igualAOriginal = editable(op3.body) === editable(op0.body) && JSON.stringify(dl3.body) === JSON.stringify(dl0.body) && JSON.stringify(cut3.body) === JSON.stringify(cut0.body);
    note("ASG_00", "restauración", restore);
    note("ASG_20", "ventana temporal", steps);
  }
});
