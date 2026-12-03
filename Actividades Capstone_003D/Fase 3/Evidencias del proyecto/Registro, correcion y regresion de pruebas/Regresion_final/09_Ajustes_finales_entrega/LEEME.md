# Ajustes finales de entrega (03-12-2026)

Rama `test`, sobre `85ada2d`; publicados en el commit `21c243a` (ver «Publicación»). Probado en desarrollo (`next dev`) y en la imagen de producción del frontend (Core y Orders sin cambios).

## Cambios

| Archivo | Cambio |
|---|---|
| `frontend-web/src/app/login/page.tsx` | Sin pantalla intermedia ni cuentas demo: llama a `login()` una vez. Solo muestra algo ante un error. Máximo 3 redirecciones automáticas por minuto |
| `frontend-web/next.config.ts` | `devIndicators: false` |
| `frontend-web/e2e/helpers.ts` | Se quitó solo el clic en «Ingresar» |

## Resultados

| Prueba | Desarrollo | Producción |
|---|---|---|
| Ajustes A-M (17) | 17 (M en la segunda corrida) | 17 |
| LOG_10, 30, 40, 60, 70, 80 (6) | 6 | 6 |
| N, sesión revocada en Keycloak | No ejecutada | Aprobada en la segunda corrida |
| E2E del repositorio home y orders-table (15) | No ejecutadas | 15 |

Typecheck y lint sin errores (1 advertencia previa), Vitest 142/142 y build de producción correctos (`01_comprobaciones/`).

- M, intento 1 (desarrollo): la comprobación buscaba la existencia del contenedor de Next, que queda oculto y sin tamaño; se corrigió para medir su visibilidad.
- N, intento 1: esperó 8 minutos; el token de acceso dura 10 y se renueva al minuto 9.
- G (deshabilitado, sin perfil, Core caído) usa respuestas simuladas; K (usuario deshabilitado) y L (Core detenido) son reales.

## Limitaciones

Microsoft Entra ID no configurado (botón visible y deshabilitado). `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS` y la clase `.demo-users` quedan sin uso, para no tocar otra configuración. Los specs históricos de `test/qa` que pulsan «Ingresar» no se modificaron; las copias adaptadas están en `test/qa/specs-ajustes/`.

## Estructura

`01_comprobaciones/`, `02_playwright/` (incluye los intentos fallidos), `03_capturas/{desarrollo,produccion}/` y `04_logs/`. Configuración: `test/qa/playwright.ajustes.config.ts` y `test/qa/compose.ajustes.yml`.

## Publicación (03-12-2026)

| Dato | Commit |
|---|---|
| Regresión general (77 casos) | `85ada2dac5f70980532f683a5985f7453340b607` |
| Ajustes finales y cierre de `test` | `21c243ab8bae1aaa4c9316cd4b17ea6d02e2a7e0` |
| `main` antes de los ajustes | `993628293ee185a22fd413b91bbd380404cc4e13` |
| `main` definitiva | `c6d0147eef76d4ce939a60a9dc341ef71097a4a1` |

`NexsusWST/` (árbol `e6e63f8e`), `.github/` y `.gitlab-ci.yml` son idénticos en `test` y `main`; `main` conserva además los dos diarios académicos (`bc4eda0`, `93bd030`). Los 77 casos se validaron sobre `85ada2d`; los ajustes se cubren solo con las pruebas dirigidas de este documento.

CI de `test`: https://github.com/jeandiaz08/CJ-CAPSTONES2026/actions/runs/47042754992 (correcto).
CI de `main`: https://github.com/jeandiaz08/CJ-CAPSTONES2026/actions/runs/47043248316 (correcto)
