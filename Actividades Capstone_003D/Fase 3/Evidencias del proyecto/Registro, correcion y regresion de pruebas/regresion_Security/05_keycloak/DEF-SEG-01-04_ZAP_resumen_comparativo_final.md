# QA-06 SEG-01 — ZAP 2.17.1 pasivo, regresión final con CSP de Keycloak (02-12-2026)
Entorno: http://localhost (next dev + Keycloak 26.8.1 con la CSP nueva del realm). Recorrido: sin sesión, Jefe (credenciales inválidas, recuperación de contraseña con confirmación genérica, login, 7 módulos, logout), Cliente1 (2 módulos) y Admin (4 módulos; repetido una vez porque el cierre de sesión superó el tiempo de espera a través del proxy). 851 mensajes. ZAP con -Xmx3g; sesión eliminada al terminar.
Informe redactado: 05_keycloak/QA06_SEG01_Informe_OWASP_ZAP_final_keycloak_2026-12-02.html

| Alerta | 01-12 (original) | 02-12 fase 1 | 02-12 final (Keycloak) | Lectura |
|---|---|---|---|---|
| CSP no configurada (10038) | Medio, 2 | — | — | DEF-SEG-02 corregido |
| Anti-clickjacking (10020) | Medio, 2 | — | — | DEF-SEG-03 corregido |
| CSP Wildcard (10055) | Medio (Keycloak) | Medio (Keycloak) | **—** | DEF-SEG-01: default-src 'self' |
| CSP sin fallback form-action/base-uri (10055) | Medio (Keycloak) | Medio (Keycloak) | **—** | DEF-SEG-01: form-action y base-uri definidos |
| CSP script-src unsafe-inline (10055) | Medio (Keycloak) | Medio (Keycloak + app) | Medio (Keycloak + app) | Residual: kcContext en línea (Keycloakify) y scripts de hidratación de Next |
| CSP style-src unsafe-inline (10055) | Medio (Keycloak) | Medio (Keycloak + app) | Medio (Keycloak + app) | Residual: estilos en línea del tema (probado con Report-Only: 'self' rompe) |
| CSP script-src unsafe-eval (10055) | — | Medio (app, solo dev) | Medio (app, solo dev) | Solo next dev; imagen prod sin unsafe-eval |
| Cookie sin HttpOnly (10010) | Bajo | Bajo, 5 | Bajo, 5 | DEF-SEG-04: KC_AUTH_SESSION_HASH y KEYCLOAK_SESSION por diseño (FEDERATION_JS); resto = Set-Cookie de borrado (Max-Age=0, vacío) |
| Cookie SameSite=None (10054) | Bajo | Bajo | Bajo | DEF-SEG-04: fijo en Keycloak (FEDERATION), siempre con Secure |
| Cookie sin SameSite (10054) | — | Bajo, 3 | Bajo, 3 | Set-Cookie de borrado en logout/authenticate |
| X-Content-Type-Options (10021) | Bajo, sistémica | Bajo, 1 | Bajo, 1 | Solo /__nextjs_font (next dev) |
| Timestamp Unix (10096) | Bajo, 1 | Bajo, 1 | Bajo, 1 | Bundle de desarrollo |
| Informativas | 8 tipos | 8 tipos | 8 tipos | Sin cambio de tipos |

Totales: 01-12 → 18 tipos (0/6/4/8) · fase 1 → 18 (0/5/5/8) · final → **16 tipos (0 altas, 3 medias, 5 bajas, 8 informativas)**.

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
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | Content-Security-Policy
- Medium | 10055 | CSP: script-src unsafe-inline | http://localhost/auth/realms/nexuswst/login-actions/reset-credentials?… | Content-Security-Policy ×2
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
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/auth/realms/nexuswst/login-actions/authenticate?… | Content-Security-Policy
- Medium | 10055 | CSP: style-src unsafe-inline | http://localhost/auth/realms/nexuswst/login-actions/reset-credentials?… | Content-Security-Policy ×2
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
