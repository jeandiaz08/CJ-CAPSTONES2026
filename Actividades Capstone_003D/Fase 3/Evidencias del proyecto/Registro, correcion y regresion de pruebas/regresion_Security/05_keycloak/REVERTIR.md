# Cómo revertir la CSP de Keycloak (DEF-SEG-01)

Realm en ejecución (vuelve a la CSP por defecto de Keycloak, respaldada el 02-12-2026):

```bash
export MSYS_NO_PATHCONV=1   # Git Bash en Windows
docker compose exec -T keycloak sh -c '/opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kcadm.config \
  --server "http://localhost:8080${KC_HTTP_RELATIVE_PATH:-}" --realm master \
  --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"'
docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh update realms/nexuswst --config /tmp/kcadm.config \
  -s "browserSecurityHeaders.contentSecurityPolicy=frame-src 'self'; frame-ancestors 'self'; object-src 'none';"
docker compose exec -T keycloak rm -f /tmp/kcadm.config
```

Repositorio (sin commit): `git checkout -- infrastructure/keycloak/import/nexuswst-realm.json scripts/keycloak-update.sh`.

Valores completos anteriores: `realm_browserSecurityHeaders_ANTES.json` / `REVERTIR_realm_browserSecurityHeaders.json` (usable con `kcadm update realms/nexuswst -f`).
