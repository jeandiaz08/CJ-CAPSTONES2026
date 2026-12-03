// ING_60 (comprobación de punta a punta contra el endpoint local) y parte de ADM_80.
// Crea una integración «generic» de canal para Empresa Demo Uno, envía un webhook firmado (HMAC-SHA256),
// el mismo webhook repetido y uno sin firma. El secreto se usa solo en memoria y se redacta en la evidencia.
// Uso: node test/qa/ing60-webhook.mjs
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = process.env.E2E_BASE ?? "http://localhost";
const OUT = path.join(ROOT, "test", "evidencias", "plan_pruebas_2026-12-01", "04_http");
const users = JSON.parse(readFileSync(path.join(ROOT, "infrastructure", "keycloak", "dev-users", "nexuswst-users-0.json"), "utf8")).users;
const pass = (u) => users.find((x) => x.username === u).credentials[0].value;
const token = async (u) => (await (await fetch(`${BASE}/auth/realms/nexuswst/protocol/openid-connect/token`, { method: "POST", body: new URLSearchParams({ grant_type: "password", client_id: "nexus-web", username: u, password: pass(u) }) })).json()).access_token;
const redact = (o, secret) => JSON.parse(JSON.stringify(o).split(secret).join("[REDACTADO]"));
const log = [];

const admin = await token("admin@nexus.local");
const api = async (method, p, body) => {
  const r = await fetch(`${BASE}/api/orders${p}`, { method, headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const created = await api("POST", "/v1/integrations", { companyId: 1, provider: "generic", kind: "channel", channel: "generic", defaultCourier: "starken" });
const secret = created.body.secret;
const hook = created.body.webhookPath;
log.push({ paso: "crear integración (secreto visible una sola vez)", status: created.status, secretoPresente: !!secret, cuerpo: created.body });
if (!secret || !hook) { console.log(JSON.stringify(redact(log, secret || "§"), null, 1)); process.exit(1); }

const ref = `QA-WEB-${Date.now()}`;
const body = JSON.stringify({ externalRef: ref, recipientName: "QA ING_60 Webhook", addressLine: "Av. Providencia 1208", commune: "Providencia", items: [{ sku: "SKU-001", quantity: 1 }] });
const sig = createHmac("sha256", secret).update(body).digest("hex");
const send = async (headers) => { const r = await fetch(`${BASE}${hook}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body }); return { status: r.status, body: await r.text().then((t) => t.slice(0, 300)) }; };

log.push({ paso: "webhook con firma válida", ...(await send({ "X-Nexus-Signature": sig })) });
await new Promise((r) => setTimeout(r, 6000));
log.push({ paso: "mismo webhook repetido", ...(await send({ "X-Nexus-Signature": sig })) });
log.push({ paso: "webhook sin firma", ...(await send({})) });
log.push({ paso: "webhook con firma inválida", ...(await send({ "X-Nexus-Signature": "00".repeat(32) })) });
await new Promise((r) => setTimeout(r, 6000));
const orders = await api("GET", `/v1/orders?view=all&q=${encodeURIComponent(ref)}&limit=10`);
log.push({ paso: "órdenes con esa referencia", total: orders.body.total, ordenes: (orders.body.data ?? []).map((o) => ({ id: o.id, ref: o.externalRef, estado: o.status, origen: o.source, canal: o.channel })) });
const list = await api("GET", "/v1/integrations?limit=100");
const listed = JSON.stringify(list.body).includes(secret);
log.push({ paso: "ADM_80: el secreto no aparece en el listado", listado: list.status, secretoEnListado: listed });
const activity = await api("GET", "/v1/activity?limit=200");
log.push({ paso: "ADM_80: el secreto no aparece en el registro de acciones", registro: activity.status, secretoEnRegistro: JSON.stringify(activity.body).includes(secret) });

writeFileSync(path.join(OUT, "ING_60_webhook_punta_a_punta.json"), JSON.stringify(redact({ at: new Date().toISOString(), referencia: ref, pasos: log }, secret), null, 2));
console.log(JSON.stringify(redact(log.map((l) => ({ ...l, cuerpo: undefined })), secret), null, 1));
