// Refinamiento de UX_C (menú de perfil en alturas bajas, apaisado y con submenús abiertos) y
// UX_D (rueda sobre el contenido interno del panel lateral). Solo lectura.
import path from "node:path";
import { expect, test, type Browser } from "../../../frontend-web/node_modules/@playwright/test";
import { EVID, login, note, shot } from "./qa-common";

const STATE = path.join(EVID, "07_logs", ".qa_storage_admin2.json");
const VIDEO = path.join(EVID, "06_capturas", "videos");
async function ctx(browser: Browser, w: number, h: number, video = false) {
  return browser.newContext({ viewport: { width: w, height: h }, storageState: STATE, ...(video ? { recordVideo: { dir: VIDEO, size: { width: w, height: h } } } : {}) });
}

test.describe.serial("UI/UX refinado", () => {
  test.beforeAll(async ({ browser }) => {
    const c = await browser.newContext();
    const p = await c.newPage();
    await login(p, "admin@nexus.local");
    await c.storageState({ path: STATE });
    await c.close();
  });
  test.afterAll(async () => { (await import("node:fs")).rmSync(STATE, { force: true }); });

  test("UX_C alturas bajas, apaisado y submenús abiertos", async ({ browser }) => {
    const out: unknown[] = [];
    for (const { w, h } of [{ w: 440, h: 956 }, { w: 375, h: 667 }, { w: 360, h: 560 }, { w: 956, h: 440 }, { w: 740, h: 360 }]) {
      const c = await ctx(browser, w, h, w === 956);
      const p = await c.newPage();
      await p.goto("/ordenes/todas/listado");
      await p.getByRole("button", { name: "Abrir menú" }).click();
      await p.waitForTimeout(400);
      for (const name of ["Órdenes", "Inventario", "Clientes", "Configuración"]) {
        const b = p.locator(".sidebar-nav .nav-link", { hasText: name }).first();
        if ((await b.getAttribute("aria-expanded")) === "false") await b.click();
      }
      const nav = await p.locator(".sidebar-nav").evaluate((e) => ({ scrollH: e.scrollHeight, clientH: e.clientHeight }));
      const trigger = p.getByRole("button", { name: "Menú de usuario" });
      const tbox = await trigger.boundingBox();
      await trigger.click();
      const pop = p.locator(".user-popover");
      await expect(pop).toBeVisible();
      await p.waitForTimeout(300);
      const box = await pop.boundingBox();
      const opts = await pop.locator("button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, Math.max(0, Math.min(r.top + r.height / 2, window.innerHeight - 1))); return { texto: (e.textContent || "").trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), dentroViewport: r.top >= 0 && r.bottom <= window.innerHeight, clicable: !!el && (el === e || e.contains(el)) }; }));
      const sb = await p.locator(".sidebar").evaluate((e) => { const s = getComputedStyle(e); return { transform: s.transform, alto: Math.round(e.getBoundingClientRect().height) }; });
      await shot(p, "UX_C", `R_menu_perfil_${w}x${h}`);
      // ¿Se cierra con Escape? ¿Se puede volver a ver al usuario?
      await p.keyboard.press("Escape");
      await p.waitForTimeout(300);
      const closedByEsc = !(await pop.isVisible());
      out.push({ viewport: `${w}x${h}`, nav, usuario: tbox && { top: Math.round(tbox.y), bottom: Math.round(tbox.y + tbox.height) }, menu: box && { top: Math.round(box.y), bottom: Math.round(box.y + box.height), x: Math.round(box.x), w: Math.round(box.width) }, tapaAlUsuario: !!(box && tbox && box.y < tbox.y + tbox.height && box.y + box.height > tbox.y), opciones: opts, sidebar: sb, cierraConEscape: closedByEsc });
      await c.close();
    }
    note("UX_C", "refinado: alturas bajas, apaisado y submenús", out);
  });

  test("UX_D rueda sobre el contenido interno del panel", async ({ browser }) => {
    const out: unknown[] = [];
    for (const { w, h } of [{ w: 1366, h: 768 }, { w: 1280, h: 720 }, { w: 1440, h: 900 }]) {
      const c = await ctx(browser, w, h, w === 1280);
      const p = await c.newPage();
      await p.goto("/ordenes/todas/listado?limit=50&q=48257769227");
      await p.locator(".order-number").first().click();
      const inner = p.locator(".orders-detail-panel .order-detail-content");
      await expect(inner).toBeVisible();
      await p.waitForTimeout(800);
      const ib = (await inner.boundingBox())!;
      const read = () => p.evaluate(() => { const i = document.querySelector(".orders-detail-panel .order-detail-content") as HTMLElement; return { pageY: Math.round(window.scrollY), innerTop: Math.round(i.scrollTop), innerMax: i.scrollHeight - i.clientHeight, overscroll: getComputedStyle(i).overscrollBehaviorY }; });
      const m0 = await read();
      const x = ib.x + ib.width / 2, y = ib.y + Math.min(60, ib.height / 2);
      const under = await p.evaluate(([px, py]) => { let el = document.elementFromPoint(px, py) as HTMLElement | null; const chain: string[] = []; while (el && chain.length < 6) { const s = getComputedStyle(el); chain.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} oy=${s.overflowY}`); el = el.parentElement; } return chain; }, [x, y]);
      await p.mouse.move(x, y);
      const steps: unknown[] = [];
      for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 200); await p.waitForTimeout(150); steps.push(await read()); }
      await shot(p, "UX_D", `R_rueda_sobre_contenido_${w}x${h}`);
      const bottomText = await inner.evaluate((e) => { const r = e.getBoundingClientRect(); const s = [...e.querySelectorAll("h3")].map((h) => ({ t: h.textContent?.trim(), visible: h.getBoundingClientRect().top < r.bottom && h.getBoundingClientRect().bottom > r.top })); return s; });
      // Cursor fuera del panel: ¿la página sigue respondiendo?
      await p.mouse.move(Math.max(40, ib.x - 300), y);
      await p.mouse.wheel(0, 600);
      await p.waitForTimeout(300);
      const outside = await read();
      out.push({ viewport: `${w}x${h}`, inicio: m0, elementosBajoCursor: under, pasosRuedaSobreContenido: steps, seccionesVisiblesAlFinal: bottomText, ruedaFueraDelPanel: outside });
      await c.close();
    }
    note("UX_D", "refinado: rueda sobre el contenido interno", out);
  });
});
