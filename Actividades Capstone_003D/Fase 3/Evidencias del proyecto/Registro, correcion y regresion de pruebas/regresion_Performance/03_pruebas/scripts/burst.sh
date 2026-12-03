#!/bin/sh
# Publica en Redis 3 ráfagas de 500 avisos (importación) y 1 de 1.500 (validación), con 3 s entre ráfagas.
D=$(dirname "$0")
for f in burst_import_0 burst_import_1 burst_import_2 burst_validate; do
  MSYS_NO_PATHCONV=1 docker cp "$D/$f.txt" "nexuswst-redis-1:/tmp/$f.txt" >/dev/null
done
for f in burst_import_0 burst_import_1 burst_import_2 burst_validate; do
  MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning < /tmp/'"$f"'.txt > /tmp/'"$f"'.out'
  sleep 3
done
MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'cat /tmp/burst_*.out | sort | uniq -c | sort -rn | head -3' >&2
