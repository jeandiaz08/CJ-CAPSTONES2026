# Evidencias — Fase 3: investigación y corrección de rendimiento (02-12-2026)

Proyecto NexusWST · WeStorage. Rama `jean_dev`, commit base `b0dee36` (incluye la fusión de Cristopher y la Fase 2 de seguridad). Los cambios de código **no están commiteados**.
Ejecutado por Jean Carlos Diaz Perez, asistido por Claude Code, contra el entorno local (`http://localhost`, Docker Compose de desarrollo). Integraciones simuladas; no se llamó a las API Mock ni a servicios externos.

Documentos:
- `test/docs/Pruebas estres y volumen NexusWST v1.1.xlsx` — nueva (la v1.0 queda intacta; md5 en `04_logs/md5_antes.txt`). Hojas originales con H4:I5 y columnas J-L «v1.1»; hojas nuevas «Rendimiento v1.1» e «Historial de cambios». Recalculada con Excel 16: 34 fórmulas, 0 errores.
- `test/docs/Registro defectos NexusWST v1.0 (1).xlsx` — hoja «Corrección de defectos»: filas DEF-PERF-01..03 debajo de los DEF-SEG (sin tocarlos) y resumen por fase. Respaldo previo: `test/docs/sep/Registro defectos NexusWST v1.0 (1) - respaldo antes Fase 3 rendimiento.xlsx` (actualizado al cerrar Excel: el único cambio fue el orden de las hojas, que se conserva). Recalculado con Excel 16: 8 fórmulas, 0 errores; resumen DEF-SEG sin cambios (1 Abrir, 10 Cerrado).
- Ambos se generan con `generar_planillas_rendimiento.py` (desde la v1.0 y el respaldo; se puede repetir).

## Resultado

| Métrica (umbral) | QA-05 histórico | Línea base 02-12 (next dev) | Después Fase 3 (next dev) | BFF compilado (next start) |
|---|---|---|---|---|
| Estrés p95 (< 2.000 ms) | 4.370 ms ✗ | 1.310 ms ✓ | **1.030 ms ✓** (p99 2.570) | 71 ms (p99 86) |
| Estrés solicitudes / req/s | 2.616 / 8,70 | 5.287 / 17,57 | 5.563 / 18,51 | 7.235 / 24,06 |
| Estrés errores (< 1%) | 0% | 0,03% (2 timeouts) | **0%** | 0% |
| Recuperación p95 (< 2.000 ms) | 414,74 ms | 221,44 ms | **196,06 ms** | 60,42 ms |
| Caché p95 (< 500 ms) | 730,31 ms ✗ | 239,01 ms ✓ | **268,49 ms ✓** (p99 966,9) | 76,07 ms (p99 85,9) |
| Caché Redis hits / misses | +577 / +0 | no medido | +557 / +0 | +615 / +0 |
| Frontend CPU / RAM pico (estrés) | 150% / 1,56 GiB | 199% / 2,7 GiB | 194% / 3,3 GiB | 41% / 180 MiB |
| Home Admin 440 px, 3.000 avisos: solicitudes / fallidas | 6.236 en ~27 min / sí | 3.096 / 1.318 | **32 / 0** | 32 / 0 |
| Listado, 3.000 avisos: solicitudes / fallidas | sin conteo | 6.000 / 4.185 | **24 / 0** | 24 / 0 |

| Defecto | Estado posterior | Qué se hizo |
|---|---|---|
| DEF-PERF-01 Actualización excesiva del frontend | **Cerrado** | Intervalo de 1 s por suscriptor en `useOrdersSocket` para las vistas que recargan con cada aviso |
| DEF-PERF-02 Latencia p95 bajo estrés | **Resuelto** | Sin cambio de código: causa de entorno (`next dev` como BFF) demostrada; umbral cumplido |
| DEF-PERF-03 Latencia de catálogo con caché | **Resuelto** | Igual que DEF-PERF-02; Redis funciona (0 misses) |

«Resuelto» = umbral cumplido en la re-prueba y causa demostrada, sin corrección de código en esta fase.

## Causas

**DEF-PERF-01 (confirmada).** Cada aviso `order.changed` disparaba una consulta inmediata en cada vista suscrita, sin agrupación: el contador del Sidebar (`usePreparedCount`), el listado (`useOrders`), la bandeja de empaque, el registro y la actividad llaman a `reload()` por aviso. Una importación de 1.500 órdenes produce ≥ 3.000 avisos (uno al importar y otro al validar cada orden), así que el navegador lanza miles de `fetch` y Chrome responde `ERR_INSUFFICIENT_RESOURCES`. Las tarjetas del Home usan `setRefresh` (React agrupa esos cambios: 32 cargas para 3.000 avisos), pero el Sidebar hacía 1 `summary` por aviso (3.032).
- **Limitación:** «Maximum update depth exceeded» **no pudo reproducirse** en las pruebas controladas; la saturación de solicitudes HTTP sí se reprodujo, se corrigió y se verificó. Esa advertencia es la de React en desarrollo por más de 50 vaciados seguidos de efectos que programan estado (cada `refresh` → efecto de `HomeCards` con `setError(null)`). La pila de la captura (`useOrdersSocket.ts` 50:30 → 78:40 → `setRefresh`) coincide con el código. **No se reprodujo** en Chrome headless (hipótesis consistente).
- Las conexiones repetidas `me → ws-ticket → ws` de la captura coinciden con cargas completas de página (se vuelven a pedir las fuentes). En las corridas controladas hubo **1 WebSocket por sesión, 0 reconexiones y 0 recargas**, antes y después: el ciclo de vida del socket (una conexión compartida, limpieza al desmontar, ticket nuevo por conexión) no es la causa.

