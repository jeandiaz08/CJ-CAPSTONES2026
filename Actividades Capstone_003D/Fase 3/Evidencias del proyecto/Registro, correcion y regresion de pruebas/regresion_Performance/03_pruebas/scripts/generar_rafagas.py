# Genera los archivos de avisos sintéticos (order.changed) para burst.sh / stream.sh. Uso: python -I generar_rafagas.py
import json
def batch(n, status, start):
    return "".join("PUBLISH nexus:events:orders:company:900001 '%s'\n" % json.dumps({"type": "order.changed", "orderId": start + i, "companyId": 900001, "status": status, "version": 2, "priority": False}, separators=(",", ":")) for i in range(n))
for i in range(3):
    open(f"burst_import_{i}.txt", "w", newline="\n").write(batch(500, "pending", 9000000 + i * 500))
open("burst_validate.txt", "w", newline="\n").write(batch(1500, "validated", 9000000))
open("stream_all.txt", "w", newline="\n").write("".join(open(f, encoding="utf-8").read() for f in ["burst_import_0.txt", "burst_import_1.txt", "burst_import_2.txt", "burst_validate.txt"]))
