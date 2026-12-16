#!/usr/bin/env python3
"""Pone en el modelo los partidos de un día y el estado de los jugadores que
juegan, recalcula las proyecciones y genera la jornada para la página.

Uso:
    python scripts/actualiza_jornada.py estados/2026-12-16.json
    python scripts/actualiza_jornada.py estados/2026-12-16.json --modelo otro.xlsx

El archivo de estados (ver estados/README.md):
    {
      "fecha": "2026-12-16",
      "fuente": "Reporte oficial de lesiones NBA, 4:30 PM ET",
      "partidos": [["BOS", "WAS"], ["CHA", "LAC"]],      # [LOCAL, VISITANTE]
      "out": {"BOS": ["Jayson Tatum"], "CHA": ["LaMelo Ball"]},
      "questionable": {"BOS": ["Derrick White"]},          # informativo, quedan ACTIVO
      "no_en_modelo": {"CHA": ["Kylan Boswell"]}           # informativo
    }

Qué hace:
1. Escribe CALENDARIO con los partidos del día.
2. En JUGADORES, solo para los equipos que juegan ese día: ESTADO = OUT para
   los de la lista "out" y ACTIVO para todos los demás. Los otros equipos no se tocan.
   Cada nombre se busca solo dentro de su equipo, para no confundir apellidos.
3. Guarda el modelo actualizado en su mismo lugar, editando el XML del .xlsx
   para no perder fórmulas ni formato, y marcándolo para recalcular al abrir.
4. Recalcula con scripts/modelo_v10.py y escribe data/<fecha>.json e index.json.

Si un nombre de "out" no aparece en su equipo dentro de JUGADORES, se detiene y
sugiere parecidos antes de escribir nada.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
import tempfile
import unicodedata
import zipfile
from pathlib import Path

from openpyxl import Workbook, load_workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))
import excel_to_json  # noqa: E402
import modelo_v10     # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
MODELO_POR_DEFECTO = RAIZ / "modelo" / "Modelo_Proyecciones_NBA_V10.xlsx"
SUFIJOS = {"jr", "sr", "ii", "iii", "iv"}


def clave_nombre(nombre: str) -> str:
    """'Vít Krejčí' y 'Krejci, Vit' -> 'krejci vit'. Ignora acentos, orden y sufijos."""
    plano = unicodedata.normalize("NFKD", str(nombre))
    plano = "".join(c for c in plano if not unicodedata.combining(c)).lower()
    palabras = [p for p in re.split(r"[^a-z0-9]+", plano) if p and p not in SUFIJOS]
    return " ".join(sorted(palabras))


def lee_estados(ruta: Path) -> dict:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    for campo in ("fecha", "partidos", "out"):
        if campo not in datos:
            sys.exit(f"{ruta} no trae '{campo}'.")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", datos["fecha"]):
        sys.exit("La fecha debe ir como AAAA-MM-DD.")
    if not datos["partidos"]:
        sys.exit("No hay partidos. Si ese día no hay juegos, no corras este script.")
    datos["partidos"] = [[str(a).strip().upper(), str(b).strip().upper()] for a, b in datos["partidos"]]
    if not isinstance(datos["out"], dict):
        sys.exit('"out" va por equipo: {"PHX": ["Collin Gillespie"], ...}')
    datos["out"] = {str(t).strip().upper(): list(ns) for t, ns in datos["out"].items()}
    return datos


def planea(modelo: Path, estados: dict, mover_ausentes: bool = False, ruta_estados: Path | None = None):
    """Calcula qué celdas cambian, sin escribir nada. Se detiene ante cualquier duda."""
    wb = load_workbook(modelo, data_only=True)
    j, eq = wb["JUGADORES"], wb["EQUIPOS"]
    abrevs = {str(eq.cell(r, 22).value).strip().upper() for r in range(2, eq.max_row + 1) if eq.cell(r, 22).value}
    hoy = {t for p in estados["partidos"] for t in p}
    malos = sorted(hoy - abrevs)
    if malos:
        sys.exit(f"Equipos que no existen en EQUIPOS!V: {malos}. Usa las abreviaturas del modelo: {sorted(abrevs)}")

    filas = {}
    for r in range(2, j.max_row + 1):
        if j.cell(r, 2).value in hoy:
            filas[r] = (j.cell(r, 1).value, j.cell(r, 2).value, j.cell(r, 10).value)

    sobrantes = sorted(set(estados["out"]) - hoy)
    if sobrantes:
        sys.exit(f'"out" trae equipos que no juegan ese día: {sobrantes}')

    por_equipo = {}
    for r, (nombre, equipo, _) in filas.items():
        por_equipo.setdefault(equipo, {}).setdefault(clave_nombre(nombre), []).append(r)

    out_filas, sin_match = set(), []
    for equipo, nombres in estados["out"].items():
        claves = por_equipo.get(equipo, {})
        for nombre in nombres:
            rs = claves.get(clave_nombre(nombre))
            if not rs:
                # "Konan Niederhauser" vs "Yanic Konan Niederhäuser": todas las palabras del
                # reporte están en el nombre del modelo, y solo hay un jugador así en el equipo.
                palabras = set(clave_nombre(nombre).split())
                candidatos = [c for c in claves if len(palabras) >= 2 and palabras <= set(c.split())]
                if len(candidatos) == 1:
                    rs = claves[candidatos[0]]
                    print(f"  (nombre: '{nombre}' = '{filas[rs[0]][0]}')")
            if rs:
                out_filas.update(rs)
            else:
                sin_match.append((equipo, nombre))

    dudosos, ausentes = [], []
    for equipo, n in sin_match:
        del_equipo = {clave_nombre(x): x for x, t, _ in filas.values() if t == equipo}
        parecidos = difflib.get_close_matches(clave_nombre(n), list(del_equipo), n=3, cutoff=0.6)
        en_otro = [f"{x} ({t})" for x, t, _ in filas.values() if t != equipo and clave_nombre(x) == clave_nombre(n)]
        if parecidos or en_otro:
            pista = ", ".join(del_equipo[p] for p in parecidos)
            if en_otro:
                pista += ("; " if pista else "") + f"en el modelo aparece en otro equipo: {', '.join(en_otro)}"
            dudosos.append(f"  - {equipo} {n}: ¿es {pista}?")
        else:
            ausentes.append((equipo, n))

    if ausentes and mover_ausentes and ruta_estados:
        crudo = json.loads(ruta_estados.read_text(encoding="utf-8"))
        nem = crudo.setdefault("no_en_modelo", {})
        for equipo, n in ausentes:
            crudo["out"][equipo] = [x for x in crudo["out"][equipo] if x != n]
            if n not in nem.setdefault(equipo, []):
                nem[equipo].append(n)
        crudo["out"] = {t: ns for t, ns in crudo["out"].items() if ns}
        ruta_estados.write_text(json.dumps(crudo, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Movidos a no_en_modelo ({len(ausentes)}): " + ", ".join(f"{n} ({t})" for t, n in ausentes))
        ausentes = []

    if dudosos or ausentes:
        if dudosos:
            print("Nombres que se parecen a otro jugador del modelo. Corrige el nombre o muévelo a 'no_en_modelo':")
            print("\n".join(dudosos))
        if ausentes:
            print("No están en el modelo (usa --mover-ausentes para pasarlos a 'no_en_modelo'):")
            print("\n".join(f"  - {t} {n}" for t, n in ausentes))
        sys.exit(1)

    cambios = {r: (n, t, antes, "OUT" if r in out_filas else "ACTIVO") for r, (n, t, antes) in filas.items()}
    return cambios


def escribe_modelo(modelo: Path, destino: Path, estados: dict, cambios: dict):
    """Edita sheet1 (CALENDARIO), sheet4 (JUGADORES) y workbook.xml dentro del zip."""
    z = zipfile.ZipFile(modelo)
    hojas = dict(re.findall(r'<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"', z.read("xl/workbook.xml").decode()))
    rels = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', z.read("xl/_rels/workbook.xml.rels").decode()))
    ruta_hoja = lambda nombre: "xl/" + rels[hojas[nombre]].lstrip("/").removeprefix("xl/")
    hoja_cal, hoja_jug = ruta_hoja("CALENDARIO"), ruta_hoja("JUGADORES")

    ss = z.read("xl/sharedStrings.xml").decode("utf-8")
    textos = [re.sub(r"<[^>]+>", "", m) for m in re.findall(r"<si>(.*?)</si>", ss, re.S)]

    def celda(ref, estilo, texto):
        if texto in textos:
            return f'<c r="{ref}" s="{estilo}" t="s"><v>{textos.index(texto)}</v></c>'
        t = texto.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        return f'<c r="{ref}" s="{estilo}" t="inlineStr"><is><t>{t}</t></is></c>'

    # CALENDARIO: una fila por partido; las filas que sobren quedan vacías.
    s1 = z.read(hoja_cal).decode("utf-8")
    existentes = sorted(int(x) for x in re.findall(r'<row r="(\d+)"', s1))
    necesarias = list(range(2, 2 + len(estados["partidos"])))
    estilo_cal = (re.search(r'<c r="A2" s="(\d+)"', s1) or re.search(r's="(\d+)"', s1)).group(1)
    ultima_con_datos = max([1] + [int(r) for r in re.findall(r'<row r="(\d+)"[^>]*?(?<!/)>\s*<c ', s1)])
    for r in range(2, max(ultima_con_datos, necesarias[-1]) + 1):
        i = r - 2
        if i < len(estados["partidos"]):
            local, visita = estados["partidos"][i]
            contenido = celda(f"A{r}", estilo_cal, local) + celda(f"B{r}", estilo_cal, visita)
        else:
            contenido = f'<c r="A{r}" s="{estilo_cal}"/><c r="B{r}" s="{estilo_cal}"/>'
        # Google Sheets guarda las filas vacías como <row .../> (sin cierre aparte).
        fila = re.search(rf'<row r="{r}"([^>]*?)(/>|>.*?</row>)', s1, re.S)
        if fila:
            attrs = fila.group(1)
            s1 = s1[:fila.start()] + f'<row r="{r}"{attrs}>{contenido}</row>' + s1[fila.end():]
        else:
            s1 = s1.replace("</sheetData>", f'<row r="{r}">{contenido}</row></sheetData>', 1)

    # JUGADORES: columna J
    s4 = z.read(hoja_jug).decode("utf-8")
    for r, (_, _, _, nuevo) in cambios.items():
        m = re.search(rf'<c r="J{r}"( [^>]*)?(/>|>.*?</c>)', s4, re.S)
        if not m:
            sys.exit(f"No existe la celda JUGADORES!J{r}; el modelo cambió de forma.")
        estilo = (re.search(r's="(\d+)"', m.group(0)) or re.search(r'(\d+)', "3")).group(1)
        s4 = s4[:m.start()] + celda(f"J{r}", estilo, nuevo) + s4[m.end():]

    wbx = z.read("xl/workbook.xml").decode("utf-8")
    if "<calcPr" in wbx:
        wbx = re.sub(r"<calcPr[^>]*/>", '<calcPr fullCalcOnLoad="1"/>', wbx)

    reemplazos = {hoja_cal: s1, hoja_jug: s4, "xl/workbook.xml": wbx}
    with tempfile.NamedTemporaryFile(delete=False, suffix=".xlsx", dir=destino.parent) as tmp:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as out:
            for item in z.infolist():
                datos = reemplazos[item.filename].encode("utf-8") if item.filename in reemplazos else z.read(item.filename)
                out.writestr(item, datos)
    z.close()
    Path(tmp.name).replace(destino)


def genera_jornada(modelo: Path, fecha: str, fuente: str) -> dict:
    """Recalcula y pasa por excel_to_json, para que el filtro sea el mismo de siempre."""
    filas = modelo_v10.calcula(modelo)
    with tempfile.TemporaryDirectory() as d:
        temporal = Path(d) / fuente
        wb = Workbook()
        ws = wb.active
        ws.title = "DASHBOARD"
        ws.append(["SISTEMA DE PROYECCIONES NBA"])
        ws.append(["JUGADOR", "EQUIPO", "POS", "RIVAL", "MIN PROY", "PROY PTS", "LINEA PTS", "DIF PTS",
                   "APUESTA PTS", "PROY AST", "LINEA AST", "DIF AST", "APUESTA AST", "RISK BLOWOUT", "B2B", "ESTADO"])
        for m in filas:
            ws.append([m["name"], m["team"], m["pos"], m["rival"] or None, m["min"], m["pts"], None, None, "-",
                       m["ast"], None, None, "-", m["riesgo"], None, None])
        wb.save(temporal)
        datos, descartados = excel_to_json.convierte(temporal, "DASHBOARD", fecha)
    destino = excel_to_json.CARPETA_DATOS / f"{fecha}.json"
    destino.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    excel_to_json.escribe_indice()
    return datos


def main():
    ap = argparse.ArgumentParser(description="Partidos + estados del día -> modelo y jornada.")
    ap.add_argument("estados", type=Path, help="estados/AAAA-MM-DD.json")
    ap.add_argument("--modelo", type=Path, default=MODELO_POR_DEFECTO)
    ap.add_argument("--revisar", action="store_true", help="Solo muestra qué cambiaría, sin escribir")
    ap.add_argument("--mover-ausentes", action="store_true",
                    help="Pasa a 'no_en_modelo' los nombres de 'out' que no se parecen a nadie de su equipo")
    args = ap.parse_args()

    if not args.modelo.exists():
        sys.exit(f"No encuentro el modelo en {args.modelo}")
    estados = lee_estados(args.estados)
    cambios = planea(args.modelo, estados, args.mover_ausentes, args.estados)
    estados = lee_estados(args.estados)

    print(f"Jornada {estados['fecha']}: {len(estados['partidos'])} partido(s)")
    for local, visita in estados["partidos"]:
        print(f"  {visita} en {local}")
    print("Cambios de estado:")
    n = 0
    for r, (nombre, equipo, antes, nuevo) in sorted(cambios.items(), key=lambda x: (x[1][1], x[1][0])):
        if antes != nuevo:
            n += 1
            print(f"  {equipo} {nombre}: {antes} -> {nuevo}")
    print(f"  {n} cambio(s) en {len(cambios)} jugadores de los equipos de hoy")
    if args.revisar:
        return

    escribe_modelo(args.modelo, args.modelo, estados, cambios)
    escrito = load_workbook(args.modelo, data_only=True)["CALENDARIO"]
    leidos = [[escrito.cell(r, 1).value, escrito.cell(r, 2).value]
              for r in range(2, escrito.max_row + 1) if escrito.cell(r, 1).value]
    if leidos != estados["partidos"]:
        sys.exit(f"CALENDARIO quedó distinto de lo pedido: {leidos}. No se generó la jornada.")
    fuente = f"{args.modelo.stem} {estados['fecha']}.xlsx"
    datos = genera_jornada(args.modelo, estados["fecha"], fuente)
    print(f"Proyecciones: {len(datos['players'])} jugadores -> data/{estados['fecha']}.json")
    sin_proy = sorted({m['name'] for m in modelo_v10.calcula(args.modelo) if m['rival'] and m['estado'] != 'OUT' and m['pts'] == 0})
    if sin_proy:
        print("Aviso: juegan pero quedaron en 0:", ", ".join(sin_proy))


if __name__ == "__main__":
    main()
