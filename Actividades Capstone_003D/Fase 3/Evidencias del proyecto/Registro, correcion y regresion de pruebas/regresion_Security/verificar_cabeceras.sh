#!/usr/bin/env bash
# Verificación de cabeceras de seguridad (QA-06 regresión 02-12-2026). Solo GET/HEAD contra
# http://localhost (entorno local). Los valores de Set-Cookie se redactan: solo nombre y atributos.
B=${1:-http://localhost}
html=$(curl -s "$B/login")
js=$(echo "$html" | grep -o '/_next/static/[^"]*\.js' | head -1)
css=$(echo "$html" | grep -o '/_next/static/[^"]*\.css' | head -1)
font=$(ls ../../../frontend-web/public/fonts 2>/dev/null | head -1)
KC="$B/auth/realms/nexuswst/protocol/openid-connect/auth?client_id=nexus-web&response_type=code&scope=openid&redirect_uri=$B/api/auth/callback/keycloak&code_challenge=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&code_challenge_method=S256"
echo "# Fecha: $(date -Iseconds)  Base: $B"
for u in "$B/" "$B/login" "$B/ordenes/todas/listado" "$B$js" "$B$css" "$B/fonts/$font" "$B/api/auth/session" "$B/bff/core/v1/auth/me" "$B/api/core/health" "$B/api/orders/health" "$KC"; do
  echo; echo "=== GET ${u%%\?*}$( [[ $u == *\?* ]] && echo '?…')"
  curl -s -o /dev/null -D - "$u" | tr -d '\r' \
    | grep -iE '^(HTTP/|content-type|content-security-policy|x-frame-options|x-content-type-options|referrer-policy|strict-transport-security|x-xss-protection|cache-control|location|set-cookie)' \
    | sed -E 's/^(set-cookie: *[^=]+)=[^;]*/\1=[REDACTADO]/I; s/^(location: *[^?]*)\?.*/\1?[parámetros omitidos]/I'
done
