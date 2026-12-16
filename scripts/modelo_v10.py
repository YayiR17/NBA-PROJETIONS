"""Réplica en Python de las fórmulas de PROYECCIONES y DASHBOARD del
Modelo_Proyecciones_NBA_V10.

Existe porque el Excel usa XLOOKUP y no siempre hay a mano un programa que lo
recalcule (LibreOffice lo soporta solo desde la 24.8). Se validó contra la
jornada del 14 de diciembre de 2026: reproduce las 207 proyecciones del
DASHBOARD sin diferencias.

Si cambian las fórmulas del Excel, hay que cambiar esto también y volver a
validar con:  python scripts/modelo_v10.py --validar MODELO.xlsx
"""
from __future__ import annotations

import argparse
import sys

from openpyxl import load_workbook

FILAS_PROYECCIONES = 208   # PROYECCIONES!A3:A209 = JUGADORES!A2:A209


def _num(x):
    return x if isinstance(x, (int, float)) and not isinstance(x, bool) else None


def _up(x):
    return str(x).strip().upper() if x is not None else ""


def _carga(ruta):
    wb = load_workbook(ruta, data_only=True)
    j, eq, dp, cal = wb["JUGADORES"], wb["EQUIPOS"], wb["DEFENSA POS"], wb["CALENDARIO"]
    jugadores = [
        dict(name=j.cell(r, 1).value, team=j.cell(r, 2).value, pos=j.cell(r, 3).value,
             min=j.cell(r, 4).value, pts=j.cell(r, 5).value, ast=j.cell(r, 6).value,
             usg=j.cell(r, 9).value, estado=j.cell(r, 10).value)
        for r in range(2, j.max_row + 1)
    ]
    calendario = [(cal.cell(r, 1).value, cal.cell(r, 2).value)
                  for r in range(2, cal.max_row + 1) if cal.cell(r, 1).value]
    equipos = {}
    for r in range(2, eq.max_row + 1):
        t = eq.cell(r, 22).value                     # EQUIPOS!V = abreviatura
        if t:
            equipos.setdefault(_up(t), dict(pace=eq.cell(r, 19).value, net=eq.cell(r, 9).value))
    paces = [_num(eq.cell(r, 19).value) for r in range(1, eq.max_row + 1)]
    paces = [x for x in paces if x is not None]
    defensa = [(_up(dp.cell(r, 1).value), _up(dp.cell(r, 2).value),
                _num(dp.cell(r, 3).value), _num(dp.cell(r, 8).value))
               for r in range(2, dp.max_row + 1)]
    return jugadores, calendario, equipos, sum(paces) / len(paces), defensa


def calcula(ruta):
    """Devuelve una fila por jugador de PROYECCIONES con rival, PTS, AST y riesgo."""
    jug, cal, equipos, pace_prom, defensa = _carga(ruta)
    primero = {}
    for p in jug:
        primero.setdefault(p["name"], p)

    def rival(team):
        for a, b in cal:                 # XLOOKUP en LOCAL y luego en VISITANTE
            if a == team:
                return b
        for a, b in cal:
            if b == team:
                return a
        return ""

    def prom_def(pos, team, col):
        vals = [d[col] for d in defensa
                if d[0] == _up(pos) and (team is None or d[1] == _up(team)) and d[col] is not None]
        return sum(vals) / len(vals) if vals else None

    def factor_def(pos, team, col):
        a, b = prom_def(pos, team, col), prom_def(pos, None, col)
        return a / b if a is not None and b else 1

    salida = []
    for p in jug[:FILAS_PROYECCIONES]:
        nombre, equipo = p["name"], p["team"]
        rv = rival(equipo)
        base = primero.get(nombre, p)
        estado = base["estado"] or ""
        pace_eq = _num(equipos.get(_up(equipo), {}).get("pace"))
        pace_eq = 100 if pace_eq is None else pace_eq
        pace_rv = _num(equipos.get(_up(rv), {}).get("pace")) if rv else None
        pace_rv = 100 if pace_rv is None else pace_rv
        f_pace = 0 if rv == "" else (pace_eq + pace_rv) / (2 * pace_prom)
        f_def_pts = factor_def(p["pos"], rv, 2)
        f_def_ast = factor_def(p["pos"], rv, 3)
        minutos = _num(base["min"]) or 0
        if rv == "" or minutos < 18 or estado == "OUT":
            f_usg = 1
        else:
            fuera = sum(_num(x["usg"]) or 0 for x in jug if x["team"] == equipo and x["estado"] == "OUT")
            dentro = sum(_num(x["usg"]) or 0 for x in jug
                         if x["team"] == equipo and x["estado"] != "OUT" and (_num(x["min"]) or 0) >= 18)
            f_usg = min(1.18, 1 + (fuera / dentro) * 0.35)
        juega = rv != "" and estado != "OUT"
        pts = (_num(base["pts"]) or 0) * f_pace * f_def_pts * f_usg if juega else 0
        ast = (_num(base["ast"]) or 0) * f_pace * f_def_ast * f_usg if juega else 0
        if rv == "":
            riesgo = "NO JUEGA"
        else:
            a = _num(equipos.get(_up(equipo), {}).get("net")) or 0
            b = _num(equipos.get(_up(rv), {}).get("net")) or 0
            riesgo = "ALTO" if abs(a - b) >= 10 else "NORMAL"
        salida.append(dict(name=nombre, team=equipo, pos=p["pos"], rival=rv, min=base["min"],
                           pts=pts, ast=ast, riesgo=riesgo, estado=estado))
    return salida


def valida(ruta) -> int:
    """Compara la réplica contra los valores guardados en el DASHBOARD del Excel."""
    propio = {m["name"]: m for m in calcula(ruta)}
    d = load_workbook(ruta, data_only=True)["DASHBOARD"]
    distintos, peor, n = [], 0.0, 0
    for r in range(4, d.max_row + 1):
        nombre = d.cell(r, 1).value
        if nombre not in propio or not isinstance(d.cell(r, 6).value, (int, float)):
            continue
        m, n = propio[nombre], n + 1
        e = max(abs(m["pts"] - d.cell(r, 6).value), abs(m["ast"] - (d.cell(r, 10).value or 0)))
        peor = max(peor, e)
        if e > 1e-6 or m["rival"] != (d.cell(r, 4).value or "") or m["riesgo"] != d.cell(r, 14).value:
            distintos.append(nombre)
    print(f"{n} jugadores comparados, diferencia máxima {peor:.2e}, distintos: {len(distintos)}")
    if distintos:
        print("  ", ", ".join(distintos[:15]))
    return 1 if distintos else 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--validar", metavar="MODELO.xlsx", required=True,
                    help="Excel recién calculado por Excel o Google Sheets")
    sys.exit(valida(ap.parse_args().validar))
