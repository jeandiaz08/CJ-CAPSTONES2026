// Configuración QA para la ejecución del plan de pruebas (01-12-2026).
// Reutiliza las specs existentes de frontend-web/e2e SIN globalSetup: no recarga el seed ni toca
// la base más allá de lo que hace cada prueba. Guarda capturas, trazas y reportes como evidencia.
// Uso (desde frontend-web):  E2E_SKIP_SEED=1 npx playwright test -c ../test/qa/playwright.qa.config.ts
import path from "node:path";

const EVID = path.resolve(__dirname, "..", "evidencias", "plan_pruebas_2026-12-01", "03_playwright");
const SUITE = process.env.QA_SUITE ?? "e2e_repo"; // e2e_repo (specs del repo) | qa_manual (specs de test/qa)
const RUN = process.env.QA_RUN ?? SUITE; // carpeta de la corrida (p. ej. e2e_repo_reejecucion)

export default {
  testDir: SUITE === "qa_manual" ? path.resolve(__dirname, "specs") : path.resolve(__dirname, "..", "..", "frontend-web", "e2e"),
  // Sin globalSetup a propósito: la config del repo recarga el seed y la tarea lo prohíbe.
  timeout: 180_000,
  workers: 1,
  outputDir: path.join(EVID, RUN, "test-results"),
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(EVID, RUN, "html-report"), open: "never" }],
    ["json", { outputFile: path.join(EVID, RUN, "resultados.json") }],
  ],
  use: {
    baseURL: process.env.E2E_BASE ?? "http://localhost",
    // E2E_BROWSER=firefox usa el Firefox de Playwright (sin canal); si no, el Chrome/Edge instalado.
    ...(process.env.E2E_BROWSER === "firefox" ? { browserName: "firefox" as const } : { channel: process.env.E2E_CHANNEL ?? "chrome" }),
    headless: true,
    screenshot: "on",
    trace: "off", // las trazas guardan contraseñas escritas y cookies: no se generan
  },
};
