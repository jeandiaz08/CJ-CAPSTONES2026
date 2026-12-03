// NAV_70: inicio de sesión, listado de órdenes, empaque y retiro en el navegador del canal indicado
// (E2E_CHANNEL=chrome | msedge). Firefox no está instalado en el equipo de pruebas.
import { expect, test } from "../../../frontend-web/node_modules/@playwright/test";
import { login, note, shot } from "./qa-common";

const CH = process.env.E2E_BROWSER ?? process.env.E2E_CHANNEL ?? "chrome";

test(`NAV_70 flujo principal en ${CH}`, async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "jefe@nexus.local");
  await shot(page, "NAV_70", `${CH}_01_home`);
  await page.goto("/ordenes/todas/listado");
  await expect(page.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
  await page.locator(".order-number").first().click();
  await expect(page.locator(".orders-detail-panel")).toContainText("Historial de estados");
  await shot(page, "NAV_70", `${CH}_02_listado_y_detalle`);
  await page.goto("/ordenes/retiro");
  await expect(page.locator(".dispatch-courier").first()).toBeVisible();
  await page.locator(".dispatch-courier").first().click();
  await expect(page.locator(".dispatch-list")).toHaveAttribute("aria-busy", "false");
  await shot(page, "NAV_70", `${CH}_03_retiro`);
  await page.goto("/ordenes/empaque");
  await expect(page.locator(".packing-card").first()).toBeVisible();
  await page.locator(".packing-card").first().click();
  await expect(page.locator(".form-modal")).toContainText("Tomar orden");
  await shot(page, "NAV_70", `${CH}_04_empaque_detalle`);
  const version = page.context().browser()?.version();
  const userAgent = await page.evaluate(() => navigator.userAgent);
  note("NAV_70", `navegador ${CH}`, { version, userAgent, herramienta: "Playwright 1.55.0", erroresDePagina: errors });
  expect(errors).toEqual([]);
});
