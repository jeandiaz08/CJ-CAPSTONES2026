# Actualiza la planilla del plan de pruebas con los resultados de la ejecución QA (01/02-12-2026).
# Conserva la plantilla: solo escribe la columna E (estado) y agrega columnas a la derecha.
# Uso: python test/qa/actualizar_planilla.py
import json
import shutil
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "test" / "docs"
ORIG = DOCS / "Planilla básica plan de pruebas v1.0 (1).xlsx"
COPIA = DOCS / "Planilla básica plan de pruebas v1.0 (1) - copia original.xlsx"
import os
OUT = Path(os.environ["QA_OUT"]) if os.environ.get("QA_OUT") else DOCS / "Planilla básica plan de pruebas v1.0 - EJECUTADA 2026-12-02.xlsx"
EV = "test/evidencias/plan_pruebas_2026-12-01/"
NOTES = ROOT / EV / "07_logs" / "qa_manual_observaciones.jsonl"

# --- Fecha de ejecución por caso: la última observación registrada (hora de Chile, UTC-3) ---
CL = timezone(timedelta(hours=-3))
last = {}
for line in NOTES.read_text(encoding="utf-8").splitlines():
    if line.strip():
        n = json.loads(line)
        last[n["caseId"]] = datetime.fromisoformat(n["at"].replace("Z", "+00:00")).astimezone(CL)
GO_RUN = datetime(2026, 12, 1, 22, 55, tzinfo=CL)  # go test, Vitest y E2E del repositorio
E2E_RUN = datetime(2026, 12, 1, 23, 10, tzinfo=CL)

GO = "01_go_test/go_test_core.txt · 01_go_test/go_test_orders.txt"
VT = "02_vitest/vitest_verbose.txt"
E2E = "03_playwright/e2e_repo (corrida completa) · e2e_repo_reejecucion · e2e_repo_reejecucion_2"
NO_SPEC = "La planilla indica «Playwright», pero no existe una spec E2E para este caso en frontend-web/e2e."

