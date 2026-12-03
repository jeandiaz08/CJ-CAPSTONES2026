#!/bin/sh
# Uso: run_k6.sh <script.js> <salida.txt> <stats.txt> <muestras> [env extra...]
# Ejecuta el script ORIGINAL de k6 (sin cambiar umbrales) con sesión nueva y muestreo de docker stats.
S=$(dirname "$0"); P="e:/uni/8ºSemestre/Capstone/CJ-CAPSTONES2026/NexsusWST/test/performance"
SCRIPT=$1; OUT=$2; STATS=$3; N=$4
C=$($S/login.sh jefe@nexus.local)
MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning info stats | grep -E "keyspace_(hits|misses)|evicted_keys|expired_keys"' > "$STATS.redis_antes.txt" 2>&1
docker stats --no-stream --format "IDLE {{.Name}} {{.CPUPerc}} {{.MemUsage}}" > "$STATS"
( for i in $(seq 1 $N); do docker stats --no-stream --format "{{.Name}} {{.CPUPerc}} {{.MemUsage}}" | grep -E "frontend|orders|core|postgres|redis|traefik|keycloak"; echo "-- $(date +%T)"; sleep 10; done ) >> "$STATS" 2>&1 &
cd "$P" && SESSION_COOKIE="$C" k6 run --quiet --summary-trend-stats "avg,min,med,max,p(90),p(95),p(99)" "$SCRIPT" > "$OUT" 2>&1; wait
MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning info stats | grep -E "keyspace_(hits|misses)|evicted_keys|expired_keys"' > "$STATS.redis_despues.txt" 2>&1
grep -E "http_req_duration\.|fase:recup|http_req_failed\.|http_reqs|checks_succeeded" "$OUT"
