// ADM_10, ADM_20, LOG_20, LOG_50, ADM_30 (usuarios). Crea usuarios QA nuevos: no cambia las
// contraseñas de los usuarios de prueba. Las contraseñas se enmascaran y no se registran.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "../../../frontend-web/node_modules/@playwright/test";
import { call, coreApi, EVID, login, MAILPIT, note, ordersApi, shot, stamp } from "./qa-common";

const S = stamp();
const JEFE_EMAIL = `qa.jefe.${S}@nexus.local`;
const BODEGA_USER = `qa.bodega.${S}`;
const NEW_PASS = process.env.QA_NEW_PASS!; // la entrega el shell (8+, mayúscula, dígito); no se registra
const SHARED = path.join(EVID, "07_logs", "qa_usuarios_creados.json");

type Msg = { ID: string; Subject: string; Created: string };
async function mails(to: string): Promise<Msg[]> {
  const r = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  return ((await r.json()) as { messages?: Msg[] }).messages ?? [];
}
async function mailLink(id: string) {
  const r = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  const m = (await r.json()) as { Text: string; HTML: string };
  const link = (m.HTML || m.Text).match(/https?:\/\/[^"'\s<>]+login-actions\/action-token[^"'\s<>]+/)?.[0];
  return link?.replace(/&amp;/g, "&");
}
async function waitMail(to: string, subject: RegExp, after = 0) {
  for (let i = 0; i < 30; i++) {
    const found = (await mails(to)).filter((m) => subject.test(m.Subject) && Date.parse(m.Created) >= after);
    if (found.length) return found[0];
    await new Promise((r) => setTimeout(r, 1000));
  }
  return undefined;
}
async function setPassword(page: Page) {
  await expect(page.locator("#kc-passwd-update-form")).toBeVisible({ timeout: 30_000 });
  await page.fill("#password-new", NEW_PASS);
  await page.fill("#password-confirm", NEW_PASS);
  await page.locator('#kc-passwd-update-form button[type="submit"]').first().click();
}
const sidebar = (page: Page) => page.locator(".sidebar");
async function kcLogin(page: Page, user: string, pass: string) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL((u) => /\/auth\/realms\//.test(u.href) || u.pathname === "/", { timeout: 60_000 });
  if (await page.locator("#kc-form-login").waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)) {
    await page.fill("#username", user);
    await page.fill("#password", pass);
    await page.locator("#kc-login").click();
  }
  return sidebar(page).waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
}

test.describe.serial("Administración de usuarios", () => {
  test("ADM_10 alta de usuario Jefe con correo", async ({ page }) => {
    const t0 = Date.now();
    await login(page, "admin@nexus.local");
    await page.goto("/configuracion/usuarios");
    await page.getByRole("button", { name: "Nuevo perfil" }).click();
    const modal = page.locator(".form-modal");
    await modal.getByLabel("Nombre completo *").fill(`QA Jefe ${S}`);
    await modal.getByLabel("Correo *").fill(JEFE_EMAIL);
    await modal.getByLabel("Rol *").selectOption("jefe_operaciones");
    const perms = await modal.locator("fieldset .checkbox-row").allInnerTexts();
    await modal.getByLabel("Despacho").check().catch(() => undefined);
    await shot(page, "ADM_10", "01_nuevo_perfil_jefe");
    await modal.getByRole("button", { name: "Crear perfil" }).click();
    const panel = page.locator(".clients-panel");
    await expect(panel).toContainText(`QA Jefe ${S}`, { timeout: 30_000 });
    await shot(page, "ADM_10", "02_perfil_creado", true);
    const mail = await waitMail(JEFE_EMAIL, /.*/, t0 - 5000);
    const link = mail && (await mailLink(mail.ID));
    // Registro de acciones (Usuarios)
    const activity = await call(await ordersApi("admin@nexus.local"), "ADM_10", "registro_acciones_usuarios", "GET", `/v1/activity?module=users&q=${encodeURIComponent(`QA Jefe ${S}`)}&limit=20`);
    const profiles = await call(await coreApi("admin@nexus.local"), "ADM_10", "perfil_en_core", "GET", `/v1/profiles?scope=internal&q=${encodeURIComponent(JEFE_EMAIL)}`);
    // El usuario define su contraseña desde el enlace del correo y entra al Home de Jefe.
    let home = false;
    if (link) {
      await page.context().clearCookies();
      await page.goto(link);
      await page.locator('a, button', { hasText: /continuar|aquí|click/i }).first().click({ timeout: 5000 }).catch(() => undefined);
      await setPassword(page);
      await page.waitForLoadState("networkidle");
      await shot(page, "ADM_10", "03a_tras_definir_contrasena");
      home = await kcLogin(page, JEFE_EMAIL, NEW_PASS);
      await shot(page, "ADM_10", "03_nuevo_jefe_en_home");
    }
    note("ADM_10", "alta jefe", { permisosOfrecidos: perms, correo: mail ? { asunto: mail.Subject, creado: mail.Created } : null, enlaceEnCorreo: !!link, ingresoTrasDefinirContrasena: home, registro: activity.status, items: (activity.body as { items?: unknown[] }).items?.length ?? null, perfilCore: profiles.status });
    writeFileSync(SHARED, JSON.stringify({ jefeEmail: JEFE_EMAIL, bodegaUser: BODEGA_USER, stamp: S }, null, 2));
    expect(mail).toBeTruthy();
    expect(home).toBe(true);
  });

  test("LOG_50 recuperar contraseña (enlace de un solo uso)", async ({ page }) => {
    const t0 = Date.now();
    await page.goto("/login");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await page.fill("#username", JEFE_EMAIL);
    await shot(page, "LOG_50", "01_olvide_contrasena");
    await page.locator('#kc-reset-password-form button[type="submit"]').first().click();
    await page.waitForLoadState("networkidle");
    await shot(page, "LOG_50", "02_aviso_correo_enviado");
    const mail = await waitMail(JEFE_EMAIL, /.*/, t0 - 1000);
    const detail = mail ? await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}`)).json() as { From: { Address: string }; Text: string } : null;
    const link = mail && (await mailLink(mail.ID));
    const containsPassword = detail ? detail.Text.includes(NEW_PASS) : null;
    await page.context().clearCookies();
    await page.goto(link!);
    await page.locator('a, button', { hasText: /continuar|aquí|click/i }).first().click({ timeout: 5000 }).catch(() => undefined);
    await setPassword(page);
    const okUrl = page.url();
    await shot(page, "LOG_50", "03_contrasena_nueva_definida");
    // Reutilizar el mismo enlace
    await page.context().clearCookies();
    await page.goto(link!);
    await page.waitForLoadState("networkidle");
    const reuse = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400);
    const formAgain = await page.locator("#kc-passwd-update-form").isVisible().catch(() => false);
    await shot(page, "LOG_50", "04_enlace_reutilizado");
    note("LOG_50", "recuperación", { asunto: mail?.Subject, remitente: detail?.From?.Address, correoIncluyeContrasena: containsPassword, enlaceUnSoloUso: !formAgain, textoAlReutilizar: reuse, urlTrasDefinir: okUrl });
    expect(mail).toBeTruthy();
    expect(formAgain).toBe(false);
  });

  test("ADM_20 + LOG_20 usuario de Empaque sin correo, ingreso por nombre de usuario y restablecimiento", async ({ browser }) => {
    const admin = await browser.newPage();
    await login(admin, "admin@nexus.local");
    await admin.goto("/configuracion/usuarios");
    await admin.getByRole("button", { name: "Nuevo perfil" }).click();
    const modal = admin.locator(".form-modal");
    await modal.getByLabel("Nombre completo *").fill(`QA Bodega ${S}`);
    await modal.getByLabel("Rol *").selectOption("empaque");
    await modal.getByLabel("Usuario sin correo").check();
    await modal.getByLabel("Nombre de usuario *").fill(BODEGA_USER);
    await shot(admin, "ADM_20", "01_nuevo_perfil_sin_correo");
    await modal.getByRole("button", { name: "Crear perfil" }).click();
    const temp = admin.locator(".form-modal").filter({ hasText: "Contraseña temporal" });
    await expect(temp.locator("code")).not.toBeEmpty();
    const tempPass = (await temp.locator("code").innerText()).trim();
    await admin.screenshot({ path: path.join(EVID, "06_capturas", "ADM_20_02_contrasena_temporal_enmascarada.png"), mask: [temp.locator("code")] });
    await temp.getByRole("button", { name: "Listo" }).click();

    // LOG_20: ingreso con nombre de usuario (sin correo) y cambio obligatorio de la temporal.
    const user = await browser.newPage();
    await user.goto("/login");
    await user.getByRole("button", { name: "Ingresar" }).click();
    await user.fill("#username", BODEGA_USER);
    await user.fill("#password", tempPass);
    await shot(user, "LOG_20", "01_correo_o_usuario_con_nombre_de_usuario");
    await user.locator("#kc-login").click();
    await setPassword(user);
    const homeOk = await sidebar(user).waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
    const who = homeOk ? (await user.locator(".sidebar-user-trigger").innerText()).replace(/\s+/g, " ") : "";
    await shot(user, "LOG_20", "02_home_empaque");
    await user.close();

    // ADM_20: el Administrador restablece la contraseña y el usuario vuelve a entrar.
    await admin.locator(".clients-panel").getByRole("button", { name: "Restablecer contraseña" }).click();
    await admin.locator(".form-modal, .modal").last().getByRole("button", { name: /Restablecer|Continuar|Confirmar/ }).last().click();
    const temp2 = admin.locator(".form-modal").filter({ hasText: "Contraseña temporal" });
    await expect(temp2.locator("code")).not.toBeEmpty();
    const tempPass2 = (await temp2.locator("code").innerText()).trim();
    await admin.screenshot({ path: path.join(EVID, "06_capturas", "ADM_20_03_restablecer_enmascarada.png"), mask: [temp2.locator("code")] });
    await temp2.getByRole("button", { name: "Listo" }).click();
    const again = await browser.newPage();
    await again.goto("/login");
    await again.getByRole("button", { name: "Ingresar" }).click();
    await again.fill("#username", BODEGA_USER);
    await again.fill("#password", tempPass2);
    await again.locator("#kc-login").click();
    await setPassword(again);
    const homeAgain = await sidebar(again).waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
    await shot(again, "ADM_20", "04_ingreso_tras_restablecer");
    await again.close();
    const profiles = await call(await coreApi("admin@nexus.local"), "ADM_20", "perfil_sin_correo_core", "GET", `/v1/profiles?scope=internal&q=${encodeURIComponent(BODEGA_USER)}`);
    note("LOG_20", "ingreso con nombre de usuario", { usuario: BODEGA_USER, home: homeOk, menuUsuario: who });
    note("ADM_20", "alta sin correo y restablecimiento", { usuario: BODEGA_USER, temporalMostrada: tempPass.length > 0, distintaTrasRestablecer: tempPass !== tempPass2, ingresoTrasRestablecer: homeAgain, perfil: profiles.body });
    await admin.close();
    expect(homeOk).toBe(true);
    expect(who).toContain("Empaque");
    expect(homeAgain).toBe(true);
  });

  test("ADM_30 cambio de perfil sin facultad (Jefe por API)", async () => {
    const jefe = await coreApi("jefe@nexus.local");
    const me = await call(jefe, "ADM_30", "jefe_auth_me", "GET", "/v1/auth/me");
    const id = (me.body as { id: number }).id;
    const p1 = await call(jefe, "ADM_30", "jefe_patch_propio_rol_profiles", "PATCH", `/v1/profiles/${id}?scope=internal`, { role: "admin", permissions: ["gestionar_perfiles"] });
    const p2 = await call(jefe, "ADM_30", "jefe_patch_propio_rol_users", "PATCH", `/v1/users/${id}`, { role: "admin", permissions: ["gestionar_perfiles"] });
    const after = await call(jefe, "ADM_30", "jefe_auth_me_despues", "GET", "/v1/auth/me");
    note("ADM_30", "jefe intenta cambiar su perfil", { profiles: p1.status, users: p2.status, rolDespues: (after.body as { role: string }).role, permisosDespues: (after.body as { permissions: string[] }).permissions });
    expect(p1.status).toBe(403);
    expect(p2.status).toBe(403);
    expect((after.body as { role: string }).role).toBe("jefe_operaciones");
  });
});