**DEF-PERF-02 y DEF-PERF-03 (confirmada: entorno).** El BFF de las pruebas es el servidor de desarrollo de Next (`next dev`, webpack, polling). Bajo carga usa 100-199% de CPU y crece hasta 3,3 GiB; Go responde en 6-20 ms, las consultas de `/v1/orders` y `summary` tardan < 2 ms (`04_logs/postgres_explain_analyze.txt`), PostgreSQL tiene 99,97% de aciertos de caché y los pools (10 conexiones) no se saturan. Con los mismos scripts contra la imagen prod, p95 71 ms y 76 ms. La mejora QA-05 → línea base es anterior a esta fase (coincide con Next 16.4.6 y `status_changed_at`; no aislada).

## Corrección (DEF-PERF-01)

`useOrdersSocket(onEvent, throttleMs = 0)`: con `throttleMs > 0`, el primer aviso se entrega al instante y los siguientes del intervalo se agrupan en **una** llamada al final, con el aviso más reciente (no se pierde el estado final). `LIVE_REFRESH_MS = 1000` en HomeView, `usePreparedCount`, `useOrders`, `usePackingQueue`, `useActivity` y `useRegistry`. La campana (`useNotificationFeed`) y el detalle de empaque (`usePackingOrder`) siguen recibiendo cada aviso; `usePickupList` ya tenía su propio debounce. Sin dependencias nuevas ni cambios en Go.

Archivos: `frontend-web/src/hooks/useOrdersSocket.ts`, `src/hooks/useOrders.ts`, `src/hooks/usePreparedCount.ts`, `src/features/home/components/HomeView.tsx`, `src/features/packing/hooks/usePackingQueue.ts`, `src/features/registry/hooks/useActivity.ts`, `src/features/registry/hooks/useRegistry.ts`, `tests/home.test.jsx` (mock), `tests/orders-socket.test.jsx` (nuevo). Diff: `04_logs/git_diff_fase3.patch`.

Efecto secundario: durante una ráfaga, una vista puede mostrar hasta 1 s de retraso. Un aviso aislado se refleja al instante (cambio real: 367 ms).

## Regresión

tsc 0 errores · lint 0 errores (1 advertencia previa) · Vitest 132/132 (126 + 6 nuevas: agrupación, último aviso, una conexión, desmontaje, cierre de sesión y cambio de empresa) · `next build` OK (imagen prod) · Playwright Home 7/7, listado/asignación 8/8 (360-1024 px), campana y WebSocket 2/2 · login OIDC real en todas las corridas · CSP prod sin `'unsafe-eval'` · Go sin cambios (no se ejecutó go test).

## Cómo se midió

- **k6**: scripts originales de `test/performance/` sin cambios de umbrales; solo se agregó `--summary-trend-stats` para obtener p99. Sesión nueva por corrida (login OIDC real, `03_pruebas/scripts/login.sh`; contraseña por variable `QA_PASSWORD`). `docker stats` cada ~10 s y contadores de Redis antes/después (`*_docker_stats.txt*`).
- **BFF compilado**: imagen `nexuswst-frontend:perf-prod-2026-12-02` (`docker build --target prod`) puesta temporalmente en lugar del frontend dev, con las mismas variables y etiquetas de Traefik; después se restauró el contenedor dev. Copias parametrizadas `03_pruebas/k6_diagnostico/*_param.js` (mismos umbrales) para medir otros destinos.
- **DEF-PERF-01**: Chrome (Playwright, headless) con la sesión real en el Home o el listado; 3.000 avisos `order.changed` sintéticos publicados en el canal Redis de una empresa (3 ráfagas de 500 + 1.500, o flujo de ~100/s). Se cuentan solicitudes `/bff`, fallidas, WebSockets, cargas de documento y errores de consola (`*_repro_*.json`). Las capturas muestran la pantalla al final de cada corrida; el defecto se ve en red y consola, no en el dibujo final.
- **PostgreSQL**: EXPLAIN (ANALYZE, BUFFERS) de solo lectura.

## Diferencias con las condiciones originales

- Next 16.4.6 (antes 16.3.8), Go 1.26.11 y pgx 5.9.2 (Fase 2); migraciones 14 con `status_changed_at` (Cristopher).
- Base con 1.674 órdenes (incluye las de volumen de QA-05); la importación no se repitió.
- k6 sin cambios; p99 agregado solo como estadística de salida.
- Mismo equipo local (12 CPU lógicas, 7,7 GiB para Docker).

## Datos y respaldos

- Respaldo de la base antes de Playwright (recarga el seed): `backups/nexuswst_20261202-042700_antes_e2e_fase3.dump`. La prueba de cambio real canceló la orden demo 6438 (seed recargado).
- Sin contraseñas, cookies, tokens ni tickets en esta carpeta (verificado con búsqueda de patrones).

## Pendiente

- Repetir estrés y caché en el servidor de despliegue con la imagen prod.
- Observar en Chrome con ventana, durante la próxima importación real, que no aparezca «Maximum update depth».
- Imagen de verificación `nexuswst-frontend:perf-prod-2026-12-02`: no desplegada; se puede borrar con `docker image rm`.
