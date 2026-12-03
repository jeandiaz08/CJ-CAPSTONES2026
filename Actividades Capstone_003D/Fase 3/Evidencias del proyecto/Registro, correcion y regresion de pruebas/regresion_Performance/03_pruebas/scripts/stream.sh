#!/bin/sh
# Flujo sostenido: 3.000 avisos en bloques de 50 cada 0,5 s (~100/s durante ~30 s).
D=$(dirname "$0")
MSYS_NO_PATHCONV=1 docker cp "$D/stream_all.txt" nexuswst-redis-1:/tmp/stream_all.txt >/dev/null
MSYS_NO_PATHCONV=1 docker exec nexuswst-redis-1 sh -c 'cd /tmp && rm -f chunk_* && split -l 50 stream_all.txt chunk_ && for c in chunk_*; do redis-cli -a "$REDIS_PASSWORD" --no-auth-warning < $c > /dev/null; sleep 0.5; done; ls chunk_* | wc -l'
