#!/usr/bin/env python3
"""Convierte un Excel de proyecciones en el JSON que lee la pagina.

Uso:
    python scripts/excel_to_json.py PROYECCIONES_11112026.xlsx
    python scripts/excel_to_json.py PROYECCIONES_11112026.xlsx --gameday 2026-11-11
    python scripts/excel_to_json.py *.xlsx --hoja DASHBOARD

Lee la hoja indicada, detecta sola la fila de encabezados y las columnas
"PROY <STAT>" / "LINEA <STAT>", descarta a quien no juega y escribe
data/<gameday>.json mas data/index.json.

El formato de salida esta documentado en data/SCHEMA.md.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import unicodedata
from pathlib import Path

try:
    from openpyxl import load_workbook
except ImportError:
    sys.exit("Falta openpyxl. Instalalo con: pip install -r scripts/requirements.txt")

RAIZ = Path(__file__).resolve().parent.parent
CARPETA_DATOS = RAIZ / "data"
VERSION_ESQUEMA = 1

# Margen por estadistica para decidir OVER / UNDER / NO BET.
# Es la regla del Excel original: PTS +-1.5, el resto mas estrecho.
MARGENES = {
    "pts": 1.5, "reb": 1.0, "ast": 1.0, "stl": 0.5, "blk": 0.5,
    "tov": 0.5, "fg3m": 0.5, "pra": 2.0, "pr": 2.0, "pa": 2.0,
}
MARGEN_POR_DEFECTO = 1.0

# Encabezados del Excel -> campos del JSON.
CAMPOS = {
    "JUGADOR": "name", "PLAYER": "name", "NOMBRE": "name",
    "EQUIPO": "team", "TEAM": "team",
    "POS": "pos", "POSICION": "pos",
    "RIVAL": "opponent", "OPP": "opponent", "OPONENTE": "opponent",
    "MIN PROY": "minutes", "PROY MIN": "minutes", "MIN": "minutes", "MINUTOS": "minutes",
    "RISK BLOWOUT": "blowout_risk", "BLOWOUT": "blowout_risk", "RIESGO BLOWOUT": "blowout_risk",
    "B2B": "b2b",
    "ESTADO": "status", "STATUS": "status",
}

# Equivalencias de nombres de estadistica, para que PROY PUNTOS y PROY PTS sean lo mismo.
ALIAS_STATS = {
    "PUNTOS": "pts", "PTS": "pts", "POINTS": "pts",
    "REBOTES": "reb", "REB": "reb", "REBOUNDS": "reb",
    "ASISTENCIAS": "ast", "AST": "ast", "ASSISTS": "ast",
    "ROBOS": "stl", "STL": "stl", "STEALS": "stl",
    "BLOQUEOS": "blk", "BLK": "blk", "BLOCKS": "blk",
    "PERDIDAS": "tov", "TOV": "tov",
    "TRIPLES": "fg3m", "3PM": "fg3m", "FG3M": "fg3m", "3PT": "fg3m",
    "PRA": "pra", "PR": "pr", "PA": "pa",
}

NO_JUEGA = {"NO JUEGA", "OUT", "FUERA", "NO DISPONIBLE", "DNP", "LESIONADO"}


def normaliza(texto: object) -> str:
    """Pasa un encabezado a mayusculas sin acentos ni espacios dobles."""
    if texto is None:
        return ""
    plano = unicodedata.normalize("NFKD", str(texto))
    plano = "".join(c for c in plano if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", plano).strip().upper()


def slug(nombre: str) -> str:
    """luka-doncic a partir de Luka Doncic. Estable entre jornadas."""
    plano = unicodedata.normalize("NFKD", nombre)
    plano = "".join(c for c in plano if not unicodedata.combining(c))
    plano = re.sub(r"[^a-zA-Z0-9]+", "-", plano).strip("-").lower()
    return plano or "sin-nombre"


def fecha_del_nombre(ruta: Path) -> str | None:
    """Saca la fecha de PROYECCIONES 11112026.xlsx -> 2026-11-11."""
    digitos = re.findall(r"\d{8}", ruta.stem)
    for bloque in digitos:
        for formato in ("%d%m%Y", "%m%d%Y", "%Y%m%d"):
            try:
                return dt.datetime.strptime(bloque, formato).date().isoformat()
            except ValueError:
                continue
    return None


def busca_encabezados(hoja) -> tuple[int, dict[int, str]]:
    """Devuelve la fila de encabezados y el mapa columna -> encabezado normalizado."""
    for fila in range(1, min(hoja.max_row, 20) + 1):
        celdas = {c: normaliza(hoja.cell(fila, c).value) for c in range(1, hoja.max_column + 1)}
        if any(v in ("JUGADOR", "PLAYER", "NOMBRE") for v in celdas.values()):
            return fila, {c: v for c, v in celdas.items() if v}
    raise SystemExit(
        "No encontre la fila de encabezados. Debe existir una columna JUGADOR "
        "en las primeras 20 filas de la hoja."
    )


def mapea_columnas(encabezados: dict[int, str]) -> tuple[dict[str, int], dict[str, dict[str, int]]]:
    """Separa las columnas de datos fijos de las de estadisticas."""
    campos: dict[str, int] = {}
    stats: dict[str, dict[str, int]] = {}
    for col, texto in encabezados.items():
        if texto in CAMPOS:
            campos.setdefault(CAMPOS[texto], col)
            continue
        coincidencia = re.match(r"^(PROY|LINEA|LINE)\s+(.+)$", texto)
        if coincidencia:
            tipo = "proj" if coincidencia.group(1) == "PROY" else "line"
            clave = ALIAS_STATS.get(coincidencia.group(2).strip())
            if clave:
                stats.setdefault(clave, {})[tipo] = col
    return campos, stats


def numero(valor: object) -> float | None:
    if isinstance(valor, bool) or valor is None or valor == "":
        return None
    try:
        return round(float(valor), 1)
    except (TypeError, ValueError):
        return None


def convierte(ruta: Path, nombre_hoja: str, gameday: str | None) -> dict:
    hoja_datos = load_workbook(ruta, data_only=True)
    if nombre_hoja in hoja_datos.sheetnames:
        hoja = hoja_datos[nombre_hoja]
    else:
        hoja = hoja_datos[hoja_datos.sheetnames[0]]
        print(f"  Aviso: no hay hoja '{nombre_hoja}'. Uso '{hoja.title}'.")

    fila_enc, encabezados = busca_encabezados(hoja)
    campos, columnas_stats = mapea_columnas(encabezados)

    if "name" not in campos:
        raise SystemExit("Falta la columna JUGADOR.")
    if not columnas_stats:
        raise SystemExit(
            "No encontre ninguna columna 'PROY <STAT>'. Revisa los encabezados; "
            "se esperan nombres como 'PROY PTS' o 'PROY REBOTES'."
        )

    fecha = gameday or fecha_del_nombre(ruta) or dt.date.today().isoformat()
    jugadores: list[dict] = []
    vistos: dict[str, str] = {}
    descartados = 0

    for fila in range(fila_enc + 1, hoja.max_row + 1):
        lee = lambda campo: hoja.cell(fila, campos[campo]).value if campo in campos else None

        nombre = lee("name")
        if not nombre or not str(nombre).strip():
            continue
        nombre = str(nombre).strip()

        estado = normaliza(lee("status"))
        rival = (str(lee("opponent")).strip() if lee("opponent") else "")
        if estado in NO_JUEGA or not rival:
            descartados += 1
            continue

        proyecciones: dict[str, float] = {}
        lineas: dict[str, float] = {}
        for clave, cols in columnas_stats.items():
            if "proj" in cols:
                v = numero(hoja.cell(fila, cols["proj"]).value)
                if v is not None and v > 0:
                    proyecciones[clave] = v
            if "line" in cols:
                v = numero(hoja.cell(fila, cols["line"]).value)
                if v is not None and v > 0:
                    lineas[clave] = v

        if not proyecciones:
            descartados += 1
            continue

        ident = slug(nombre)
        if ident in vistos:
            print(f"  Aviso: '{nombre}' repite el id '{ident}' de '{vistos[ident]}'. Me quedo con el primero.")
            continue
        vistos[ident] = nombre

        jugador = {
            "id": ident,
            "name": nombre,
            "team": (str(lee("team")).strip().upper() if lee("team") else ""),
            "pos": (str(lee("pos")).strip().upper() if lee("pos") else ""),
            "opponent": rival.upper(),
            "minutes": numero(lee("minutes")) or 0.0,
            "blowout_risk": "high" if normaliza(lee("blowout_risk")) in ("ALTO", "HIGH", "SI", "YES") else "normal",
            "b2b": normaliza(lee("b2b")) in ("SI", "YES", "TRUE", "1", "X"),
            "proj": proyecciones,
        }
        if lineas:
            jugador["lines"] = lineas
        jugadores.append(jugador)

    if not jugadores:
        raise SystemExit("No quedo ningun jugador. Revisa la columna ESTADO y las proyecciones.")

    # El orden de 'stats' define el orden de pestanas y columnas en la pagina.
    orden = [c for c in MARGENES if c in columnas_stats]
    orden += sorted(c for c in columnas_stats if c not in orden)
    usadas = [c for c in orden if any(c in j["proj"] for j in jugadores)]

    jugadores.sort(key=lambda j: -j["proj"].get(usadas[0], 0))

    return {
        "schema_version": VERSION_ESQUEMA,
        "gameday": fecha,
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "source": ruta.name,
        "stats": usadas,
        "thresholds": {c: MARGENES.get(c, MARGEN_POR_DEFECTO) for c in usadas},
        "players": jugadores,
    }, descartados


def escribe_indice() -> list[str]:
    fechas = sorted(
        (p.stem for p in CARPETA_DATOS.glob("*.json") if re.fullmatch(r"\d{4}-\d{2}-\d{2}", p.stem)),
        reverse=True,
    )
    indice = {
        "schema_version": VERSION_ESQUEMA,
        "updated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "gamedays": fechas,
    }
    (CARPETA_DATOS / "index.json").write_text(
        json.dumps(indice, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return fechas


def main() -> None:
    parser = argparse.ArgumentParser(description="Excel de proyecciones a JSON.")
    parser.add_argument("excel", nargs="+", type=Path, help="Uno o varios archivos .xlsx")
    parser.add_argument("--hoja", default="DASHBOARD", help="Hoja a leer (por defecto DASHBOARD)")
    parser.add_argument("--gameday", help="Fecha YYYY-MM-DD; si no, se deduce del nombre del archivo")
    args = parser.parse_args()

    if args.gameday and len(args.excel) > 1:
        sys.exit("--gameday solo aplica a un archivo a la vez.")

    CARPETA_DATOS.mkdir(parents=True, exist_ok=True)

    for ruta in args.excel:
        if not ruta.exists():
            sys.exit(f"No existe el archivo: {ruta}")
        print(f"{ruta.name}")
        datos, descartados = convierte(ruta, args.hoja, args.gameday)
        destino = CARPETA_DATOS / f"{datos['gameday']}.json"
        destino.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(
            f"  {len(datos['players'])} jugadores, {descartados} descartados, "
            f"stats: {', '.join(datos['stats'])}"
        )
        print(f"  -> {destino.relative_to(RAIZ)}")

    fechas = escribe_indice()
    print(f"index.json actualizado: {len(fechas)} jornada(s)")


if __name__ == "__main__":
    main()
