#!/bin/sh
# Uso: login.sh <email> -> imprime el header Cookie de la sesión Auth.js
set -e
U="$1"; P="${2:-${QA_PASSWORD:?Define QA_PASSWORD (contraseña de la cuenta demo local)}}"; B=http://localhost
J=$(mktemp); trap 'rm -f $J' EXIT
CSRF=$(curl -s -c $J -b $J $B/api/auth/csrf | sed 's/.*"csrfToken":"\([^"]*\)".*/\1/')
LOC=$(curl -s -c $J -b $J -o /dev/null -w '%{redirect_url}' -X POST --data-urlencode "csrfToken=$CSRF" --data-urlencode "callbackUrl=$B/" $B/api/auth/signin/keycloak)
HTML=$(curl -s -c $J -b $J "$LOC")
ACTION=$(printf '%s' "$HTML" | grep -o 'http[^"'"'"' ]*login-actions/authenticate?session_code=[^"'"'"' ]*' | head -1 | sed 's/&amp;/&/g')
CB=$(curl -s -c $J -b $J -o /dev/null -w '%{redirect_url}' --data-urlencode "username=$U" --data-urlencode "password=$P" "$ACTION")
curl -s -c $J -b $J -o /dev/null "$CB"
grep -E 'authjs\.session-token' $J | awk '{printf "%s%s=%s", (n++?"; ":""), $6, $7}'
