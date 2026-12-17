#!/usr/bin/env python3
"""Convierte la hoja EXPORT del modelo en Google Sheets en la jornada de la página.

El modelo vive en Google Sheets (privado). Google Sheets hace todos los cálculos;
este script solo toma lo que la hoja EXPORT ya calculó, comprueba que se copió
completo y genera data/<fecha>.json más data/index.json.

Uso:
    python scripts/jornada_desde_hoja.py export.tsv --fecha 2026-12-17 \
        --partidos 13 --jugadores 156 --suma-pts 2593.7039 --suma-ast 567.2106

- export.tsv: las filas de EXPORT!A2:H (sin encabezado), separadas por tabulador,
  o el JSON tal como lo devuelve la lectura de la hoja ({"values": [...]} o [[...]]).
- Los números de control salen de EXPORT!K2:K5 (PARTIDOS, JUGADORES, SUMA PTS,
  SUMA AST). Si algo no cuadra, el script se detiene sin escribir nada.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))
import excel_to_json  # noqa: E402

COLUMNAS = ["JUGADOR", "EQUIPO", "POS", "RIVAL", "MIN PROY", "PROY PTS", "PROY AST", "RISK BLOWOUT"]


def lee_filas(ruta: Path) -> list[list[str]]:
    texto = ruta.read_text(encoding="utf-8").strip()
    if texto.startswith("{") or texto.startswith("["):
        datos = json.loads(texto)
        filas = datos["values"] if isinstance(datos, dict) else datos
    else:
        filas = [linea.split("\t") for linea in texto.splitlines() if linea.strip()]
    if filas and [str(x).strip().upper() for x in filas[0][:3]] == COLUMNAS[:3]:
        filas = filas[1:]                       # trae encabezado: se ignora
    limpias = []
    for i, f in enumerate(filas, start=2):
        f = [str(x).strip() for x in f]
        if len(f) != len(COLUMNAS):
            sys.exit(f"La fila {i} de EXPORT tiene {len(f)} columnas y deben ser {len(COLUMNAS)}: {f}")
        limpias.append(f)
    return limpias


def numero(texto: str, fila: list[str], col: str) -> float:
    try:
        return float(texto.replace(",", ""))
    except ValueError:
        sys.exit(f"'{texto}' no es un número en {col} de {fila[0]}")


def valida(filas, partidos, jugadores, suma_pts, suma_ast):
    errores = []
    if len(filas) != jugadores:
        errores.append(f"se leyeron {len(filas)} jugadores y EXPORT dice {jugadores}")
    sp = sum(numero(f[5], f, "PROY PTS") for f in filas)
    sa = sum(numero(f[6], f, "PROY AST") for f in filas)
    if abs(sp - suma_pts) > 0.01:
        errores.append(f"la suma de PTS da {sp:.4f} y EXPORT dice {suma_pts}")
    if abs(sa - suma_ast) > 0.01:
        errores.append(f"la suma de AST da {sa:.4f} y EXPORT dice {suma_ast}")
    pares = {tuple(sorted((f[1], f[3]))) for f in filas}
    if len(pares) != partidos:
        errores.append(f"hay jugadores de {len(pares)} partidos y CALENDARIO tiene {partidos}")
    nombres = [f[0] for f in filas]
    repetidos = sorted({n for n in nombres if nombres.count(n) > 1})
    if repetidos:
        errores.append(f"jugadores repetidos: {', '.join(repetidos)}")
    if errores:
        print("No cuadra con los controles de EXPORT; no se escribió nada:")
        for e in errores:
            print("  -", e)
        sys.exit(1)
    return pares


def main():
    ap = argparse.ArgumentParser(description="EXPORT de Google Sheets -> data/<fecha>.json")
    ap.add_argument("export", type=Path)
    ap.add_argument("--fecha", required=True, help="AAAA-MM-DD")
    ap.add_argument("--partidos", type=int, required=True)
    ap.add_argument("--jugadores", type=int, required=True)
    ap.add_argument("--suma-pts", type=float, required=True)
    ap.add_argument("--suma-ast", type=float, required=True)
    ap.add_argument("--fuente", default="Modelo_Proyecciones_NBA_V10_FINAL (Google Sheets)")
    args = ap.parse_args()

    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.fecha):
        sys.exit("La fecha va como AAAA-MM-DD.")
    filas = lee_filas(args.export)
    pares = valida(filas, args.partidos, args.jugadores, args.suma_pts, args.suma_ast)

    # Se pasa por excel_to_json para que el formato y los filtros sean los de siempre.
    with tempfile.TemporaryDirectory() as d:
        temporal = Path(d) / f"{args.fuente}.xlsx"
        wb = Workbook()
        ws = wb.active
        ws.title = "DASHBOARD"
        ws.append(["SISTEMA DE PROYECCIONES NBA"])
        ws.append(["JUGADOR", "EQUIPO", "POS", "RIVAL", "MIN PROY", "PROY PTS", "PROY AST", "RISK BLOWOUT"])
        for f in filas:
            ws.append([f[0], f[1], f[2], f[3], numero(f[4], f, "MIN PROY"),
                       numero(f[5], f, "PROY PTS"), numero(f[6], f, "PROY AST"), f[7]])
        wb.save(temporal)
        datos, _ = excel_to_json.convierte(temporal, "DASHBOARD", args.fecha)

    datos["source"] = args.fuente
    if len(datos["players"]) != args.jugadores:
        sys.exit(f"El convertidor dejó {len(datos['players'])} jugadores de {args.jugadores}; revisa la hoja.")
    destino = excel_to_json.CARPETA_DATOS / f"{args.fecha}.json"
    destino.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    fechas = excel_to_json.escribe_indice()
    print(f"{len(datos['players'])} jugadores en {len(pares)} partidos -> data/{args.fecha}.json")
    print(f"index.json: {fechas[0]} es la jornada más reciente")


if __name__ == "__main__":
    main()
