// Comprobación de hallazgos de interfaz reportados manualmente (02-12-2026):
// UX_A menú «Excel acciones» en responsive · UX_B íconos importar/exportar · UX_C menú de perfil en móvil ·
// UX_D scroll del panel lateral derecho. Solo lectura: no crea ni modifica datos.
import path from "node:path";
import { expect, test, type Browser, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { EVID, login, note, shot } from "./qa-common";

const STATE = path.join(EVID, "07_logs", ".qa_storage_admin.json"); // se borra al terminar
const VIDEO = path.join(EVID, "06_capturas", "videos");
const SIZES = [{ w: 440, h: 956 }, { w: 390, h: 844 }, { w: 360, h: 740 }, { w: 768, h: 1024 }, { w: 1440, h: 900 }];

async function ctx(browser: Browser, w: number, h: number, video = false) {
  return browser.newContext({ viewport: { width: w, height: h }, storageState: STATE, ...(video ? { recordVideo: { dir: VIDEO, size: { width: w, height: h } } } : {}) });
}
const overflow = (page: Page) => page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, bodyScrollWidth: document.body.scrollWidth, scrollX: window.scrollX }));

test.describe.serial("UI/UX exploratorio", () => {
  test.beforeAll(async ({ browser }) => {
    const c = await browser.newContext();
    const p = await c.newPage();
    await login(p, "admin@nexus.local");
    await c.storageState({ path: STATE });
    await c.close();
  });
  test.afterAll(async () => { (await import("node:fs")).rmSync(STATE, { force: true }); });

  test("UX_A menú Excel acciones dentro del viewport", async ({ browser }) => {
    const out: unknown[] = [];
    for (const { w, h } of SIZES) {
      const c = await ctx(browser, w, h);
      const p = await c.newPage();
      await p.goto("/ordenes/todas/listado");
      await expect(p.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
      const before = await overflow(p);
      const trigger = p.getByRole("button", { name: "Excel acciones" });
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const menu = p.getByRole("menu").first();
      await expect(menu).toBeVisible();
      const box = await menu.boundingBox();
      const tbox = await trigger.boundingBox();
      const after = await overflow(p);
      await shot(p, "UX_A", `excel_menu_${w}x${h}`);
      // ¿Se puede desplazar la página hacia la derecha con el menú abierto?
      await p.evaluate(() => window.scrollTo(10_000, window.scrollY));
      const scrolledX = await p.evaluate(() => window.scrollX);
      await shot(p, "UX_A", `excel_menu_${w}x${h}_tras_scroll_horizontal`);
      out.push({ viewport: `${w}x${h}`, boton: tbox && { x: Math.round(tbox.x), w: Math.round(tbox.width) }, menu: box && { x: Math.round(box.x), right: Math.round(box.x + box.width), w: Math.round(box.width) }, sobresaleDerecha: box ? Math.round(box.x + box.width - w) : null, antes: before, despues: after, scrollXPosible: scrolledX });
      await c.close();
    }
    note("UX_A", "menú Excel acciones por tamaño", out);
  });

  test("UX_B íconos de importar y exportar", async ({ browser }) => {
    const c = await ctx(browser, 1440, 900);
    const p = await c.newPage();
    await p.goto("/ordenes/todas/listado");
    await p.getByRole("button", { name: "Excel acciones" }).click();
    const items = await p.getByRole("menuitem").evaluateAll((els) => els.map((e) => ({ texto: (e.textContent || "").trim(), icono: e.querySelector("svg")?.getAttribute("class") })));
    await shot(p, "UX_B", "iconos_excel_todas_las_ordenes");
    await p.getByRole("menu").first().screenshot({ path: path.join(EVID, "06_capturas", "UX_B_iconos_menu_detalle.png") });
    note("UX_B", "íconos del menú Excel acciones (Todas las órdenes)", items);
    await c.close();
  });

  test("UX_C menú de perfil en móvil", async ({ browser }) => {
    const out: unknown[] = [];
    for (const { w, h } of SIZES.filter((s) => s.w < 1024)) {
      const c = await ctx(browser, w, h, w === 440);
      const p = await c.newPage();
      await p.goto("/ordenes/todas/listado");
      await p.getByRole("button", { name: "Abrir menú" }).click();
      const sidebar = p.locator(".sidebar");
      await expect(sidebar).toHaveClass(/open/);
      await p.waitForTimeout(400);
      const trigger = p.getByRole("button", { name: "Menú de usuario" });
      const tbox = await trigger.boundingBox();
      await shot(p, "UX_C", `sidebar_abierto_${w}x${h}`);
      await trigger.click();
      const pop = p.locator(".user-popover");
      await expect(pop).toBeVisible();
      await p.waitForTimeout(300);
      const box = await pop.boundingBox();
      const buttons = await pop.locator("button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { texto: (e.textContent || "").trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), visibleEnViewport: r.top >= 0 && r.bottom <= window.innerHeight }; }));
      const coversTrigger = box && tbox ? box.y < tbox.y + tbox.height && box.y + box.height > tbox.y : null;
      const css = await pop.evaluate((e) => { const s = getComputedStyle(e); return { position: s.position, overflowY: s.overflowY, maxHeight: s.maxHeight, zIndex: s.zIndex }; });
      // ¿Qué elemento recibe el clic en el centro de «Cerrar sesión»?
      const hit = await pop.locator("button").last().evaluate((b) => { const r = b.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, Math.min(r.top + r.height / 2, window.innerHeight - 1)); return el ? `${el.tagName}.${(el as HTMLElement).className}`.slice(0, 80) : null; });
      await shot(p, "UX_C", `menu_perfil_${w}x${h}`);
      out.push({ viewport: `${w}x${h}`, trigger: tbox && { top: Math.round(tbox.y), bottom: Math.round(tbox.y + tbox.height) }, popover: box && { top: Math.round(box.y), bottom: Math.round(box.y + box.height), h: Math.round(box.height) }, cubreAlUsuario: coversTrigger, opciones: buttons, css, elementoEnCerrarSesion: hit });
      await c.close();
    }
    note("UX_C", "menú de perfil en responsive", out);
  });

  test("UX_D scroll con el panel lateral derecho", async ({ browser }) => {
    const out: unknown[] = [];
    for (const { w, h } of [{ w: 1440, h: 900 }, { w: 1366, h: 768 }, { w: 1280, h: 720 }]) {
      const c = await ctx(browser, w, h, w === 1366);
      const p = await c.newPage();
      await p.goto("/ordenes/todas/listado?limit=50");
      await expect(p.locator(".orders-table-scroll tbody tr").first()).toBeVisible();
      await p.locator(".order-number").first().click();
      const panel = p.locator(".orders-detail-panel");
      await expect(panel).toContainText("Historial de estados");
      await p.waitForTimeout(800);
      const inner = panel.locator(".order-detail-content");
      const pb = (await panel.boundingBox())!;
      const m0 = await p.evaluate(() => { const i = document.querySelector(".orders-detail-panel .order-detail-content") as HTMLElement; return { pageY: window.scrollY, pageMax: document.documentElement.scrollHeight - window.innerHeight, innerTop: i?.scrollTop, innerMax: i ? i.scrollHeight - i.clientHeight : null }; });
      // Rueda con el cursor sobre el panel: varias veces hacia abajo
      await p.mouse.move(pb.x + pb.width / 2, pb.y + Math.min(pb.height / 2, 300));
      for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(120); }
      const m1 = await p.evaluate(() => { const i = document.querySelector(".orders-detail-panel .order-detail-content") as HTMLElement; return { pageY: window.scrollY, innerTop: i?.scrollTop }; });
      await shot(p, "UX_D", `rueda_sobre_panel_${w}x${h}`);
      // Rueda con el cursor sobre la lista (izquierda)
      const lb = (await p.locator(".orders-list").boundingBox())!;
      await p.mouse.move(lb.x + lb.width / 2, Math.min(lb.y + 300, h - 50));
      for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 400); await p.waitForTimeout(120); }
      const m2 = await p.evaluate(() => ({ pageY: window.scrollY }));
      await shot(p, "UX_D", `rueda_sobre_lista_${w}x${h}`);
      // ¿Se ven las acciones del final del detalle?
      const actionsVisible = await panel.locator(".detail-actions").isVisible();
      const actionsInViewport = await panel.locator(".detail-actions").evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.top >= 0; });
      const lastSection = await inner.evaluate((e) => { const s = e.querySelectorAll("section"); const l = s[s.length - 1] as HTMLElement | undefined; return l ? (l.querySelector("h3")?.textContent ?? "").trim() : null; });
      // Volver arriba de la página con el cursor sobre el panel
      await p.mouse.move(pb.x + pb.width / 2, pb.y + 200);
      for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, -400); await p.waitForTimeout(120); }
      const m3 = await p.evaluate(() => { const i = document.querySelector(".orders-detail-panel .order-detail-content") as HTMLElement; return { pageY: window.scrollY, innerTop: i?.scrollTop }; });
      out.push({ viewport: `${w}x${h}`, inicio: m0, trasRuedaSobrePanel: m1, trasRuedaSobreLista: m2, trasRuedaArribaSobrePanel: m3, accionesVisibles: actionsVisible, accionesEnViewport: actionsInViewport, ultimaSeccion: lastSection });
      await c.close();
    }
    note("UX_D", "scroll del panel lateral derecho", out);
  });
});
