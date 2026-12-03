// Utilidades de la ejecución QA del plan de pruebas (01-12-2026). Reutiliza login() y las APIs
// con Bearer de frontend-web/e2e/helpers.ts (usuarios de prueba de Keycloak, solo desarrollo).
// Nunca escribe contraseñas, cookies ni tokens en las evidencias.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "../../../frontend-web/node_modules/@playwright/test";

export { BASE, coreApi, login, mailSubjects, MAILPIT, ordersApi, password } from "../../../frontend-web/e2e/helpers";

export const EVID = path.resolve(__dirname, "..", "..", "evidencias", "plan_pruebas_2026-12-01");
const SHOTS = path.join(EVID, "06_capturas");
const HTTP = path.join(EVID, "04_http");
const LOG = path.join(EVID, "07_logs", "qa_manual_observaciones.jsonl");
mkdirSync(SHOTS, { recursive: true });
mkdirSync(HTTP, { recursive: true });
mkdirSync(path.dirname(LOG), { recursive: true });

// Captura real del navegador, con el id del caso al inicio del nombre.
export async function shot(page: Page, caseId: string, name: string, fullPage = false) {
  const file = path.join(SHOTS, `${caseId}_${name}.png`);
  await page.screenshot({ path: file, fullPage });
  return path.relative(EVID, file);
}

// Observación verificable (una línea JSON por hecho comprobado).
export function note(caseId: string, check: string, data: unknown) {
  appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), caseId, check, data }) + "\n");
}

// Respuesta HTTP guardada tal cual (status y cuerpo). Las respuestas de la API no traen tokens.
export function saveHttp(caseId: string, name: string, req: { method: string; path: string; body?: unknown }, res: { status: number; body: unknown }) {
  const file = path.join(HTTP, `${caseId}_${name}.json`);
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), request: req, response: res }, null, 2));
  return path.relative(EVID, file);
}

// Llamada a la API guardando la evidencia.
export async function call<T = unknown>(api: (m: string, p: string, b?: unknown) => Promise<{ status: number; body: T }>, caseId: string, name: string, method: string, p: string, body?: unknown) {
  const res = await api(method, p, body);
  saveHttp(caseId, name, { method, path: p, body: body instanceof FormData ? "(multipart)" : body }, res);
  return res;
}

// GET /v1/orders/{id} responde {order, events, packages}: devuelve la orden con sus bultos y eventos.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const det = (b: any) => ({ ...(b?.order ?? b), packages: b?.packages ?? b?.order?.packages, events: b?.events });

// Token de un usuario QA creado durante la ejecución (contraseña solo en memoria).
export async function apiAs(user: string, pass: string, service: "core" | "orders") {
  const { BASE: base } = await import("../../../frontend-web/e2e/helpers");
  const tok = await fetch(`${base}/auth/realms/nexuswst/protocol/openid-connect/token`, { method: "POST", body: new URLSearchParams({ grant_type: "password", client_id: "nexus-web", username: user, password: pass }) });
  const { access_token: token } = await tok.json();
  return async <T = unknown>(method: string, p: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const r = await fetch(`${base}/api/${service}${p}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as T };
  };
}

export const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(2, 12);