# id: (resultado, cobertura, pruebas automatizadas, evidencia, observaciones, defecto, fecha fija opcional)
R = {
 "LOG_10": ("Aprobado", "Parcial", "Sin spec dedicada. El login con correo lo ejercita helpers.login() en las E2E del repositorio (60 de 78 aprobadas en la corrida completa).",
   "06_capturas/LOG_10_*.png · 03_playwright/qa_01_login_nav · 07_logs/qa_manual_observaciones.jsonl",
   "Jefe de Operaciones entra con su correo y llega al Home con su menú, sin alertas ni errores de página. " + NO_SPEC + " Ver DEF_050: en las E2E el login falló 2 veces de forma intermitente (pasa al reejecutar).", "DEF_050"),
 "LOG_20": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_20_*.png · 03_playwright/qa_03b_admin_usuarios",
   "Usuario de Empaque sin correo creado en ADM_20 (qa.bodega.2612020235). Entra escribiendo el nombre de usuario en «Correo o usuario», Keycloak exige cambiar la contraseña temporal y llega al Home de Empaque. Ejecutado con Playwright como herramienta.", ""),
 "LOG_30": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_30_*.png · 03_playwright/qa_01_login_nav",
   "Correo existente con clave incorrecta y correo no registrado muestran el mismo mensaje («El correo, usuario o contraseña son incorrectos.»): no revela si el correo existe. No se crea cookie de sesión y una ruta protegida vuelve al login. " + NO_SPEC, ""),
 "LOG_40": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_40_*.png · 03_playwright/qa_01_login_nav",
   "Con campos vacíos o contraseña vacía el formulario no se envía y el navegador indica el campo («Completa este campo»). Con espacios al inicio y al final del usuario el ingreso funciona.", ""),
 "LOG_50": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_50_*.png · 03_playwright/qa_03b_admin_usuarios · 03_playwright/qa_09_log50",
   "Correo «Reiniciar contraseña» de no-reply@westorage.cl (Mailpit) con enlace; no incluye la contraseña. La pantalla ofrece «Reenviar correo (60 s)». La nueva contraseña definida con el enlace permite entrar y el enlace reutilizado responde «Acción caducada». Se usó un usuario QA creado en ADM_10, no los usuarios de prueba del repositorio.", ""),
 "LOG_60": ("Fallido", "Inexistente", "—",
   "06_capturas/LOG_60_01_login_sin_proveedor_microsoft.png · 07_logs/qa_manual_observaciones.jsonl",
   "Sin proveedor configurado el botón «Continuar con Microsoft» SE MUESTRA deshabilitado (no se oculta). La parte «con configuración redirige a Microsoft» no se pudo ejecutar: no hay registro de aplicación en Entra ID ni autorización para usar el servicio externo.", "DEF_070"),
 "LOG_70": ("Aprobado", "Parcial", "go: TestMiddlewareSessionCases (401 sin sesión en la API).",
   "06_capturas/LOG_70_*.png · 04_http/LOG_70_*.json",
   "/ordenes/todas/listado sin sesión redirige a /login?next=…; el BFF responde 401 y la API directa responde 401: el servidor no entrega datos. " + NO_SPEC, ""),
 "LOG_80": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_80_*.png · 03_playwright/qa_01c_logout",
   "Tras «Cerrar sesión», el botón «Atrás» queda en /login sin mostrar contenido protegido y «Ingresar» vuelve a pedir credenciales en Keycloak (la sesión de Keycloak también se cerró).", ""),
 "LOG_90": ("Fallido", "Parcial", "go: TestMiddlewareSessionCases, TestPackingQueueOrderAndOrphans (orden huérfana).",
   "06_capturas/LOG_90_*.png · 04_http/LOG_90_*.json · 03_playwright/qa_04c_ret60_log90",
   "Cumple: la siguiente acción del usuario deshabilitado responde 401, la recarga lleva al login y no puede volver a entrar («La cuenta está desactivada…»). No cumple: la orden #48257769216 que tenía tomada sigue «En empaque» asignada al usuario deshabilitado; no vuelve a «Por empacar». El Jefe la ve como «Tomada por un usuario deshabilitado».", "DEF_020"),
 "NAV_10": ("Fallido", "Parcial", "vitest: menu-access, clients-access, settings-users, home · E2E: home.spec, clientes.spec, configuracion.spec (aprobadas).",
   "06_capturas/NAV_10_menu_*.png · 07_logs/qa_manual_observaciones.jsonl",
   "Comparado con la hoja «Menú por perfil» de la Matriz v1.3: Jefe, Empaque (con y sin Despacho) y Cliente coinciden exactamente; los ítems futuros aparecen como «Próximamente». Diferencia: Integraciones está habilitado (navegable) para el Administrador, y la matriz lo indica «Próximamente».", "DEF_080"),
 "NAV_20": ("Aprobado", "Parcial", "vitest: menu-access · E2E: clientes.spec «Jefe… ni entra por URL», registro.spec «Empaque… vuelve al Home».",
   "06_capturas/NAV_20_*.png · 04_http/NAV_20_*.json",
   "El Cliente en /ordenes/empaque vuelve al Home sin ver la pantalla; la API responde 403 a la cola y a «tomar orden».", ""),
 "NAV_30": ("Aprobado", "Parcial", "vitest: settings-users («Ajustes generales» Próximamente). El colapso del menú no tiene prueba automatizada.",
   "06_capturas/NAV_30_*.png",
   "El menú se colapsa a íconos (84 px) y se expande. Ayuda se ve deshabilitada y al hacer clic no navega. Configuración no se muestra al Jefe y para el Administrador está habilitada según la Matriz v1.2/v1.3 (Usuarios WeStorage): el resultado esperado de la planilla está desactualizado en ese punto.", ""),
 "NAV_40": ("Aprobado", "Parcial", "E2E: orders-table.spec (8), dispatch-responsive.spec (4), registro/clientes a 390 px (aprobadas).",
   "06_capturas/NAV_40_*.png (35 capturas) · 07_logs/qa_manual_observaciones.jsonl",
   "Home, Todas las órdenes, Asignación, Retiro, Registro, Empaque y Mi empaque a 1440, 1024, 768, 390 y 360 px: ninguna página con scroll horizontal; las tablas hacen scroll dentro de su contenedor. Los modales a 390 px ocupan la pantalla (ver RET_50 y REG_20).", ""),
 "NAV_50": ("Aprobado", "Inexistente", "—",
   "06_capturas/NAV_50_*.png · 07_logs/qa_manual_observaciones.jsonl",
   "Tipografía Inter en todas las pantallas revisadas; cada estado usa el mismo color en Órdenes y Registro; botón primario naranja #F78120 y Excel #217346, radio 8 px. Observación documental: Anulada y Cancelada usan el tono de error (decisión del commit a705ff8, 07-11-2026), distinto del Brief de diseño (Neutral/Warning); conviene actualizar el Brief.", ""),
 "NAV_60": ("Aprobado", "Completa", "vitest: modals (5) · E2E: ordenes-toques.spec (6, aprobadas).",
   f"{VT} · {E2E}",
   "Filtros centrado en 4 pantallas; Escape, clic afuera y X devuelven el scroll, también con dos modales apilados.", ""),
 "NAV_70": ("Bloqueado", "Inexistente", "—",
   "06_capturas/NAV_70_*.png · 03_playwright/qa_13_* · 03_playwright/qa_14_nav70_msedge",
   "Google Chrome 158 y Microsoft Edge 158: login, listado y detalle, retiro y empaque sin errores de página. Mozilla Firefox no está instalado en el equipo de pruebas (tampoco el navegador de Playwright); instalarlo requiere autorización. Pendiente ejecutar en Firefox.", ""),
 "ING_10": ("Aprobado", "Inexistente", "—",
   "06_capturas/ING_10_*.png · 04_http/ING_10_*.json",
   "Orden NX-261201-2E7FEF99 creada desde «Nueva orden» (Empresa Demo Uno, BlueExpress, Providencia, SKU-001 ×1): mensaje «Orden creada (Pendiente)», aparece en el listado sin recargar y pasa a Validada. " + NO_SPEC, ""),
 "ING_20": ("Fallido", "Parcial", "go: TestDraftValidation, TestNewOrderValidatesItems (validación del servidor).",
   "06_capturas/ING_20_*.png · 04_http/ING_20_*.json · 03_playwright/qa_08_ing20",
   "Cumple: cada error junto a su campo (obligatorios, teléfono, correo, comuna fuera de la lista, cantidad 0 o negativa, SKU inexistente «No está entre los productos activos de este cliente.») y la orden no se crea; Nombre limitado a 120 caracteres (UI y servidor). No cumple: «Calle y número» no tiene largo máximo (la UI aceptó 1004 caracteres y el servidor no lo marca como error).", "DEF_040"),
 "ING_30": ("Fallido", "Parcial", "go: TestImportSkipsExampleRows, TestImportOnlyExamplesHasNoData, TestImportTemplate* · vitest: products (resultado de carga reutilizado).",
   "06_capturas/ING_30_*.png · 04_http/ING_30_*.json · test/qa/data/QA_ING30_carga_5_filas_3_validas_2_invalidas.xlsx",
   "Resultado: «4 órdenes creadas · 1 fila con error» (fila sin comuna informada con su fila y motivo). La fila con SKU inexistente (NO-EXISTE-999) NO se informó como inválida: se creó la orden QA-ING30-12012305-5, que luego pasó a Incidencia «Datos inconsistentes».", "DEF_010"),
 "ING_40": ("Aprobado", "Parcial", "go: TestImportTemplateListsAndInstructions, TestImportTemplateWithoutCompanyHasNoSKUList, TestImportTemplateRejectsForeignCompany.",
   "04_http/ING_40_plantilla_descargada_plantilla-ordenes.xlsx · 06_capturas/ING_40_*.png",
   "Se descarga plantilla-ordenes.xlsx con las 12 columnas esperadas (referencia…cantidad), hoja «Instrucciones» con listas de courier, tipo de despacho y comunas, y filas de ejemplo («Fila de ejemplo: no se importa»). Probado con Jefe.", ""),
 "ING_50": ("Aprobado", "Inexistente", "—",
   "04_http/ING_50_*.json · 06_capturas/ING_50_*.png · test/qa/data/QA_ING50_*",
   "PDF de 1 MB asociado a la orden (201, aparece en el detalle y en el historial). Archivo .exe rechazado (422 «Tipo de archivo no permitido…») y PDF de 11 MB rechazado (422 «máx. 10 MB»). En la interfaz también se rechazan antes de enviar.", ""),
 "ING_60": ("Aprobado", "Completa", "go: TestWebhookValidSignatureIsAcceptedAndStored, TestWebhookRejectedStoresNothing, TestWebhookDuplicateOrderIsCreatedOnce, TestWebhookDuplicateTrackingEventIsStoredOnce, TestWebhookSignature.",
   f"{GO} · 04_http/ING_60_webhook_punta_a_punta.json · 05_bd/ING_60_webhook_inbox.txt",
   "Además de go test, prueba real contra el endpoint local con una integración nueva: firma válida → 200 y una orden (QA-WEB-…, origen webhook); el mismo webhook repetido → 200, queda en webhook_inbox como «duplicate» sin crear otra orden; sin firma o con firma inválida → 401.", ""),
 "VAL_10": ("Aprobado", "Inexistente", "No existen pruebas Go del validador (application/validator.go no tiene _test), aunque la planilla indica go test.",
   "05_bd/VAL_10_comprometido_y_eventos.txt · 04_http/ING_10_*.json",
   "La orden de ING_10 pasó por En validación a Validada (historial) y registró el comprometido (order_stock_lines SKU-001 ×1; stock_committed de la empresa actualizado).", ""),
 "VAL_20": ("Aprobado", "Parcial", "go: TestCommuneMatching (coincidencia de comunas).",
   "04_http/VAL_20_*.json · 06_capturas/VAL_20_*.png",
   "Orden con comuna inexistente creada por API: pasa a Incidencia «Datos inconsistentes» con el motivo «Comuna … no reconocida. Corrige la comuna del destino», no llega a Validada y ofrece «Resolver incidencia». La interfaz impide escribir una comuna fuera de la lista.", ""),
 "VAL_30": ("Aprobado", "Inexistente", "No existen pruebas Go del validador.",
   "05_bd/VAL_30_seguimiento_reintentos.txt · 07_logs/VAL_30_ejecucion.txt · 04_http/VAL_30_*.json",
   "Invas simulado sin respuesta (WMS_SIMULATE_DOWN=true con un override temporal de Compose; luego se restauró). La orden quedó En validación durante los reintentos (intentos 1→4 con espera creciente) y pasó a Incidencia tipo invas: «Invas no respondió tras 5 intentos». Nunca se informó como validada.", ""),
 "VAL_40": ("Aprobado", "Parcial", "go: TestVoidedIsRecoverable (solo la transición de estado).",
   "04_http/VAL_40_*.json · 06_capturas/VAL_40_*.png",
   "Orden con SKU-SINSTOCK: pasa a Anulada con el motivo «Sin stock para SKU-SINSTOCK: disponible 0…», sigue en la bandeja y el Cliente recibe el aviso «Anulada por falta de stock».", ""),
 "ORD_10": ("Aprobado", "Parcial", "go: TestListFiltersSummaryAndCourierSettings, TestTrayRegistryAndFilters. Sin E2E de filtros.",
   "06_capturas/ORD_10_*.png · 03_playwright/qa_07_ord10 · 04_http/ORD_10_*.json",
   "Paginación (page=1), filtro por courier en la URL que sobrevive a la recarga («Filtros (1)»), la paginación conserva el filtro y el KPI Incidencias filtra por su estado. Hallazgo adicional: el KPI dice 15 incidencias y el listado filtrado muestra 14 (ver DEF_060).", "DEF_060"),
 "ORD_20": ("Aprobado", "Parcial", "E2E: registro.spec «el Cliente ve solo lo de su empresa» · go: TestCompanyIsolation, shared/tenant.",
   "06_capturas/ORD_20_*.png · 04_http/ORD_20_*.json",
   "cliente1 solo ve órdenes de Empresa Demo Uno (API y tabla). La orden #48257769227 de otra empresa responde 404 «No encontrado» (orden y documentos) y por URL no se muestra.", ""),
 "ORD_30": ("Aprobado", "Parcial", "E2E: ordenes-toques.spec «Ver todo» (aprobada) · vitest: modals.",
   "06_capturas/ORD_30_*.png",
   "Detalle de #48257769227 con información, líneas, 2 bultos con etiqueta y seguimiento; «Ver todo» muestra los 10 eventos, del primero al último, con actor y fecha.", ""),
 "ORD_40": ("Aprobado", "Inexistente", "—",
   "04_http/ORD_40_export_*.xlsx · 06_capturas/ORD_40_*.png",
   "Exportar por filtros (Starken) como Jefe: 50 filas, todas Starken. Como Cliente: 8 filas, todas de Empresa Demo Uno. El diálogo exige el rango de fechas.", ""),
 "ORD_50": ("Aprobado", "Parcial", "E2E: clientes.spec «Campana… en vivo» · vitest: dispatch-list «En vivo».",
   "06_capturas/ORD_50_*.png · 07_logs/qa_manual_observaciones.jsonl",
   "Admin cancela una orden en una ventana; en la ventana del Jefe la orden sale de la bandeja en 0,86 s sin recargar.", ""),
 "ORD_60": ("Fallido", "Inexistente", "—",
   "06_capturas/ORD_60_*.png · 03_playwright/qa_05b_operacion · qa_12_ord60 · qa_12b_ord60_sin_espera",
   "El indicador cambia a «Reconectando…» al detener Órdenes. Al reiniciarlo, la reconexión sin recargar tardó más de 3 min (intento 1), 11,6 s (intento 2) y 252 s (intento 3, reinicio inmediato): el WebSocket abierto tras el reinicio quedó 4 min sin pasar a «En vivo» aunque el BFF ya respondía 200.", "DEF_030"),
 "EDI_10": ("Aprobado", "Parcial", "go: TestEditRules.",
   "06_capturas/EDI_10_*.png · 04_http/EDI_10_*.json",
   "Edición con motivo de la orden de ING_10: historial «Dirección: «Av. Providencia 1550» → «Av. Providencia 2020»» y «Edición: se valida de nuevo»; la orden se revalidó.", ""),
 "EDI_20": ("Aprobado", "Completa", "go: TestEditRules (estados no editables).",
   "06_capturas/EDI_20_*.png · 04_http/EDI_20_*.json",
   "No había órdenes «En preparación» (picking); se usó la Preparada #48257769213: «Editar» deshabilitado («Ya no se puede editar: fue enviada a preparación.») y el servidor rechaza el PATCH (409 not_editable) con el motivo.", ""),
 "EDI_30": ("Aprobado", "Inexistente", "—",
   "06_capturas/EDI_30_*.png · 04_http/EDI_30_*.json",
   "QA-ING30-12012305-2 (Validada) cancelada con comentario y doble confirmación: sale de Todas las órdenes y aparece en Registro con «Cerrada por: Admin Demo», motivo y «Estaba en: Validada». " + NO_SPEC, ""),
 "EDI_40": ("Aprobado", "Completa", "go: TestClientCanCancel (no cancela en picking ni con ola asignada).",
   "04_http/EDI_40_*.json · " + GO,
   "La empresa de cliente1 no tiene órdenes En preparación; por API el Cliente intentó cancelar una orden más avanzada (Entregada) y el servidor respondió 409 con el motivo. La regla de «en preparación» la cubre go test.", ""),
 "ASG_10": ("Aprobado", "Completa", "go: TestEngineWaveByProductAndClient, TestFirstMatchingRuleWins, TestResolveWavePreference, TestWavePreferenceReadsCoreViews (PostgreSQL).",
   GO, "Ejecutado con go test (las de PostgreSQL contra una copia aislada de la base). Verifica ola por producto, por cliente, primera regla que coincide y general.", ""),
 "ASG_20": ("Bloqueado", "Parcial", "go: TestAssignmentSituationSQL («sin regla», aprobada).",
   "06_capturas/ASG_20_*.png · 04_http/ASG_20_situacion_*.json",
   "No se pudo observar: después de la hora límite (12:00) todas las órdenes por asignar quedan «Fuera de corte» (1512), que tiene precedencia sobre «Sin regla» (0). Requiere ejecutarse un día hábil antes de las 12:00.", ""),
 "ASG_30": ("Aprobado", "Parcial", "go: TestQueueLess, TestEngineLimitKeepsEarliestCutoffs.",
   "06_capturas/ASG_30_*.png · 04_http/ASG_30_*.json",
   "«Enviar primero a la cola» como Jefe: la orden queda primera en la cola de su courier, muestra la estrella y el historial registra «Priorizada (primero en la cola) · Jefe de Operaciones Demo». Tras la hora límite no se envía a Invas (priority_overrides_deadline = false).", ""),
 "ASG_40": ("Bloqueado", "Parcial", "go: TestCutoffHandlers, TestEngineCutoffRules, TestAssignmentSituationSQL.",
   "06_capturas/ASG_40_*.png · 04_http/ASG_40_*.json",
   "El corte nuevo (09:30, Starken y ChileExpress) se guardó con sus couriers y luego se desactivó. «Fuera de corte» por el corte no se puede aislar después de la hora límite (todas las órdenes ya figuran así). Requiere un día hábil antes de las 12:00.", ""),
 "ASG_50": ("Aprobado", "Completa", "go: TestDecide, TestDecideUsesSantiagoTime, TestEngineReleasesOnNextOperationDay, TestNextReleaseWithoutOperationDays.",
   GO, "La prueba «viernes después de la hora límite: lunes 06:30» (hora de Santiago) cubre la orden que llega un viernes a las 18:00.", ""),
 "INC_10": ("Aprobado", "Inexistente", "—",
   "06_capturas/INC_10_*.png · 04_http/INC_10_*.json",
   "Filtro por Incidencia: 14 órdenes. El detalle muestra tipo y motivo; el estado previo se ve en el historial y como «Etapa» al resolver. Filtrable por tipo (incident_kind). " + NO_SPEC, ""),
 "INC_20": ("Aprobado", "Parcial", "go: TestResolveCorrections, TestResolveCorrectionsRules, TestResolveCorrectionsRejected.",
   "06_capturas/INC_20_*.png · 04_http/INC_20_*.json",
   "#48257769234 (Incidencia por dirección, etapa Pendiente): «Corregir dirección» y reanudar; vuelve a Pendiente, se revalida (Validada) y el historial registra el cambio y la resolución. " + NO_SPEC, ""),
 "INC_30": ("Aprobado", "Completa", "go: TestResolutionLeavesOpenManifest (PostgreSQL).",
   GO, "Ejecutado con go test contra una copia aislada de la base.", ""),
 "EMP_10": ("Aprobado", "Parcial", "go: TestPackingQueueOrderAndOrphans, TestQueueLess.",
   "06_capturas/EMP_10_*.png · 04_http/EMP_10_*.json",
   "«Por empacar» muestra solo Preparadas (8), en orden de prioridad y antigüedad igual al esperado; el chip BlueExpress deja solo órdenes BlueExpress. " + NO_SPEC, ""),
 "EMP_20": ("Aprobado", "Inexistente", "—",
   "06_capturas/EMP_20_*.png · 04_http/EMP_20_*.json",
   "Dos usuarios de Empaque (empaque@ y el usuario QA) abren #48257769218: el primero la toma; el segundo recibe «Otra persona ya tomó esta orden» y la tarjeta desaparece. " + NO_SPEC, ""),
 "EMP_30": ("Aprobado", "Inexistente", "La planilla indica vitest, pero no hay pruebas Vitest de empaque.",
   "06_capturas/EMP_30_*.png",
   "Ingreso manual con Enter: cada lectura suma 1; SKU ajeno → aviso rojo «El SKU … no es de esta orden.»; superar lo pedido → aviso «Ya verificaste todas las unidades…».", ""),
 "EMP_40": ("Aprobado", "Inexistente", "go: TestPackingDiscrepancies (parcial).",
   "06_capturas/EMP_40_*.png · 04_http/EMP_40_*.json",
   "«Confirmar Empaque» deshabilitado con verificación parcial y sin bulto; con todo verificado y 1 bulto pasa a Lista para retiro con bulto NX-4723-1. " + NO_SPEC, ""),
 "EMP_50": ("Aprobado", "Parcial", "go: TestLabelPendingArrivesLaterAndNotifies, TestLabelReadyAtOnceIsPrintable, TestOfficeLabelNeverCallsTheCourier.",
   "06_capturas/EMP_50_*.png · 04_http/EMP_50_*.json",
   "BlueExpress (courier simulado): primer intento «Etiqueta pendiente»; al reintento llega, la campana avisa y se genera el PDF (etiqueta-blueexpress-4723.pdf). Recíbelo muestra «Buscar en oficina» sin botón de imprimir. No se verificó la impresión física (no hay impresora normal ni Zebra disponible).", ""),
 "EMP_60": ("Aprobado", "Inexistente", "—",
   "06_capturas/EMP_60_*.png · 04_http/EMP_60_*.json",
   "«Informar otro problema» (Diferencia de productos): #48257769220 pasa a Incidencia «Diferencia en preparación o empaque» y sale de la cola. " + NO_SPEC, ""),
 "EMP_70": ("Aprobado", "Inexistente", "—",
   "06_capturas/EMP_70_*.png",
   "A 768 px: ningún botón mide menos de 48 px, el lector queda visible y la página no tiene scroll horizontal; se completó el empaque de #48257769219 sin zoom.", ""),
 "RET_10": ("Aprobado", "Parcial", "vitest: dispatch-list · E2E retiro.spec Fase 1 falló por estado de datos (ver limitaciones).",
   "06_capturas/RET_10_*.png · 04_http/RET_10_*.json",
   "KPI «Lista para el retiro» = 8 (igual a la API), una tarjeta por courier con logo y cantidad; BlueExpress muestra «3 órdenes – 5 bultos esperados».", ""),
 "RET_20": ("Aprobado", "Parcial", "vitest: dispatch-list «Lector: marca… ajeno rojo, repetido amarillo».",
   "06_capturas/RET_20_*.png",
   "Código ajeno → aviso rojo; NX-4732-2 de #48257769227 queda marcado (1/2) y sube «Marcados»; el mismo código repetido → aviso amarillo.", ""),
 "RET_30": ("Aprobado", "Parcial", "vitest: dispatch-list «fila sin etiqueta bloqueada», «Recíbelo se puede entregar sin etiqueta».",
   "06_capturas/RET_30_*.png · 04_http/RET_30_*.json",
   "Las órdenes del seed indicadas ya no aplicaban (#…228 con etiqueta lista; #…229 entregada por la E2E de seguimiento). Se usaron: #48257769218 recién empacada con etiqueta pendiente → bloqueada con su motivo y sin poder seleccionarse; Recíbelo #48257769215 (empacada para la prueba) → no bloqueada.", ""),
 "RET_40": ("Aprobado", "Parcial", "vitest: dispatch-list «Solo se selecciona con al menos un bulto escaneado».",
   "06_capturas/RET_40_*.png",
   "Sin bultos escaneados, «Generar manifiesto» está deshabilitado y las órdenes con 0 escaneados no se pueden seleccionar.", ""),
 "RET_50": ("Aprobado", "Parcial", "vitest: dispatch-manifest (modal, acordeones) · E2E: dispatch-responsive.spec.",
   "06_capturas/RET_50_*.png",
   "Manifiesto #293 de BlueExpress con «Órdenes (2)» y «Bultos (4)»; los acordeones se despliegan con los productos completos; a 390 px el modal ocupa toda la pantalla (390×844).", ""),
 "RET_60": ("Aprobado", "Parcial", "go: TestCheckDispatchAnyway, TestSplitPackages · vitest: dispatch-manifest «Despachar igual».",
   "06_capturas/RET_60_*.png · 04_http/RET_60_*.json",
   "Con permiso (Jefe): el modal exige quién retira y un motivo; «abc» se rechaza («Escribe al menos 5 caracteres.»); con motivo válido se autoriza y #48257769227 sale Entregada con 1 de 2 bultos. Sin permiso (Empaque QA sin Despacho): no ve el ítem, la URL vuelve al Home y la API responde 403 al listar, generar y cerrar.", ""),
 "RET_70": ("Aprobado", "Parcial", "vitest: dispatch-manifest «Confirmar entrega».",
   "06_capturas/RET_70_*.png · 04_http/RET_70_*.json",
   "Sin nombre del conductor no se confirma («Indica quién retira.»). Con conductor, RUT, patente y empresa: #…227 y #…228 pasan a Entregada al courier con usuario, fecha y bultos; manifiesto cerrado con patente; resumen en pantalla. Al volver a abrir Retiro ya no aparecen (no se observó la salida dentro del primer segundo tras cerrar el resumen).", ""),
 "RET_80": ("Aprobado", "Parcial", "vitest: dispatch-detail «Informar problema».",
   "06_capturas/RET_80_*.png · 04_http/RET_80_*.json",
   "#48257769226 → Incidencia tipo courier_cobertura con el motivo indicado; sale de la lista («pasó a Incidencia y salió de la lista de retiro»).", ""),
 "SEG_10": ("Aprobado", "Completa", "E2E: seguimiento-avisos.spec «detalle: seguimiento del courier» · vitest: notifications «con datos».",
   f"{E2E} · {VT}", "#48257769230 muestra estado, origen y fecha de cada evento del courier.", ""),
 "SEG_20": ("Aprobado", "Completa", "E2E: seguimiento-avisos.spec · vitest: notifications «sin datos».",
   f"{E2E} · {VT}", "#48257769231 muestra «Sin seguimiento disponible» sin inventar estados.", ""),
 "SEG_30": ("Aprobado", "Completa", "E2E: seguimiento-avisos.spec «campana: incidencia y entrega llegan en vivo, con contador» · vitest: notifications (4).",
   f"{E2E} · {VT}", "Contador de no leídos (1 y 2), del más nuevo al más antiguo y al abrir se marcan como leídos.", ""),
 "SEG_40": ("Aprobado", "Inexistente", "No se encontró prueba Go de aislamiento de avisos por empresa.",
   "04_http/SEG_40_notificaciones_*.json",
   "cliente1 recibe solo avisos de su empresa (5, empresa 1); cliente2 no recibe ninguno de la empresa 1. Verificado por API.", ""),
 "REG_10": ("Aprobado", "Parcial", "go: TestRegistryRuleAndTrayAreComplementary (aprobada) · E2E registro.spec «la regla manda…» falló por dependencia de datos (ver limitaciones).",
   "04_http/REG_10_*.json",
   "Registro: Canceladas (#…240, #…241) y las de más de 1 año sin movimiento (#…242, #…243, #…244) aparecen en el registro y no en la bandeja; la Entregada hace 2 meses (#…245) sigue en la bandeja.", ""),
 "REG_20": ("Aprobado", "Completa", "E2E: registro.spec «Jefe: menú, pestañas, tabla, panel y filtros», «Teléfono: modal de pantalla completa» · vitest: registry «Detalle».",
   f"{E2E} · {VT}", "Panel con cliente, cerrada por, fecha, motivo, «Estaba en», courier e historial; a 390 px modal a pantalla completa.", ""),
 "REG_30": ("Aprobado", "Parcial", "vitest: registry «Excel acciones».",
   "04_http/REG_30_*.xlsx · 04_http/REG_30_*.json",
   "Exportación filtrada por Cancelada: exactamente las 3 canceladas; exportación de 2 seleccionadas: exactamente esas 2; mismas columnas de la tabla.", ""),
 "REG_40": ("Aprobado", "Parcial", "E2E: registro.spec «Registro de acciones: chips, columnas, fila desplegable y Excel» · vitest: activity (5). E2E «N° de orden…» falló por la ventana de 7 días.",
   f"{E2E} · {VT}", "Chips Órdenes, Empaque, Retiro y entrega y Usuarios con sus columnas; filtros por la URL; fila desplegable con antes y después.", ""),
 "REG_50": ("Aprobado", "Completa", "E2E: registro.spec «Empaque recibe 403; el Cliente ve solo lo de su empresa», «Cliente: solo Registro órdenes; Empaque… vuelve al Home» · go: TestRegistryAccess, TestActivityAccessAndValidation.",
   f"{E2E} · {GO}", "", ""),
 "REG_60": ("Aprobado", "Completa", "go: TestActivityRetentionLimitAndSafeDetails · E2E: registro.spec «/v1/activity… sin secretos ni nada de más de 1 año».",
   f"{GO} · {E2E}", "", ""),
 "ADM_10": ("Aprobado", "Parcial", "E2E: configuracion.spec Fase 1 · go: TestInternalProfilesCreate.",
   "06_capturas/ADM_10_*.png · 04_http/ADM_10_*.json",
   "Nuevo Jefe con correo (qa.jefe.2612020235@nexus.local) y permiso Despacho: correo «Actualiza tu cuenta» con enlace, define su contraseña, entra a su Home y la acción queda en el Registro de acciones. Los perfiles internos tienen alcance a todas las empresas (no hay selección de empresas en el formulario; PV-21).", ""),
 "ADM_20": ("Aprobado", "Parcial", "E2E: configuracion.spec «nuevo perfil sin correo con contraseña temporal» · vitest: settings-users.",
   "06_capturas/ADM_20_*.png (contraseñas enmascaradas)",
   "Usuario de Empaque sin correo con nombre de usuario; contraseña temporal mostrada una vez; el Administrador la restablece (otra temporal) y el usuario vuelve a entrar.", ""),
 "ADM_30": ("Aprobado", "Completa", "go: TestUsersWritesRequireManageProfiles, TestInternalProfilesProtections, TestProfilesAccess.",
   "04_http/ADM_30_*.json · " + GO, "El Jefe intenta cambiar su propio rol por API (/v1/profiles y /v1/users): 403 en ambos; su rol sigue siendo jefe_operaciones.", ""),
 "ADM_40": ("Aprobado", "Parcial", "E2E: clientes.spec Fase 2 (incluye «H-03 criterio 3: con la empresa desactivada su Cliente deja de operar») · go: TestCompaniesWrites.",
   "04_http/ADM_40_*.json · 06_capturas/ADM_40_*.png",
   "Empresa QA creada con ola PM, editada (Ola PM → AM), usada en un producto y una orden, y deshabilitada con motivo; sus datos se conservan y todo queda en el Registro de acciones. Nota: el PATCH exige el cuerpo completo (con RUT).", ""),
 "ADM_50": ("Aprobado", "Parcial", "E2E: productos.spec «CRUD: SKU único por empresa…» · go: TestCatalogCreate, TestCreateRejectsInvalid.",
   "04_http/ADM_50_*.json", "Producto creado (201) y usado en una orden (201); el mismo SKU en la misma empresa se rechaza (409 «Ese SKU ya existe para el cliente.»); en otra empresa se permite.", ""),
 "ADM_60": ("Aprobado", "Parcial", "E2E: productos.spec (kit como composición) · vitest: products «panel de un kit» · go: TestSetComponents*.",
   "06_capturas/ADM_60_*.png · 04_http/ADM_60_*.json", "AO-KIT-01 muestra su composición (AO-1001 ×1, AO-1002 ×1) y «Kit: no tiene stock propio».", ""),
 "ADM_70": ("Aprobado", "Completa", "E2E: productos.spec «API: importa artículos válidos e informa las filas inválidas con fila y motivo» y «UI: el Administrador importa desde el menú Excel» · go: TestCatalogImport · vitest: products.",
   f"{E2E} · {GO} · {VT}", "Ejecutado con las pruebas automatizadas existentes (la UI la recorre Playwright).", ""),
 "ADM_80": ("Aprobado", "Parcial", "E2E: integraciones.spec «Conectar cliente y Rotar secreto: el secreto se muestra una sola vez» · vitest: integrations.",
   f"{E2E} · 04_http/ING_60_webhook_punta_a_punta.json · 04_http/ADM_80_*.json",
   "El secreto se entrega una sola vez al crear o rotar; no aparece en el listado de integraciones ni en el Registro de acciones (comprobado con el secreto real de una integración QA, redactado en la evidencia).", ""),
}

