# Evidencias — Fase 2: corrección de vulnerabilidades de seguridad (02-12-2026)

Proyecto NexusWST · WeStorage. Rama `jean_dev`, commit base `48c3b9e` (incluye la fusión de Cristopher hasta `3d0ab06`). Los cambios de código **no están commiteados**.
Ejecutado por Jean Carlos Diaz Perez, asistido por Claude Code. Todo se hizo contra el entorno local (`http://localhost`, Docker Compose de desarrollo). No se llamó a servicios externos de la aplicación ni a las API Mock.

Documentos actualizados:
- `test/docs/Pruebas seguridad NexusWST v1.1.xlsx` (v1.0 intacta; md5 en `04_logs/md5_v1.0_antes.txt`).
- `test/docs/Registro defectos NexusWST v1.0 (1).xlsx`: hoja nueva **Corrección de defectos** (las hojas históricas no cambian). Respaldos: `test/docs/Registro defectos NexusWST v1.0 (1) - respaldo antes Fase 2 seguridad.xlsx` y `04_logs/RESPALDO_Registro defectos …xlsx`.
- Ambos se generan con `generar_planillas_seguridad.py` (desde la v1.0 y el respaldo; se puede repetir) y se recalcularon con Excel 16.

> Nota: Excel guarda las listas desplegables entre hojas de «Corrección de defectos» como extensión x14. openpyxl no las lee y las borraría al guardar; si se edita con openpyxl, se vuelven a crear (el script lo hace).

## Resultado

| Auditoría | Antes | Después |
|---|---|---|
| npm audit (completo) | 18 paquetes: 5 críticos, 3 altos, 10 moderados | **0** |
| npm audit --omit=dev | 3: 1 crítico (next), 2 altos (Playwright) | **0** |
| govulncheck Core | 01-12 (go1.26.10): 4 alcanzables. Línea base 02-12 (go1.26.11): 3 alcanzables + 2 importados + 19 en módulos | **No vulnerabilities found** |
| govulncheck Orders | Igual que Core | **No vulnerabilities found** |
| ZAP pasivo | 18 tipos: 0 A / 6 M / 4 B / 8 I | Tras el frontend: 18 tipos (0/5/5/8). **Final, con la CSP de Keycloak: 16 tipos (0 A / 3 M / 5 B / 8 I).** Desaparecen «CSP no configurada», «Anti-clickjacking», «CSP Wildcard» y «CSP No Fallback»; nosniff solo en una ruta interna de next dev (ver `05_keycloak/…ZAP_resumen_comparativo_final.md`) |

| Defecto | Estado posterior | Corrección |
|---|---|---|
| DEF-SEG-01 CSP Keycloak | Cerrado | CSP del realm con default-src, form-action y base-uri (intervención autorizada); residual `'unsafe-inline'` |
| DEF-SEG-02 CSP ausente | Cerrado | `headers()` en `next.config.ts` (residual: `'unsafe-inline'`) |
| DEF-SEG-03 Anti-clickjacking | Cerrado | X-Frame-Options DENY + `frame-ancestors 'none'` |
| DEF-SEG-04 Cookies Keycloak | **Abrir** (riesgo residual) | Atributos fijados en el código de Keycloak e intencionales; no se modifican |
| DEF-SEG-05 nosniff | Cerrado | X-Content-Type-Options + Referrer-Policy |
| DEF-SEG-06 Next.js | Cerrado | next 16.3.8 → 16.4.6 |
| DEF-SEG-07 Playwright | Cerrado | 1.55.0 → 1.55.1 (aparecía en `--omit=dev` por ser peer opcional de next) |
| DEF-SEG-08 Dependencias de desarrollo | Cerrado | vitest 4.1.12, happy-dom 21.0.4, vite 6.4.6, cross-spawn 7.1.2, typescript-eslint 8.74.0, minimatch 11.0.10 |
| DEF-SEG-09 Go stdlib | Cerrado | `ARG GO_VERSION=1.26.11` fijado (la línea base ya usaba 1.26.11 por la etiqueta flotante) |
| DEF-SEG-10 x/text | Cerrado | v0.24.0 → v0.41.0 |
| DEF-SEG-11 pgx | Cerrado | v5.7.5 → v5.9.2 (también elimina x/crypto) |

Regresión: tsc 0 errores · lint 0 errores (1 advertencia que ya existía) · Vitest 126/126 · next build OK · Go Core 58/58 · Go Orders 100 aprobadas + 1 falla previa por datos (`TestPackageCountAndManifest`, falla igual con pgx 5.7.5) · Playwright SEGR 6/6 (también tras la CSP de Keycloak) · recorrido de Keycloak 12/12 · contenedores sanos · imágenes prod verificadas.

## Cierre: Keycloak (DEF-SEG-01 y DEF-SEG-04), intervención autorizada el 02-12-2026

