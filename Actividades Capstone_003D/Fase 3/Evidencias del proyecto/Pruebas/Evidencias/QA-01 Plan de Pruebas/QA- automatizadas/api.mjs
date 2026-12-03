// CLI de verificación HTTP para la ejecución QA (solo entorno local de desarrollo).
// Uso: node test/qa/api.mjs <usuario> <core|orders> <MÉTODO> <ruta> [json] [--save CASO_nombre] [--out archivo]
// Obtiene un token del usuario de prueba de Keycloak (direct grant de desarrollo) y nunca lo imprime.
// --save guarda petición y respuesta en evidencias/04_http/<CASO_nombre>.json. --out guarda el cuerpo binario.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "..", "..");
const BASE = process.env.E2E_BASE ?? "http://localhost";
const HTTP = path.join(ROOT, "test", "evidencias", "plan_pruebas_2026-12-01", "04_http");

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const save = flag("--save");
const out = flag("--out");
const [user, service, method, route, json] = args;

const users = JSON.parse(readFileSync(path.join(ROOT, "infrastructure", "keycloak", "dev-users", "nexuswst-users-0.json"), "utf8")).users;
const pass = process.env.QA_PASSWORD ?? users.find((u) => u.username === user)?.credentials[0].value;
if (!pass) throw new Error(`usuario sin contraseña conocida: ${user}`);

const tok = await fetch(`${BASE}/auth/realms/nexuswst/protocol/openid-connect/token`, {
  method: "POST",
  body: new URLSearchParams({ grant_type: "password", client_id: "nexus-web", username: user, password: pass }),
});
const tokBody = await tok.json();
if (!tokBody.access_token) { console.log(JSON.stringify({ tokenStatus: tok.status, error: tokBody.error, error_description: tokBody.error_description })); process.exit(2); }

const res = await fetch(`${BASE}/api/${service}${route}`, {
  method,
  headers: { Authorization: `Bearer ${tokBody.access_token}`, ...(json ? { "Content-Type": "application/json" } : {}) },
  body: json,
});
const type = res.headers.get("content-type") ?? "";
let body;
if (out) { writeFileSync(out, Buffer.from(await res.arrayBuffer())); body = `(binario guardado en ${path.relative(ROOT, out)}, ${type})`; }
else { const text = await res.text(); try { body = JSON.parse(text); } catch { body = text.slice(0, 2000); } }
const result = { status: res.status, contentType: type, body };
if (save) {
  mkdirSync(HTTP, { recursive: true });
  writeFileSync(path.join(HTTP, `${save}.json`), JSON.stringify({ at: new Date().toISOString(), user, request: { method, path: `/api/${service}${route}`, body: json ? JSON.parse(json) : undefined }, response: result }, null, 2));
}
console.log(JSON.stringify(result, null, 1));