DEFECTS = [
 ("DEF_010", "ING_30", "Media", "Media",
  "Carga masiva: una fila con SKU inexistente no se informa como inválida y crea la orden.\n"
  "Pasos: Excel acciones › Importar órdenes (Excel), cliente Empresa Demo Uno, archivo de 5 filas (3 válidas, 1 sin comuna, 1 con SKU NO-EXISTE-999).\n"
  "Esperado: se crean las 3 válidas y se informan las 2 inválidas con fila y motivo.\n"
  "Obtenido: «4 órdenes creadas · 1 fila con error»; solo se informa la fila sin comuna. La de SKU inexistente crea QA-ING30-12012305-5, que después pasa a Incidencia «Datos inconsistentes».\n"
  "Severidad Media: el cliente ve como creada una orden que no se puede despachar. Prioridad Media.",
  "06_capturas/ING_30_02_resultado_importacion.png · 04_http/ING_30_ordenes_creadas_por_importacion.json"),
 ("DEF_020", "LOG_90", "Media", "Alta",
  "La orden tomada por un usuario deshabilitado no vuelve a la bandeja.\n"
  "Pasos: usuario de Empaque toma #48257769216; el Administrador lo deshabilita con la sesión abierta.\n"
  "Esperado (H-02 criterio 2): su siguiente petición se rechaza, no puede volver a entrar y el trabajo tomado vuelve a la bandeja.\n"
  "Obtenido: lo primero se cumple (401 y «La cuenta está desactivada…»), pero la orden sigue En empaque asignada al usuario deshabilitado y no aparece en «Por empacar»; un supervisor debe tomarla o soltarla a mano.\n"
  "Severidad Media: la orden queda detenida hasta que intervenga un supervisor. Prioridad Alta: es un criterio de aceptación explícito.",
  "06_capturas/LOG_90_*.png · 04_http/LOG_90_*.json"),
 ("DEF_030", "ORD_60", "Media", "Media",
  "La reconexión en vivo puede demorar unos 4 minutos después de reiniciar el servicio de Órdenes.\n"
  "Pasos: listado abierto («En vivo»); docker compose stop orders; docker compose start orders.\n"
  "Esperado: al volver el servicio se reconecta solo y la bandeja se actualiza.\n"
  "Obtenido: 2 de 3 intentos tardaron más de 3 min (252 s medidos con reinicio inmediato). El WebSocket abierto tras el reinicio quedó 4 min sin pasar a «En vivo» aunque el BFF respondía 200; en el otro intento volvió en 11,6 s.\n"
  "Severidad Media: durante ese tiempo no llegan cambios en vivo. Prioridad Media.",
  "06_capturas/ORD_60_*.png · 07_logs/qa_manual_observaciones.jsonl (ORD_60)"),
 ("DEF_040", "ING_20", "Baja", "Baja",
  "«Calle y número» no tiene largo máximo.\n"
  "Pasos: Nueva orden; escribir una dirección de 1000 caracteres; enviar al servidor una orden con dirección de 1000 caracteres.\n"
  "Esperado: los campos respetan su largo máximo (como Nombre: 120).\n"
  "Obtenido: la UI acepta 1004 caracteres y el servidor no marca el campo como error (solo valida que tenga número).\n"
  "Severidad Baja: puede afectar etiquetas e integraciones con couriers. Prioridad Baja.",
  "06_capturas/ING_20_02_formato_invalido_y_cantidad_0.png · 04_http/ING_20_servidor_direccion_1000_caracteres_sin_items.json"),
 ("DEF_050", "LOG_10", "Media", "Media",
  "Inicio de sesión intermitente en las pruebas E2E: tras «Ingresar» no se redirige a Keycloak.\n"
  "Pasos: npx playwright test (sin recargar seed); pruebas que inician dos sesiones seguidas.\n"
  "Esperado: el botón «Ingresar» redirige a Keycloak en segundos.\n"
  "Obtenido: en «Campana: la solicitud nueva le llega en vivo…» y «Recordatorios…» el segundo inicio de sesión esperó 3 min la redirección a /auth/realms/ y la prueba falló; ambas pasan al reejecutarlas. Coincide con el pendiente QA-08 (causa no determinada).\n"
  "Severidad Media. Prioridad Media.",
  "03_playwright/e2e_repo/salida_consola.txt · 03_playwright/e2e_repo/test-results/clientes-…-no-al-Jefe · home-…-otro-usuario-no-la-ve"),
 ("DEF_060", "ORD_10", "Baja", "Baja",
  "El KPI Incidencias cuenta órdenes que están en el Registro histórico.\n"
  "Pasos: Todas las órdenes › KPI «Incidencias».\n"
  "Esperado: el número del KPI coincide con el listado que filtra.\n"
  "Obtenido: el KPI muestra 15 y el listado filtrado 14; la diferencia es #48257769244 (más de 1 año sin movimiento, en el Registro). /v1/orders/summary cuenta todas las órdenes por estado.\n"
  "Severidad Baja. Prioridad Baja.",
  "06_capturas/INC_10_02_detalle_motivo_y_estado_previo.png · 04_http/ORD_10_kpi_*.json"),
 ("DEF_070", "LOG_60", "Baja", "Baja",
  "El botón «Continuar con Microsoft» se muestra deshabilitado cuando no hay configuración.\n"
  "Pasos: abrir la pantalla de inicio de Keycloak sin proveedor Microsoft configurado.\n"
  "Esperado (Sprint Review 1): sin configuración el botón no se muestra.\n"
  "Obtenido: el botón se muestra deshabilitado con el texto «Solo personal WeStorage…». Corresponde a la corrección aprobada el 29-10-2026 («Microsoft siempre visible»), que contradice el requisito de la planilla: hay que decidir cuál rige y actualizar el otro.\n"
  "Severidad Baja. Prioridad Baja.",
  "06_capturas/LOG_60_01_login_sin_proveedor_microsoft.png"),
 ("DEF_080", "NAV_10", "Baja", "Baja",
  "Integraciones aparece habilitado para el Administrador, pero la matriz lo indica «Próximamente».\n"
  "Pasos: iniciar sesión como Administrador y revisar el menú lateral.\n"
  "Esperado: el menú coincide exactamente con la hoja «Menú por perfil» (Matriz v1.3: Integraciones = Próximamente).\n"
  "Obtenido: Integraciones es navegable (implementado en la Tarea 10). Hay que actualizar la matriz o el menú.\n"
  "Severidad Baja. Prioridad Baja.",
  "06_capturas/NAV_10_menu_admin.png · 07_logs/qa_manual_observaciones.jsonl (NAV_10)"),
]