Carpeta `05_keycloak/`:

| Archivo | Contenido |
|---|---|
| `realm_nexuswst_completo_ANTES.json`, `realm_browserSecurityHeaders_ANTES.json` / `_DESPUES.json` | Respaldo del realm en vivo antes del cambio (sin secretos; datos SMTP redactados) y estado posterior de las cabeceras |
| `REVERTIR.md`, `REVERTIR_realm_browserSecurityHeaders.json` | Cómo volver a la CSP anterior (realm en vivo y repositorio) |
| `DEF-SEG-01_csp_report_only_recorrido*.json` | Prueba en Report-Only: `style-src 'self'` rompía el tema (1.º); con `'unsafe-inline'`, 0 avisos (2.º) |
| `DEF-SEG-01_csp_aplicada_recorrido.json` | CSP aplicada: 12/12 pasos (login correcto/erróneo, recuperación, error, consola de cuenta, confirmación de logout, login/logout desde la app) sin violaciones |
| `keycloak-update_solo-cabeceras.txt` | Salida de `./scripts/keycloak-update.sh --solo-cabeceras` |
| `DEF-SEG-01_reproducibilidad_import_realm.txt` | Keycloak desechable que importa el JSON del repositorio con otro `KC_APP_URL`: la CSP se reproduce con su `form-action` |
| `DEF-SEG-01-04_cabeceras_http_final.txt` | Cabeceras finales (app, BFF, APIs y Keycloak) |
| `DEF-SEG-04_analisis_cookies_keycloak.md`, `DEF-SEG-04_set-cookie_keycloak_login_logout.json` | Finalidad, contenido (solo forma) y atributos de cada cookie; código de Keycloak (`CookieScope`) |
| `03_pruebas_final/` | Playwright SEGR 6/6 tras la CSP de Keycloak |
| `QA06_SEG01_Informe_OWASP_ZAP_final_keycloak_2026-12-02.html`, `DEF-SEG-01-04_ZAP_resumen_comparativo_final.md` | ZAP final (redactado) y comparación 01-12 → fase 1 → final |
| `kc_walk.mjs`, `kc_cookies.mjs`, `zap_walk.mjs` | Scripts de los recorridos (ejecutar copiándolos a `frontend-web/`) |

CSP aplicada (Keycloak): `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self' <APP_PUBLIC_URL>;`. `'unsafe-inline'` es necesario: Keycloakify inserta en línea un `kcContext` que cambia en cada petición, así que no admite hash, y Keycloak no emite nonce.

Persistencia:
- **Instalación nueva:** `infrastructure/keycloak/import/nexuswst-realm.json` (`browserSecurityHeaders`, con el marcador `${KC_APP_URL:http://localhost}`).
- **Realm ya creado (local o producción):** `./scripts/keycloak-update.sh` (paso 3/3) o `./scripts/keycloak-update.sh --solo-cabeceras`, que toma `APP_PUBLIC_URL` del `.env`.

Observación: la consola de cuenta de Keycloak (no usada por NexusWST) no puede encuadrar `http://localhost/` por el `X-Frame-Options: DENY` del frontend (RES-10).

## Carpetas

| Carpeta / archivo | Contenido |
|---|---|
| `01_antes/` | Línea base del 02-12 **antes de cualquier cambio**: estado Git y contenedores (`00_*`), npm audit (JSON y texto), govulncheck normal y `-show verbose`, cabeceras HTTP (captura tomada revirtiendo solo `next.config.ts`; las dependencias ya estaban en Next 16.4.6). `original_QA06_2026-12-01/`: copia de las salidas originales de QA-06. |
| `02_despues/` | Las mismas auditorías después de las correcciones; cabeceras (dev e imagen prod); CSP en navegador con la imagen prod (`…_intento1_origen_mixto.json` es un primer intento con orígenes mezclados 127.0.0.1/localhost, descartado y explicado); versiones de los binarios y del frontend de las imágenes prod; informe ZAP **redactado** y resumen comparativo. |
| `03_pruebas/` | `B1_*` Next 16.4.6 · `B2_*` dependencias de desarrollo · `B3_*` Go (build/vet, test, control con pgx 5.7.5) · `FINAL_*` estado final del frontend · `PW_seg_regresion_*` Playwright (consola, observaciones JSONL, `playwright/html-report`, `capturas/`) · `SEG-02.1_*` acceso sin cookies. `PW_…_intento1_fallo_login.txt`: la primera corrida falló al llegar a Keycloak tras reiniciar next dev (login intermitente DEF-PLN-050; con la CSP activa el flujo funciona, ver diagnóstico en el resumen). |
| `04_logs/` | Respaldos de `package.json`, `package-lock.json`, `go.mod` y `go.sum` anteriores; diff de los cambios (`diff_cambios_seguridad_2026-12-02.patch`); logs de `docker build`; creación y eliminación de la base aislada `nexuswst_qa`; versiones en ejecución; estado final de Git y contenedores; validación de las planillas. |
| `playwright/` | Spec y config de la regresión de seguridad (sin globalSetup: no recarga el seed). |
| `verificar_cabeceras.sh` | GET a las rutas principales, redactando `Set-Cookie` y parámetros de `Location`. |
| `generar_planillas_seguridad.py` | Genera la planilla v1.1 y la hoja «Corrección de defectos». |

