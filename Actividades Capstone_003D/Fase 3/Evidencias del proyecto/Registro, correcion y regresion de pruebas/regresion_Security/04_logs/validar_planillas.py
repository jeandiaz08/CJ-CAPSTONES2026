# Valida la planilla de seguridad v1.1 y la hoja «Corrección de defectos» (ejecutar desde test/docs).
#   cd test/docs && python -I -W ignore ../Security/regresion_2026-12-02/04_logs/validar_planillas.py
import datetime
import os
import re
import zipfile

import openpyxl

SEG0 = "Pruebas seguridad NexusWST v1.0 (1).xlsx"
SEG1 = "Pruebas seguridad NexusWST v1.1.xlsx"
DEF = "Registro defectos NexusWST v1.0 (1).xlsx"
BAK = "Registro defectos NexusWST v1.0 (1) - respaldo antes Fase 2 seguridad.xlsx"
ROOT = os.path.join("..", "..")


def vals(ws):
    return {c.coordinate: c.value for row in ws.iter_rows() for c in row if c.value is not None}


print("# Validación de planillas", datetime.datetime.now().isoformat(timespec="seconds"))
a, b = openpyxl.load_workbook(SEG0), openpyxl.load_workbook(SEG1)
print("[SEG] hojas v1.1:", b.sheetnames)
for n in a.sheetnames:
    va, vb = vals(a[n]), vals(b[n])
    changed = [k for k in va if vb.get(k) != va[k]]
    dv = [(str(d.sqref), d.formula1) for d in b[n].data_validations.dataValidation]
    print(f"[SEG] {n}: celdas originales modificadas={len(changed)} | nuevas={len([k for k in vb if k not in va])} | DV={dv}")
for n in ("Regresión v1.1", "Historial de cambios"):
    print(f"[SEG] {n}: DV={[(str(d.sqref), d.formula1) for d in b[n].data_validations.dataValidation]}")

a, b = openpyxl.load_workbook(BAK), openpyxl.load_workbook(DEF)
print("[DEF] hojas:", b.sheetnames)
for n in a.sheetnames:
    va, vb = vals(a[n]), vals(b[n])
    diff = [k for k in set(va) | set(vb) if va.get(k) != vb.get(k)]
    same_dv = sorted((str(d.sqref), d.formula1) for d in a[n].data_validations.dataValidation) == sorted((str(d.sqref), d.formula1) for d in b[n].data_validations.dataValidation)
    cm = lambda w: sum(1 for r in w.iter_rows() for c in r if c.comment)
    hl = lambda w: sum(1 for r in w.iter_rows() for c in r if c.hyperlink)
    print(f"[DEF] {n}: diferencias={len(diff)} DV iguales={same_dv} comentarios {cm(a[n])}->{cm(b[n])} hipervínculos {hl(a[n])}->{hl(b[n])}")
idx = b.sheetnames.index("Corrección de defectos") + 1
x = zipfile.ZipFile(DEF).read(f"xl/worksheets/sheet{idx}.xml").decode()
print("[DEF] Corrección de defectos, listas x14:", re.findall(r"<xm:f>([^<]*)</xm:f>\s*</x14:formula1>\s*<xm:sqref>([^<]*)", x))

for f in (SEG1, DEF):
    wf, wv = openpyxl.load_workbook(f), openpyxl.load_workbook(f, data_only=True)
    n, errs = 0, []
    for ws in wf.worksheets:
        for row in ws.iter_rows():
            for c in row:
                v = wv[ws.title][c.coordinate].value
                if isinstance(c.value, str) and c.value.startswith("="):
                    n += 1
                    if v is None:
                        errs.append((ws.title, c.coordinate, "sin valor"))
                if isinstance(v, str) and re.match(r"#(REF|VALUE|NAME|DIV/0|N/A|NUM|NULL)", v):
                    errs.append((ws.title, c.coordinate, v))
    print(f"[FX] {f}: fórmulas={n} errores={errs}")

wv = openpyxl.load_workbook(SEG1, data_only=True)["Regresión v1.1"]
for row in wv.iter_rows(min_row=40):
    if row[1].value in ("Aprobado", "Pendiente", "Fallido", "No aplica", "Total") and isinstance(row[2].value, (int, float)):
        print("   Resumen Regresión v1.1:", [c.value for c in row[1:5]])
wd = openpyxl.load_workbook(DEF, data_only=True)["Corrección de defectos"]
for row in wd.iter_rows(min_row=15):
    if row[1].value in ("Abrir", "Resuelto", "Cerrado", "Total"):
        print("   Resumen DEF-SEG:", row[1].value, row[2].value)

reg = [c.value for c in openpyxl.load_workbook(DEF)["Registro de defectos"]["B"] if c.value and str(c.value).startswith("DEF-SEG")]
cor = {r[1].value: r[17].value for r in wd.iter_rows(min_row=4, max_row=14)}
print("[ID] DEF-SEG registro:", len(reg), "corrección:", len(cor), "faltan:", set(reg) - set(cor), "sobran:", set(cor) - set(reg))
print("[ID] estados válidos (Abrir/Resuelto/Cerrado):", all(v in ("Abrir", "Resuelto", "Cerrado") for v in cor.values()))
hal = openpyxl.load_workbook(SEG1, data_only=True)["Hallazgos"]
m = {}
for r in range(11, 29):
    for d in re.findall(r"DEF-SEG-\d\d", hal[f"H{r}"].value or ""):
        m[d] = hal[f"J{r}"].value
inc = [d for d in cor if not ((cor[d] == "Cerrado" and m.get(d) == "Aprobado") or (cor[d] == "Abrir" and m.get(d) == "Pendiente"))]
print("[ID] Corrección vs Hallazgos v1.1:", {d: (cor[d], m.get(d)) for d in sorted(cor)}, "incoherencias:", inc)

for f in (SEG1, DEF):
    tot, bad = 0, []
    for ws in openpyxl.load_workbook(f).worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str):
                    for p in re.findall(r"test/Security/regresion_2026-12-02/[^\s;]+", c.value):
                        p = p.rstrip(").,")
                        tot += 1
                        if not os.path.exists(os.path.join(ROOT, p)):
                            bad.append((ws.title, c.coordinate, p))
    print(f"[EV] {f}: rutas de evidencia citadas={tot} inexistentes={bad}")