# --- Revisión 02-12-2026 (ver revision_2026_12_02.py) ---
import re
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
import revision_2026_12_02 as REVISION

R.update(REVISION.CASES)
DEFECTS += REVISION.NEW_DEFECTS
rid = lambda v: re.sub(r"DEF_(\d{3})", r"DEF-PLN-\1", v) if isinstance(v, str) else v

# --- Copia del original ---
if not COPIA.exists():
    shutil.copy2(ORIG, COPIA)

wb = openpyxl.load_workbook(ORIG)
ws = wb["Plan de pruebas"]
assert ws["A1"].value.strip() == "Id caso" and ws.max_row == 78

head = ws["A1"]
thin = Side(style="thin", color="FF000000")
border = Border(left=thin, right=thin, top=thin, bottom=thin)
new_cols = [("I", "Fecha ejecución", 14), ("J", "Cobertura automatizada", 16), ("K", "Pruebas automatizadas relacionadas", 48),
            ("L", "Evidencia (ruta bajo " + EV + ")", 48), ("M", "Observaciones de la ejecución", 70), ("N", "Defecto asociado", 12)]
for col, title, width in new_cols:
    c = ws[f"{col}1"]
    c.value = title
    c.font = Font(name=head.font.name, size=head.font.sz, bold=head.font.b)
    c.fill = PatternFill("solid", fgColor=head.fill.fgColor.rgb)
    c.alignment = Alignment(wrap_text=True, vertical="center")
    c.border = border
    ws.column_dimensions[col].width = width

