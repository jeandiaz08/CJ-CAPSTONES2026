# Regresión general definitiva (Fase 6) — 02 y 03-12-2026

Candidato: rama `test`, commit `85ada2d` (igual a `origin/test`), código congelado. Frontend en imagen de producción (`next start`), Core y Orders como binarios compilados (imágenes `nexuswst-{core,orders,frontend}:final-85ada2d`), PostgreSQL 17, Redis 7.4 y Keycloak 26.8.1 en Docker local. Base recargada con la seed del proyecto (respaldo previo: `backups/nexuswst_20261202-233911_antes_regresion_final.dump`). No se modificó código, pruebas, dependencias, migraciones ni Keycloak; no hubo commits.

## Estructura

| Carpeta | Contenido |
|---|---|
| `01_backend/` | Pruebas Go de Core y Orders, `-race` y diagnóstico de TestActivityLogView |
| `02_frontend/` | Typecheck, lint, Vitest y build de producción |
| `03_playwright/` | E2E del repositorio, specs del plan (01 a 11, 15 y 16), RF de la Fase 4 y UI/UX de la Fase 5; incluye los intentos fallidos |
| `04_plan_general/` | Respuestas HTTP, capturas y observaciones de los 77 casos; `defectos_fase4/` y `uiux_fase5/` |
| `05_seguridad/` | npm audit, govulncheck, cabeceras y suite SEGR |
| `06_rendimiento/` | k6 (estrés y caché), ráfagas WebSocket e `intento1_perfil_sin_vincular/` (descartado, conservado) |
| `07_logs/` | Git al inicio y al fin, preparación, limpieza, restauración y validación de planillas |

## Resultados

| Bloque | Resultado |
|---|---|
| Go Core | 59/59 |
| Go Orders | 109 aprobadas y 1 fallida (TestActivityLogView); control con secuencias adelantadas: 110/110 |
| `-race`, gofmt, vet | Correctos |
| Typecheck / Lint / Vitest / Build | 0 errores / 0 errores y 1 advertencia previa / 142 de 142 / correcto |
| E2E del repositorio (78) | 71 aprobadas, 2 fallidas, 5 no ejecutadas; las 5 no ejecutadas se corrieron aparte y pasaron |
| RF Fase 4 · UI/UX Fase 5 | 7/7 y 2/2 · 7/7 y 1/1 |
| Plan general (77) | 76 aprobados, 1 fallido (NAV_10), 0 bloqueados, 0 no verificados. Ningún caso cambió respecto del resultado vigente |
| Seguridad | npm audit 0, govulncheck 0, cabeceras correctas, SEGR 6/6. Sin nuevo escaneo ZAP |
| Estrés k6 | p95 64,97 ms, p99 76,79 ms, 0 errores de 7.261, 24,13 req/s; recuperación p95 56,74 ms |
| Caché k6 | p95 62,02 ms, 0 errores de 573; Redis +610 aciertos, +0 fallos |
| Ráfagas WebSocket | 3.000 avisos: Home 32 recargas, listado 24, 1 conexión; cambio real visible en 378 ms |

## Fallos y causa

| Fallo | Causa | Tratamiento |
|---|---|---|
| NAV_10 (DEF-PLN-080) | Los menús no coinciden con la matriz; la corrección es de la matriz, sin cambios en la aplicación | Queda Fallido, defecto abierto |
| TestActivityLogView | Precondición de datos en una base recién creada | Se conserva el fallo y el control aparte |
| E2E `registro:161` | Carrera del script; 3/3 al repetirla sola y API correcta | Se conservan ambas corridas |
| E2E `retiro:111` | La spec espera el texto anterior a la migración 12; en BD, `transport_company` = «Transportes Sur» | Falla constante; spec no modificada |
| E2E `registro:228` aislada | Depende de la orden cancelada en `registro:40` | Pasa con su dependencia (8/8) |
| plan_02 ORD_10 | El script no espera el cambio de URL | Aprobado en `plan_02b` |
| plan_04 LOG_90 | Espera el botón anterior; desde DEF-PLN-020 se redirige a `/login` | Comprobación de DEF-PLN-020: 4,2 s |
| plan_06 RET_50 y RET_70 | Etiqueta 228 pendiente en la seed; aserción sin reabrir la lista | `plan_06b` y `plan_06_comprobacion` |
| plan_07 | Sin segunda página en la seed; se agregaron 14 órdenes BlueExpress | `plan_07_sin_pagina2` conserva el fallo |
| plan_11 y plan_15 | Espera una tarjeta que ya no existe; selector ambiguo al restaurar | Configuración 06:30 restaurada por API |
| ING_50, intento 1 (500) | El volumen `attachments` de desarrollo pertenece a root; con volumen nuevo: 201 | Nota de despliegue |
| k6, intento 1 | Perfil del Jefe sin primer ingreso tras recargar la base (403); 1 × 503 en ese instante | Descartado y repetido con el perfil vinculado |

## Comprobaciones de defectos QA-07

12 de 13 DEF-INS cerrados. DEF-INS-08 sigue parcial: en Órdenes, `q=%` devuelve 0; en Productos, `q=%` y `q=_` devuelven los 26. No tendrá nuevas intervenciones en esta entrega.

## Limitaciones

- Microsoft Entra ID, impresión física e integraciones externas reales no verificadas (Invas simulado).
- Entorno local por HTTP, sin TLS, Cloudflare ni Traefik. Rendimiento medido con 61 órdenes; no se repitió la importación de 1.500.
- No se reanalizó SonarQube. El Quality Gate de `95db218` no se atribuye a `85ada2d`.
- El informe de validación independiente de QA-07 se cita según lo informado; no está como archivo en `test/`.
- Entre 23:45 y 23:52 hubo navegación de otra sesión en la app local, visible en los logs.
- La configuración de desarrollo se restauró al terminar y la seed se recargó a las 00:41.

## Cómo repetir

Scripts en `test/qa/`: `final_env.sh` y `dcf.sh` (variables y Compose), `seed_final.sh` (reinicio y seed), `playwright.final.config.ts`, `specs-final*/` (copias que solo cambian la carpeta de evidencias e identificadores), `*-final.mjs`, `final_validar.py` (planillas contra sus respaldos). Las contraseñas se definen en la sesión o en `.env` local; no están en los scripts finales. Antes de medir rendimiento, iniciar sesión una vez con cada perfil.

Sin credenciales, tokens ni cookies: revisados 297 archivos; parámetros OIDC caducados enmascarados como `[OMITIDO]`.
