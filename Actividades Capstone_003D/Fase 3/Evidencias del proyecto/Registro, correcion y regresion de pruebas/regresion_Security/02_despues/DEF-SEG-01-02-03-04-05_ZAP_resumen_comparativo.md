# QA-06 SEG-01 — Regresión OWASP ZAP 2.17.1 (pasivo), 02-12-2026
Entorno: http://localhost (Docker Compose de desarrollo: next dev, Keycloak start-dev). Modo pasivo; sin escaneo activo.
Recorrido: Chrome (Playwright) vía proxy ZAP 127.0.0.1:8095 — sin sesión (/, /login), luego Jefe (7 módulos), Cliente1 (2) y Admin (4), cada uno con login en Keycloak y cierre de sesión. 677 mensajes en localhost.
ZAP en daemon con -Xmx3g (el primer intento terminó por OutOfMemoryError al escanear bundles de desarrollo; se repitió desde cero).
Informe: 02_despues/QA06_SEG01_Informe_OWASP_ZAP_regresion_2026-12-02.html (copia redactada). La sesión de ZAP se eliminó (contenía tráfico de login).

## Comparación de tipos de alerta (01-12 → 02-12)
| Alerta (pluginId) | 01-12 | 02-12 | Lectura |
|---|---|---|---|
| CSP no configurada (10038) | Medio, 2 (/ y /login) | — | Corregida (DEF-SEG-02): CSP en todas las respuestas del frontend |
| Falta Anti-Clickjacking (10020) | Medio, 2 | — | Corregida (DEF-SEG-03): X-Frame-Options DENY + frame-ancestors 'none' |
| X-Content-Type-Options (10021) | Bajo, sistémica (login, JS, CSS, fuentes) | Bajo, 1 (/__nextjs_font/geist-latin.woff2) | Corregida en la app (DEF-SEG-05). Queda 1 ruta interna de next dev (fuente del overlay de desarrollo; no existe en la imagen prod) |
| CSP Wildcard / No Fallback (10055) | Medio, 2+2 (Keycloak) | Medio, 1+1 (Keycloak) | Sin cambio: CSP del realm (DEF-SEG-01, pendiente de autorización) |
| CSP script-src / style-src unsafe-inline (10055) | Medio, 2+2 (Keycloak) | Medio, sistémica (Keycloak + app) | Keycloak sin cambio; en la app es residual conocido (Next sin nonce) |
| CSP script-src unsafe-eval (10055) | — | Medio, 11 (app) | Solo next dev (React dev usa eval). La imagen prod no lo incluye (02_despues/DEF-SEG-02-03-05_cabeceras_frontend_imagen_prod.txt) |
| Cookie sin HttpOnly (10010) | Bajo, 2 | Bajo, 5 | Solo cookies Keycloak (KEYCLOAK_SESSION, KC_AUTH_SESSION_HASH, KEYCLOAK_IDENTITY/KC_RESTART al expirar). DEF-SEG-04 |
| Cookie SameSite=None (10054) | Bajo, sistémica | Bajo, sistémica | Solo Keycloak. DEF-SEG-04 |
| Cookie sin SameSite (10054) | — | Bajo, 3 | Keycloak: Set-Cookie de borrado (logout) y KC_RESTART. Aparece porque este recorrido incluyó logout. DEF-SEG-04 |
| Timestamp Unix (10096) | Bajo, 1 | Bajo, 1 | Bundle de desarrollo (HAL-SEG-05, observación) |
| Informativas (10019, 10024, 10027, 10031, 10050, 10109, 10111, 10112) | 8 tipos | 8 tipos | Mismos tipos; conteos mayores por recorrido más amplio. Ninguna exige defecto |

Totales: 01-12 → 18 tipos (0 altas, 6 medias, 4 bajas, 8 info). 02-12 → 18 tipos (0 altas, 5 medias, 5 bajas, 8 info).
Desaparecen 10038 y 10020; aparecen «CSP unsafe-eval» (solo dev) y «Cookie sin SameSite» (Keycloak, flujo de logout).

## Detalle de alertas medias y bajas (URL sin parámetros)
- Low | 10010 | Cookie No HttpOnly Flag | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | KC_RESTART
- Low | 10010 | Cookie No HttpOnly Flag | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | KEYCLOAK_SESSION
- Low | 10010 | Cookie No HttpOnly Flag | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | KC_AUTH_SESSION_HASH
- Low | 10010 | Cookie No HttpOnly Flag | http://localhost/auth/realms/nexuswst/protocol/openid-connect/logout?… | KEYCLOAK_IDENTITY
- Low | 10010 | Cookie No HttpOnly Flag | http://localhost/auth/realms/nexuswst/protocol/openid-connect/logout?… | KEYCLOAK_SESSION
- Low | 10021 | X-Content-Type-Options Header Missing | http://localhost/__nextjs_font/geist-latin.woff2 | x-content-type-options
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | KEYCLOAK_IDENTITY
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | KEYCLOAK_SESSION
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | AUTH_SESSION_ID
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | KC_AUTH_SESSION_HASH
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | KC_RESTART
- Low | 10054 | Cookie with SameSite Attribute None | http://localhost/auth/realms/nexuswst/protocol/openid-connect/logout?… | AUTH_SESSION_ID
- Low | 10054 | Cookie without SameSite Attribute | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | KC_RESTART
- Low | 10054 | Cookie without SameSite Attribute | http://localhost/auth/realms/nexuswst/protocol/openid-connect/logout?… | KEYCLOAK_IDENTITY
- Low | 10054 | Cookie without SameSite Attribute | http://localhost/auth/realms/nexuswst/protocol/openid-connect/logout?… | KEYCLOAK_SESSION
- Low | 10096 | Timestamp Disclosure - Unix | http://localhost/_next/static/chunks/* | 
- Medium | 10055 | CSP: Failure to Define Directive with No Fallback | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | Content-Security-Policy
- Medium | 10055 | CSP: Wildcard Directive | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/ | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/clientes | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/configuracion/usuarios | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/incidencias | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/integraciones | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/login | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/ordenes/empaque | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/ordenes/retiro | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/ordenes/todas/asignacion | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/ordenes/todas/listado | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-eval | http://localhost/productos | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/ | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/clientes | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/configuracion/usuarios | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/incidencias | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/integraciones | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/login | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/ordenes/empaque | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/ordenes/retiro | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/ordenes/todas/asignacion | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/ordenes/todas/listado | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/productos | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/ | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/auth/realms/nexuswst/protocol/openid-connect/auth?… | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/clientes | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/configuracion/usuarios | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/incidencias | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/integraciones | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/login | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/ordenes/empaque | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/ordenes/retiro | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/ordenes/todas/asignacion | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/ordenes/todas/listado | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/productos | Content-Security-Policy