seen = set()
for row in range(2, 79):
    cid = ws[f"A{row}"].value.strip()
    seen.add(cid)
    res, cov, auto, evid, obs, defect = R[cid]
    ws[f"E{row}"].value = res
    when = REVISION.DATE_OVERRIDE.get(cid) or last.get(cid) or (E2E_RUN if "E2E" in auto and cov == "Completa" else GO_RUN)
    if cid == "LOG_60":
        ws[f"D{row}"].value = REVISION.LOG60_EXPECTED  # criterio actualizado; el original queda en Observaciones
    vals = {"I": when.strftime("%d-%m-%Y"), "J": cov, "K": auto, "L": evid, "M": rid(obs), "N": rid(defect) or "—"}
    ref = ws[f"D{row}"]
    for col, v in vals.items():
        c = ws[f"{col}{row}"]
        c.value = v
        c.font = Font(name=ref.font.name or "Calibri", size=ref.font.sz or 11)
        c.alignment = Alignment(wrap_text=True, vertical="top")
        c.border = border
assert seen == set(R), set(R) ^ seen

ws.auto_filter.ref = "A1:N78"
dv = DataValidation(type="list", formula1='"Completa,Parcial,Inexistente"', allow_blank=True)
dv.add("J2:J78")
ws.add_data_validation(dv)

