# Genera la planilla de rendimiento v1.1 y agrega los DEF-PERF a «Corrección de defectos» (Fase 3, 02-12-2026).
# - La v1.0 de rendimiento no se modifica: la v1.1 es un archivo nuevo.
# - El registro de defectos se reconstruye SIEMPRE desde el respaldo previo a la Fase 3, así el script se
#   puede repetir sin duplicar filas. Las filas DEF-SEG (4-14) no se tocan.
# Uso: python -I generar_planillas_rendimiento.py   (desde test/performance/regresion_2026-12-02)
import datetime as dt
from copy import copy
from pathlib import Path

import openpyxl
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

HERE = Path(__file__).resolve().parent
DOCS = HERE.parent.parent / "docs"
PERF_IN = DOCS / "Pruebas estres y volumen NexusWSTv1.0.xlsx"
PERF_OUT = DOCS / "Pruebas estres y volumen NexusWST v1.1.xlsx"
DEF = DOCS / "Registro defectos NexusWST v1.0 (1).xlsx"
DEF_BAK = DOCS / "sep" / "Registro defectos NexusWST v1.0 (1) - respaldo antes Fase 3 rendimiento.xlsx"

HOY = dt.datetime(2026, 12, 2)
AUTOR = "Jean Carlos Diaz Perez"
VERSION = "jean_dev @ b0dee36 (post fusión Cristopher y Fase 2 seguridad) + correcciones Fase 3 sin commit"
VERSION_CORTA = "jean_dev @ b0dee36 + correcciones Fase 3 (sin commit)"
EV = "test/performance/regresion_2026-12-02/"
ESTADOS = '"Pendiente,Aprobado,Fallido,Bloqueado,No aplica,Con observaciones"'  # misma lista que la v1.0


def style_from(dst, src):
    dst._style = copy(src._style)


def set_cell(ws, addr, value, src=None):
    ws[addr] = value
    if src is not None:
        style_from(ws[addr], src)


def add_status_cf(ws, rng):
    for val, font in (("Aprobado", "375623"), ("Pendiente", "806000"), ("Con observaciones", "806000"), ("Fallido", "9C0006")):
        ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{val}"'], font=Font(color=font)))


def solid(color):
    return PatternFill(fill_type="solid", start_color=color, end_color=color)


def add_status_dv(ws, rng):
    dv = DataValidation(type="list", formula1=ESTADOS, allow_blank=True)
    dv.add(rng)
    ws.add_data_validation(dv)


# ------------------------------------------------------------------ Planilla de rendimiento v1.1
def revision_header(ws):
    """Fecha de revisión y versión evaluada junto a los datos de ejecución (H4:I5), sin tocar G5."""
    for col in ("H", "I"):
        style_from(ws[f"{col}4"], ws["G4"])
        style_from(ws[f"{col}5"], ws["G5"])
    ws["H4"] = "FECHA DE REVISIÓN (v1.1)"
    ws["H5"] = HOY
    ws["H5"].number_format = "dd-mm-yyyy"
    ws["I4"] = "VERSIÓN EVALUADA (v1.1)"
    ws["I5"] = VERSION_CORTA
    ws["I5"].number_format = "General"
    for addr in ("H4", "I4", "I5"):
        ws[addr].alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    ws.row_dimensions[4].height = max(ws.row_dimensions[4].height or 0, 27)
    ws.row_dimensions[5].height = max(ws.row_dimensions[5].height or 0, 54)


def extra_columns(ws, first_row, last_row, rows_values):
    """Columnas J-L «v1.1» con el estilo de I (encabezado fila 10 y datos)."""
    headers = ["Estado v1.1", "Verificación v1.1 (02-12-2026)", "Evidencia v1.1"]
    widths = [16, 60, 48]
    cols = ["J", "K", "L"]
    for c, h, w in zip(cols, headers, widths):
        set_cell(ws, f"{c}10", h, ws["I10"])
        ws.column_dimensions[c].width = w
    for r in range(first_row, last_row + 1):
        vals = rows_values.get(ws[f"B{r}"].value)
        for i, c in enumerate(cols):
            style_from(ws[f"{c}{r}"], ws[f"I{r}"])
            if vals is not None:
                ws[f"{c}{r}"] = vals[i]
    rng = f"J{first_row}:J{last_row}"
    add_status_dv(ws, rng)
    add_status_cf(ws, rng)
    ws.auto_filter.ref = f"B10:L{last_row}"


def note_row(ws, row, text, src):
    ws.merge_cells(f"B{row}:I{row}")
    set_cell(ws, f"B{row}", text, src)
    ws.row_dimensions[row].height = 75


def clone_sheet(wb, src_name, title, clear_from=10):
    ws = wb.copy_worksheet(wb[src_name])
    ws.title = title
    for rng in list(ws.merged_cells.ranges):
        if rng.min_row >= clear_from:
            ws.unmerge_cells(str(rng))
    for row in ws.iter_rows(min_row=clear_from, max_row=ws.max_row):
        for c in row:
            c.value = None
            c.hyperlink = None
            c.comment = None
            c._style = copy(ws["A1"]._style)
    ws.conditional_formatting = type(ws.conditional_formatting)()
    ws.data_validations.dataValidation = []
    ws.auto_filter.ref = None
    ws.freeze_panes = None
    return ws


def section(ws, ref, row, text):
    ws.merge_cells(f"B{row}:I{row}")
    set_cell(ws, f"B{row}", text, ref["B18"])  # mismo estilo que los títulos de sección de la v1.0
    ws.row_dimensions[row].height = 24


