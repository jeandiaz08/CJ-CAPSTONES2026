# QA-07 · Inspección de código cruzada y depuración — NexusWST

**Fecha:** 02-12-2026 · **Revisor y depuración:** Cristopher Lobos Martinez · **Base:** rama `test` @ `580c909` (merge jean_dev → test)
**Planilla:** `05_planillas/Pruebas de inspeccion de codigo cruzada NexusWST v1.1.xlsx` (completa la v1.0 de Jean: 10 puntos IC + hoja «Defectos inspección» + hoja «SonarQube»).

## Método

1. Revisión manual línea a línea de los 10 puntos de la planilla v1.0 (5 del código de Cristopher, 5 del de Jean).
2. Herramientas: `go vet`, `go test -race` (como el CI), pruebas de integración con **PostgreSQL 16** (`TEST_DATABASE_URL`, base limpia con todas las migraciones), `tsc`, ESLint, Vitest y **SonarQube Community** (antes y después).
3. Cada defecto se demuestra con una prueba que **falla con el código original (ROJO)** y **pasa con la corrección (VERDE)**; la prueba queda en el repositorio como regresión.

## Resultado

| | Puntos IC | Defectos | Observaciones |
|---|---|---|---|
| Código de Cristopher (Jean revisa) | 5 · 3 con defectos, 2 conformes | DEF-INS-01 a 05, 10 | OBS-01 |
| Código de Jean (Cristopher revisa) | 5 · 3 con defectos, 2 conformes | DEF-INS-06 a 09 | OBS-02, OBS-03 |
| SonarQube (frontend) | — | DEF-INS-12, 13 | 16 avisos de accesibilidad aceptados |
| Pruebas / CI | — | DEF-INS-11 | OBS-04 a 06 |

**Defectos más graves (Alta):** DEF-INS-01 y 02. El consumidor de trabajos confirmaba (XACK) mensajes cuyo estado no pudo leer ni guardar. Con la base caída, el trabajo se perdía y la orden quedaba Validada sin ola.

**Hallazgo transversal:** DEF-INS-08. En 9 búsquedas (Órdenes y Core), `%` devolvía todo y `_` calzaba con cualquier carácter.

**Observación para el CI:** OBS-04. En GitHub, el CI corre las pruebas de Go sin base de datos, así que ninguna prueba de PostgreSQL se ejecuta allí.

## Antes / después

| Verificación | Antes (`01_antes`) | Después (`02_despues`) |
|---|---|---|
| go vet (Órdenes / Core) | sin hallazgos | sin hallazgos |
| go test sin base (como el CI) | pasa | pasa (+ pruebas nuevas, con `-race`) |
| go test **con PostgreSQL** | **2 FALLAN** (pruebas atadas al seed) | **pasa** |
| tsc / ESLint | 0 errores / 1 advertencia previa | 0 errores / 1 advertencia previa |
| Vitest | 135 pruebas | **142 pruebas** (7 nuevas) |
| SonarQube: quality gate | Aprobado | **Aprobado** (análisis final, cobertura con PostgreSQL) |
| SonarQube: bugs / vulnerabilidades / hotspots | 5 / 0 / 0 | **0 / 0 / 0** |
| SonarQube: confiabilidad · seguridad · mantenibilidad | D · A · A | **A · A · A** |
| SonarQube: code smells / deuda / cobertura | 22 / 200 min / 23,1 % | 17 / 100 min / 26,8 % |

## Carpetas

- `01_antes/`: commit base y salidas de las herramientas sobre `580c909` sin cambios.
- `02_despues/`: las mismas salidas con las correcciones.
- `03_pruebas/`: pruebas nuevas, con su ejecución en ROJO (código original) y en VERDE (corregido) por defecto.
- `04_logs/`: lista de commits, `git diff --stat` y el diff completo de la inspección.
- `05_planillas/`: QA-07 v1.1.
- `06_sonarqube/`: exportación de SonarQube (historial de los 3 análisis, quality gate, issues) y logs de los scripts. Hoja «SonarQube» de la planilla.

## Commits (rama test, en este orden)

Los hashes son los de la copia donde se prepararon; al aplicarlos en el PC con `git am` cambian, pero el contenido y el mensaje son los mismos (ver `git log` de test tras el push).

| Commit | Corrige |
|---|---|
| `cefc0cf` | DEF-INS-01, 02 · consumidor de trabajos |
| `4373385` | DEF-INS-03, 04, 05 · webhooks |
| `fe6c26c` | DEF-INS-08 · búsquedas + pruebas de integración IC-02 / IC-04 |
| `e14dfc3` | DEF-INS-06, 07 · BFF del frontend |
| `7ca275d` | DEF-INS-09, 10, 11 · auditoría, motivo, pruebas atadas al seed |
| `03ee7fe` | DEF-INS-12, 13 · hallazgos de SonarQube (5 bugs y expresiones regulares lentas) |
| `a1922d8` | DEF-INS-12 · último S8786 (actorName) |

## Cómo reproducir

```bash
# En la carpeta NexsusWST, con la base de pruebas creada y migrada:
TEST_DATABASE_URL=postgres://usuario:clave@host/base go test -count=1 -p 1 ./...    # orders-service y backend-core
npx vitest run                                                                    # frontend-web
bash /mnt/c/Users/crilo/Downloads/qa07_sonarqube.sh                               # SonarQube antes/después (Docker)
```
