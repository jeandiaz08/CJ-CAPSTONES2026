# Genera la planilla de seguridad v1.1 y la hoja «Corrección de defectos» (Fase 2, 02-12-2026).
# No modifica el archivo v1.0 de seguridad; el registro de defectos se respalda antes de editarlo.
# Uso: python -I generar_planillas_seguridad.py   (desde test/Security/regresion_2026-12-02)
import datetime as dt
import shutil
from copy import copy
from pathlib import Path

import openpyxl
from openpyxl.formatting.rule import CellIsRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

HERE = Path(__file__).resolve().parent
DOCS = HERE.parent.parent / "docs"
SEG_IN = DOCS / "Pruebas seguridad NexusWST v1.0 (1).xlsx"
SEG_OUT = DOCS / "Pruebas seguridad NexusWST v1.1.xlsx"
DEF = DOCS / "Registro defectos NexusWST v1.0 (1).xlsx"
DEF_BAK = DOCS / "Registro defectos NexusWST v1.0 (1) - respaldo antes Fase 2 seguridad.xlsx"

HOY = dt.datetime(2026, 12, 2)
AUTOR = "Jean Carlos Diaz Perez"
VERSION = "jean_dev @ 48c3b9e (post fusión Cristopher 3d0ab06) + correcciones Fase 2 sin commit"
EV = "test/Security/regresion_2026-12-02/"
ESTADOS = '"Pendiente,Aprobado,Fallido,Bloqueado,No aplica"'


def style_from(dst, src):
    dst._style = copy(src._style)


def set_cell(ws, addr, value, src=None):
    ws[addr] = value
    if src is not None:
        style_from(ws[addr], src)


def add_status_cf(ws, rng):
    # Mismo formato que la regla original H11:H17 de «Plan de seguridad»: color de texto.
    for val, font in (("Aprobado", "375623"), ("Pendiente", "806000"), ("Fallido", "9C0006")):
        ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{val}"'], font=Font(color=font)))


def solid(color):
    # En formatos condicionales Excel toma el color de bgColor: se fijan ambos, como en el original.
    return PatternFill(fill_type="solid", start_color=color, end_color=color)


def add_status_dv(ws, rng):
    dv = DataValidation(type="list", formula1=ESTADOS, allow_blank=True)
    dv.add(rng)
    ws.add_data_validation(dv)


def revision_header(ws):
    """Fecha de revisión y versión evaluada junto a los datos de ejecución (H4:I5), sin tocar G5."""
    for col in ("H", "I"):
        style_from(ws[f"{col}4"], ws["G4"])
        style_from(ws[f"{col}5"], ws["G5"])
    ws["H4"] = "FECHA DE REVISIÓN (v1.1)"
    ws["H5"] = HOY
    ws["H5"].number_format = "dd-mm-yyyy"
    ws["I4"] = "VERSIÓN EVALUADA (v1.1)"
    ws["I5"] = "jean_dev @ 48c3b9e + correcciones Fase 2 (sin commit)"
    ws["I5"].number_format = "General"
    for addr in ("H4", "I4", "I5"):
        ws[addr].alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    ws.row_dimensions[4].height = max(ws.row_dimensions[4].height or 0, 27)
    ws.row_dimensions[5].height = max(ws.row_dimensions[5].height or 0, 54)


def extra_columns(ws, first_row, last_row, headers, widths, rows_values, status_col=None):
    """Agrega columnas J.. con el estilo de H/I (encabezado fila 10 y datos)."""
    cols = [chr(ord("J") + i) for i in range(len(headers))]
    for c, h, w in zip(cols, headers, widths):
        set_cell(ws, f"{c}10", h, ws["I10"])
        ws.column_dimensions[c].width = w
    for r in range(first_row, last_row + 1):
        vals = rows_values.get(ws[f"B{r}"].value)
        for i, c in enumerate(cols):
            style_from(ws[f"{c}{r}"], ws[f"I{r}"])
            if vals is not None:
                ws[f"{c}{r}"] = vals[i]
    if status_col:
        rng = f"{status_col}{first_row}:{status_col}{last_row}"
        add_status_dv(ws, rng)
        add_status_cf(ws, rng)
    ws.auto_filter.ref = f"B10:{cols[-1]}{last_row}"