def table(ws, ref, start_row, headers, rows, status_idx=None, height=60, extra=None):
    """Encabezado + filas con los estilos de la hoja original (fila 10 y 11). extra = (título, fórmula con {r}, formato)."""
    cols = [chr(ord("B") + i) for i in range(len(headers))]
    for c, h in zip(cols, headers):
        set_cell(ws, f"{c}{start_row}", h, ref[f"{c}10"])
    if extra:
        set_cell(ws, f"J{start_row}", extra[0], ref["I10"])
    ws.row_dimensions[start_row].height = 30
    for i, vals in enumerate(rows, start=1):
        r = start_row + i
        for c, v in zip(cols, vals):
            set_cell(ws, f"{c}{r}", v, ref[f"{c}11"])
            ws[f"{c}{r}"].number_format = "General"
        if extra:
            set_cell(ws, f"J{r}", extra[1].format(r=r), ref["I11"])
            ws[f"J{r}"].number_format = extra[2]
            ws[f"J{r}"].alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.row_dimensions[r].height = height
    last = start_row + len(rows)
    if status_idx is not None:
        sc = cols[status_idx]
        add_status_dv(ws, f"{sc}{start_row + 1}:{sc}{last}")
        add_status_cf(ws, f"{sc}{start_row + 1}:{sc}{last}")
    return last


A = EV + "01_antes/"
D = EV + "02_despues/"
P = EV + "03_pruebas/"
K = P + "k6_diagnostico/"


def build_original_sheets(wb):
    est = wb["Estrés y carga"]
    vol = wb["Volumen"]
    revision_header(est)
    revision_header(vol)
    no_rep = "No repetida en la Fase 3: la corrección no toca el BFF, Go ni la base de datos; el recorrido queda cubierto por EST-03 y EST-05."
    extra_columns(est, 11, 16, {
        "EST-01": ("No aplica", no_rep, ""),
        "EST-02": ("No aplica", no_rep, ""),
        "EST-03": ("Aprobado",
                   "Mismo estres.js y umbrales. Línea base 02-12 (next dev): p95 1,31 s; 5.287 HTTP; 0,03% errores (2 timeouts de 10 s a ~80 VU); 17,57 req/s. "
                   "Tras la Fase 3 (next dev): p95 1,03 s; p99 2,57 s; 5.563 HTTP; 0%; 18,51 req/s. Diagnóstico con el BFF compilado (next start, imagen prod): "
                   "p95 71,34 ms; p99 86,30 ms; 7.235 HTTP; 0%. DEF-PERF-02: causa = servidor de desarrollo de Next como BFF (frontend 194-199% CPU, hasta 3,3 GiB); "
                   "Go y PostgreSQL < 30% y consultas < 2 ms.",
                   A + "linea_base/estres.txt\n" + D + "k6_estres_dev_despues.txt\n" + K + "k6_estres_PROD.txt"),
        "EST-04": ("Aprobado", "Recuperación p95: QA-05 414,74 ms → línea base 221,44 ms → después 196,06 ms (dev); 60,42 ms con BFF prod. 0 errores en la fase.",
                   A + "linea_base/estres.txt\n" + D + "k6_estres_dev_despues.txt"),
        "EST-05": ("Aprobado",
                   "Mismo cache.js y umbrales. Línea base p95 239,01 ms (547 HTTP); después p95 268,49 ms, p99 966,90 ms (512 HTTP, 0%); BFF prod p95 76,07 ms. "
                   "Redis: +557 hits / +0 misses (≈ 513 atribuibles al endpoint: el fondo medido en estrés es ≈ 44 hits/min). Go directo sin BFF: 6-13 ms por consulta.",
                   A + "linea_base/cache.txt\n" + D + "k6_cache_dev_despues.txt\n" + K + "k6_cache_PROD.txt"),
        "EST-06": ("No aplica", no_rep, ""),
    })
    extra_columns(vol, 11, 14, {
        "VOL-01": ("No aplica", "Importación no repetida en la Fase 3 (se conservan sus evidencias).", ""),
        "VOL-02": ("Aprobado",
                   "DEF-PERF-01 reproducido sin reimportar: 3.000 avisos order.changed publicados en Redis (3 ráfagas de 500 «importación» + 1.500 «validación»), "
                   "con el Home y el listado abiertos en Chrome. Antes: 3.024-6.000 solicitudes y 919-4.185 ERR_INSUFFICIENT_RESOURCES. Después: 16-124 solicitudes, 0 fallidas, 0 errores de consola, 1 WebSocket.",
                   D + "DEF-PERF-01_repro_*_despues.json\n" + A + "DEF-PERF-01_repro_*_antes.json"),
        "VOL-03": ("No aplica", "Conciliación no repetida; la base actual tiene 1.674 órdenes (EXPLAIN ANALYZE en 04_logs).", EV + "04_logs/postgres_explain_analyze.txt"),
        "VOL-05": ("No aplica", "Sin cambios en reglas de negocio ni en la validación.", ""),
    })
    note_row(est, 42, ("Revisión v1.1 (02-12-2026): DEF-PERF-02 y DEF-PERF-03 se deben al servidor de desarrollo de Next (next dev) usado como BFF en las pruebas; "
                       "con los mismos scripts y umbrales, la versión consolidada ya cumple en dev y el BFF compilado queda en p95 71-76 ms. Sin cambios de código para "
                       "estos defectos. Detalle en la hoja «Rendimiento v1.1»."), est["B38"])
    note_row(vol, 41, ("Revisión v1.1 (02-12-2026): DEF-PERF-01 corregido. Causa: cada aviso del WebSocket disparaba una consulta inmediata por vista suscrita "
                       "(sin agrupación). Se agregó un intervalo de 1 s en useOrdersSocket para las vistas que recargan. Detalle en la hoja «Rendimiento v1.1»."), vol["B36"])


