// ORD_10: reproducción paso a paso de filtros en la URL, KPI y recarga (esperas explícitas).
import { expect, test } from "../../../frontend-web/node_modules/@playwright/test";
import { login, note, shot } from "./qa-common";

test("ORD_10 reproducción: filtros en URL, recarga, KPI y paginación", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "jefe@nexus.local");
  const steps: Record<string, unknown> = {};
  await page.goto("/ordenes/todas/listado");
  await expect(page.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
  await page.waitForTimeout(1500);
  // 1) Filtro desde la URL limpia
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Courier", { exact: true }).selectOption("blueexpress");
  await shot(page, "ORD_10", "R1_modal_filtros_courier");
  await page.getByRole("button", { name: "Aplicar" }).click();
  steps.urlTrasAplicar = await expect(page).toHaveURL(/courier=blueexpress/, { timeout: 10_000 }).then(() => page.url()).catch(() => `NO CAMBIÓ: ${page.url()}`);
  await page.waitForTimeout(1500);
  const couriers = await page.locator(".orders-table-scroll tbody tr td:nth-child(5)").allInnerTexts();
  steps.couriersEnTabla = [...new Set(couriers)];
  await shot(page, "ORD_10", "R2_filtrado_blueexpress");
  // 2) Recarga
  await page.reload();
  await expect(page.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
  steps.urlTrasRecarga = page.url();
  steps.botonFiltros = await page.getByRole("button", { name: /^Filtros/ }).innerText();
  steps.couriersTrasRecarga = [...new Set(await page.locator(".orders-table-scroll tbody tr td:nth-child(5)").allInnerTexts())];
  await shot(page, "ORD_10", "R3_tras_recarga");
  // 3) Paginación con el filtro
  await page.getByRole("button", { name: "Siguiente" }).click();
  steps.urlPagina2 = await expect(page).toHaveURL(/page=1/, { timeout: 10_000 }).then(() => page.url()).catch(() => `NO CAMBIÓ: ${page.url()}`);
  // 4) KPI
  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await page.waitForTimeout(1000);
  const kpi = page.locator(".orders-kpis > *", { hasText: "Incidencias" }).first();
  steps.kpiTag = await kpi.evaluate((e) => `${e.tagName}.${e.className}`);
  await kpi.click();
  steps.urlKpi = await expect(page).toHaveURL(/status=incident/, { timeout: 10_000 }).then(() => page.url()).catch(() => `NO CAMBIÓ: ${page.url()}`);
  await page.waitForTimeout(1500);
  steps.estadosKpi = [...new Set(await page.locator(".orders-table-scroll tbody tr .badge").allInnerTexts())];
  await shot(page, "ORD_10", "R4_kpi_incidencias");
  // 5) Paginación sin filtros, después filtro desde la página 2 (secuencia del primer intento)
  await page.goto("/ordenes/todas/listado");
  await expect(page.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page).toHaveURL(/page=1/);
  await page.getByRole("button", { name: /^Filtros/ }).click();
  await page.getByLabel("Courier", { exact: true }).selectOption("blueexpress");
  await page.getByRole("button", { name: "Aplicar" }).click();
  steps.urlFiltroDesdePagina2 = await expect(page).toHaveURL(/courier=blueexpress/, { timeout: 10_000 }).then(() => page.url()).catch(() => `NO CAMBIÓ: ${page.url()}`);
  await shot(page, "ORD_10", "R5_filtro_desde_pagina_2");
  note("ORD_10", "reproducción paso a paso", steps);
});
