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

Rebotes y triples (V11, opcional):
    ... --v11 export_v11.json --v11-jugadores 302 --v11-suma-reb 1307.43 --v11-suma-3pm 391.54

- export_v11.json: las filas de EXPORT_V11!A2:I (FECHA, JUGADOR, EQUIPO, RIVAL,
  MIN_PROY, V11_PTS, V11_AST, V11_REB, V11_3PM).
- Los controles salen de EXPORT_V11!N3:N5. La fecha de EXPORT_V11 debe ser la de
  --fecha. Solo se agregan REB y 3PM a los jugadores que ya están en EXPORT;
  PTS y AST siguen saliendo de la V10.

Últimos 5 partidos (opcional):
    ... --ultimos5 ultimos5.json

- ultimos5.json: las filas de ULTIMOS5!A2:E (JUGADOR, EQUIPO, N_ERR, ERR_PTS,
  JUEGOS). Deben ser los mismos jugadores que EXPORT. Agrega a cada jugador
  "recent" (sus últimos partidos reales) y "model_error" (error promedio de la
  proyección de puntos en las jornadas medidas).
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


def lee_v11(ruta: Path, fecha: str, jugadores: int, suma_reb: float, suma_3pm: float) -> dict:
    texto = ruta.read_text(encoding="utf-8").strip()
    datos = json.loads(texto)
    filas = datos["values"] if isinstance(datos, dict) else datos
    if filas and str(filas[0][0]).strip().upper() == "FECHA":
        filas = filas[1:]
    filas = [[str(x).strip() for x in f] for f in filas if f and str(f[0]).strip()]
    errores = []
    for f in filas:
        if len(f) < 9:
            sys.exit(f"Una fila de EXPORT_V11 tiene {len(f)} columnas y deben ser 9: {f}")
    fechas = {f[0] for f in filas}
    if fechas != {fecha}:
        errores.append(f"EXPORT_V11 es de {', '.join(sorted(fechas)) or 'ninguna fecha'} y la jornada es {fecha}")
    if len(filas) != jugadores:
        errores.append(f"se leyeron {len(filas)} jugadores de EXPORT_V11 y la hoja dice {jugadores}")
    sr = sum(numero(f[7], f[1:], "V11_REB") for f in filas)
    s3 = sum(numero(f[8], f[1:], "V11_3PM") for f in filas)
    if abs(sr - suma_reb) > 0.01:
        errores.append(f"la suma de REB da {sr:.4f} y EXPORT_V11 dice {suma_reb}")
    if abs(s3 - suma_3pm) > 0.01:
        errores.append(f"la suma de 3PM da {s3:.4f} y EXPORT_V11 dice {suma_3pm}")
    if errores:
        print("EXPORT_V11 no cuadra con sus controles; no se escribió nada:")
        for e in errores:
            print("  -", e)
        sys.exit(1)
    return {(f[1], f[2]): (numero(f[7], f[1:], "V11_REB"), numero(f[8], f[1:], "V11_3PM")) for f in filas}


def lee_ultimos5(ruta: Path, nombres: set[str]) -> dict:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    filas = datos["values"] if isinstance(datos, dict) else datos
    if filas and str(filas[0][0]).strip().upper() == "JUGADOR":
        filas = filas[1:]
    filas = [[str(x).strip() for x in f] + [""] * (5 - len(f)) for f in filas if f and str(f[0]).strip()]
    leidos = {f[0] for f in filas}
    if leidos != nombres:
        faltan = sorted(nombres - leidos)[:5]
        sobran = sorted(leidos - nombres)[:5]
        sys.exit(f"ULTIMOS5 no tiene los mismos jugadores que EXPORT (faltan {faltan}, sobran {sobran}); no se escribió nada.")
    salida = {}
    for nombre, _equipo, n_err, err_pts, juegos in (f[:5] for f in filas):
        recientes = []
        for juego in filter(None, juegos.split(";")):
            partes = juego.split("|")
            if len(partes) != 7:
                sys.exit(f"Partido mal formado para {nombre}: {juego}")
            fecha, rival, minutos, pts, reb, ast, tres = partes
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", fecha):
                sys.exit(f"Fecha mal formada para {nombre}: {fecha}")
            recientes.append({
                "date": fecha, "opp": rival,
                "min": round(numero(minutos, [nombre], "MIN"), 1),
                "pts": numero(pts, [nombre], "PTS"), "reb": numero(reb, [nombre], "REB"),
                "ast": numero(ast, [nombre], "AST"), "fg3m": numero(tres, [nombre], "3PM"),
            })
        info = {"recent": recientes}
        if n_err and n_err not in ("0", "") and err_pts:
            info["model_error"] = {"pts": round(numero(err_pts, [nombre], "ERR_PTS"), 1),
                                   "n": int(numero(n_err, [nombre], "N_ERR"))}
        salida[nombre] = info
    return salida