def build_rendimiento_sheet(wb):
    ref = wb["Estrés y carga"]
    ws = clone_sheet(wb, "Estrés y carga", "Rendimiento v1.1")
    ws["B1"] = "QA-05 | Rendimiento v1.1 (Fase 3)"
    ws["C3"] = "QA-05 | Línea base, correcciones y regresión v1.1"
    ws["E5"] = AUTOR
    ws["F5"] = AUTOR + " (asistido por Claude Code)"
    ws["G5"] = HOY
    ws["C8"] = ("Comparación de la ejecución histórica QA-05 (30/11-01/12), la línea base de la versión consolidada (post fusión de Cristopher y "
                "Fase 2 de seguridad, antes de cambiar código) y el resultado tras las correcciones de la Fase 3. Incluye causas, regresión y limitaciones.")
    ws["F8"] = ("02-12-2026 | Windows 10 + Docker Desktop (12 CPU lógicas, 7,7 GiB para Docker). Compose de desarrollo: frontend con next dev 16.4.6 (webpack, "
                "WATCHPACK_POLLING), Go 1.26.11, pgx 5.9.2, PostgreSQL 17, Redis 7.4, Keycloak 26.8.1, Traefik 3.6. k6 v2.4.0; Chrome vía Playwright 1.55.1. "
                "Migraciones Core/Orders 14. " + VERSION + ". Integraciones simuladas; sin llamadas a API externas.")
    for c in ("J",):
        ws.column_dimensions[c].width = 16

    h = ["ID", "Métrica (unidad)", "Umbral", "QA-05 histórico", "Línea base 02-12 (next dev)", "Después Fase 3 (next dev)", "Estado", "Diagnóstico con BFF compilado (next start) y notas"]
    var = ("Variación después vs QA-05", '=IF(AND(ISNUMBER(E{r}),ISNUMBER(G{r}),E{r}<>0),(G{r}-E{r})/E{r},"—")', "0.0%")
    r = 10
    section(ws, ref, r, "1. Comparación de rendimiento (mismos scripts y umbrales de QA-05)")
    cmp_rows = [
        ["CMP-01", "Estrés: p95 global (ms)", "< 2.000 ms", 4370, 1310, 1030, "Aprobado", "71,34 ms. Antes incumplía (DEF-PERF-02)."],
        ["CMP-02", "Estrés: p99 global (ms)", "Informativo", "No registrado", "No registrado", 2570, "No aplica", "86,30 ms. p99 agregado con --summary-trend-stats (sin cambiar el script)."],
        ["CMP-03", "Estrés: promedio (ms)", "Informativo", 1960, 452.13, 382.13, "No aplica", "58,48 ms."],
        ["CMP-04", "Estrés: solicitudes HTTP", "Informativo", 2616, 5287, 5563, "No aplica", "7.235. Más solicitudes en el mismo tiempo = menos espera por respuesta."],
        ["CMP-05", "Estrés: throughput (req/s)", "Informativo", 8.70, 17.57, 18.51, "No aplica", "24,06 req/s."],
        ["CMP-06", "Estrés: errores HTTP (%)", "< 1%", 0, 0.03, 0, "Aprobado", "0%. La línea base tuvo 2 timeouts de 10 s a ~80 VU (0,03%)."],
        ["CMP-07", "Recuperación: p95 (ms)", "< 2.000 ms", 414.74, 221.44, 196.06, "Aprobado", "60,42 ms."],
        ["CMP-08", "Caché: p95 (ms)", "< 500 ms", 730.31, 239.01, 268.49, "Aprobado", "76,07 ms. Antes incumplía (DEF-PERF-03)."],
        ["CMP-09", "Caché: p99 (ms)", "Informativo", "No registrado", "No registrado", 966.90, "No aplica", "85,92 ms. Variabilidad propia de next dev."],
        ["CMP-10", "Caché: solicitudes HTTP / errores", "0% errores", 382, 547, 512, "Aprobado", "570 solicitudes; 0% errores en todas las ejecuciones."],
        ["CMP-11", "Caché: hits Redis durante la prueba", "Informativo", 577, "No medido", 557, "No aplica", "+615 (prod). Misses +0 en todas. ≈ 44 hits/min son de fondo (medido en estrés sin catálogo)."],
        ["CMP-12", "Frontend: CPU pico en estrés (%)", "Informativo", 150.36, 199, 194, "No aplica", "41 %. Go Orders ≤ 27%, Core ≤ 24%, PostgreSQL ≤ 80% (picos puntuales)."],
        ["CMP-13", "Frontend: RAM pico en estrés (MiB)", "Informativo", 1594, 2700, 3330, "No aplica", "180 MiB. next dev crece durante la carga."],
        ["CMP-14", "Home (Admin, 440 px): solicitudes durante 3.000 avisos", "Sin agotamiento", "6.236 (captura de una sesión de ~27 min; no comparable)", 3096, 32, "Aprobado", "32 (imagen prod). Línea base → después: −99,0%."],
        ["CMP-15", "Home (Admin, 440 px): solicitudes fallidas", "0", "Sí (ERR_INSUFFICIENT_RESOURCES)", 1318, 0, "Aprobado", "0 (prod)."],
        ["CMP-16", "Listado de órdenes: solicitudes / fallidas con 3.000 avisos", "0 fallidas", "Observado sin conteo", "6.000 / 4.185", "24 / 0", "Aprobado", "24 / 0 (prod)."],
    ]
    last = table(ws, ref, r + 1, h, cmp_rows, status_idx=6, height=48, extra=var)
    for rr in range(r + 2, last + 1):
        for c in "EFG":
            if isinstance(ws[f"{c}{rr}"].value, float):
                ws[f"{c}{rr}"].number_format = "#,##0.00"
            elif isinstance(ws[f"{c}{rr}"].value, int):
                ws[f"{c}{rr}"].number_format = "#,##0"
    note_row(ws, last + 1, ("Evidencia: QA-05 → " + A + "qa05_historico/ · línea base → " + A + "linea_base/ · después → " + D + " · diagnóstico prod → " + K +
                            ". Estado = cumplimiento del umbral con la versión después (next dev). La línea base ya cumplía en dev: la mejora frente a QA-05 no se "
                            "atribuye a una corrección de esta fase (ver causas)."), ref["B38"])

    r = last + 3
    section(ws, ref, r, "2. DEF-PERF-01 · reproducción controlada (Chrome real + avisos sintéticos en Redis)")
    h2 = ["ID", "Escenario", "Avisos", "Solicitudes antes", "Fallidas antes", "Solicitudes después", "Estado", "Notas y evidencia"]
    red = ("Reducción de solicitudes", '=IF(AND(ISNUMBER(E{r}),ISNUMBER(G{r}),E{r}<>0),1-G{r}/E{r},"—")', "0.0%")
    rep = [
        ["REP-01", "Home, Jefe de Operaciones, 1280 px, 3 ráfagas de 500 + 1.500", 3000, 3024, 1192, 16, "Aprobado", "Después: 0 fallidas, 0 errores de consola, 1 WebSocket. " + A + "DEF-PERF-01_repro_home_antes.json · " + D + "DEF-PERF-01_repro_home_despues.json"],
        ["REP-02", "Home, Administrador, 440 px (como la captura), mismas ráfagas", 3000, 3096, 1318, 32, "Aprobado", "Antes: summary 3.032 (contador del Sidebar, una por aviso) e integrations 32 (tarjetas, agrupadas por React). " + A + "DEF-PERF-01_repro_home_admin_movil_antes.json"],
        ["REP-03", "Home, Administrador, 440 px, flujo sostenido ~100 avisos/s durante 30 s", 3000, 3540, 919, 124, "Aprobado", A + "DEF-PERF-01_repro_home_admin_movil_flujo_antes.json · " + D + "DEF-PERF-01_repro_home_admin_movil_flujo_despues.json"],
        ["REP-04", "Listado de órdenes (/ordenes/todas/listado), Jefe, ráfagas", 3000, 6000, 4185, 24, "Aprobado", "Antes: exactamente 1 orders + 1 summary por aviso. " + A + "DEF-PERF-01_repro_ordenes_antes.json"],
        ["REP-05", "Home Admin 440 px y listado con la imagen prod (next start)", 3000, "No medido", "No medido", 32, "Aprobado", "Listado prod: 24 solicitudes, 0 fallidas. " + D + "DEF-PERF-01_PROD_repro_*_despues.json"],
        ["REP-06", "Frescura: 1 aviso y ráfaga de 500 en el listado", 500, "No aplica", "No aplica", 6, "Aprobado", "1 aviso: recarga a los 2 ms. 500 avisos: 6 solicitudes; la última, 1.053 ms después del último aviso (estado final garantizado). " + D + "DEF-PERF-01_frescura_ordenes_despues.json"],
        ["REP-07", "Cambio real: cancelar una orden Pendiente con el Home abierto", 1, "No aplica", "No aplica", "10 → 9", "Aprobado", "La tarjeta «Órdenes por validar» cambió en 367 ms sin recargar la página. " + D + "DEF-PERF-01_cambio_real_home_despues.json"],
    ]
    last = table(ws, ref, r + 1, h2, rep, status_idx=6, height=60, extra=red)
    for rr in range(r + 2, last + 1):
        for c in "DEFG":
            if isinstance(ws[f"{c}{rr}"].value, int):
                ws[f"{c}{rr}"].number_format = "#,##0"

    r = last + 2
    section(ws, ref, r, "3. Causas identificadas")
    h3 = ["ID", "Defecto", "Causa", "Tipo", "Cómo se demostró", "Corrección", "Estado", "Evidencia"]
    cau = [
        ["CAU-01", "DEF-PERF-01", "Cada aviso order.changed provocaba una consulta inmediata en cada vista suscrita, sin agrupación: Sidebar (usePreparedCount), listado (useOrders), bandejas y registro llamaban a reload() por aviso. Una importación de 1.500 órdenes genera ≥ 3.000 avisos → miles de fetch simultáneos → Chrome agota sus recursos de red (ERR_INSUFFICIENT_RESOURCES).",
         "Confirmada", "Reproducido 4 veces; conteo exacto 1 solicitud/aviso/vista; desaparece con la corrección.", "Intervalo de 1 s por suscriptor en useOrdersSocket (primer aviso inmediato, el resto agrupado en una recarga final).", "Aprobado", A + "DEF-PERF-01_repro_*_antes.json"],
        ["CAU-02", "DEF-PERF-01", "«Maximum update depth exceeded» es la advertencia de React en desarrollo por > 50 vaciados seguidos de efectos que programan estado: cada aviso cambia refresh en HomeView y el efecto de HomeCards hace setError(null). La pila de la captura (useOrdersSocket.ts 50:30 → 78:40 → setRefresh) coincide con el código actual.",
         "Hipótesis consistente (no reproducida)", "Limitación: no pudo reproducirse en 3 corridas controladas (headless); mecanismo y pila verificados en el código. La saturación HTTP sí se reprodujo y corrigió.", "Misma corrección: con 1 recarga por segundo como máximo no hay cadenas de renders consecutivos.", "Aprobado", EV + "01_antes/qa05_historico/QA05_Volumen_13_Defecto_frontend_WebSocket.png"],
        ["CAU-03", "DEF-PERF-01", "Las conexiones repetidas (me → ws-ticket → ws) de la captura coinciden con cargas completas de página (las fuentes geist se vuelven a pedir), por ejemplo recargas manuales durante la sesión.",
         "Hipótesis (no reproducida)", "En las corridas controladas: 1 WebSocket por sesión, 0 reconexiones y 0 recargas, antes y después.", "No requiere cambio.", "No aplica", A + "DEF-PERF-01_repro_*_antes.json (ws, documents)"],
        ["CAU-04", "DEF-PERF-02 / 03", "El BFF de las pruebas es el servidor de desarrollo de Next (next dev, webpack, polling): compila y verifica en caliente y consume 100-199% CPU y hasta 3,3 GiB. Go responde en 6-20 ms; las consultas SQL tardan < 2 ms.",
         "Confirmada", "Mismos scripts contra la imagen prod (next start): p95 71 ms y 76 ms; CPU frontend ≤ 41%, ≤ 180 MiB.", "Sin cambio de código. Medir y desplegar con la imagen prod.", "Aprobado", K + "k6_estres_PROD.txt · " + K + "k6_cache_PROD.txt"],
        ["CAU-05", "DEF-PERF-02 / 03", "La mejora de QA-05 (4,37 s / 730 ms) a la línea base (1,31 s / 239 ms) ocurrió antes de esta fase: coincide con Next 16.3.8 → 16.4.6 y con status_changed_at, pero no se aisló cuál influyó.",
         "Hipótesis no verificada", "No se volvió a medir la versión anterior.", "No aplica.", "No aplica", A + "linea_base/"],
    ]
    last = table(ws, ref, r + 1, h3, cau, status_idx=6, height=120)

    r = last + 2
    section(ws, ref, r, "4. Pruebas de regresión")
    h4 = ["ID", "Prueba", "Alcance", "Comando / método", "Esperado", "Obtenido", "Estado", "Evidencia"]
    reg = [
        ["REG-01", "Typecheck", "frontend-web", "npx tsc --noEmit", "0 errores", "0 errores", "Aprobado", P + "typecheck.txt"],
        ["REG-02", "Lint", "frontend-web", "npm run lint", "0 errores", "0 errores; 1 advertencia previa (<img> en login)", "Aprobado", P + "lint.txt"],
        ["REG-03", "Vitest", "frontend-web", "npx vitest run", "Todo aprobado", "132/132 (126 previas + 6 nuevas de useOrdersSocket: agrupación, último aviso, una conexión, desmontaje, cierre de sesión y cambio de empresa)", "Aprobado", P + "vitest.txt"],
        ["REG-04", "Build de Next.js", "Imagen prod", "docker build --target prod (ejecuta npm run build)", "Compila", "Compilación correcta; imagen nexuswst-frontend:perf-prod-2026-12-02", "Aprobado", P + "next_build_imagen_prod.txt"],
        ["REG-05", "Playwright Home", "e2e/home.spec.ts", "npx playwright test (seed recargado)", "Aprobado", "7/7: 5 perfiles, recordatorios y teléfono 390 px", "Aprobado", P + "playwright_home_ordenes_avisos.txt"],
        ["REG-06", "Playwright listado de órdenes", "e2e/orders-table.spec.ts", "Listado y asignación a 360/390/768/1024 px", "Aprobado", "8/8", "Aprobado", P + "playwright_home_ordenes_avisos.txt"],
        ["REG-07", "Playwright WebSocket y campana", "e2e/seguimiento-avisos.spec.ts", "Avisos en vivo y seguimiento", "Aprobado", "2/2 (incidencia y entrega llegan en vivo)", "Aprobado", P + "playwright_home_ordenes_avisos.txt"],
        ["REG-08", "Autenticación", "Keycloak + Auth.js + BFF", "Login OIDC real (curl y Chrome) en todas las corridas; /bff/core/v1/auth/me 200", "Sesión válida", "OK en dev y prod; CSP prod sin 'unsafe-eval'", "Aprobado", P + "scripts/login.sh"],
        ["REG-09", "Go test", "Core / Orders", "No aplica", "—", "Sin cambios en Go", "No aplica", ""],
    ]
    last = table(ws, ref, r + 1, h4, reg, status_idx=6, height=45)

    r = last + 2
    section(ws, ref, r, "5. Limitaciones del entorno")
    h5 = ["ID", "Limitación", "Alcance", "Efecto", "Mitigación", "Pendiente", "Estado", "Evidencia"]
    lim = [
        ["LIM-01", "Pruebas sobre next dev", "Entorno local", "Latencias del BFF 5-15 veces mayores que con la imagen prod; p99 dev 2,57 s (estrés) y 967 ms (caché).", "Diagnóstico con la imagen prod en el mismo stack.", "Repetir en el servidor de despliegue.", "No aplica", K],
        ["LIM-02", "Un solo equipo", "k6, Chrome y Docker comparten CPU", "Las cifras incluyen contención local.", "Sin otras cargas durante las corridas.", "—", "No aplica", ""],
        ["LIM-03", "Avisos sintéticos", "DEF-PERF-01", "Se publican en Redis, sin importar 1.500 órdenes reales.", "Mismo canal y formato que el servicio; un cambio real se verificó aparte (REP-07).", "—", "No aplica", P + "scripts/"],
        ["LIM-04", "Chrome headless", "DEF-PERF-01", "La advertencia «Maximum update depth» no se reprodujo.", "Mecanismo y pila verificados en el código.", "Observar en Chrome con ventana durante la próxima importación.", "No aplica", ""],
        ["LIM-05", "Sesión compartida en k6", "EST-03 / EST-05", "Una cookie para todos los VU, como en QA-05.", "Condición idéntica a la original.", "—", "No aplica", ""],
    ]
    last = table(ws, ref, r + 1, h5, lim, status_idx=6, height=55)
    note_row(ws, last + 2, "Evidencias locales (excluidas de Git): " + EV + " — índice en LEEME.md. Sin contraseñas, cookies, tokens ni tickets.", ref["B38"])
    ws.freeze_panes = "C10"


