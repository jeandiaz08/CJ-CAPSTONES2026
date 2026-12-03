// Reproducción del fallo al restaurar «Inicio de operación» desde Configurar cortes (revisión 02-12-2026).
// Usa valores que mantienen cerrada la ventana de operación (se ejecuta antes de las 05:00): el motor no corre.
// Registra las peticiones PUT y restaura la configuración original al final (UI y, si falla, API).
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, login, note, ordersApi, shot } from "./qa-common";

const CASE = "ASG_00";
async function openCutoffs(page: Page) {
  await page.goto("/ordenes/todas/asignacion");
  await page.getByRole("button", { name: /Configurar asignaciones/ }).click();
  await page.getByText("Configurar cortes").click();
  const m = page.locator(".form-modal", { hasText: "Configurar cortes" });
  await expect(m.getByLabel("Inicio de operación")).not.toHaveValue("");
  return m;
}
const server = async (api: Awaited<ReturnType<typeof ordersApi>>) => ((await api<{ data: Record<string, unknown> }>("GET", "/v1/ops-settings/operation")).body.data);

test("Restaurar «Inicio de operación» desde la UI (misma secuencia que el intento 1)", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  expect(new Date().getHours(), "debe correr antes de las 05:00 para no abrir la ventana").toBeLessThan(5);
  await page.setViewportSize({ width: 1440, height: 900 });
  const jefe = await ordersApi("jefe@nexus.local");
  const orig = await server(jefe);
  const puts: string[] = [];
  page.on("request", (r) => { if (r.method() === "PUT" && r.url().includes("ops-settings")) puts.push(`${new Date().toISOString()} ${r.url().replace(/^https?:\/\/[^/]+/, "")} ${r.postData()}`); });
  page.on("response", (r) => { if (r.request().method() === "PUT" && r.url().includes("ops-settings")) puts.push(`${new Date().toISOString()} → ${r.status()}`); });
  const out: Record<string, unknown> = { original: orig };
  await login(page, "jefe@nexus.local");
  try {
    // Paso 1: cambiar el inicio a 05:00 (sigue cerrada la ventana)
    let m = await openCutoffs(page);
    await m.getByLabel("Inicio de operación").fill("05:00");
    out.p1_botonHabilitado = await m.getByRole("button", { name: "Guardar horario" }).isEnabled();
    await m.getByRole("button", { name: "Guardar horario" }).click();
    await page.waitForTimeout(1500);
    out.p1_servidor = (await server(jefe)).operationStart;
    // Paso 2: recargar y, en el mismo modal, guardar la hora límite y luego el inicio (como en el intento 1)
    m = await openCutoffs(page);
    out.p2_valorMostradoAlAbrir = await m.getByLabel("Inicio de operación").inputValue();
    await m.getByLabel("Hora límite del último corte").fill("11:45");
    await m.getByRole("button", { name: "Guardar hora límite" }).click();
    await page.waitForTimeout(1200);
    out.p2_valorMostradoTrasGuardarHoraLimite = await m.getByLabel("Inicio de operación").inputValue();
    await m.getByLabel("Inicio de operación").fill("06:30");
    out.p2_valorEscrito = await m.getByLabel("Inicio de operación").inputValue();
    const btn = m.getByRole("button", { name: "Guardar horario" });
    out.p2_botonHabilitado = await btn.isEnabled();
    await shot(page, CASE, "R1_tras_escribir_inicio_0630");
    if (await btn.isEnabled()) await btn.click();
    await page.waitForTimeout(1500);
    out.p2_errorVisible = await m.locator(".modal-field-error").allInnerTexts();
    out.p2_servidorInicio = (await server(jefe)).operationStart;
    await shot(page, CASE, "R2_tras_guardar_horario");
    // Paso 3: el modal reabierto, ¿qué muestra?
    m = await openCutoffs(page);
    out.p3_valorMostradoAlReabrir = await m.getByLabel("Inicio de operación").inputValue();
    await shot(page, CASE, "R3_modal_reabierto");
  } finally {
    const now = await server(jefe);
    const fix: Record<string, unknown> = {};
    if (now.operationStart !== orig.operationStart || JSON.stringify(now.operationDays) !== JSON.stringify(orig.operationDays))
      fix.operacion = (await call(jefe, CASE, "R_restaurar_operacion_api", "PUT", "/v1/ops-settings/operation", { operationStart: orig.operationStart, operationDays: orig.operationDays, priorityOverridesDeadline: orig.priorityOverridesDeadline })).status;
    if (now.assignmentDeadline !== orig.assignmentDeadline)
      fix.horaLimite = (await call(jefe, CASE, "R_restaurar_hora_limite_api", "PUT", "/v1/ops-settings/assignment-deadline", { assignmentDeadline: orig.assignmentDeadline })).status;
    const fin = await server(jefe);
    out.restauracionApi = fix;
    out.final = fin;
    out.finalIgualOriginal = fin.operationStart === orig.operationStart && fin.assignmentDeadline === orig.assignmentDeadline && JSON.stringify(fin.operationDays) === JSON.stringify(orig.operationDays) && fin.priorityOverridesDeadline === orig.priorityOverridesDeadline;
    out.peticionesPUT = puts;
    note(CASE, "reproducción: restaurar inicio de operación desde la UI", out);
  }
});
