// Set-Cookie de Keycloak durante login y logout reales. NO guarda valores: solo forma y atributos.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
const users = JSON.parse(readFileSync("../infrastructure/keycloak/dev-users/nexuswst-users-0.json", "utf8")).users;
const pw = (e) => users.find((u) => u.username === e).credentials[0].value;
const shape = (v) => {
  if (!v) return "vacío (borrado)";
  if (/^eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(v)) { const h = JSON.parse(Buffer.from(v.split(".")[0], "base64url").toString()); return `JWS firmado (alg ${h.alg}), ${v.length} car.`; }
  if (v.split(".").length === 5) return `JWE cifrado (5 partes), ${v.length} car.`;
  if (/^[\w-]+\/[\w-]+\/[\w-]+$/.test(v)) return `realm/usuario/sesión-hash (3 segmentos), ${v.length} car.`;
  if (/^[\w-]{20,}$/.test(v)) return `identificador/hash opaco, ${v.length} car.`;
  return `otro formato, ${v.length} car.`;
};
const out = [];
const b = await chromium.launch({ channel: "chrome", headless: true });
const p = await (await b.newContext()).newPage();
p.on("response", async (r) => {
  if (!r.url().includes("/auth/")) return;
  for (const h of (await r.headersArray()).filter((x) => x.name.toLowerCase() === "set-cookie")) {
    for (const line of h.value.split("\n")) {
      const [nv, ...attrs] = line.split(";").map((s) => s.trim());
      const i = nv.indexOf("="); const name = nv.slice(0, i); const val = nv.slice(i + 1);
      out.push({ endpoint: r.url().replace(/\?.*/, "").replace("http://localhost", ""), cookie: name, valor: shape(val), atributos: attrs.filter((a) => !/^version=/i.test(a)).join("; ") });
    }
  }
});
for (let i = 0; i < 3; i++) { await p.goto("http://localhost/login"); await p.waitForLoadState("networkidle").catch(() => {}); await p.getByRole("button", { name: "Ingresar" }).click(); if (await p.waitForURL(/\/auth\/realms\//, { timeout: 30000 }).then(() => true, () => false)) break; }
await p.fill('input[name="username"]', "jefe@nexus.local"); await p.fill('input[name="password"]', pw("jefe@nexus.local"));
await p.locator("#kc-form-login button[type=submit]").first().click();
await p.locator(".sidebar").waitFor({ timeout: 90000 });
await p.locator(".sidebar-user-trigger").click(); await p.getByRole("button", { name: "Cerrar sesión" }).first().click();
await p.waitForURL(/\/login/, { timeout: 60000 }); await p.waitForTimeout(1500);
writeFileSync(process.argv[2], JSON.stringify({ fecha: new Date().toISOString(), nota: "Valores omitidos; solo forma y atributos. Entorno http://localhost.", setCookie: out }, null, 2));
const m = {}; for (const o of out) { const k = `${o.endpoint.split("/").slice(-1)[0]} | ${o.cookie} | ${o.valor} | ${o.atributos}`; m[k] = 1; }
console.log(Object.keys(m).join("\n"));
await b.close();