def build_historial_sheet(wb):
    ref = wb["Estrés y carga"]
    ws = clone_sheet(wb, "Estrés y carga", "Historial de cambios")
    ws["B1"] = "QA-05 | Historial de cambios"
    ws["C3"] = "QA-05 | Historial de versiones del documento"
    ws["G5"] = HOY
    ws["C8"] = "Control de versiones de la planilla de estrés, carga, caché y volumen. La v1.0 queda intacta en su propio archivo."
    ws["F8"] = "Versión del sistema evaluada en v1.1: " + VERSION + ". Fecha de revisión: 02-12-2026."
    h = ["Versión", "Fecha", "Autor", "Cambios en el documento", "Alcance técnico evaluado", "Resultado", "Estado", "Referencia"]
    rows = [
        ["v1.0", dt.datetime(2026, 12, 1), AUTOR, "Ejecución original QA-05: hojas Estrés y carga y Volumen.",
         "Next.js 16.3.8 (next dev) como BFF; Go 1.26.10; pgx 5.7.5; k6 v2.4.0; importación de 1.500 órdenes.",
         "EST-03 y EST-05 incumplen p95; DEF-PERF-01 en la interfaz tras el volumen. 3 defectos DEF-PERF.", "Aprobado", "Pruebas estres y volumen NexusWSTv1.0.xlsx"],
        ["v1.1", HOY, AUTOR + " (asistido por Claude Code)",
         "Fecha de revisión y versión evaluada (H4:I5) en ambas hojas; columnas J-L «v1.1» con estado, verificación y evidencia; nota de revisión; hojas nuevas «Rendimiento v1.1» (comparación, reproducción de DEF-PERF-01, causas, regresión y limitaciones) e «Historial de cambios».",
         "Fase 3 de rendimiento: línea base de la versión consolidada (fusión de Cristopher y Fase 2 de seguridad), intervalo de 1 s en useOrdersSocket para las vistas que recargan con cada aviso, diagnóstico con la imagen prod y EXPLAIN ANALYZE.",
         "DEF-PERF-01 cerrado (0 solicitudes fallidas; 16-124 solicitudes en vez de 3.024-6.000). DEF-PERF-02 y 03: umbrales cumplidos con los mismos scripts; causa de entorno (next dev).",
         "Aprobado", "Registro defectos NexusWST v1.0 (1).xlsx — hoja «Corrección de defectos»"],
    ]
    last = table(ws, ref, 10, h, rows, status_idx=6, height=150)
    for r in range(11, last + 1):
        ws[f"C{r}"].number_format = "dd-mm-yyyy"
    ws.freeze_panes = "C11"


