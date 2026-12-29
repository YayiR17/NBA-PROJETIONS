"""Convierte lo que leyó scripts/lineas_playdoit.js en data/playdoit/AAAA-MM-DD.json.

    python scripts/lineas_playdoit.py lectura.txt 2026-12-22

lectura.txt es la salida de LectorPlaydoit.texto(), tal cual. Si se copió mal,
la suma de control no coincide y no se escribe nada.
"""

import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
# Último pedazo del nombre en Playdoit ("GS Warriors") -> abreviatura de la página
EQUIPOS = {
    "hawks": "ATL", "nets": "BKN", "celtics": "BOS", "hornets": "CHA", "bulls": "CHI",
    "cavaliers": "CLE", "mavericks": "DAL", "nuggets": "DEN", "pistons": "DET", "warriors": "GSW",
    "rockets": "HOU", "pacers": "IND", "clippers": "LAC", "lakers": "LAL", "grizzlies": "MEM",
    "heat": "MIA", "bucks": "MIL", "timberwolves": "MIN", "pelicans": "NOP", "knicks": "NYK",
    "thunder": "OKC", "magic": "ORL", "76ers": "PHI", "suns": "PHX", "blazers": "POR",
    "kings": "SAC", "spurs": "SAS", "raptors": "TOR", "jazz": "UTA", "wizards": "WAS",
}
# En doble doble y triple doble el equipo viene abreviado, a veces distinto que en la página
ABREVIADOS = {eq: eq for eq in EQUIPOS.values()} | {
    "GS": "GSW", "SA": "SAS", "NO": "NOP", "NOR": "NOP", "NY": "NYK", "PHO": "PHX", "UTAH": "UTA",
    "UTH": "UTA", "WSH": "WAS", "BRK": "BKN", "CHO": "CHA",
}
SI_NO = ("dd", "td")
SUFIJO = re.compile(r"-(jr|sr|ii|iii|iv)$")


def slug(nombre: str) -> str:
    """El mismo id que genera excel_to_json.py: luka-doncic a partir de Luka Dončić."""
    plano = "".join(c for c in unicodedata.normalize("NFKD", nombre) if not unicodedata.combining(c))
    return re.sub(r"[^a-zA-Z0-9]+", "-", plano).strip("-").lower()


def sin_sufijo(i: str) -> str:
    return SUFIJO.sub("", i)


def busca(jornada: list, eq: str, nombre: str) -> str:
    """El id de la jornada para un nombre de Playdoit; si no está, el suyo propio."""
    propio = sin_sufijo(slug(nombre))
    suyos = {j["id"]: sin_sufijo(j["id"]) for j in jornada if j["team"] == eq}
    for i, x in suyos.items():
        if x.replace("-", "") == propio.replace("-", ""):  # Kelel Ware = Kel'el Ware
            return i
    # Joshua Giddey = Josh Giddey: mismo apellido y un nombre empieza con el otro
    pila, _, apellido = propio.partition("-")
    parecidos = [
        i for i, x in suyos.items()
        if apellido and x.partition("-")[2] == apellido
        and min(len(pila), len(x.partition("-")[0])) >= 3
        and (pila.startswith(x.partition("-")[0]) or x.partition("-")[0].startswith(pila))
    ]
    return parecidos[0] if len(parecidos) == 1 else slug(nombre)


def equipo(nombre: str) -> str:
    clave = nombre.split()[-1].lower()
    if clave not in EQUIPOS:
        raise SystemExit(f"Equipo desconocido en Playdoit: {nombre!r}")
    return EQUIPOS[clave]


def lee(texto: str) -> dict:
    cuerpo, _, control = texto.strip().rpartition("\nC|")
    suma = 7
    for c in cuerpo:
        suma = (suma * 31 + ord(c)) % 2**32
    if str(suma) != control:
        raise SystemExit(f"La lectura no coincide con su suma de control ({suma} contra {control!r}); cópiala otra vez.")
    lectura = {"leido": "", "partidos": [], "filas": []}
    for renglon in cuerpo.split("\n"):
        tipo, *x = renglon.split("|")
        if tipo == "L":
            lectura["leido"] = x[0]
        elif tipo == "P":
            lectura["partidos"].append({"hora": x[0], "visitante": x[1], "local": x[2], "lineas": x[3].split(",")})
        else:
            for fila in x[2].split(";"):
                nombre, linea, over, under = fila.rsplit(",", 3)
                lectura["filas"].append((x[0], x[1], nombre, float(linea), int(over), int(under)))
    return lectura


