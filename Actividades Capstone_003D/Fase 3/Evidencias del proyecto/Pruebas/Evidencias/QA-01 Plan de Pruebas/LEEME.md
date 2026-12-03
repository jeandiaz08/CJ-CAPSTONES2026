# Evidencias — ejecución del plan de pruebas NexusWST (01/02-12-2026)

Planilla ejecutada: `test/docs/Planilla básica plan de pruebas v1.0 - EJECUTADA 2026-12-02.xlsx` (copia del original: `… v1.0 (1) - copia original.xlsx`).
Cada caso de la planilla indica en la columna «Evidencia» las rutas relativas a esta carpeta.

| Carpeta | Contenido |
|---|---|
| `01_go_test/` | Salida original de `go test -v ./...` de Core y Orders (PostgreSQL contra copia aislada) y de las pruebas de ticket WS con Redis. |
| `02_vitest/` | Salida original de `vitest run --reporter=verbose` (17 archivos, 124 pruebas). |
| `03_playwright/` | Reportes HTML, JSON, consola, capturas y contexto de error de cada corrida. `e2e_repo*` = specs del repositorio; `qa_*` = scripts de ejecución manual asistida (`test/qa/specs`). |
| `04_http/` | Peticiones y respuestas HTTP (`<CASO>_<detalle>.json`) y archivos descargados (Excel, plantillas). Sin tokens. |
| `05_bd/` | Consultas de solo lectura a PostgreSQL (`<CASO>_….txt`). |
| `06_capturas/` | Capturas reales del navegador (`<CASO>_<nn>_<detalle>.png`); `videos/` con grabaciones `.webm` de UX_C y UX_D (sesión ya iniciada, sin pantalla de acceso). |
| `07_logs/` | `qa_manual_observaciones.jsonl` (cada hecho verificado, con caso y hora), entorno y datos de prueba, ejecución de VAL_30. |

## Resultados

| Suite | Resultado |
|---|---|
| Go Core | 58 aprobadas, 0 fallidas |
| Go Orders | 85 aprobadas, 1 fallida por precondición de datos (`TestPackageCountAndManifest`: «seed must include empty packages and manifests») y 3 saltadas sin Redis; esas 3 se ejecutaron aparte con Redis (base 15) y pasaron (`go_test_orders_ws_redis.txt`, 4/4) |
| Vitest | 124/124 aprobadas |
| E2E repositorio (sin recargar seed) | Corrida completa: 60 aprobadas, 4 fallidas, 14 sin ejecutar. Reejecución: 10 aprobadas, 2 fallidas, 6 sin ejecutar (las de `retiro.spec` dependen de su «Fase 1» con el seed recién cargado). |
| Scripts QA (`test/qa/specs`) | Ver `03_playwright/qa_*`; los resultados por caso están en la planilla. |

Fallos E2E sin defecto del producto (dependen del estado de los datos o de la fecha): `registro.spec` «la regla manda…» (más de 1500 órdenes de volumen en la bandeja), `retiro.spec` Fase 1 (#48257769228 ya tiene la etiqueta), `registro.spec` «N° de orden…» (las acciones del seed tienen más de 7 días). Las dos fallas de login intermitente se registraron como DEF-PLN-050.

## Revisión 02-12-2026

| Tema | Resultado | Evidencia |
|---|---|---|
| ASG_20 y ASG_40 | Aprobados con la ventana de operación abierta temporalmente desde la UI (Jefe) y restaurada | `03_playwright/qa_18*_asg_ventana`, `06_capturas/ASG_*`, `04_http/ASG_*`, `05_bd/ASG_ventana_*.txt` |
| NAV_70 | Aprobado en Chrome 158, Edge 158 y Firefox 141 (build de Playwright) | `03_playwright/qa_15_nav70_firefox`, `06_capturas/NAV_70_firefox_*` |
| LOG_60 | Aprobado con el criterio actualizado (botón deshabilitado intencional); autenticación real con Microsoft **no verificada** | `06_capturas/LOG_60_*` |
| DEF-PLN-070 | Descartado (comportamiento intencional, sin credenciales de Entra ID) | hoja «Defectos», columna I |
| UI/UX (UX_A–UX_D) | A y B confirmados, C confirmado en parte, D intencional | hoja «Exploratorias y observaciones», `03_playwright/qa_16*`, `qa_17*`, `06_capturas/UX_*`, `06_capturas/videos/` |
| OBS_01: restaurar «Inicio de operación» desde la UI | No reproducido: la UI restaura bien; el fallo se debió al script de prueba. No se registra defecto | `03_playwright/qa_19_restaurar_inicio`, `06_capturas/ASG_00_R*.png` |
| OBS_02: órdenes de días anteriores «Fuera de corte» | Observación pendiente de validar la regla de negocio | `04_http/ASG_40_fuera_de_corte_por_courier.json` |

Identificadores: los defectos del plan general usan `DEF-PLN-NNN` (DEF_010 → DEF-PLN-010 … DEF_080 → DEF-PLN-080). Los nuevos siguen desde DEF-PLN-090 (DEF-PLN-090, -100 y -110). Los de rendimiento y seguridad se identifican aparte.

Totales tras la revisión: 77 casos · 72 aprobados · 5 fallidos · 0 bloqueados · 0 en espera. Defectos: 11 registrados, 10 abiertos y 1 descartado.

Detalle de los cambios en el entorno durante la revisión: `07_logs/entorno_y_datos_de_prueba.md` (sección «Revisión 02-12-2026»).

## Cómo reproducir

```bash
# desde frontend-web; nunca con la config del repo (recarga el seed)
E2E_SKIP_SEED=1 npx playwright test -c ../test/qa/playwright.qa.config.ts                                  # specs del repo
E2E_SKIP_SEED=1 QA_SUITE=qa_manual QA_RUN=<carpeta> npx playwright test -c ../test/qa/playwright.qa.config.ts <spec>
node ../test/qa/api.mjs <usuario> <core|orders> <MÉTODO> <ruta> [json] [--save CASO_nombre]               # verificaciones HTTP
python ../test/qa/actualizar_planilla.py                                                                   # regenera la planilla
```
Los scripts 03 y 04 necesitan `QA_NEW_PASS` (contraseña de los usuarios QA, solo en memoria).
