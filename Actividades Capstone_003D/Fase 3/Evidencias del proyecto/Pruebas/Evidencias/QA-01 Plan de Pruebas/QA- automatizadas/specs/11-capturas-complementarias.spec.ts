// Capturas complementarias: LOG_90 (orden del usuario deshabilitado vista por el Jefe), VAL_20 y VAL_40 (detalle en pantalla).
import { expect, test } from "../../../frontend-web/node_modules/@playwright/test";
import { login, note, shot } from "./qa-common";

test("LOG_90 / VAL_20 / VAL_40 capturas en pantalla", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "jefe@nexus.local");
  await page.goto("/ordenes/empaque?tab=mine");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  const orphan = page.locator(".packing-card", { hasText: "48257769216" });
  const orphanText = (await orphan.innerText().catch(() => "")).replace(/\s+/g, " ");
  await shot(page, "LOG_90", "05_jefe_mi_empaque_orden_huerfana", true);
  await page.goto("/ordenes/empaque");
  await page.waitForLoadState("networkidle");
  const inPorEmpacar = await page.locator(".packing-card", { hasText: "48257769216" }).count();
  await shot(page, "LOG_90", "06_jefe_por_empacar_no_esta", true);
  const details: Record<string, string> = {};
  for (const [caseId, ref] of [["VAL_20", "NX-261201-F6466D95"], ["VAL_40", "NX-261201-409F641D"]]) {
    await page.goto(`/ordenes/todas/listado?q=${ref}`);
    await page.locator(".order-number", { hasText: ref }).first().click();
    await expect(page.locator(".orders-detail-panel")).toContainText(ref);
    await page.waitForTimeout(1000);
    details[caseId] = (await page.locator(".orders-detail-panel").innerText()).replace(/\s+/g, " ").slice(0, 900);
    await shot(page, caseId, "detalle_en_pantalla", true);
    await page.locator(".orders-detail-panel").getByRole("button", { name: "Ver todo" }).click();
    await shot(page, caseId, "historial_en_pantalla");
    await page.keyboard.press("Escape");
  }
  note("LOG_90", "vista del Jefe", { tarjetaMiEmpaque: orphanText, enPorEmpacar: inPorEmpacar });
  note("VAL_20", "detalle en pantalla", details.VAL_20);
  note("VAL_40", "detalle en pantalla", details.VAL_40);
});
