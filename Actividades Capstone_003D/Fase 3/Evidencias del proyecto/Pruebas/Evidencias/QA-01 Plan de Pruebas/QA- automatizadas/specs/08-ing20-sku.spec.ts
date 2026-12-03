// ING_20 (paso aislado): SKU inexistente en el formulario, con el resto de los datos válidos.
import { expect, test } from "../../../frontend-web/node_modules/@playwright/test";
import { login, note, shot } from "./qa-common";

test("ING_20 SKU inexistente con datos válidos", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "jefe@nexus.local");
  await page.goto("/ordenes/todas/listado");
  await page.getByRole("button", { name: "Nueva orden" }).click();
  await page.getByLabel("Cliente *").selectOption({ label: "Empresa Demo Uno SpA" });
  await page.getByLabel("Courier *").selectOption("blueexpress");
  await page.getByLabel("Nombre *").fill("QA ING_20 SKU");
  await page.getByLabel("Calle y número *").fill("Av. Providencia 1550");
  await page.getByLabel("Comuna *").fill("Providencia");
  await page.getByLabel("SKU").first().fill("SKU-NO-EXISTE-QA");
  await page.getByLabel("Cantidad").first().fill("1");
  await page.getByRole("button", { name: "Crear orden" }).click();
  await expect(page.locator(".order-form .modal-field-error").first()).toBeVisible({ timeout: 15_000 });
  const errors = await page.locator(".order-form .modal-field-error").allInnerTexts();
  const created = await page.locator(".toast", { hasText: "Orden creada" }).count();
  await shot(page, "ING_20", "04_sku_inexistente_aislado", true);
  note("ING_20", "SKU inexistente aislado", { errores: errors, ordenCreada: created > 0 });
  expect(created).toBe(0);
});