Los nombres empiezan con los DEF-SEG que respaldan (`DEF-SEG-06-07_…` = DEF-SEG-06 y DEF-SEG-07).

## Cambios en el entorno

- `docker compose build core orders frontend` y `up -d --no-deps --force-recreate` (frontend con `-V` para renovar `node_modules`). `--no-deps` evita que se vuelvan a ejecutar `seed-dev` y las migraciones: **la base operativa no se recargó ni se modificó**.
- Pruebas Go con PostgreSQL en una copia aislada `nexuswst_qa` (pg_dump → psql), eliminada al terminar (`04_logs/entorno_bd_aislada.txt`). Redis: base 15.
- `govulncheck v1.10.0` instalado en los contenedores de desarrollo de Core y Orders (no queda en la imagen; se pierde al recrearlos).
- Imágenes de verificación prod: `nexuswst-{core,orders,frontend}:seg-prod-2026-12-02` (no desplegadas; se pueden borrar con `docker image rm`). El frontend prod se levantó temporalmente en `127.0.0.1:3999` con un AUTH_SECRET aleatorio desechable y se detuvo.
- ZAP 2.17.1 en modo daemon en `127.0.0.1:8095` (con `-Xmx3g`: el primer intento se cayó por falta de memoria con los bundles de desarrollo). Su sesión, que contenía tráfico de login, **se eliminó**.
- Fase 1: no se modificó el realm. Cierre (autorizado): en el realm `nexuswst` en ejecución solo cambió `browserSecurityHeaders.contentSecurityPolicy` (se probó antes en Report-Only, que quedó vacío). Sin cambios en usuarios, roles, clientes, revocación de sesiones ni el realm `master`.
- Se levantó un Keycloak desechable (`kc-seg-import`, H2 propia, 127.0.0.1:18080, credenciales aleatorias) para verificar la importación; se detuvo y se eliminó solo.
- ZAP se ejecutó otra vez para el cierre (sesión eliminada). Los JAR de Keycloak se extrajeron al scratchpad solo para leer `CookieType`/`CookieScope` y luego se borraron.
- No se modificó Compose, Traefik, las integraciones de Cristopher, las pruebas existentes ni las ramas remotas.

## Cómo reproducir

```bash
# Auditorías (contenedores dev)
docker compose exec -T frontend npm audit --json
docker compose exec -T frontend npm audit --omit=dev --json
docker compose exec -T core   sh -c 'go install golang.org/x/vuln/cmd/govulncheck@v1.10.0 && govulncheck -show verbose ./...'
docker compose exec -T orders sh -c 'go install golang.org/x/vuln/cmd/govulncheck@v1.10.0 && govulncheck -show verbose ./...'
# Cabeceras
bash test/Security/regresion_2026-12-02/verificar_cabeceras.sh http://localhost
# Playwright (desde frontend-web; usa el Chrome instalado)
npx playwright test -c ../test/Security/regresion_2026-12-02/playwright/seg.config.ts
# Keycloak: aplicar solo la CSP del realm
MSYS_NO_PATHCONV=1 ./scripts/keycloak-update.sh --solo-cabeceras
# Playwright en otra carpeta de salida (no pisa evidencias)
SEG_OUT=05_keycloak/03_pruebas_final npx playwright test -c ../test/Security/regresion_2026-12-02/playwright/seg.config.ts
# Planillas (generar, recalcular con Excel y validar)
python -I test/Security/regresion_2026-12-02/generar_planillas_seguridad.py
cd test/docs && python -I -W ignore ../Security/regresion_2026-12-02/04_logs/validar_planillas.py
```

Ninguna evidencia contiene contraseñas, cookies, tokens ni tickets de WebSocket (comprobado con búsqueda de JWT, contraseña de desarrollo, secretos y valores de cookies). Toda la carpeta `test/` está excluida por `.gitignore` (`/test/`).

## Commit de la fase (02-12-2026)

`b0dee36` — `fix(security): patch vulnerable dependencies and harden security headers` (rama `jean_dev`, local, sin push). 11 archivos: Dockerfile, go.mod y go.sum de Core y Orders; next.config.ts, package.json y package-lock.json del frontend; nexuswst-realm.json; scripts/keycloak-update.sh. `test/`, `respaldo/` y `backups/` quedaron fuera (ignorados). Fase de seguridad cerrada con DEF-SEG-04 abierto como riesgo residual.