# --- Defectos ---
wd = wb["Defectos"]
dh = wd["A1"]
for col, title, width in [("K", "Prioridad", 12), ("L", "Evidencia (ruta bajo " + EV + ")", 55)]:
    c = wd[f"{col}1"]
    c.value = title
    c.font = Font(name=dh.font.name, size=dh.font.sz)
    c.fill = PatternFill("solid", fgColor=dh.fill.fgColor.rgb)
    c.alignment = Alignment(wrap_text=True, vertical="center")
    wd.column_dimensions[col].width = width
wd.column_dimensions["C"].width = max(wd.column_dimensions["C"].width or 0, 90)
dvp = DataValidation(type="list", formula1="Datos!$D$1:$D$4", allow_blank=True)
dvp.add("K2:K51")
wd.add_data_validation(dvp)
detect = {d[0]: last.get(d[1], E2E_RUN) for d in DEFECTS}
detect["DEF_050"] = E2E_RUN
detect["DEF_020"] = datetime(2026, 12, 1, 23, 41, tzinfo=CL)  # LOG_90 se ejecutó el 01-12 a las 23:41
detect.update(REVISION.NEW_DETECT)
for i, (did, case, sev, prio, desc, evid) in enumerate(DEFECTS, start=2):
    assert wd[f"A{i}"].value == did
    gone = did in REVISION.DISCARDED
    wd[f"B{i}"] = case
    wd[f"C{i}"] = rid(desc)
    wd[f"D{i}"] = sev
    wd[f"E{i}"] = "Descartado" if gone else "Abierto"
    wd[f"F{i}"] = "Por asignar"
    wd[f"G{i}"] = datetime(detect[did].year, detect[did].month, detect[did].day)
    wd[f"G{i}"].number_format = "dd\\-mm\\-yyyy"
    if gone:
        wd[f"I{i}"] = rid(REVISION.DISCARDED[did])  # trazabilidad del descarte
    wd[f"J{i}"] = None if gone else "En espera"
    wd[f"K{i}"] = prio
    wd[f"L{i}"] = rid(evid)
    for col in "BCDEFGIJKL":
        wd[f"{col}{i}"].alignment = Alignment(wrap_text=True, vertical="top")
