# Revisión 02-12-2026 del plan ejecutado: ASG_20/ASG_40 con ventana temporal, NAV_70 en Firefox,
# LOG_60 según la aclaración de Ismael (DEF_070 descartado), identificadores DEF-PLN-NNN y hallazgos UI/UX.
# Lo usa actualizar_planilla.py. Los «DEF_NNN» de los textos se convierten a «DEF-PLN-NNN» al escribir.
from datetime import datetime, timedelta, timezone

CL = timezone(timedelta(hours=-3))
REV = "02-12-2026"

CASES = {
 "ASG_20": ("Aprobado", "Parcial", "go: TestAssignmentSituationSQL («sin regla», aprobada).",
   "06_capturas/ASG_20_0*.png · 06_capturas/ASG_00_*.png · 04_http/ASG_20_*.json · 04_http/ASG_00_*.json · 05_bd/ASG_ventana_*.txt · 03_playwright/qa_18b_asg_ventana",
   "Revisión 02-12-2026. Configuración original registrada: inicio 06:30, hora límite 12:00, lunes a viernes, la prioridad no salta la hora límite; cortes 08:00, 10:00 y 11:00. "
   "Como Jefe, en Asignación › Configurar cortes, se abrió la ventana (inicio 00:00, hora límite 23:59). La orden NX-261202-27AB5CED (Starken, sin regla ni ola) quedó Validada con la situación «Sin regla que calce» "
   "y se asignó a mano a «Ola general 0212» (pasó a En preparación). Configuración restaurada a los valores originales a las 00:50:04: el inicio, por API, porque la restauración por la UI falló en el script de prueba; "
   "la reproducción controlada muestra que la UI sí restaura (ver OBS_01 en «Exploratorias y observaciones»; no es defecto). "
   "Efecto colateral autorizado: con la ventana abierta (~75 s en total, en dos intentos) el motor de reglas envió 100 órdenes con ola por producto o cliente a Invas simulado (hoy Preparadas) y marcó 1114 Validadas como revisadas.", ""),
 "ASG_40": ("Aprobado", "Parcial", "go: TestCutoffHandlers, TestEngineCutoffRules, TestAssignmentSituationSQL.",
   "06_capturas/ASG_40_0*.png · 04_http/ASG_40_*.json · 05_bd/ASG_ventana_*.txt · 03_playwright/qa_18b_asg_ventana",
   "Revisión 02-12-2026, con la ventana temporal de ASG_20. El corte nuevo «QA ASG_40» a las 00:20 (hora ya pasada) con ChileExpress y Starken se guardó con sus dos couriers. "
   "La orden NX-261202-8D5E55CA de ChileExpress, creada después de ese corte, aparece «Fuera de corte». La orden de Starken no queda fuera porque Starken tiene un corte posterior (11:00): la regla usa el ÚLTIMO corte activo de cada courier. "
   "El corte QA se desactivó al terminar. Observación pendiente de validar la regla de negocio (OBS_02): también figuran «Fuera de corte» órdenes ChileExpress creadas antes de hoy (499), mientras el contrato de la API dice «creada hoy».", ""),
 "NAV_70": ("Aprobado", "Inexistente", "—",
   "06_capturas/NAV_70_*.png · 03_playwright/qa_13_inc20_capturas_nav70chrome · qa_14_nav70_msedge · qa_15_nav70_firefox",
   "Login, listado con detalle, retiro y empaque sin errores de página en Google Chrome 158.0.8127.89 (instalado), Microsoft Edge 158.0.4370.45 (instalado) y Firefox 141.0 "
   "(navegador Firefox de Playwright, build firefox-1490, instalado el 02-12-2026 con «npx playwright install firefox»; no es el Firefox de Mozilla instalado en el sistema). Herramienta: Playwright 1.55.0.", ""),
 "LOG_60": ("Aprobado", "Inexistente", "—",
   "06_capturas/LOG_60_01_login_sin_proveedor_microsoft.png · 07_logs/qa_manual_observaciones.jsonl",
   "Revisión 02-12-2026 según la aclaración: el botón queda visible y deshabilitado a propósito, porque Ismael no puede entregar por ahora las credenciales de Microsoft Entra ID. "
   "Comprobado: «Continuar con Microsoft» se muestra deshabilitado (no navega) con el aviso «Solo personal WeStorage: usa tu cuenta @westorage.cl», y el inicio con correo o usuario funciona (LOG_10, LOG_20). "
   "NO VERIFICADO: la autenticación real con Microsoft (redirección y regreso con sesión), por falta de credenciales; queda pendiente. "
   "Criterio original: «Sin configuración el botón no se muestra; con configuración aparece y redirige a Microsoft.» DEF_070 descartado.", "DEF_070 (descartado)"),
}

