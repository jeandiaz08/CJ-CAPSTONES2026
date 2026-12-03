# Entorno y datos de prueba — ejecución del plan (01/02-12-2026)

Entorno: stack local de desarrollo (`docker compose`), Keycloak con usuarios de prueba, Mailpit, WMS y couriers **simulados**. Sin servicios externos reales.

## Acciones sobre el entorno (en orden)

| Hora (Chile) | Acción | Motivo / reversión |
|---|---|---|
| 01-12 22:55 | `BACKUP_KEEP=1000 ./scripts/backup.sh` → `backups/nexuswst_20261201-225530.dump` | Respaldo de solo lectura antes de ejecutar (no borra respaldos previos). |
| 01-12 22:55 | `CREATE DATABASE nexuswst_qa` restaurada desde ese respaldo | Base aislada para las pruebas Go con PostgreSQL (`TEST_DATABASE_URL`); la base operativa no se tocó. |
| 01-12 22:56 | Pruebas Go de WebSocket con `TEST_REDIS_URL` en la base Redis **15** | Aislada de la base 0 operativa; los tickets vencen en 30 s. |
| 01-12 23:00 | E2E del repositorio con config propia `test/qa/playwright.qa.config.ts` **sin globalSetup** y `E2E_SKIP_SEED=1` | La config del repo recarga el seed (prohibido por la tarea). |
| 01-12 23:47 | `orders` recreado con `test/qa/compose.val30-invas-caido.yml` (`WMS_SIMULATE_DOWN=true`) | Caso VAL_30. Restaurado a las 23:50 con `docker compose up -d orders` (`WMS_SIMULATE_DOWN=false`, ver `VAL_30_ejecucion.txt`). No se editó `.env`. |
| 01-12 23:59 – 02-12 00:09 | `docker compose stop/start orders` (3 veces) | Caso ORD_60. El servicio quedó `healthy`. |
| 02-12 00:12 | `DROP DATABASE nexuswst_qa` | Limpieza de la copia aislada (la línea quedó registrada al final de `VAL_30_ejecucion.txt`). |

### Revisión 02-12-2026

| Hora (Chile) | Acción | Motivo / reversión |
|---|---|---|
| 02-12 00:38 | `npx playwright install firefox` (firefox-1490) y `npx playwright install ffmpeg` (ffmpeg-1011) | NAV_70 en Firefox (autorizado) y grabación de videos de UX_C/UX_D. Solo descarga navegadores en `%LOCALAPPDATA%\ms-playwright`; `package.json` y `package-lock.json` sin cambios. |
| 02-12 00:47:56 – 00:48:34 | Intento 1 de ASG: desde la UI (Jefe) inicio de operación 00:00 y hora límite 23:59. El script falló al crear el corte; la hora límite volvió a 12:00, pero el inicio quedó en 00:00 hasta que se restauró por API (06:30) a las 00:48:34. | ASG_20/ASG_40, autorizado. Efecto en `05_bd/ASG_ventana_01_intento1_efecto.txt`. |
| 02-12 00:49:27 – 00:50:04 | Intento 2: inicio 00:00, hora límite 23:59 y corte «QA ASG_40» (00:20, ChileExpress y Starken) desde la UI. Restauración: la UI falló por un selector, así que la hora límite (12:00) y el corte QA se restauraron/desactivaron por API; el inicio (06:30) por API a las 00:50:04, después de desactivar el corte (con el corte de 00:20 activo la API rechaza un inicio posterior). | Configuración final igual a la original: `04_http/ASG_00_config_final_verificada.json`, `ASG_00_cortes_final_verificados.json`, `05_bd/ASG_ventana_02_final.txt`. |
| 02-12 00:47–00:50 | Efecto colateral autorizado del motor de reglas con la ventana abierta: **100** órdenes Validadas con ola por producto o cliente se enviaron a Invas simulado (hoy **Preparadas**, visibles en «Por empacar») y **1114** Validadas quedaron marcadas como revisadas (Sin regla). | Irreversible sin restaurar `backups/nexuswst_20261201-225530.dump`. |

| 02-12 01:06 | Reproducción OBS_01 desde la UI: inicio 06:30 → 05:00 → 06:30 y hora límite 12:00 → 11:45, restaurada a 12:00 por API | La ventana no se abrió (las 01:06 son anteriores a las 05:00): el motor no corrió. Configuración final igual a la original (`07_logs/qa_manual_observaciones.jsonl`, «reproducción: restaurar inicio…»). |

Datos nuevos de la revisión: órdenes NX-261202-27AB5CED (ASG_20, asignada a mano a «Ola general 0212») y NX-261202-8D5E55CA (ASG_40, Validada fuera de corte); corte «QA ASG_40» (inactivo).

No se ejecutaron seeds, resets ni migraciones destructivas. No se modificó código fuente ni pruebas existentes. No hubo commits.

## Datos creados o modificados por las pruebas (necesarios para ejecutarlas)

- **Usuarios QA (Keycloak + Core):** `qa.jefe.2612020235@nexus.local` (Jefe, activo) y `qa.bodega.2612020235` (Empaque sin correo, **deshabilitado** en LOG_90). Un primer intento de ADM_10 creó además un Jefe QA (`qa.jefe.2612020234@…`) cuyo ingreso no se completó por un error del script.
- **Órdenes nuevas:** NX-261201-2E7FEF99 (ING_10/EDI_10), QA-ING30-12012305-1…5 (ING_30; -2 cancelada en EDI_30, -3 priorizada en ASG_30, -5 en Incidencia), NX-261201-409F641D (VAL_40, Anulada), NX-261201-F6466D95 (VAL_20, Incidencia), NX-261201-7D307A62 (VAL_30, Incidencia), NX-261201-60D8BE7B (ADM_50), QA-WEB-… (ING_60).
- **Órdenes del seed que cambiaron de estado:** #48257769218 y #48257769219 (empacadas, Lista para retiro), #48257769220 (Incidencia por diferencia, EMP_60), #48257769216 (En empaque, tomada por el usuario QA deshabilitado: LOG_90), #48257769215 (empacada para RET_30), #48257769227 y #48257769228 (entregadas en el manifiesto #293), #48257769226 (Incidencia de cobertura, RET_80), #48257769234 (incidencia resuelta, INC_20). Las specs E2E del repositorio también crean y modifican datos (empresas, perfiles, solicitudes, productos, integraciones, la entrega de #48257769229).
- **Configuración:** empresa `QA Empresa 2612020251` (deshabilitada), producto `QA-ART-2612020251` en esa empresa y en Empresa Demo Uno, integración `generic` de canal para Empresa Demo Uno, corte `QA corte 2612020255` (creado y **desactivado** al terminar ASG_40), documento PDF adjunto a NX-261201-2E7FEF99.
- **Correos:** en Mailpit (local).

## Secretos

Las contraseñas de los usuarios QA solo existieron en memoria y en el scratchpad local de la sesión; no están en las evidencias. Las capturas de la contraseña temporal están enmascaradas. El secreto de la integración de ING_60 aparece como `[REDACTADO]`. Las capturas de `/login` muestran el panel «Usuarios de prueba» que la propia aplicación expone en desarrollo (`NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS`).