for i in range(2, 52):  # identificadores del plan general: DEF-PLN-NNN (también los libres)
    wd[f"A{i}"] = rid(wd[f"A{i}"].value)
wd.column_dimensions["I"].width = max(wd.column_dimensions["I"].width or 0, 60)

# --- Hoja nueva: comprobaciones exploratorias de UI/UX ---
wx = wb.create_sheet("Exploratorias y observaciones", index=3)
hdr = ["Id", "Hallazgo reportado", "Dimensiones / navegador", "Resultado", "Detalle de la comprobación", "Caso relacionado", "Defecto", "Evidencia (ruta bajo " + EV + ")"]
for j, (t, wdt) in enumerate(zip(hdr, [8, 40, 30, 22, 80, 12, 14, 45]), start=1):
    c = wx.cell(1, j, t)
    c.font = Font(name=head.font.name, size=head.font.sz, bold=True)
    c.fill = PatternFill("solid", fgColor=head.fill.fgColor.rgb)
    c.alignment = Alignment(wrap_text=True, vertical="center")
    c.border = border
    wx.column_dimensions[c.column_letter].width = wdt
for i, rowv in enumerate(REVISION.EXPLORATORY, start=2):
    for j, v in enumerate(rowv, start=1):
        c = wx.cell(i, j, rid(v))
        c.font = Font(name="Calibri", size=11)
        c.alignment = Alignment(wrap_text=True, vertical="top")
        c.border = border