LOG60_EXPECTED = ("Mientras no existan credenciales de Microsoft Entra ID, el botón «Continuar con Microsoft» se muestra deshabilitado, no navega e indica que es solo para personal WeStorage; "
  "el inicio de sesión con correo o usuario no se ve afectado. Con las credenciales configuradas, el botón se habilita y redirige a Microsoft (pendiente de verificar cuando existan credenciales).")

DATE_OVERRIDE = {"LOG_60": datetime(2026, 12, 2, 0, 52, tzinfo=CL), "ASG_40": datetime(2026, 12, 2, 0, 49, tzinfo=CL)}

DISCARDED = {"DEF_070": ("Descartado el " + REV + ": no es un defecto. El botón visible y deshabilitado es intencional (corrección aprobada el 29-10-2026), porque Ismael no puede entregar las credenciales de Microsoft Entra ID. "
  "Se actualizó el criterio esperado de LOG_60. Documentos que aún dicen lo contrario (no modificados): respaldo/docs/Cambios_pantallas_Sprint_Review_1.md, línea 21 («Se oculta si no hay configuración»), y el criterio original de LOG_60 de esta planilla.")}

NEW_DEFECTS = [
 ("DEF_090", "NAV_40", "Baja", "Media",
  "Comprobación exploratoria adicional (UX_A, relacionada con NAV_40). El menú «Excel acciones» de Todas las órdenes se sale del viewport y genera scroll horizontal a 440 px.\n"
  "Pasos: Todas las órdenes a 440×956; pulsar «Excel acciones».\n"
  "Esperado: el menú queda dentro del viewport y la página no se ensancha.\n"
  "Obtenido: el menú (260 px) se abre alineado al botón (x=260) y termina en x=520, 80 px fuera de la pantalla; el documento pasa de 440 a 520 px de ancho y la página se desplaza 80 px en horizontal. A 390, 360, 768 y 1440 px no ocurre.\n"
  "Severidad Baja: las opciones siguen accesibles. Prioridad Media: 440 px es el ancho de teléfonos actuales de gama alta.",
  "06_capturas/UX_A_excel_menu_440x956*.png · 07_logs/qa_manual_observaciones.jsonl (UX_A)"),
 ("DEF_100", "NAV_50", "Baja", "Baja",
  "Comprobación exploratoria adicional (UX_B, relacionada con NAV_50). Los íconos de Excel de Todas las órdenes están invertidos respecto de la convención de NexusWST (importar = flecha hacia abajo, exportar = flecha hacia arriba).\n"
  "Pasos: Todas las órdenes › «Excel acciones».\n"
  "Esperado: «Importar órdenes (Excel)» con flecha hacia abajo y las exportaciones con flecha hacia arriba.\n"
  "Obtenido: «Exportar seleccionadas» usa lucide-download (flecha hacia abajo), «Importar órdenes (Excel)» usa lucide-upload (flecha hacia arriba) y «Exportar por filtros» usa lucide-list-filter (sin flecha).\n"
  "Nota: la convención la indicó el usuario el 02-12-2026; no se encontró escrita en respaldo/docs. Severidad Baja (semántica visual). Prioridad Baja.",
  "06_capturas/UX_B_iconos_menu_detalle.png · 06_capturas/UX_B_iconos_excel_todas_las_ordenes.png"),
 ("DEF_110", "NAV_40", "Baja", "Baja",
  "Comprobación exploratoria adicional (UX_C, relacionada con NAV_40). En responsive, el menú del perfil tapa la fila del usuario y queda confinado al menú lateral.\n"
  "Pasos: a 440×956 (también 390, 375, 360 y apaisado 956×440 y 740×360) abrir el menú y pulsar «Admin Demo».\n"
  "Esperado: el menú del perfil se abre sin ocultar al usuario, como hoja inferior de ancho completo (así lo define el CSS: position fixed, left 0, right 0, bottom 0).\n"
  "Obtenido: el menú aparece encima de la fila «Admin Demo» y la oculta; mide 280 px (el ancho del menú lateral, no el del viewport) porque el transform del menú lateral cambia la referencia de position:fixed. "
  "«Cerrar sesión» siempre queda visible y clicable, y el menú se cierra con Escape. NO se reprodujo contenido inaccesible ni falta de scroll (queda como observación pendiente de confirmar en un dispositivo real).\n"
  "Severidad Baja. Prioridad Baja.",
  "06_capturas/UX_C_*.png · 06_capturas/videos/UX_C_*.webm · 07_logs/qa_manual_observaciones.jsonl (UX_C)"),
]

NEW_DETECT = {d[0]: datetime(2026, 12, 2, 0, 43, tzinfo=CL) for d in NEW_DEFECTS}

