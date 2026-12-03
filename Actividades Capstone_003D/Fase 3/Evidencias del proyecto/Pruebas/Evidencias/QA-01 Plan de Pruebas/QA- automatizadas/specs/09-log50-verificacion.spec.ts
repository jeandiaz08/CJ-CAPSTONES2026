// LOG_50 (verificación): la contraseña definida con el enlace de recuperación es la que vale y el enlace no se reutiliza.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { EVID, MAILPIT, note, shot } from "./qa-common";

const created = JSON.parse(readFileSync(path.join(EVID, "07_logs", "qa_usuarios_creados.json"), "utf8")) as { jefeEmail: string };
const P2 = `${process.env.QA_NEW_PASS!}R2`; // distinta de la anterior; solo en memoria

async function lastLink(to: string, after: number) {
  for (let i = 0; i < 30; i++) {
    const r = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json() as { messages?: { ID: string; Created: string }[] };
    const m = (r.messages ?? []).find((x) => Date.parse(x.Created) >= after);
    if (m) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json() as { HTML: string; Text: string };
      return (full.HTML || full.Text).match(/https?:\/\/[^"'\s<>]+login-actions\/action-token[^"'\s<>]+/)?.[0]?.replace(/&amp;/g, "&");
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
  return undefined;
}
async function kcLogin(page: Page, user: string, pass: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL((u) => /\/auth\/realms\//.test(u.href) || u.pathname === "/", { timeout: 60_000 });
  if (await page.locator("#kc-form-login").waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)) {
    await page.fill("#username", user);
    await page.fill("#password", pass);
    await page.locator("#kc-login").click();
  }
  return page.locator(".sidebar").waitFor({ timeout: 45_000 }).then(() => true).catch(() => false);
}

test("LOG_50 verificación: nueva contraseña por enlace, ingreso con ella y enlace de un solo uso", async ({ browser }) => {
  const t0 = Date.now() - 2000;
  const page = await (await browser.newContext()).newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
  await page.fill("#username", created.jefeEmail);
  await page.locator('#kc-reset-password-form button[type="submit"]').first().click();
  await expect(page.getByText("Revisa tu correo")).toBeVisible();
  const link = await lastLink(created.jefeEmail, t0);
  await page.context().clearCookies();
  await page.goto(link!);
  await page.locator("a, button", { hasText: /continuar|aquí|click/i }).first().click({ timeout: 5000 }).catch(() => undefined);
  await expect(page.locator("#kc-passwd-update-form")).toBeVisible();
  await page.fill("#password-new", P2);
  await page.fill("#password-confirm", P2);
  await page.locator('#kc-passwd-update-form button[type="submit"]').first().click();
  await page.waitForURL((u) => !/required-action|action-token/.test(u.href), { timeout: 30_000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle");
  await shot(page, "LOG_50", "05_resultado_tras_definir");
  const afterSet = page.url().replace(/[?#].*$/, "");
  await page.context().clearCookies();
  const withNew = await kcLogin(page, created.jefeEmail, P2);
  await shot(page, "LOG_50", "06_ingreso_con_nueva_contrasena");
  await page.context().clearCookies();
  await page.goto(link!);
  await page.waitForLoadState("networkidle");
  const reuse = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  await shot(page, "LOG_50", "07_reutilizar_enlace");
  note("LOG_50", "verificación estricta", { urlTrasDefinir: afterSet, ingresoConNuevaContrasena: withNew, reutilizacion: reuse.includes("caducada") ? "Acción caducada" : reuse.slice(0, 200) });
  expect(withNew).toBe(true);
  expect(reuse).toContain("caducada");
});