wx.freeze_panes = "B2"

# --- Resumen: indicadores adicionales (fórmulas) ---
rs = wb["Resumen"]
lab = rs["A20"]
title = rs["A19"]
r0 = 28
rs[f"A{r0}"] = "Ejecución del plan (01/02-12-2026; revisión 02-12-2026)"
rs[f"A{r0}"].font = Font(name=title.font.name, size=title.font.sz, bold=True)
extra = [
    ("Casos ejecutados (Aprobado + Fallido)", "=D17+E17"),
    ("Casos no ejecutados (Bloqueado + En espera)", "=F17+G17"),
    ("Cobertura automatizada completa", "=COUNTIF('Plan de pruebas'!$J$2:$J$78,\"Completa\")"),
    ("Cobertura automatizada parcial", "=COUNTIF('Plan de pruebas'!$J$2:$J$78,\"Parcial\")"),
    ("Sin cobertura automatizada", "=COUNTIF('Plan de pruebas'!$J$2:$J$78,\"Inexistente\")"),
    ("Defectos vigentes de severidad Alta", "=COUNTIFS(Defectos!$D$2:$D$51,\"Alta\",Defectos!$E$2:$E$51,\"<>Descartado\")"),
    ("Defectos vigentes de severidad Media", "=COUNTIFS(Defectos!$D$2:$D$51,\"Media\",Defectos!$E$2:$E$51,\"<>Descartado\")"),
    ("Defectos vigentes de severidad Baja", "=COUNTIFS(Defectos!$D$2:$D$51,\"Baja\",Defectos!$E$2:$E$51,\"<>Descartado\")"),
    ("Defectos descartados", "=COUNTIF(Defectos!$E$2:$E$51,\"Descartado\")"),
    ("Comprobaciones exploratorias UI/UX", "=COUNTIF('Exploratorias y observaciones'!$A$2:$A$20,\"UX_*\")"),
    ("Observaciones pendientes o no reproducidas", "=COUNTIF('Exploratorias y observaciones'!$A$2:$A$20,\"OBS_*\")"),
    ("Evidencias", EV),
]
for k, (label, value) in enumerate(extra, start=r0 + 1):
    rs[f"A{k}"] = label
    rs[f"B{k}"] = value
    rs[f"A{k}"].font = Font(name=lab.font.name, size=lab.font.sz)
    rs[f"B{k}"].font = Font(name=lab.font.name, size=lab.font.sz)

wb.calculation.fullCalcOnLoad = True
wb.save(OUT)

# --- Totales esperados (para contrastar con el recálculo) ---
count = defaultdict(int)
for v in R.values():
    count[v[0]] += 1
cov = defaultdict(int)
for v in R.values():
    cov[v[1]] += 1
print(json.dumps({"salida": str(OUT), "casos": len(R), "resultados": count, "cobertura": cov, "defectos": len(DEFECTS)}, ensure_ascii=False, indent=1))
