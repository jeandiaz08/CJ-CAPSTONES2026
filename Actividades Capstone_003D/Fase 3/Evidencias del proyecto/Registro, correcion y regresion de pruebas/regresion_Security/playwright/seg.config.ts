// Configuración de la regresión de seguridad (02-12-2026). Sin globalSetup: no recarga el seed.
// Uso (desde frontend-web): npx playwright test -c ../test/Security/regresion_2026-12-02/playwright/seg.config.ts
import path from "node:path";

const OUT = path.resolve(__dirname, "..", process.env.SEG_OUT ?? "03_pruebas", "playwright");

export default {
  testDir: __dirname,
  timeout: 180_000,
  workers: 1,
  outputDir: path.join(OUT, "test-results"),
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(OUT, "html-report"), open: "never" }],
    ["json", { outputFile: path.join(OUT, "resultados.json") }],
  ],
  use: {
    baseURL: process.env.E2E_BASE ?? "http://localhost",
    channel: process.env.E2E_CHANNEL ?? "chrome",
    headless: true,
    screenshot: "only-on-failure",
    trace: "off", // las trazas guardarían contraseñas escritas y cookies
  },
};