EXPLORATORY = [
 ("UX_A", "Menú «Excel acciones» desborda horizontalmente en responsive (Todas las órdenes).", "440×956, 390×844, 360×740, 768×1024 y 1440×900 · Chrome (Playwright)", "Confirmado (solo a 440×956)",
  "A 440×956 el menú termina 80 px fuera del viewport y el documento pasa a 520 px (scroll horizontal posible). En los demás tamaños queda dentro.", "NAV_40", "DEF_090", "06_capturas/UX_A_*.png"),
 ("UX_B", "Íconos de importar y exportar no siguen la convención (importar ↓, exportar ↑).", "1440×900 · Chrome (Playwright)", "Confirmado",
  "Exportar seleccionadas = lucide-download (↓); Importar órdenes = lucide-upload (↑); Exportar por filtros = lucide-list-filter.", "NAV_50", "DEF_100", "06_capturas/UX_B_*.png"),
 ("UX_C", "Menú de perfil en móvil aparece sobre el usuario; parte del contenido queda inaccesible y sin scroll.", "440×956, 390×844, 375×667, 360×740, 360×560, 956×440 y 740×360 · Chrome (Playwright)", "Confirmado en parte",
  "Confirmado: tapa la fila del usuario y queda confinado al menú lateral (DEF_110). No reproducido: contenido inaccesible o sin scroll; la única opción (Cerrar sesión) siempre queda visible y clicable y el menú se cierra con Escape. "
  "Observación pendiente de confirmar en un dispositivo real (barras del navegador móvil).", "NAV_40", "DEF_110", "06_capturas/UX_C_*.png · 06_capturas/videos/UX_C_*.webm"),
 ("OBS_01", "Fallo al restaurar «Inicio de operación» desde Configurar cortes (durante ASG_20/ASG_40).", "1440×900 · Chrome (Playwright) · 02-12-2026 01:06", "No reproducido (no se registra defecto)",
  "Reproducción controlada con la misma secuencia del intento 1 (cambiar el inicio, recargar, guardar la hora límite y luego el inicio en el mismo modal), con valores que mantienen cerrada la ventana de operación: "
  "la interfaz envió PUT /ops-settings/operation con 06:30 (204), el servidor quedó en 06:30 y al reabrir el modal se muestra 06:30. Los fallos de los intentos 1 y 2 se atribuyen al script de prueba "
  "(clic de restauración con .catch() que ocultaba errores y espera fija de 800 ms antes de leer el formulario; en el intento 2, un selector ambiguo). El 422 de la API («El inicio de operación debe ser anterior al primer corte (00:20)») "
  "es una validación correcta mientras el corte QA de las 00:20 seguía activo. Configuración final igual a la original.", "ASG_20", "—",
  "03_playwright/qa_19_restaurar_inicio · 06_capturas/ASG_00_R*.png · 06_capturas/ASG_00_03_config_restaurada_ui.png · 07_logs/qa_manual_observaciones.jsonl"),
 ("OBS_02", "Órdenes de días anteriores marcadas «Fuera de corte».", "API /v1/orders?view=asignacion · 02-12-2026", "Observación pendiente de validar la regla de negocio",
  "Con la ventana abierta y el corte QA de las 00:20, figuraron «Fuera de corte» 499 órdenes ChileExpress creadas antes de hoy. El contrato (respaldo/docs/API_NexusWST_v1.1.md) dice «Creada hoy en America/Santiago, después del último corte activo de su courier o de assignment_deadline». "
  "Falta que el Jefe de Operaciones confirme si las órdenes atrasadas deben quedar «Fuera de corte» o entrar al primer corte del día; según la respuesta se corrige el contrato o el cálculo. No se registra como defecto.", "ASG_40", "—",
  "04_http/ASG_40_fuera_de_corte_por_courier.json · 05_bd/ASG_ventana_02_final.txt"),
 ("UX_D", "El scroll vertical se bloquea con el cursor sobre el panel lateral derecho.", "1440×900, 1366×768 y 1280×720 · Chrome (Playwright)", "Comportamiento intencional (no es defecto)",
  "El contenido del panel (.order-detail-content) tiene scroll propio con overscroll-behavior: contain. Con el cursor encima, la rueda desplaza el panel hasta el final (todas las secciones alcanzables) y ahí no encadena a la página; con el cursor fuera del panel, la página se desplaza. "
  "Si el panel no desborda, la rueda desplaza la página. No se pierde información. Observación de UX: el usuario lo percibe como bloqueo; se puede evaluar permitir el encadenamiento al final del panel.",
  "ORD_30", "—", "06_capturas/UX_D_*.png · 06_capturas/videos/UX_D_*.webm"),
]