def con_equipo(filas: list) -> list:
    """Cambia el equipo de Playdoit por la abreviatura de la página."""
    salida = []
    for eq, stat, nombre, *n in filas:
        if stat not in SI_NO:
            salida.append((equipo(eq), stat, nombre, *n))
        elif eq in ABREVIADOS:
            salida.append((ABREVIADOS[eq], stat, nombre, *n))
        else:
            print(f"Aviso: no conozco el equipo {eq!r}; dejo fuera {stat} de {nombre}.")
    return salida


def sin_repetidos(filas: list) -> list:
    """Si un equipo no tiene líneas, Playdoit deja a la vista las del rival y se leen dos veces.
    Cada jugador se queda en el equipo donde sale en más estadísticas."""
    veces = Counter((f[2], f[0]) for f in filas)
    suyo = {}
    for (nombre, eq), n in veces.items():
        if n > veces.get((nombre, suyo.get(nombre)), 0):
            suyo[nombre] = eq
    return [f for f in filas if f[0] == suyo[f[2]]]


def partido(p: dict) -> dict:
    """lineas = [háv, momio, hloc, momio, ↑ total, momio, ↓ total, momio, ganador v, ganador l]."""
    v, l = equipo(p["visitante"]), equipo(p["local"])
    salida = {"visitante": v, "local": l, "hora": p["hora"]}
    x = p["lineas"]
    # Con un mercado suspendido faltan renglones: mejor nada que una línea en el lugar equivocado
    if len(x) == 10 and x[4].startswith("↑") and x[6].startswith("↓"):
        salida["handicap"] = {v: [float(x[0]), int(x[1])], l: [float(x[2]), int(x[3])]}
        salida["total"] = {"linea": float(x[4][1:]), "over": int(x[5]), "under": int(x[7])}
        salida["ganador"] = {v: int(x[8]), l: int(x[9])}
    return salida


def convierte(lectura: dict, fecha: str) -> dict:
    ruta = RAIZ / "data" / f"{fecha}.json"
    jornada = json.loads(ruta.read_text(encoding="utf-8"))["players"] if ruta.exists() else []
    jugadores = {}
    for eq, stat, nombre, linea, over, under in sin_repetidos(con_equipo(lectura["filas"])):
        j = jugadores.setdefault(busca(jornada, eq, nombre), {"name": nombre, "team": eq, "lines": {}})
        j["lines"][stat] = {"linea": linea, "over": over or None, "under": under or None}
    sin_linea = [j["name"] for j in jornada if j["id"] not in jugadores]
    print(f"{len(jugadores)} jugadores con línea; {len(jornada) - len(sin_linea)} de {len(jornada)} de la jornada.")
    if sin_linea:
        print("Sin línea en Playdoit:", ", ".join(sin_linea))
    return {
        "schema_version": 1, "gameday": fecha, "casa": "Playdoit", "leido": lectura["leido"],
        "partidos": [partido(p) for p in lectura["partidos"]], "jugadores": jugadores,
    }


if __name__ == "__main__":
    if len(sys.argv) != 3 or not re.fullmatch(r"\d{4}-\d\d-\d\d", sys.argv[2]):
        raise SystemExit(__doc__)
    datos = convierte(lee(Path(sys.argv[1]).read_text(encoding="utf-8")), sys.argv[2])
    if not datos["jugadores"] and not datos["partidos"]:
        raise SystemExit("La lectura viene vacía; no escribo nada.")
    destino = RAIZ / "data" / "playdoit" / f"{sys.argv[2]}.json"
    destino.parent.mkdir(exist_ok=True)
    destino.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(destino.relative_to(RAIZ))