# ------------------------------------------------------------------ Planilla de seguridad v1.1
def build_seg():
    assert not SEG_OUT.exists() or True
    wb = openpyxl.load_workbook(SEG_IN)

    # --- Plan de seguridad: estado y resultado de la regresión v1.1 por bloque SEG.
    ws = wb["Plan de seguridad"]
    revision_header(ws)
    plan = {
        "SEG-01": ("Aprobado", "Repetido dos veces el 02-12 (ZAP 2.17.1 pasivo, solo localhost, 3 perfiles con login/logout). Tras el frontend: 18 tipos (0/5/5/8), sin 10038 ni 10020. Final, con la CSP nueva de Keycloak: 16 tipos (0 altas, 3 medias, 5 bajas, 8 informativas); desaparecen en /auth «CSP Wildcard» y «No Fallback». Restantes: unsafe-inline (Keycloak y app, residual), unsafe-eval (solo next dev) y cookies de Keycloak (DEF-SEG-04, intencional).",
                   EV + "05_keycloak/QA06_SEG01_Informe_OWASP_ZAP_final_keycloak_2026-12-02.html\n" + EV + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md\n" + EV + "02_despues/QA06_SEG01_Informe_OWASP_ZAP_regresion_2026-12-02.html"),
        "SEG-02": ("Aprobado", "Reverificado tras pgx 5.9.2: sin cookies 401; cliente1 (empresa 1) ve solo sus 13 órdenes (página completa), detalle propio 200, orden ajena 6377 (empresa 900050) 404, perfiles internos 403. Limitaciones de SEG-02.1 y 02.3 cubiertas.",
                   EV + "03_pruebas/SEG-02.1_acceso_sin_cookies_bff_orders.txt\n" + EV + "03_pruebas/PW_seg_regresion_observaciones.jsonl (SEGR-04)"),
        "SEG-03": ("Pendiente", "Cookies Auth.js HttpOnly/Lax, sesión sin tokens y cierre de sesión OK (SEGR-05). Se mantiene Fallido SEG-03.3B (reutilización tras logout, OBS-SEG-01: sin revocación inmediata, fuera de alcance) y Pendiente renovación/HTTPS.",
                   EV + "03_pruebas/PW_seg_regresion_observaciones.jsonl (SEGR-05)"),
        "SEG-04": ("Aprobado", "4/4 pruebas Go de ticket WS con Redis base 15 en la suite completa de Orders; navegador abre /api/orders/ws (ticket omitido) y la conexión se mantiene con CSP connect-src 'self' (SEGR-01). SEG-04.5 sigue pendiente.",
                   EV + "03_pruebas/B3_go_test_orders.txt\n" + EV + "03_pruebas/PW_seg_regresion_observaciones.jsonl (SEGR-01)"),
        "SEG-05": ("Aprobado", "go test -count=1 completo: Core 58/58; Orders 100 aprobadas y 1 fallida preexistente por precondición de datos (TestPackageCountAndManifest, igual con pgx 5.7.5). Paquetes auth, tenant y webhooks en verde.",
                   EV + "03_pruebas/B3_go_test_core.txt\n" + EV + "03_pruebas/B3_go_test_orders.txt\n" + EV + "03_pruebas/B3_go_test_orders_control_pgx5.7.5_TestPackageCountAndManifest.txt"),
        "SEG-06": ("Aprobado", "Después: npm audit 0 (antes 18: 5 C/3 A/10 M); --omit=dev 0 (antes 3: 1 C/2 A); govulncheck Core y Orders «No vulnerabilities found» en símbolo, paquete y módulo (antes 3 alcanzables + 2 importados + 19 en módulos).",
                   EV + "01_antes/\n" + EV + "02_despues/"),
        "SEG-07": ("No aplica", "No reejecutado en v1.1: las correcciones no tocan la importación Excel. Se mantiene el resultado del 01-12.", "QA06_SEG07_* (01-12-2026)"),
    }
    extra_columns(ws, 11, 17, ["Estado v1.1 (02-12-2026)", "Resultado regresión v1.1", "Evidencia v1.1"], [18, 62, 48], plan, status_col="J")
    for r in range(11, 18):
        ws.row_dimensions[r].height = max(ws.row_dimensions[r].height or 0, 120)
    ws.merge_cells("B21:L21")
    set_cell(ws, "B21", "Revisión v1.1 (02-12-2026): columnas J-L, hojas «Regresión v1.1» e «Historial de cambios». Los resultados de la ejecución del 01-12 (columnas B-I) se conservan sin cambios. Evidencias locales: test/Security/regresion_2026-12-02/ (ver LEEME.md).", ws["B20"])
    ws.row_dimensions[21].height = 30

    # --- Hallazgos: estado v1.1 de cada HAL-SEG.
    ws = wb["Hallazgos"]
    revision_header(ws)
    zap = EV + "02_despues/DEF-SEG-01-02-03-04-05_ZAP_resumen_comparativo.md"
    hal = {
        "HAL-SEG-01": ("Aprobado", "Corregido con autorización: CSP del realm con default-src, form-action (incluye el origen de la app) y base-uri; probada antes en Report-Only. ZAP final: desaparecen «Wildcard» y «No Fallback» en /auth. Residual: script-src/style-src 'unsafe-inline' (kcContext y estilos en línea de Keycloakify). Persistente en el JSON del realm y en keycloak-update.sh.", EV + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md\n" + EV + "05_keycloak/DEF-SEG-01_csp_aplicada_recorrido.json"),
        "HAL-SEG-02": ("Aprobado", "Corregido: next.config.ts agrega Content-Security-Policy a todas las respuestas del frontend. ZAP ya no reporta 10038. Residual: script-src/style-src 'unsafe-inline' (Next sin nonce) y 'unsafe-eval' solo en next dev.", EV + "02_despues/DEF-SEG-01-02-03-04-05_cabeceras_http_despues.txt\n" + EV + "02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt"),
        "HAL-SEG-03": ("Aprobado", "Corregido: X-Frame-Options DENY y frame-ancestors 'none'. ZAP sin 10020; Chrome bloquea el encuadre de /login desde otro origen (SEGR-03).", EV + "03_pruebas/PW_seg_regresion_observaciones.jsonl (SEGR-03)\n" + zap),
        "HAL-SEG-04": ("Pendiente", "Investigado: atributos fijados en el código de Keycloak 26.8.1 (CookieScope), sin opción en el realm. KC_AUTH_SESSION_HASH y KEYCLOAK_SESSION sin HttpOnly por diseño (hashes leídos por JS, no autentican); las credenciales ya son HttpOnly+Secure; el resto son Set-Cookie de borrado. SameSite=None requiere HTTPS en producción. Riesgo residual documentado, sin cambios.", EV + "05_keycloak/DEF-SEG-04_analisis_cookies_keycloak.md"),
        "HAL-SEG-05": ("No aplica", "Observación sin cambio: 1 instancia en bundle de desarrollo.", zap),
        "HAL-SEG-06": ("Aprobado", "Corregido: X-Content-Type-Options nosniff en HTML, JS, CSS, fuentes, Auth.js y BFF (dev e imagen prod). ZAP 02-12: 1 instancia en /__nextjs_font/geist-latin.woff2, ruta interna de next dev que no existe en producción.", EV + "02_despues/DEF-SEG-01-02-03-04-05_cabeceras_http_despues.txt"),
        "HAL-SEG-07": ("No aplica", "Informativa sin cambio (Keycloak, ui_locales).", zap),
        "HAL-SEG-08": ("No aplica", "Informativa sin cambio (redirección 307 sin cuerpo).", zap),
        "HAL-SEG-09": ("No aplica", "Informativa sin cambio (parámetros OIDC/WS). Referrer-Policy strict-origin-when-cross-origin agregada también al frontend, lo que evita enviar la URL completa a otros orígenes.", zap),
        "HAL-SEG-10": ("No aplica", "Informativa: 33 instancias en bundles de next dev. El build productivo se verificó aparte.", zap),
        "HAL-SEG-11": ("No aplica", "Informativa sin cambio.", zap),
        "HAL-SEG-12": ("No aplica", "Informativa: 1 instancia (catálogo). Sin datos privados en caché.", zap),
        "HAL-SEG-13": ("Aprobado", "Corregido: next 16.3.8 → 16.4.6 (avisos oficiales: mínimo 16.4.5; RCE críticas desde 16.4.1). npm audit y --omit=dev sin hallazgos; tsc, lint, Vitest 126/126, build, imagen prod y Playwright OK.", EV + "02_despues/DEF-SEG-06-07_npm_audit_produccion_despues.json"),
        "HAL-SEG-14": ("Aprobado", "Corregido: @playwright/test/playwright 1.55.0 → 1.55.1 (parche del aviso GHSA-7mvr-c777-76hp). Causa de aparecer en --omit=dev: next declara @playwright/test como peer opcional y el lockfile lo marca devOptional. La imagen prod no contiene Playwright.", EV + "02_despues/DEF-SEG-06-07-09-10-11_imagenes_prod_versiones.txt"),
        "HAL-SEG-15": ("Aprobado", "Corregido: vitest 2.1.8 → 4.1.12, happy-dom 15.11.7 → 21.0.4, vite 5.4.21 → 6.4.6 (transitiva, compatible con Node 20.17), cross-spawn 7.0.6 → 7.1.2, typescript-eslint 8.72.1 → 8.74.0, minimatch → 11.0.10. Sin --force. Vitest 126/126.", EV + "02_despues/DEF-SEG-06-07-08_npm_audit_completo_despues.json"),
        "HAL-SEG-16": ("Aprobado", "Corregido: la línea base 02-12 ya usaba go1.26.11 (la etiqueta flotante golang:1.26-alpine se actualizó al reconstruir). Se fija ARG GO_VERSION=1.26.11 en ambos Dockerfile; govulncheck sin GO-2026-6859; binarios dev y prod con go1.26.11.", EV + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues.txt"),
        "HAL-SEG-17": ("Aprobado", "Corregido: golang.org/x/text v0.24.0 → v0.41.0 (cubre GO-2026-6629 y GO-2026-5970) en Core y Orders; x/sync v0.13.0 → v0.22.0 por dependencia.", EV + "02_despues/DEF-SEG-09-10-11_govulncheck_orders_despues.txt"),
        "HAL-SEG-18": ("Aprobado", "Corregido: pgx v5.7.5 → v5.9.2 en Core y Orders. También elimina GO-2026-4771/4772 (importados) y golang.org/x/crypto (19 avisos no alcanzables). El código usa el protocolo extendido por defecto (sin QueryExecModeSimpleProtocol).", EV + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues_verbose.txt"),
    }
    extra_columns(ws, 11, 28, ["Estado v1.1 (02-12-2026)", "Corrección / verificación v1.1", "Evidencia v1.1"], [18, 62, 48], hal, status_col="J")
    ws.merge_cells("B31:L31")
    set_cell(ws, "B31", "Revisión v1.1 (02-12-2026): columnas J-L. «Aprobado» = corrección aplicada y verificada; «Pendiente» = sin corrección (motivo en la columna K); «No aplica» = observación informativa sin acción.", plan_note_src(wb))
    ws.row_dimensions[31].height = 30

    # --- Resultados detallados: reverificación v1.1 por fila.
    ws = wb["Resultados detallados"]
    revision_header(ws)
    pw = EV + "03_pruebas/PW_seg_regresion_observaciones.jsonl"
    keep = "No reejecutado en v1.1 (sin cambios que lo afecten); se mantiene el resultado del 01-12."
    det = {
        "SEG-01": ("Aprobado", "ZAP repetido 02-12 (tras el frontend y, al final, con la CSP de Keycloak): 16 tipos (0/3/5/8). Ver Regresión v1.1 (CMP-05 y CMP-07).", EV + "05_keycloak/QA06_SEG01_Informe_OWASP_ZAP_final_keycloak_2026-12-02.html"),
        "SEG-02.1": ("Aprobado", "curl sin cookie jar ni cabecera Cookie a /bff/orders/v1/orders → 401 session_expired, sin datos. Cubre la limitación anotada.", EV + "03_pruebas/SEG-02.1_acceso_sin_cookies_bff_orders.txt"),
        "SEG-02.2": ("Aprobado", keep, "-"),
        "SEG-02.3": ("Aprobado", "SEGR-04: cliente1 (empresa 1) recibe 13 órdenes (limit 200, página completa), todas de su empresa.", pw),
        "SEG-02.4A": ("Aprobado", "SEGR-04: detalle de orden propia 200.", pw),
        "SEG-02.4B": ("Aprobado", "SEGR-04: orden 6377 de la empresa 900050 → 404.", pw),
        "SEG-02.5": ("Aprobado", "SEGR-04: /bff/core/v1/profiles?scope=internal → 403.", pw),
        "SEG-02.6": ("Aprobado", keep, "-"),
        "SEG-03.1": ("Aprobado", "SEGR-05: authjs.csrf-token, callback-url y session-token.0/.1 HttpOnly, SameSite Lax; Secure desactivado en HTTP local (pendiente HTTPS).", pw),
        "SEG-03.2": ("Aprobado", "SEGR-05: /api/auth/session solo con user y expires; sin access/refresh/id token.", pw),
        "SEG-03.3A": ("Aprobado", "SEGR-05: cierre de sesión → /login; sin cookies de sesión; ruta protegida redirige al login.", pw),
        "SEG-03.3B": ("Fallido", "Sin cambios: revocación inmediata fuera de alcance (no autorizada en esta fase). Sigue OBS-SEG-01.", "-"),
        "SEG-03.4": ("Aprobado", keep, "-"),
        "SEG-03.5": ("Pendiente", keep, "-"),
        "SEG-03.6": ("Pendiente", "Pendiente HTTPS. Recomendación: Secure y HSTS en el despliegue productivo.", "-"),
        "SEG-04.1": ("Aprobado", "4/4 PASS (TestWSTicketIsSingleUseAndExpires, HandshakeRejectsAccessToken, ChecksProfileAgain, RedisDown) dentro de go test ./... con Redis base 15.", EV + "03_pruebas/B3_go_test_orders.txt"),
        "SEG-04.2": ("Aprobado", "SEGR-01: Chrome abre ws://localhost/api/orders/ws?ticket=[omitido] y la conexión no se cierra; sin violación de connect-src.", pw),
        "SEG-04.3": ("Aprobado", keep, "-"),
        "SEG-04.4": ("Aprobado", keep, "-"),
        "SEG-04.5": ("Pendiente", keep, "-"),
        "SEG-05.1": ("Aprobado", "ok internal/platform/auth (Orders) en suite completa.", EV + "03_pruebas/B3_go_test_orders.txt"),
        "SEG-05.2": ("Aprobado", "ok internal/platform/auth (Core) en suite completa.", EV + "03_pruebas/B3_go_test_core.txt"),
        "SEG-05.3": ("Aprobado", "ok internal/shared/tenant (Core) en suite completa.", EV + "03_pruebas/B3_go_test_core.txt"),
        "SEG-05.4": ("Pendiente", "go test del paquete webhooks en verde (unitarias); integración externa no probada (simulada, fuera de alcance).", EV + "03_pruebas/B3_go_test_orders.txt"),
        "SEG-06.1": ("Aprobado", "Después: 0 vulnerabilidades (504 dependencias).", EV + "02_despues/DEF-SEG-06-07-08_npm_audit_completo_despues.json"),
        "SEG-06.2": ("Aprobado", "Después: 0 vulnerabilidades con --omit=dev.", EV + "02_despues/DEF-SEG-06-07_npm_audit_produccion_despues.json"),
        "SEG-06.3": ("Aprobado", "Después: No vulnerabilities found (go1.26.11, govulncheck v1.10.0, DB 24-11-2026).", EV + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues.txt"),
        "SEG-06.4": ("Aprobado", "Después: No vulnerabilities found.", EV + "02_despues/DEF-SEG-09-10-11_govulncheck_orders_despues.txt"),
        "SEG-07.1": ("Aprobado", keep, "-"),
        "SEG-07.2": ("Aprobado", keep, "-"),
        "SEG-07.3": ("Aprobado", keep, "-"),
        "SEG-07.4": ("Pendiente", keep, "-"),
    }
    extra_columns(ws, 11, 42, ["Estado v1.1", "Reverificación v1.1 (02-12-2026)", "Evidencia v1.1"], [16, 58, 46], det, status_col="J")
    ws.merge_cells("B45:L45")
    set_cell(ws, "B45", "Revisión v1.1 (02-12-2026): columnas J-L. El estado v1.1 refleja la última verificación; si dice «No reejecutado», se mantiene el resultado original.", plan_note_src(wb))

    build_regresion_sheet(wb)
    build_historial_sheet(wb)
    wb.save(SEG_OUT)


def plan_note_src(wb):
    return wb["Plan de seguridad"]["B20"]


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


def table(ws, ref, start_row, headers, rows, status_idx=None, height=90):
    """Escribe encabezado + filas con los estilos de la hoja original (fila 10 y 11)."""
    src = ref
    cols = [chr(ord("B") + i) for i in range(len(headers))]
    for c, h in zip(cols, headers):
        set_cell(ws, f"{c}{start_row}", h, src[f"{c}10"])
    ws.row_dimensions[start_row].height = 30
    for i, vals in enumerate(rows, start=1):
        r = start_row + i
        for c, v in zip(cols, vals):
            # La columna D de la plantilla tiene formato de hipervínculo: se usa el de E.
            set_cell(ws, f"{c}{r}", v, src["E11" if c == "D" else f"{c}11"])
            ws[f"{c}{r}"].number_format = "General"
        ws.row_dimensions[r].height = height
    last = start_row + len(rows)
    if status_idx is not None:
        sc = cols[status_idx]
        add_status_dv(ws, f"{sc}{start_row + 1}:{sc}{last}")
        add_status_cf(ws, f"{sc}{start_row + 1}:{sc}{last}")
    return last


def build_regresion_sheet(wb):
    ref = wb["Resultados detallados"]
    ws = clone_sheet(wb, "Resultados detallados", "Regresión v1.1")
    ws["B1"] = "QA-06 | Regresión de seguridad v1.1"
    ws["C3"] = "QA-06 | Regresión v1.1 (antes / después)"
    ws["G5"] = HOY
    ws["E5"] = AUTOR
    ws["F5"] = AUTOR + " (asistido por Claude Code)"
    ws["C8"] = ("Comparación de auditorías antes y después de las correcciones de la Fase 2, pruebas de regresión de seguridad "
                "y funcionales, y pendientes con riesgo residual. «Antes» = salida original del 01-12 y línea base repetida el 02-12 "
                "sobre la versión consolidada (post fusión 3d0ab06), previa a cualquier cambio.")
    ws["F8"] = ("02-12-2026 | Windows + Docker Compose de desarrollo (next dev, Air). Node 22.23.5 en contenedor / 20.17.0 en host; "
                "Go 1.26.11; govulncheck v1.10.0 (DB 24-11-2026); ZAP 2.17.1; Chrome vía Playwright 1.55.1. " + VERSION +
                ". Cierre 02-12: CSP del realm nexuswst de Keycloak 26.8.1 (intervención autorizada). Integraciones externas simuladas; sin llamadas a servicios externos de la aplicación. Datos ficticios.")

    h = ["ID", "Auditoría / control", "Recurso", "Antes", "Corrección aplicada", "Después", "Estado", "Evidencia"]
    cmp_rows = [
        ["CMP-01", "npm audit (completo)", "frontend-web", "01-12 y línea base 02-12: 18 paquetes (5 críticos, 3 altos, 10 moderados, 0 bajos); 500 dependencias.",
         "next 16.4.6; @playwright/test 1.55.1; vitest 4.1.12; happy-dom 21.0.4; transitivas cross-spawn 7.1.2, typescript-eslint 8.74.0, minimatch 11.0.10, vite 6.4.6. Sin --force.",
         "0 vulnerabilidades (0 C / 0 A / 0 M / 0 B); 504 dependencias.", "Aprobado",
         EV + "01_antes/DEF-SEG-06-07-08_npm_audit_completo_antes.json\n" + EV + "02_despues/DEF-SEG-06-07-08_npm_audit_completo_despues.json"],
        ["CMP-02", "npm audit --omit=dev", "frontend-web", "3 paquetes (1 crítico: next; 2 altos: @playwright/test, playwright).",
         "next 16.4.6 y @playwright/test 1.55.1.", "0 vulnerabilidades.", "Aprobado",
         EV + "01_antes/DEF-SEG-06-07_npm_audit_produccion_antes.json\n" + EV + "02_despues/DEF-SEG-06-07_npm_audit_produccion_despues.json"],
        ["CMP-03", "govulncheck ./...", "backend-core", "01-12 (go1.26.10): 4 alcanzables (GO-2026-6859, 6629, 5970, 5004), 2 importados, 19 en módulos. Línea base 02-12 (go1.26.11): 3 alcanzables (6629, 5970, 5004), 2 importados (pgx 4771/4772), 19 en módulos (x/crypto).",
         "pgx v5.9.2; x/text v0.41.0; x/sync v0.22.0; x/crypto eliminado; go 1.25.0 en go.mod; ARG GO_VERSION=1.26.11.",
         "No vulnerabilities found (símbolo, paquete y módulo).", "Aprobado",
         EV + "01_antes/DEF-SEG-09-10-11_govulncheck_core_antes_verbose.txt\n" + EV + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues_verbose.txt"],
        ["CMP-04", "govulncheck ./...", "orders-service", "Igual que Core (mismos IDs y conteos).", "Mismas actualizaciones que Core.",
         "No vulnerabilities found (símbolo, paquete y módulo).", "Aprobado",
         EV + "01_antes/DEF-SEG-09-10-11_govulncheck_orders_antes_verbose.txt\n" + EV + "02_despues/DEF-SEG-09-10-11_govulncheck_orders_despues_verbose.txt"],
        ["CMP-05", "OWASP ZAP 2.17.1 pasivo", "http://localhost", "18 tipos: 0 altas, 6 medias, 4 bajas, 8 informativas.",
         "Cabeceras en next.config.ts (CSP, X-Frame-Options, nosniff, Referrer-Policy).",
         "Tras el frontend: 18 tipos (0/5/5/8). Final con la CSP de Keycloak: 16 tipos: 0 altas, 3 medias, 5 bajas, 8 informativas. Eliminadas: 10038, 10020, «CSP Wildcard» y «No Fallback»; 10021 solo en ruta interna de next dev. Nuevas: «CSP unsafe-eval» (solo next dev) y «Cookie sin SameSite» (borrado de cookies de Keycloak al cerrar sesión).",
         "Aprobado", EV + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md\n" + EV + "05_keycloak/QA06_SEG01_Informe_OWASP_ZAP_final_keycloak_2026-12-02.html\n" + EV + "02_despues/DEF-SEG-01-02-03-04-05_ZAP_resumen_comparativo.md"],
        ["CMP-06", "Cabeceras HTTP frontend", "/, /login, rutas protegidas, _next/static, fuentes, /api/auth, /bff", "Sin CSP, sin X-Frame-Options, sin nosniff, sin Referrer-Policy.",
         "headers() en next.config.ts para /:path*.", "CSP, X-Frame-Options DENY, nosniff y Referrer-Policy en todas (dev); en imagen prod CSP sin 'unsafe-eval'.", "Aprobado",
         EV + "01_antes/DEF-SEG-01-02-03-04-05_cabeceras_http_antes.txt\n" + EV + "02_despues/DEF-SEG-01-02-03-04-05_cabeceras_http_despues.txt\n" + EV + "02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt"],
        ["CMP-07", "CSP de Keycloak (realm nexuswst)", "/auth/realms/nexuswst/...", "CSP por defecto: «frame-src 'self'; frame-ancestors 'self'; object-src 'none';» (sin default-src, form-action ni base-uri).",
         "browserSecurityHeaders.contentSecurityPolicy completa (probada antes en Report-Only), en el JSON del realm y en keycloak-update.sh --solo-cabeceras. APIs Go: secure-headers de Traefik sin cambios.",
         "default-src 'self' … base-uri 'self'; form-action 'self' <APP_PUBLIC_URL>; 12/12 pasos del tema sin violaciones; reproducible al importar el realm.", "Aprobado",
         EV + "05_keycloak/DEF-SEG-01-04_cabeceras_http_final.txt\n" + EV + "05_keycloak/DEF-SEG-01_csp_aplicada_recorrido.json\n" + EV + "05_keycloak/DEF-SEG-01_reproducibilidad_import_realm.txt"],
        ["CMP-09", "Cookies de Keycloak", "/auth/realms/nexuswst/...", "ZAP: sin HttpOnly (KC_AUTH_SESSION_HASH, KEYCLOAK_SESSION y borrados), SameSite=None.",
         "Investigación (Set-Cookie reales y código de Keycloak 26.8.1). Sin cambios: atributos fijos en el código, intencionales.", "Igual que antes; credenciales HttpOnly+Secure; riesgo residual documentado.", "Pendiente",
         EV + "05_keycloak/DEF-SEG-04_analisis_cookies_keycloak.md\n" + EV + "05_keycloak/DEF-SEG-04_set-cookie_keycloak_login_logout.json"],
        ["CMP-08", "Imágenes de producción", "target prod (core, orders, frontend)", "Go 1.26.10 en QA-06; next 16.3.8.",
         "Reconstrucción con las correcciones (etiquetas seg-prod-2026-12-02, no desplegadas).",
         "Binarios go1.26.11 + pgx 5.9.2 + x/text 0.41.0; frontend next 16.4.6 sin Playwright/Vitest/happy-dom; login hidrata y redirige a Keycloak sin violaciones CSP.", "Aprobado",
         EV + "02_despues/DEF-SEG-06-07-09-10-11_imagenes_prod_versiones.txt\n" + EV + "02_despues/DEF-SEG-02_csp_navegador_imagen_prod.json"],
    ]
    last = table(ws, ref, 10, h, cmp_rows, status_idx=6, height=110)

    r0 = last + 2
    set_cell(ws, f"B{r0}", "Pruebas de regresión (02-12-2026)", ws["B1"])
    ws[f"B{r0}"].font = copy(ref["C2"].font)
    h2 = ["ID", "Prueba / herramienta", "Alcance", "Procedimiento", "Resultado esperado", "Resultado real", "Estado", "Evidencia"]
    P = EV + "03_pruebas/"
    reg_rows = [
        ["REG-01", "go build + go vet", "Core y Orders", "En contenedor, go1.26.11, tras actualizar go.mod.", "Compilación y vet sin errores.", "BUILD_OK y VET_OK en ambos; pgx v5.9.2, x/text v0.41.0; x/crypto ya no es dependencia.", "Aprobado", P + "B3_go_build_vet_core.txt\n" + P + "B3_go_build_vet_orders.txt"],
        ["REG-02", "go test -count=1 -v ./...", "Core", "PostgreSQL: copia aislada nexuswst_qa (creada y eliminada); Redis base 15.", "Sin fallos.", "58/58 pruebas de primer nivel aprobadas.", "Aprobado", P + "B3_go_test_core.txt"],
        ["REG-03", "go test -count=1 -v ./...", "Orders", "Igual que REG-02, con Redis base 15 (incluye pruebas WS).", "Sin fallos nuevos.", "100 aprobadas, 1 fallida preexistente (TestPackageCountAndManifest: «seed must include empty packages and manifests»), igual con pgx 5.7.5 (control).", "Aprobado", P + "B3_go_test_orders.txt\n" + P + "B3_go_test_orders_control_pgx5.7.5_TestPackageCountAndManifest.txt"],
        ["REG-04", "Typecheck (tsc --noEmit)", "frontend-web", "Tras cada bloque y en el estado final.", "0 errores.", "0 errores (B1, B2 y final).", "Aprobado", P + "FINAL_typecheck.txt"],
        ["REG-05", "Lint (eslint .)", "frontend-web", "Tras cada bloque y en el estado final.", "0 errores.", "0 errores; 1 advertencia preexistente (no-img-element en Sidebar.tsx), igual antes del cambio.", "Aprobado", P + "FINAL_lint.txt"],
        ["REG-06", "Vitest", "frontend-web (17 archivos)", "vitest run en host (Node 20.17) con Next 16.4.6; luego con Vitest 4.1.12 + happy-dom 21.0.4.", "126/126.", "126/126 en B1, B2 y final.", "Aprobado", P + "B1_vitest_next16.4.6.txt\n" + P + "B2_vitest_4.1.12_happydom_21.0.4.txt\n" + P + "FINAL_vitest.txt"],
        ["REG-07", "next build", "frontend-web", "Build de producción (Turbopack).", "Compila sin errores.", "Next.js 16.4.6: compilado OK (B1, B2 y final).", "Aprobado", P + "FINAL_next_build.txt"],
        ["REG-08", "Docker: reconstrucción y contenedores", "core, orders, frontend (dev) e imágenes prod", "docker compose build; up --no-deps --force-recreate (sin seed ni migraciones); frontend con -V.", "Contenedores sanos y con versiones nuevas.", "core/orders healthy; /login, /api/core/health y /api/orders/health 200; binarios go1.26.11 + pgx 5.9.2; frontend next 16.4.6.", "Aprobado", EV + "04_logs/versiones_runtime_despues.txt\n" + EV + "04_logs/git_y_contenedores_final.txt"],
        ["REG-09", "Playwright SEGR-01", "Login Jefe, 7 módulos, WebSocket, CSP", "Chrome; violaciones CSP por consola; WebSocket sin ticket en evidencias.", "Sin violaciones; WS conectado.", "Sin violaciones CSP ni errores de página; /api/orders/ws abierto y estable.", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl\n" + P + "playwright/html-report/index.html"],
        ["REG-10", "Playwright SEGR-02", "Impresión PDF (iframe blob:)", "Mismo mecanismo que printPdf con PDF mínimo.", "Carga y es imprimible; sin violaciones.", "loaded=true, printable=true, 0 violaciones.", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl"],
        ["REG-11", "Playwright SEGR-03", "Anti-clickjacking", "Documento de otro origen con iframe a /login.", "Encuadre bloqueado.", "Chrome: «Framing … violates frame-ancestors 'none'. The request has been blocked».", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl\n" + P + "capturas/SEGR-03_01_intento_encuadre.png"],
        ["REG-12", "Playwright SEGR-04", "Aislamiento multicliente y permisos", "cliente1 vía BFF: listado, detalle propio y ajeno, perfiles internos.", "Solo datos propios; ajeno 403/404; internos 403.", "13 órdenes, todas de su empresa; propio 200; ajeno (6377, empresa 900050) 404; internos 403.", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl"],
        ["REG-13", "Playwright SEGR-05", "Sesión y cierre de sesión", "Admin: /api/auth/session, cookies y logout (Keycloak + Auth.js).", "Sin tokens; cookies HttpOnly/Lax; logout efectivo.", "Solo user y expires; 4 cookies authjs HttpOnly/Lax; tras logout sin session-token y ruta protegida → login.", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl"],
        ["REG-14", "Playwright SEGR-06", "Empaque y Administrador", "Módulos propios de cada perfil.", "Sin violaciones CSP.", "0 violaciones y 0 errores de página.", "Aprobado", P + "PW_seg_regresion_observaciones.jsonl"],
        ["REG-15", "Imagen prod en navegador", "frontend seg-prod en localhost:3999", "Chrome: /login, clic en Ingresar.", "Hidrata sin 'unsafe-eval' y llega a Keycloak.", "Botón visible, providers/csrf/signin y redirección a Keycloak; 0 violaciones CSP.", "Aprobado", EV + "02_despues/DEF-SEG-02_csp_navegador_imagen_prod.json"],
        ["REG-16", "CSP Keycloak en Report-Only", "Tema nexuswst y consola de cuenta", "Política candidata como Content-Security-Policy-Report-Only; 12 pasos en Chrome.", "Detectar roturas sin bloquear.", "style-src 'self' rompe estilos en línea (8 avisos) → se mantiene 'unsafe-inline'; con el ajuste, 0 avisos de la política.", "Aprobado", EV + "05_keycloak/DEF-SEG-01_csp_report_only_recorrido.json\n" + EV + "05_keycloak/DEF-SEG-01_csp_report_only_recorrido_2.json"],
        ["REG-17", "CSP Keycloak aplicada", "Login correcto/erróneo, recuperación, error, cuenta, confirmación de logout, login/logout desde la app", "Mismo recorrido con la CSP aplicada (keycloak-update.sh --solo-cabeceras).", "12/12 sin violaciones.", "12/12; 0 violaciones de la CSP de Keycloak; tras el logout Keycloak vuelve a pedir credenciales.", "Aprobado", EV + "05_keycloak/DEF-SEG-01_csp_aplicada_recorrido.json\n" + EV + "05_keycloak/keycloak-update_solo-cabeceras.txt"],
        ["REG-18", "Reproducibilidad del realm", "Keycloak 26.8.1 desechable (H2, 127.0.0.1:18080)", "Importar el JSON del repositorio con KC_APP_URL=https://app.ejemplo.test.", "CSP presente con el form-action del entorno.", "Import correcto; CSP con form-action 'self' https://app.ejemplo.test; tema cargado.", "Aprobado", EV + "05_keycloak/DEF-SEG-01_reproducibilidad_import_realm.txt"],
        ["REG-19", "Playwright SEGR (final)", "Login de 4 perfiles, WebSocket, PDF, encuadre, multicliente, logout", "Misma suite tras la CSP de Keycloak (SEG_OUT=05_keycloak/03_pruebas_final).", "6/6.", "6/6, sin reintentos de login; sin violaciones en páginas de Keycloak.", "Aprobado", EV + "05_keycloak/03_pruebas_final/PW_seg_regresion_observaciones.jsonl\n" + EV + "05_keycloak/03_pruebas_final/playwright/html-report/index.html"],
        ["REG-20", "ZAP pasivo final", "http://localhost (app + Keycloak)", "Recorrido por proxy con pantallas del tema; 851 mensajes.", "Sin alertas nuevas atribuibles a la corrección.", "16 tipos (0/3/5/8); eliminadas «Wildcard» y «No Fallback»; sin alertas nuevas.", "Aprobado", EV + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md"],
    ]
    last2 = table(ws, ref, r0 + 1, h2, reg_rows, status_idx=6, height=75)

    r1 = last2 + 2
    set_cell(ws, f"B{r1}", "Pendientes y riesgos residuales", ws[f"B{r0}"])
    h3 = ["ID", "Tema", "Defecto / origen", "Motivo", "Riesgo residual", "Recomendación / comprobación pendiente", "Estado", "Referencia"]
    res_rows = [
        ["RES-01", "CSP de Keycloak con 'unsafe-inline'", "DEF-SEG-01 (residual)", "Keycloakify inserta en línea el kcContext, que cambia en cada petición (no admite hash), y el tema aplica estilos en línea; Keycloak no emite nonce.", "Medio-bajo: una inyección HTML en el login podría ejecutar script en línea; Keycloak escapa las plantillas; sin XSS demostrado.", "Revisar si versiones futuras de Keycloak/Keycloakify permiten nonce; aplicar la CSP del repositorio en cada entorno (keycloak-update.sh --solo-cabeceras).", "Pendiente", "DEF-SEG-01; ZAP 10055"],
        ["RES-02", "Atributos de cookies de Keycloak", "DEF-SEG-04 / HAL-SEG-04", "Fijados en el código de Keycloak 26.8.1 (CookieScope); KEYCLOAK_SESSION y KC_AUTH_SESSION_HASH son hashes que lee el JS de Keycloak; SameSite=None es necesario para flujos entre dominios (auth.westorage.cl ↔ app).", "Bajo: las credenciales son HttpOnly+Secure; las cookies sin HttpOnly no autentican.", "Servir Keycloak solo por HTTPS en producción y verificar Secure; aceptar formalmente como comportamiento intencional y cerrar DEF-SEG-04.", "Pendiente", EV + "05_keycloak/DEF-SEG-04_analisis_cookies_keycloak.md"],
        ["RES-03", "CSP de la app con 'unsafe-inline'", "DEF-SEG-02 (residual)", "Next.js inserta scripts en línea para hidratar; una CSP con nonce obliga a renderizado dinámico de todas las páginas (cambio de arquitectura y rendimiento).", "Medio: una inyección HTML podría ejecutar script en línea; React escapa por defecto.", "Evaluar CSP con nonce vía proxy.ts en una fase posterior.", "Pendiente", "ZAP 10055"],
        ["RES-04", "'unsafe-eval' en desarrollo", "Entorno local", "next dev lo necesita (React dev). La imagen prod no lo incluye.", "Ninguno en producción.", "Repetir ZAP contra el despliegue productivo.", "No aplica", EV + "02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt"],
        ["RES-05", "HTTPS: Secure, HSTS", "OBS-SEG-02 / SEG-03.6", "El entorno evaluado es HTTP local.", "Depende del despliegue.", "En producción: TLS en Traefik/Cloudflare, HSTS (Traefik stsSeconds o Cloudflare) y verificar Secure en cookies Auth.js y Keycloak.", "Pendiente", "OBS-SEG-02"],
        ["RES-06", "Reutilización de sesión tras logout", "OBS-SEG-01 / SEG-03.3B", "Decisión arquitectónica (sin revocación inmediata); no autorizado cambiar en esta fase.", "Medio: la cookie anterior sigue válida hasta el vencimiento del access token (600 s).", "Confirmar aceptación formal o diseñar mitigación.", "Fallido", "OBS-SEG-01"],
        ["RES-07", "form-action 'self' con Keycloak en otro origen", "DEF-SEG-02 (configuración)", "El login actual no usa formularios HTML hacia Keycloak (signIn hace fetch y navega). Si en producción Keycloak va en otro dominio y se agrega un formulario, el navegador bloquearía la redirección.", "Bajo (funcional, no de seguridad).", "Si cambia el flujo, agregar el origen de Keycloak a form-action.", "No aplica", "next.config.ts"],
        ["RES-08", "Mantención de versiones fijadas", "DEF-SEG-08 / DEF-SEG-09", "Go fijado en 1.26.11 (reproducible); Vite 6.4.6 queda por lockfile porque Vite 7/8 exige Node ≥ 20.19 y el host tiene 20.17.", "Bajo: nuevas versiones de seguridad requieren actualización manual.", "Repetir govulncheck/npm audit antes de cada entrega; actualizar Node del host a ≥ 20.19 cuando se pueda.", "Pendiente", "Dockerfile; package-lock.json"],
        ["RES-09", "Login intermitente", "DEF-PLN-050 (no es de seguridad)", "En la primera corrida de la regresión el clic en «Ingresar» no llegó a Keycloak tras reiniciar next dev (compilación en frío). No se corrige en esta fase.", "Funcional.", "Se corrige en la fase de defectos funcionales.", "No aplica", P + "PW_seg_regresion_consola_intento1_fallo_login.txt"],
        ["RES-10", "Consola de cuenta de Keycloak no encuadra la app", "DEF-SEG-03 (efecto secundario)", "La consola de cuenta (/auth/realms/nexuswst/account) intenta mostrar http://localhost/ en un iframe y el X-Frame-Options DENY del frontend lo bloquea. NexusWST no enlaza ni usa esa consola.", "Ninguno de seguridad; posible pérdida menor en una pantalla de Keycloak no usada.", "Si se habilita la consola de cuenta, evaluar frame-ancestors con el origen de Keycloak.", "No aplica", EV + "05_keycloak/DEF-SEG-01_csp_aplicada_recorrido.json"],
    ]
    last3 = table(ws, ref, r1 + 1, h3, res_rows, status_idx=6, height=95)

    # Resumen con fórmulas (estados de las tres tablas).
    rs = last3 + 2
    set_cell(ws, f"B{rs}", "Resumen de estados (fórmulas)", ws[f"B{r0}"])
    labels = ["Aprobado", "Pendiente", "Fallido", "No aplica"]
    set_cell(ws, f"B{rs + 1}", "Estado", ref["B10"])
    set_cell(ws, f"C{rs + 1}", "Comparación", ref["C10"])
    set_cell(ws, f"D{rs + 1}", "Regresión", ref["D10"])
    set_cell(ws, f"E{rs + 1}", "Pendientes / riesgos", ref["E10"])
    for i, lab in enumerate(labels, start=2):
        r = rs + i
        set_cell(ws, f"B{r}", lab, ref["B11"])
        set_cell(ws, f"C{r}", f'=COUNTIF($H$11:$H${last},B{r})', ref["H11"])
        set_cell(ws, f"D{r}", f'=COUNTIF($H${r0 + 2}:$H${last2},B{r})', ref["H11"])
        set_cell(ws, f"E{r}", f'=COUNTIF($H${r1 + 2}:$H${last3},B{r})', ref["H11"])
    r = rs + 2 + len(labels)
    set_cell(ws, f"B{r}", "Total", ref["B11"])
    set_cell(ws, f"C{r}", f"=SUM(C{rs + 2}:C{r - 1})", ref["H11"])
    set_cell(ws, f"D{r}", f"=SUM(D{rs + 2}:D{r - 1})", ref["H11"])
    set_cell(ws, f"E{r}", f"=SUM(E{rs + 2}:E{r - 1})", ref["H11"])
    for rr in range(rs + 1, r + 1):
        ws.row_dimensions[rr].height = 20
    ws.freeze_panes = "C11"
    ws.merge_cells(f"B{r + 2}:I{r + 2}")
    set_cell(ws, f"B{r + 2}", "Evidencias locales (excluidas de Git): test/Security/regresion_2026-12-02/ — índice en LEEME.md. Sin contraseñas, cookies, tokens ni tickets.", plan_note_src(wb))


def build_historial_sheet(wb):
    ref = wb["Resultados detallados"]
    ws = clone_sheet(wb, "Resultados detallados", "Historial de cambios")
    ws["B1"] = "QA-06 | Historial de cambios"
    ws["C3"] = "QA-06 | Historial de versiones del documento"
    ws["G5"] = HOY
    ws["C8"] = "Control de versiones de la planilla de pruebas de seguridad. La v1.0 queda intacta en su propio archivo."
    ws["F8"] = "Versión del sistema evaluada en v1.1: " + VERSION + ". Fecha de revisión: 02-12-2026."
    h = ["Versión", "Fecha", "Autor", "Cambios en el documento", "Alcance técnico evaluado", "Resultado", "Estado", "Referencia"]
    rows = [
        ["v1.0", dt.datetime(2026, 12, 1), AUTOR, "Ejecución original QA-06: hojas Plan de seguridad, Hallazgos y Resultados detallados.",
         "Entorno local; Next.js 16.3.8; Go 1.26.10; ZAP 2.17.1; npm audit y govulncheck. Sin correcciones.",
         "18 alertas ZAP (0/6/4/8); npm 18 y 3; Go 4 IDs alcanzables. 11 defectos DEF-SEG.", "Aprobado", "Pruebas seguridad NexusWST v1.0 (1).xlsx"],
        ["v1.1", HOY, AUTOR + " (asistido por Claude Code)",
         "Fecha de revisión y versión evaluada (H4:I5) en las tres hojas; columnas J-L «v1.1» con estado, verificación y evidencia; notas de revisión; hojas nuevas «Regresión v1.1» (comparación, regresión, pendientes y resumen con fórmulas) e «Historial de cambios». Resultados del 01-12 sin modificar.",
         "Fase 2 de seguridad: next 16.4.6, Playwright 1.55.1, Vitest 4.1.12, happy-dom 21.0.4 y transitivas; pgx v5.9.2, x/text v0.41.0, Go 1.26.11 fijado; cabeceras de seguridad del frontend. Cierre (mismo día, autorizado): CSP del realm de Keycloak (JSON del realm + keycloak-update.sh) e investigación de cookies de Keycloak.",
         "npm 0 y 0; govulncheck 0 en Core y Orders; ZAP final 16 tipos (0/3/5/8). Corregidos y verificados: DEF-SEG-01, 02, 03, 05 a 11 (10 de 11). Abierto como riesgo residual: DEF-SEG-04 (cookies intencionales de Keycloak).", "Aprobado",
         "Registro defectos NexusWST v1.0 (1).xlsx — hoja «Corrección de defectos»"],
    ]
    last = table(ws, ref, 10, h, rows, status_idx=6, height=150)
    for r in range(11, last + 1):
        ws[f"C{r}"].number_format = "dd-mm-yyyy"
    ws.freeze_panes = "C11"


# ------------------------------------------------------------------ Registro de defectos
def build_correccion():
    if not DEF_BAK.exists():
        shutil.copy2(DEF, DEF_BAK)
    # Siempre desde el respaldo original: el script se puede repetir sin acumular cambios.
    wb = openpyxl.load_workbook(DEF_BAK)
    src = wb["Registro de defectos"]
    ws = wb.create_sheet("Corrección de defectos", index=1)
    ws.sheet_properties.tabColor = copy(src.sheet_properties.tabColor)
    ws.sheet_view.showGridLines = src.sheet_view.showGridLines

    groups = [("B", "H", "DEFECTO REGISTRADO", "B2"), ("I", "N", "CORRECCIÓN", "F2"), ("O", "Q", "VERIFICACIÓN", "N2"), ("R", "S", "SEGUIMIENTO", "K2"), ("T", "T", "NOTAS", "T2")]
    headers = {
        "B": "ID DE ERROR", "C": "TÍTULO", "D": "DESCRIPCIÓN DEL DEFECTO", "E": "PROCEDENCIA / TIPO DE PRUEBA",
        "F": "GRAVEDAD DEL DEFECTO", "G": "PRIORIDAD DE DEFECTOS", "H": "ESTADO ORIGINAL", "I": "FECHA DE CORRECCIÓN",
        "J": "CAUSA RAÍZ", "K": "CORRECCIÓN APLICADA", "L": "VERSIÓN ANTERIOR", "M": "VERSIÓN POSTERIOR",
        "N": "ARCHIVOS MODIFICADOS", "O": "PRUEBA DE REGRESIÓN EJECUTADA", "P": "RESULTADO DE LA REGRESIÓN", "Q": "EVIDENCIA",
        "R": "ESTADO POSTERIOR", "S": "ASIGNADO A", "T": "OBSERVACIONES",
    }
    widths = {"A": 3.4, "B": 14, "C": 26, "D": 36, "E": 22, "F": 14, "G": 13, "H": 12, "I": 13, "J": 44, "K": 52, "L": 28, "M": 28,
              "N": 34, "O": 44, "P": 44, "Q": 48, "R": 14, "S": 18, "T": 52}
    for c, w in widths.items():
        ws.column_dimensions[c].width = w
    set_cell(ws, "B1", "CORRECCIÓN DE DEFECTOS | NexusWST · Fase 2 seguridad (02-12-2026)", src["B1"])
    ws.row_dimensions[1].height = src.row_dimensions[1].height
    for a, b, label, s in groups:
        for i in range(ord(a), ord(b) + 1):
            style_from(ws[f"{chr(i)}2"], src[s])
        ws[f"{a}2"] = label
    ws.row_dimensions[2].height = src.row_dimensions[2].height
    for c, h in headers.items():
        set_cell(ws, f"{c}3", h, src["C3"] if c != "B" else src["B3"])
    ws.row_dimensions[3].height = 45

    EVR = EV
    tests_front = "tsc 0 errores; lint 0 errores; Vitest 126/126; next build OK; Playwright SEGR-01..06 6/6"
    rows = [
        ["DEF-SEG-01", "CSP de Keycloak incompleta", "ZAP pasivo detecta 4 tipos de alerta CSP en rutas de autenticación (wildcard, sin fallback, script-src y style-src unsafe-inline).",
         "QA-06 SEG-01 · OWASP ZAP pasivo", "Menor", "Alto", "Abrir", HOY,
         "La CSP de las páginas de Keycloak la define el realm (browserSecurityHeaders.contentSecurityPolicy). El realm usaba el valor por defecto de Keycloak, «frame-src 'self'; frame-ancestors 'self'; object-src 'none';», sin default-src, form-action ni base-uri, y el JSON del realm no lo definía.",
         "Intervención autorizada (02-12). 1) Prueba en modo Report-Only: style-src 'self' rompe los estilos en línea del tema → se mantiene 'unsafe-inline'. 2) CSP aplicada: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self' <APP_PUBLIC_URL>. 3) Persistencia: browserSecurityHeaders en el JSON del realm (marcador ${KC_APP_URL}) y paso 3/3 de keycloak-update.sh (--solo-cabeceras) para realms existentes.",
         "CSP por defecto de Keycloak (frame-src, frame-ancestors, object-src)", "CSP completa con default-src, form-action y base-uri; form-action incluye el origen de la app", "infrastructure/keycloak/import/nexuswst-realm.json\nscripts/keycloak-update.sh",
         "Report-Only y recorrido aplicado (12 pasos: login correcto/erróneo, recuperación, pantalla de error, consola de cuenta, confirmación de logout, login/logout desde la app); importación en un Keycloak desechable con otro KC_APP_URL; Playwright SEGR 6/6; cabeceras HTTP; ZAP pasivo final.",
         "Aprobado: 12/12 pasos sin violaciones CSP; tema, Auth.js, redirecciones y logout operativos; el realm importado reproduce la CSP con el form-action del entorno. ZAP ya no reporta «Wildcard» ni «No Fallback» en /auth. Residual: script-src y style-src 'unsafe-inline'.",
         EVR + "05_keycloak/DEF-SEG-01_csp_aplicada_recorrido.json\n" + EVR + "05_keycloak/DEF-SEG-01_reproducibilidad_import_realm.txt\n" + EVR + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md\n" + EVR + "05_keycloak/DEF-SEG-01-04_cabeceras_http_final.txt",
         "Cerrado", AUTOR, "'unsafe-inline' es necesario: Keycloakify inserta en línea el kcContext, que cambia en cada petición (no admite hash) y Keycloak no emite nonce. Reversión: 05_keycloak/REVERTIR.md. Observación: la consola de cuenta de Keycloak (no usada por la app) no puede encuadrar http://localhost/ por el X-Frame-Options DENY del frontend (DEF-SEG-03)."],
        ["DEF-SEG-02", "CSP ausente en aplicación", "ZAP detecta ausencia de CSP en / y /login.",
         "QA-06 SEG-01 · OWASP ZAP pasivo", "Menor", "Alto", "Abrir", HOY,
         "next.config.ts no definía headers(); el router frontend de Traefik no usa el middleware secure-headers (que tampoco trae CSP). Ninguna capa agregaba CSP a las respuestas de Next.",
         "headers() en next.config.ts para /:path*: default-src 'self'; script-src 'self' 'unsafe-inline' (+'unsafe-eval' solo en next dev); style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob: (printPdf); object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'. Sin dominios.",
         "Sin Content-Security-Policy", "CSP en todas las respuestas del frontend (sin 'unsafe-eval' en producción)", "frontend-web/next.config.ts",
         "Cabeceras HTTP reales (dev e imagen prod); ZAP pasivo; Playwright SEGR-01/02/05/06 (login, 3 perfiles, WebSocket, impresión PDF blob:, logout); imagen prod en Chrome; " + tests_front + ".",
         "Aprobado: CSP presente; ZAP ya no reporta 10038; 0 violaciones CSP en navegador (dev y prod); WebSocket, Auth.js, Keycloak, BFF y estáticos operativos.",
         EVR + "02_despues/DEF-SEG-01-02-03-04-05_cabeceras_http_despues.txt\n" + EVR + "02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt\n" + EVR + "02_despues/DEF-SEG-02_csp_navegador_imagen_prod.json\n" + EVR + "03_pruebas/PW_seg_regresion_observaciones.jsonl",
         "Cerrado", AUTOR, "Riesgo residual: 'unsafe-inline' (Next sin nonce; ZAP lo informa como medio) — RES-03. 'unsafe-eval' solo en next dev (RES-04). Si Keycloak va en otro origen y se usa un formulario HTML, ajustar form-action (RES-07)."],
        ["DEF-SEG-03", "Protección anti-clickjacking ausente", "Falta protección de encuadre en / y /login según reporte.",
         "QA-06 SEG-01 · OWASP ZAP pasivo", "Menor", "Medio", "Abrir", HOY,
         "El middleware secure-headers de Traefik (frameDeny) se aplica a Core, Orders, webhooks y Keycloak, pero no al router del frontend; Next no enviaba X-Frame-Options ni frame-ancestors.",
         "X-Frame-Options: DENY y CSP frame-ancestors 'none' en next.config.ts (sin cambios en Compose/Traefik).",
         "Sin X-Frame-Options ni frame-ancestors", "X-Frame-Options DENY + frame-ancestors 'none'", "frontend-web/next.config.ts",
         "Cabeceras HTTP; ZAP pasivo; Playwright SEGR-03 (iframe a /login desde otro origen); impresión PDF en iframe blob: (SEGR-02).",
         "Aprobado: Chrome bloquea el encuadre («violates frame-ancestors 'none'»); ZAP sin 10020; el iframe propio de impresión sigue funcionando.",
         EVR + "03_pruebas/PW_seg_regresion_observaciones.jsonl\n" + EVR + "03_pruebas/capturas/SEGR-03_01_intento_encuadre.png\n" + EVR + "02_despues/DEF-SEG-01-02-03-04-05_ZAP_resumen_comparativo.md",
         "Cerrado", AUTOR, "Corrección en la aplicación, válida con o sin Traefik/Cloudflare."],
        ["DEF-SEG-04", "Revisión atributos de cookies Keycloak", "Alerta pasiva por HttpOnly ausente y SameSite=None; aplicabilidad por confirmar.",
         "QA-06 SEG-01 · OWASP ZAP pasivo", "Bajo", "Medio", "Abrir", None,
         "Cookies emitidas por Keycloak: KEYCLOAK_SESSION y KC_AUTH_SESSION_HASH sin HttpOnly porque las usa el JS de Keycloak (verificación de sesión entre pestañas); SameSite=None para flujos OIDC entre sitios. No dependen del código de NexusWST.",
         "Investigado con autorización (02-12): HttpOnly y SameSite están fijados en el código de Keycloak 26.8.1 (enum CookieScope: FEDERATION = None + HttpOnly; FEDERATION_JS = None sin HttpOnly); no hay opción en el realm ni en el servidor. Las credenciales (KEYCLOAK_IDENTITY JWS, AUTH_SESSION_ID, KC_RESTART JWE) ya son HttpOnly + Secure. Sin corrección: forzarlos con Traefik rompería la detección de sesión entre pestañas, el iframe de estado de sesión y el SSO entre dominios.",
         "Keycloak 26.8.1", "Sin cambios (comportamiento intencional)", "Ninguno",
         "Set-Cookie reales de login y logout (solo forma y atributos); lectura de CookieType/CookieScope con javap; ZAP pasivo final; Playwright SEGR-05.",
         "Persisten alertas bajas solo en cookies de Keycloak: KC_AUTH_SESSION_HASH y KEYCLOAK_SESSION (sin HttpOnly por diseño, hashes que no autentican), SameSite=None (con Secure) y Set-Cookie de borrado (vacíos, Max-Age=0). Cookies de Auth.js HttpOnly/Lax.",
         EVR + "05_keycloak/DEF-SEG-04_analisis_cookies_keycloak.md\n" + EVR + "05_keycloak/DEF-SEG-04_set-cookie_keycloak_login_logout.json\n" + EVR + "05_keycloak/DEF-SEG-01-04_ZAP_resumen_comparativo_final.md",
         "Abrir", AUTOR, "Riesgo residual documentado (RES-02): comportamiento intencional de Keycloak, no configurable de forma segura. Depende de HTTPS en producción (SameSite=None exige Secure). Propuesta: cerrar como «no defecto» cuando el equipo acepte formalmente el riesgo."],
        ["DEF-SEG-05", "Cabecera nosniff ausente", "ZAP detecta falta de X-Content-Type-Options.",
         "QA-06 SEG-01 · OWASP ZAP pasivo", "Bajo", "Medio", "Abrir", HOY,
         "Misma causa que DEF-SEG-03: el frontend no recibía secure-headers de Traefik y Next no enviaba la cabecera.",
         "X-Content-Type-Options: nosniff y Referrer-Policy: strict-origin-when-cross-origin en next.config.ts para todas las rutas.",
         "Sin X-Content-Type-Options", "nosniff en HTML, JS, CSS, fuentes, Auth.js y BFF", "frontend-web/next.config.ts",
         "Cabeceras HTTP (dev e imagen prod) y ZAP pasivo.",
         "Aprobado: nosniff en todas las respuestas de la app. ZAP: 1 instancia en /__nextjs_font/geist-latin.woff2, recurso interno de next dev que no existe en producción.",
         EVR + "02_despues/DEF-SEG-01-02-03-04-05_cabeceras_http_despues.txt\n" + EVR + "02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt",
         "Cerrado", AUTOR, "Hallazgo propio del entorno de desarrollo excluido."],
        ["DEF-SEG-06", "Dependencia Next.js vulnerable", "Paquete directo con avisos críticos y altos, presente en auditoría de producción.",
         "QA-06 SEG-06 · npm audit", "Destacado", "Crítico", "Abrir", HOY,
         "next 16.3.8 dentro de los rangos de 9 avisos (2 RCE críticas, DoS, fugas de caché/cookies). Avisos oficiales: corregidos en 16.4.1 (RCE/DoS) y 16.4.5 (resto).",
         "Actualización a next 16.4.6 (último parche de la línea 16.x; sin cambio mayor). Compatible con react 19.2.8 y next-auth 5.0.0-beta.32 (peer ^16). Sin npm audit fix --force.",
         "next 16.3.8", "next 16.4.6", "frontend-web/package.json\nfrontend-web/package-lock.json",
         "npm audit y --omit=dev; " + tests_front + "; imagen prod reconstruida; contenedor frontend recreado (-V).",
         "Aprobado: 0 vulnerabilidades (completo y producción); runtime dev y prod con next 16.4.6; login Keycloak, BFF y WebSocket operativos.",
         EVR + "01_antes/DEF-SEG-06-07_npm_audit_produccion_antes.json\n" + EVR + "02_despues/DEF-SEG-06-07_npm_audit_produccion_despues.json\n" + EVR + "04_logs/versiones_runtime_despues.txt",
         "Cerrado", AUTOR, "GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr, GHSA-p3m5-59mp-jv5r, GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-7qx7-33qx-rqx2, GHSA-f3mh-rxg3-f5g2, GHSA-pc58-hwjq-p385, GHSA-rhh4-g77r-r9qj."],
        ["DEF-SEG-07", "Playwright vulnerable en auditoría prod.", "@playwright/test y playwright aparecen en npm audit --omit=dev.",
         "QA-06 SEG-06 · npm audit", "Menor", "Medio", "Abrir", HOY,
         "Playwright 1.55.0 < 1.55.1 (GHSA-7mvr-c777-76hp). Aparece con --omit=dev porque next declara @playwright/test como peer opcional y el lockfile lo marca devOptional; sí está en devDependencies y no entra al build standalone.",
         "Actualización a @playwright/test 1.55.1 (parche mínimo del aviso; mismos navegadores, usa el Chrome instalado).",
         "@playwright/test 1.55.0; playwright 1.55.0", "@playwright/test 1.55.1; playwright 1.55.1", "frontend-web/package.json\nfrontend-web/package-lock.json",
         "npm audit --omit=dev; inspección de node_modules de la imagen prod; suite Playwright SEGR 6/6 con 1.55.1.",
         "Aprobado: 0 vulnerabilidades; la imagen prod no contiene playwright, vitest ni happy-dom.",
         EVR + "02_despues/DEF-SEG-06-07_npm_audit_produccion_despues.json\n" + EVR + "02_despues/DEF-SEG-06-07-09-10-11_imagenes_prod_versiones.txt",
         "Cerrado", AUTOR, "Clasificación correcta en package.json; no se requirió moverlo."],
        ["DEF-SEG-08", "Dependencias frontend de desarrollo vulnerables", "15 paquetes adicionales respecto al análisis de producción (incl. Vitest, Happy DOM y transitivas).",
         "QA-06 SEG-06 · npm audit", "Destacado", "Medio", "Abrir", HOY,
         "Herramientas de prueba y lint desactualizadas: vitest 2.1.8 (tinypool, vite 5, esbuild 0.21, @vitest/mocker), happy-dom 15.11.7, cross-spawn 7.0.6 (eslint) y minimatch 10.2.6 (typescript-eslint 8.72.1).",
         "vitest 4.1.12 y happy-dom 21.0.4 (saltos mayores verificados con la suite completa); vite 6.4.6 fijado por lockfile como transitiva (Vite 7/8 exige Node ≥ 20.19; host 20.17); npm update de cross-spawn, typescript-eslint y minimatch dentro de su rango. Sin --force.",
         "vitest 2.1.8; happy-dom 15.11.7; vite 5.4.21; esbuild 0.21.5; tinypool 1.1.1; cross-spawn 7.0.6; typescript-eslint 8.72.1; minimatch 10.2.6",
         "vitest 4.1.12; happy-dom 21.0.4; vite 6.4.6; esbuild 0.25.12; tinypool (eliminado); cross-spawn 7.1.2; typescript-eslint 8.74.0; minimatch 11.0.10",
         "frontend-web/package.json\nfrontend-web/package-lock.json",
         "npm audit completo; Vitest 126/126 (verbose) en Node 20.17; tsc; lint; next build.",
         "Aprobado: 0 vulnerabilidades en el análisis completo; 126/126 sin cambios en las pruebas ni en vitest.config.mts.",
         EVR + "01_antes/DEF-SEG-06-07-08_npm_audit_completo_antes.json\n" + EVR + "02_despues/DEF-SEG-06-07-08_npm_audit_completo_despues.json\n" + EVR + "03_pruebas/B2_vitest_4.1.12_happydom_21.0.4.txt",
         "Cerrado", AUTOR, "vite no se agregó como dependencia directa. Recomendación: actualizar Node del host a ≥ 20.19 (RES-08)."],
        ["DEF-SEG-09", "Biblioteca estándar Go vulnerable", "GO-2026-6859 alcanzable en Core y Orders.",
         "QA-06 SEG-06 · govulncheck", "Destacado", "Alto", "Abrir", HOY,
         "Imágenes construidas desde la etiqueta flotante golang:1.26-alpine cuando resolvía a go1.26.10. En la línea base del 02-12 los contenedores ya usaban go1.26.11 (la etiqueta avanzó al reconstruir tras la fusión), pero la versión no estaba garantizada.",
         "ARG GO_VERSION=1.26.11 fijado en ambos Dockerfile (golang:1.26.11-alpine) con comentario de mantención; imágenes dev y prod reconstruidas.",
         "go1.26.10 (QA-06) / ARG GO_VERSION=1.26 flotante", "go1.26.11 fijado", "backend-core/Dockerfile\norders-service/Dockerfile",
         "govulncheck en contenedores; go version -m sobre binarios dev (tmp/api) y prod (/app/api); go build/vet/test.",
         "Aprobado: govulncheck sin GO-2026-6859; binarios en ejecución y de producción compilados con go1.26.11.",
         EVR + "01_antes/DEF-SEG-09-10-11_govulncheck_core_antes.txt\n" + EVR + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues.txt\n" + EVR + "02_despues/DEF-SEG-06-07-09-10-11_imagenes_prod_versiones.txt",
         "Cerrado", AUTOR, "Subir la versión fijada con cada parche de seguridad de Go (RES-08)."],
        ["DEF-SEG-10", "golang.org/x/text vulnerable", "Dos avisos alcanzables compartidos por ambos servicios.",
         "QA-06 SEG-06 · govulncheck", "Destacado", "Alto", "Abrir", HOY,
         "Dependencia indirecta golang.org/x/text v0.24.0 (vía pgx) alcanzable desde pgxpool.NewWithConfig.",
         "go get golang.org/x/text@v0.41.0 (cubre GO-2026-6629 y GO-2026-5970) + go mod tidy en Core y Orders; x/sync sube por dependencia; directiva go 1.25.0.",
         "x/text v0.24.0; x/sync v0.13.0; go 1.24", "x/text v0.41.0; x/sync v0.22.0; go 1.25.0", "backend-core/go.mod, go.sum\norders-service/go.mod, go.sum",
         "go mod verify; go build/vet; go test completo con PostgreSQL aislado y Redis base 15; govulncheck.",
         "Aprobado: Core 58/58; Orders 100 aprobadas + 1 falla preexistente de datos (igual con módulos originales); govulncheck sin hallazgos.",
         EVR + "03_pruebas/B3_go_test_core.txt\n" + EVR + "03_pruebas/B3_go_test_orders.txt\n" + EVR + "02_despues/DEF-SEG-09-10-11_govulncheck_orders_despues.txt",
         "Cerrado", AUTOR, "Conexión PostgreSQL verificada por las pruebas con base real y por los contenedores sanos."],
        ["DEF-SEG-11", "Controlador PostgreSQL pgx vulnerable", "GO-2026-5004 alcanzable en Core y Orders; posible inyección SQL de biblioteca.",
         "QA-06 SEG-06 · govulncheck", "Destacado", "Alto", "Abrir", HOY,
         "pgx/v5 v5.7.5 con fallo en el saneamiento de placeholders junto a literales con $ (afecta el protocolo simple). NexusWST usa el protocolo extendido por defecto (sin QueryExecModeSimpleProtocol), pero el símbolo era alcanzable.",
         "go get github.com/jackc/pgx/v5@v5.9.2 (versión corregida del aviso) en Core y Orders. Elimina también GO-2026-4771/4772 y la dependencia golang.org/x/crypto (19 avisos no alcanzables).",
         "pgx v5.7.5; x/crypto v0.37.0", "pgx v5.9.2; x/crypto (eliminado)", "backend-core/go.mod, go.sum\norders-service/go.mod, go.sum",
         "go test completo con PostgreSQL; control de la falla preexistente con pgx 5.7.5; Playwright SEGR-04 (aislamiento multicliente vía BFF); govulncheck -show verbose.",
         "Aprobado: govulncheck 0 en los tres niveles; aislamiento por empresa y permisos intactos (ajena 404, internos 403).",
         EVR + "02_despues/DEF-SEG-09-10-11_govulncheck_core_despues_verbose.txt\n" + EVR + "02_despues/DEF-SEG-09-10-11_govulncheck_orders_despues_verbose.txt\n" + EVR + "03_pruebas/B3_go_test_orders_control_pgx5.7.5_TestPackageCountAndManifest.txt",
         "Cerrado", AUTOR, "No se demostró inyección explotable en NexusWST; la corrección elimina la condición de la biblioteca."],
    ]
    cols = [chr(c) for c in range(ord("B"), ord("T") + 1)]
    for i, vals in enumerate(rows):
        r = 4 + i
        for c, v in zip(cols, vals):
            s = src["B4"] if c == "B" else (src["E4"] if c == "I" else src["C4"])
            set_cell(ws, f"{c}{r}", v, s)
        ws[f"I{r}"].number_format = "dd/mm/yyyy"
        ws.row_dimensions[r].height = 210
    last = 3 + len(rows)

    # Listas: se reutilizan las de la hoja original (V/X/Z), sin duplicarlas.
    for col, ref in (("F", "$V$4:$V$7"), ("G", "$X$4:$X$7"), ("H", "$Z$4:$Z$6"), ("R", "$Z$4:$Z$6")):
        dv = DataValidation(type="list", formula1=f"='Registro de defectos'!{ref}", allow_blank=True)
        dv.add(f"{col}4:{col}40")
        ws.add_data_validation(dv)
    # Mismo formato condicional que la hoja original.
    sev = [("Showstopper", "F4CCCC"), ("Destacado", "FCE4D6"), ("Menor", "FFF2CC"), ("Bajo", "E2F0D9")]
    pri = [("Crítico", "F4CCCC"), ("Alto", "FCE4D6"), ("Medio", "FFF2CC"), ("Bajo", "E2F0D9")]
    est = [("Abrir", "FFF2CC"), ("Resuelto", "EAEEF3"), ("Cerrado", "E2F0D9")]
    for rng, rules in (("F4:F40", sev), ("G4:G40", pri), ("H4:H40", est), ("R4:R40", est)):
        for val, color in rules:
            ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{val}"'], fill=solid(color)))
    ws.freeze_panes = "D4"
    ws.auto_filter.ref = f"B3:T{last}"

    # Resumen con fórmulas (estado posterior de los DEF-SEG).
    r = last + 2
    set_cell(ws, f"B{r}", "RESUMEN DEF-SEG", src["B3"])
    set_cell(ws, f"C{r}", "CANTIDAD", src["C3"])
    for i, val in enumerate(["Abrir", "Resuelto", "Cerrado"], start=1):
        set_cell(ws, f"B{r + i}", val, src["B4"])
        set_cell(ws, f"C{r + i}", f'=COUNTIFS($B$4:$B${last},"DEF-SEG-*",$R$4:$R${last},B{r + i})', src["C4"])
    set_cell(ws, f"B{r + 4}", "Total", src["B4"])
    set_cell(ws, f"C{r + 4}", f"=SUM(C{r + 1}:C{r + 3})", src["C4"])
    ws.merge_cells(f"B{r + 6}:T{r + 6}")
    set_cell(ws, f"B{r + 6}", ("Hoja central de seguimiento de la estabilización. Fase 2 (02-12-2026): solo DEF-SEG. «Cerrado» = corrección aplicada y "
                               "verificada con regresión; «Abrir» = sin corrección (motivo en Corrección aplicada). Los DEF-PERF y DEF-PLN se agregarán en las fases siguientes. "
                               "Hoja original «Registro de defectos» sin modificar. Evidencias: test/Security/regresion_2026-12-02/ (LEEME.md)."), src["C4"])
    ws.row_dimensions[r + 6].height = 45
    wb.save(DEF)


if __name__ == "__main__":
    build_seg()
    build_correccion()
    print("OK", SEG_OUT.name, "|", DEF.name)
