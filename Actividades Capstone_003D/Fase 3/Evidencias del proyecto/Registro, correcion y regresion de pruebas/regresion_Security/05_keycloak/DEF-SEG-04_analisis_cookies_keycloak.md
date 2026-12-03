# DEF-SEG-04 — Análisis de cookies de Keycloak 26.8.1 (02-12-2026)

Fuentes:
1. `Set-Cookie` reales de un login y un logout completos (`DEF-SEG-04_set-cookie_keycloak_login_logout.json`; sin valores, solo forma y atributos).
2. Código compilado de Keycloak 26.8.1: `org.keycloak.cookie.CookieType` y `CookieScope` (`keycloak-server-spi-private-26.8.1.jar`, leídos con `javap`).

## Atributos fijados en el código (CookieScope)

| Ámbito | SameSite | HttpOnly | Cookies |
|---|---|---|---|
| FEDERATION | None | sí | AUTH_SESSION_ID, KC_RESTART, KEYCLOAK_IDENTITY, KEYCLOAK_LOCALE, KEYCLOAK_REMEMBER_ME |
| FEDERATION_JS | None | **no** | KC_AUTH_SESSION_HASH (Max-Age 60 s), KEYCLOAK_SESSION |
| INTERNAL | Strict | sí | KC_STATE_CHECKER |

Los atributos son constantes de un `enum`: **no existe una opción del realm ni del servidor para cambiarlos.** Con SameSite=None, Keycloak agrega siempre `Secure`.

## Cookie por cookie

| Cookie | Finalidad | Valor observado | ¿Credencial? | Atributos | Alerta ZAP |
|---|---|---|---|---|---|
| AUTH_SESSION_ID | Sesión de autenticación en curso | Identificador opaco (148 car.) | Sí, mientras dura el login | Secure; HttpOnly; SameSite=None | SameSite=None |
| KC_RESTART | Reinicia el flujo si vence la sesión de autenticación | JWE cifrado (5 partes) | Datos del cliente cifrados | Secure; HttpOnly; SameSite=None | SameSite=None; el borrado (`Max-Age=0`, vacío) sale sin HttpOnly/SameSite |
| KC_AUTH_SESSION_HASH | Hash de la sesión de autenticación: el JS del login detecta si otra pestaña ya terminó el login | Hash (66 car.), 60 s | No (no sirve para autenticarse) | Secure; SameSite=None; **sin HttpOnly por diseño** | Sin HttpOnly; SameSite=None |
| KEYCLOAK_IDENTITY | Sesión SSO del usuario | JWS firmado HS512 | **Sí** | Secure; **HttpOnly**; SameSite=None | SameSite=None; su borrado en logout sale sin HttpOnly/SameSite |
| KEYCLOAK_SESSION | Estado de sesión para el iframe de OIDC Session Management (check_session_iframe) | Hash opaco (64 car.), 12 h | No (no autentica por sí sola) | Secure; SameSite=None; **sin HttpOnly por diseño** | Sin HttpOnly; SameSite=None; borrado sin atributos |

Cookies de NexusWST (Auth.js): `authjs.session-token.0/.1`, `authjs.csrf-token`, `authjs.state`, `authjs.pkce.code_verifier`: todas HttpOnly y SameSite=Lax (Secure se activa en HTTPS).

## Conclusión

- Las cookies que funcionan como credencial (KEYCLOAK_IDENTITY, AUTH_SESSION_ID y KC_RESTART) ya son HttpOnly y Secure.
- Las dos sin HttpOnly las lee el JavaScript de Keycloak a propósito y no permiten autenticarse.
- Las alertas «sin HttpOnly / sin SameSite» de KC_RESTART, KEYCLOAK_IDENTITY y KEYCLOAK_SESSION corresponden a Set-Cookie de **borrado** (valor vacío, Max-Age=0).
- SameSite=None es necesario para los flujos OIDC entre sitios: en producción, Keycloak (`auth.westorage.cl`) y la app van en dominios distintos.
- Forzar los atributos con Traefik (reescribiendo Set-Cookie) rompería la detección de sesión entre pestañas, el iframe de estado de sesión y los flujos entre dominios. **No se aplica.**
- Depende de HTTPS: con SameSite=None, los navegadores exigen Secure. En HTTP local funciona solo porque Chrome trata `localhost` como contexto seguro; en producción, Keycloak debe servirse por HTTPS (`sslRequired=external` ya lo exige fuera de redes privadas).

**Decisión: no se modifica. El hallazgo queda como riesgo residual documentado (comportamiento intencional de Keycloak), pendiente de aceptación formal del equipo.**