def main():
    ap = argparse.ArgumentParser(description="EXPORT de Google Sheets -> data/<fecha>.json")
    ap.add_argument("export", type=Path)
    ap.add_argument("--fecha", required=True, help="AAAA-MM-DD")
    ap.add_argument("--partidos", type=int, required=True)
    ap.add_argument("--jugadores", type=int, required=True)
    ap.add_argument("--suma-pts", type=float, required=True)
    ap.add_argument("--suma-ast", type=float, required=True)
    ap.add_argument("--v11", type=Path, help="Filas de EXPORT_V11!A2:I (rebotes y triples)")
    ap.add_argument("--v11-jugadores", type=int)
    ap.add_argument("--v11-suma-reb", type=float)
    ap.add_argument("--v11-suma-3pm", type=float)
    ap.add_argument("--ultimos5", type=Path, help="Filas de ULTIMOS5!A2:E (últimos 5 partidos)")
    ap.add_argument("--fuente", default="Modelo_Proyecciones_NBA_V10_FINAL (Google Sheets)")
    args = ap.parse_args()

    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.fecha):
        sys.exit("La fecha va como AAAA-MM-DD.")
    filas = lee_filas(args.export)
    pares = valida(filas, args.partidos, args.jugadores, args.suma_pts, args.suma_ast)
    v11 = {}
    if args.v11:
        if None in (args.v11_jugadores, args.v11_suma_reb, args.v11_suma_3pm):
            sys.exit("Con --v11 van también --v11-jugadores, --v11-suma-reb y --v11-suma-3pm.")
        v11 = lee_v11(args.v11, args.fecha, args.v11_jugadores, args.v11_suma_reb, args.v11_suma_3pm)

    # Se pasa por excel_to_json para que el formato y los filtros sean los de siempre.
    with tempfile.TemporaryDirectory() as d:
        temporal = Path(d) / f"{args.fuente}.xlsx"
        wb = Workbook()
        ws = wb.active
        ws.title = "DASHBOARD"
        ws.append(["SISTEMA DE PROYECCIONES NBA"])
        ws.append(["JUGADOR", "EQUIPO", "POS", "RIVAL", "MIN PROY", "PROY PTS", "PROY AST", "RISK BLOWOUT",
                   "PROY REB", "PROY 3PM"])
        con_v11 = 0
        for f in filas:
            reb, tres = v11.get((f[0], f[1]), (None, None))
            con_v11 += reb is not None
            ws.append([f[0], f[1], f[2], f[3], numero(f[4], f, "MIN PROY"),
                       numero(f[5], f, "PROY PTS"), numero(f[6], f, "PROY AST"), f[7],
                       round(reb, 2) if reb else None, round(tres, 2) if tres else None])
        wb.save(temporal)
        datos, _ = excel_to_json.convierte(temporal, "DASHBOARD", args.fecha)

    datos["source"] = args.fuente
    if args.ultimos5:
        recientes = lee_ultimos5(args.ultimos5, {f[0] for f in filas})
        for jugador in datos["players"]:
            jugador.update(recientes.get(jugador["name"], {}))
        con = sum(bool(j.get("recent")) for j in datos["players"])
        print(f"Últimos partidos para {con} de {len(datos['players'])} jugadores")
    if len(datos["players"]) != args.jugadores:
        sys.exit(f"El convertidor dejó {len(datos['players'])} jugadores de {args.jugadores}; revisa la hoja.")
    destino = excel_to_json.CARPETA_DATOS / f"{args.fecha}.json"
    destino.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    fechas = excel_to_json.escribe_indice()
    print(f"{len(datos['players'])} jugadores en {len(pares)} partidos -> data/{args.fecha}.json")
    if v11:
        print(f"REB y 3PM de la V11 para {con_v11} de {len(filas)} jugadores")
    print(f"index.json: {fechas[0]} es la jornada más reciente")


if __name__ == "__main__":
    main()