def build_perf():
    wb = openpyxl.load_workbook(PERF_IN)
    build_original_sheets(wb)
    build_rendimiento_sheet(wb)
    build_historial_sheet(wb)
    wb.save(PERF_OUT)


# ------------------------------------------------------------------ Registro de defectos
DEF_PERF = [
    ["DEF-PERF-01", "Actualización excesiva del frontend",
     "Tras importación masiva, Home/listado presenta ciclos de actualización y solicitudes pendientes/fallidas (Maximum update depth exceeded; net::ERR_INSUFFICIENT_RESOURCES; 6.230 solicitudes).",
     "QA-05 VOL-02/VOL-05 · Volumen + revisión de interfaz", "Destacado", "Alto", "Abrir", HOY,
     "Confirmada: cada aviso order.changed del WebSocket provocaba una consulta inmediata en cada vista suscrita, sin agrupación (Sidebar usePreparedCount, useOrders, bandeja de empaque, registro y actividad llamaban a reload() por aviso). ≥ 3.000 avisos de una importación → miles de fetch simultáneos → ERR_INSUFFICIENT_RESOURCES. «Maximum update depth» (advertencia de desarrollo): cadena refresh → efecto de HomeCards con setState; misma pila que la captura. No hubo reconexiones del WebSocket en las reproducciones.",
     "useOrdersSocket(onEvent, throttleMs): intervalo opcional por suscriptor (el primer aviso se entrega al instante; los siguientes se agrupan en una llamada final con el aviso más reciente). LIVE_REFRESH_MS = 1000 en las vistas que recargan con cualquier aviso. La campana y el detalle de empaque siguen recibiendo cada aviso. Sin cambios en el backend ni en dependencias.",
     "Una consulta por aviso y por vista; 3.024-6.000 solicitudes y 919-4.185 fallidas con 3.000 avisos",
     "Como máximo una recarga por segundo y vista; 16-124 solicitudes, 0 fallidas",
     "frontend-web/src/hooks/useOrdersSocket.ts\nfrontend-web/src/hooks/useOrders.ts\nfrontend-web/src/hooks/usePreparedCount.ts\nfrontend-web/src/features/home/components/HomeView.tsx\nfrontend-web/src/features/packing/hooks/usePackingQueue.ts\nfrontend-web/src/features/registry/hooks/useActivity.ts\nfrontend-web/src/features/registry/hooks/useRegistry.ts\nfrontend-web/tests/home.test.jsx\nfrontend-web/tests/orders-socket.test.jsx (nuevo)",
     "Reproducción controlada (Chrome + 3.000 avisos en Redis) en Home 1280/440 px y listado, en dev y en imagen prod; frescura (1 y 500 avisos); cambio real de estado con el Home abierto; tsc; lint; Vitest 132/132; next build; Playwright Home 7/7, listado 8/8 (360-1024 px), avisos en vivo 2/2.",
     "Aprobado (saturación HTTP): 0 ERR_INSUFFICIENT_RESOURCES y 0 errores de consola (antes 919-4.185); solicitudes −96% a −99,6%; 1 WebSocket por sesión sin reconexiones; la última recarga llega ≤ 1,05 s después del último aviso; cambio real reflejado en 367 ms sin recargar.",
     EV + "01_antes/DEF-PERF-01_repro_*_antes.json\n" + EV + "02_despues/DEF-PERF-01_repro_*_despues.json\n" + EV + "02_despues/DEF-PERF-01_cambio_real_home_despues.json\n" + EV + "03_pruebas/",
     "Cerrado", AUTOR,
     "LIMITACIÓN: «Maximum update depth exceeded» NO pudo reproducirse en las pruebas controladas (Chrome headless, 3 corridas); se mantiene como hipótesis consistente con la pila de la captura. La saturación de solicitudes HTTP (ERR_INSUFFICIENT_RESOURCES) SÍ se reprodujo, se corrigió y se verificó. Las conexiones repetidas de la captura coinciden con recargas de página. Efecto secundario: las vistas pueden mostrar hasta 1 s de retraso durante ráfagas."],
    ["DEF-PERF-02", "Latencia p95 bajo estrés",
     "Incumplimiento del umbral de latencia en el ensayo de estrés HTTP (p95 4,37 s > 2 s). No hubo fallos HTTP.",
     "QA-05 EST-03 · k6 estrés", "Bajo", "Medio", "Abrir", HOY,
     "Entorno: el BFF de las pruebas es el servidor de desarrollo de Next (next dev con webpack y polling), que satura la CPU (194-199%) y crece hasta 3,3 GiB. Go responde en 6-20 ms, el conteo y la página de /v1/orders tardan < 2 ms (EXPLAIN ANALYZE), PostgreSQL 99,97% de aciertos de caché, pools de 10 conexiones sin saturar. status_changed_at y sus triggers operativos.",
     "Sin cambio de código (no hay causa en el código). Diagnóstico con la imagen prod del frontend (next start) en el mismo stack y con el mismo estres.js.",
     "QA-05: p95 4,37 s; 2.616 HTTP; 8,70 req/s",
     "Línea base: p95 1,31 s. Después (dev): p95 1,03 s; p99 2,57 s; 0%. BFF prod: p95 71,34 ms; p99 86,30 ms",
     "Ninguno",
     "estres.js original (mismos umbrales) en dev antes y después; mismo script contra la imagen prod; docker stats; EXPLAIN ANALYZE.",
     "Aprobado: umbral cumplido (p95 1,03 s < 2 s; errores 0%; checks 100%; recuperación p95 196 ms). Con BFF compilado: p95 71 ms.",
     EV + "01_antes/linea_base/estres.txt\n" + EV + "02_despues/k6_estres_dev_despues.txt\n" + EV + "03_pruebas/k6_diagnostico/k6_estres_PROD.txt\n" + EV + "04_logs/postgres_explain_analyze.txt",
     "Resuelto", AUTOR,
     "«Resuelto» = umbral cumplido y causa demostrada, sin corrección de código en esta fase. La mejora QA-05 → línea base es previa a la fase (Next 16.4.6 / status_changed_at; no aislada). La línea base tuvo 2 timeouts (0,03%). Asignado originalmente a Cristopher Lobos Martinez. Confirmar en el servidor de despliegue."],
    ["DEF-PERF-03", "Latencia de catálogo con caché",
     "Consulta de comunas con caché precargado supera el objetivo p95 (730,31 ms > 500 ms). Redis registra 0 misses adicionales.",
     "QA-05 EST-05 · k6 caché", "Menor", "Bajo", "Abrir", HOY,
     "Entorno: mismo BFF en next dev. Redis funciona (misses +0; ≈ 1 hit por solicitud) y Go responde la consulta en 6-13 ms; la latencia restante es del BFF en desarrollo (sesión + reenvío). Las métricas de Redis son globales: ≈ 44 hits/min son de fondo.",
     "Sin cambio de código. No se modificaron TTL, autenticación ni aislamiento. Diagnóstico con la imagen prod.",
     "QA-05: p95 730,31 ms; 382 HTTP",
     "Línea base: p95 239,01 ms. Después (dev): p95 268,49 ms; p99 966,90 ms. BFF prod: p95 76,07 ms",
     "Ninguno",
     "cache.js original (mismos umbrales) en dev antes y después; mismo script contra la imagen prod; contadores de Redis antes y después.",
     "Aprobado: p95 268,49 ms < 500 ms; 0% errores; 100% checks; +557 hits / +0 misses. BFF prod: p95 76 ms.",
     EV + "01_antes/linea_base/cache.txt\n" + EV + "02_despues/k6_cache_dev_despues.txt\n" + EV + "03_pruebas/k6_diagnostico/k6_cache_PROD.txt",
     "Resuelto", AUTOR,
     "«Resuelto» = umbral cumplido y causa demostrada, sin corrección de código. p99 en dev (967 ms) por variabilidad de next dev. Asignado originalmente a Cristopher Lobos Martinez."],
]


def build_correccion():
    wb = openpyxl.load_workbook(DEF_BAK)  # siempre desde el respaldo previo a la Fase 3
    ws = wb["Corrección de defectos"]
    assert ws["B14"].value == "DEF-SEG-11" and ws["B16"].value == "RESUMEN DEF-SEG", "estructura inesperada del respaldo"
    seg_before = [[c.value for c in row] for row in ws.iter_rows(min_row=4, max_row=14, min_col=2, max_col=20)]

    ws["B1"] = "CORRECCIÓN DE DEFECTOS | NexusWST · Fase 2 seguridad y Fase 3 rendimiento (02-12-2026)"
    # Se quita el resumen y la nota de la Fase 2 (filas 16-22) y se vuelven a escribir debajo de los DEF-PERF.
    for rng in list(ws.merged_cells.ranges):
        if rng.min_row >= 15:
            ws.unmerge_cells(str(rng))
    for row in ws.iter_rows(min_row=15, max_row=40, min_col=2, max_col=20):
        for c in row:
            c.value = None
            c._style = copy(ws["A1"]._style)

    cols = [chr(i) for i in range(ord("B"), ord("T") + 1)]
    for i, vals in enumerate(DEF_PERF):
        r = 15 + i
        for c, v in zip(cols, vals):
            set_cell(ws, f"{c}{r}", v, ws[f"{c}14"])
        ws[f"I{r}"].number_format = ws["I14"].number_format
        ws.row_dimensions[r].height = ws.row_dimensions[14].height
    last = 15 + len(DEF_PERF) - 1

    src_h, src_v = ws["B3"], ws["B4"]
    r = last + 2
    for title, prefix in (("RESUMEN DEF-SEG", "DEF-SEG-*"), ("RESUMEN DEF-PERF", "DEF-PERF-*")):
        set_cell(ws, f"B{r}", title, src_h)
        set_cell(ws, f"C{r}", "CANTIDAD", ws["C3"])
        for i, val in enumerate(["Abrir", "Resuelto", "Cerrado"], start=1):
            set_cell(ws, f"B{r + i}", val, src_v)
            set_cell(ws, f"C{r + i}", f'=COUNTIFS($B$4:$B${last},"{prefix}",$R$4:$R${last},B{r + i})', ws["C4"])
        set_cell(ws, f"B{r + 4}", "Total", src_v)
        set_cell(ws, f"C{r + 4}", f"=SUM(C{r + 1}:C{r + 3})", ws["C4"])
        r += 6
    ws.merge_cells(f"B{r}:T{r}")
    set_cell(ws, f"B{r}", ("Hoja central de seguimiento de la estabilización. Fase 2 (02-12-2026): DEF-SEG. Fase 3 (02-12-2026): DEF-PERF. «Cerrado» = corrección "
                           "aplicada y verificada con regresión; «Resuelto» = umbral cumplido en la re-prueba con causa demostrada, sin corrección de código en la fase; "
                           "«Abrir» = sin corrección (motivo en Corrección aplicada). Los DEF-PLN se agregarán en la fase siguiente. Hoja original «Registro de defectos» sin "
                           "modificar. Evidencias: test/Security/regresion_2026-12-02/ y test/performance/regresion_2026-12-02/ (LEEME.md)."), ws["C4"])
    ws.row_dimensions[r].height = 60

    # Listas (extensión x14 que openpyxl no conserva): se recrean con las mismas referencias de la hoja original.
    ws.data_validations.dataValidation = []
    for col, ref in (("F", "$V$4:$V$7"), ("G", "$X$4:$X$7"), ("H", "$Z$4:$Z$6"), ("R", "$Z$4:$Z$6")):
        dv = DataValidation(type="list", formula1=f"='Registro de defectos'!{ref}", allow_blank=True)
        dv.add(f"{col}4:{col}40")
        ws.add_data_validation(dv)
    ws.auto_filter.ref = f"B3:T{last}"

    seg_after = [[c.value for c in row] for row in ws.iter_rows(min_row=4, max_row=14, min_col=2, max_col=20)]
    assert seg_before == seg_after, "las filas DEF-SEG cambiaron"
    wb.save(DEF)


if __name__ == "__main__":
    build_perf()
    build_correccion()
    print("OK", PERF_OUT.name, "|", DEF.name)
