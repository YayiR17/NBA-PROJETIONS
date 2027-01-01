#!/usr/bin/env python3
"""Proyección de puntos por equipo para los partidos de un día. Dueño: Edgardo.

    python3 scripts/equipos.py 2027-01-02            # baja la temporada y escribe data/equipos/2027-01-02.json
    python3 scripts/equipos.py --medir               # qué tanto falla con los partidos ya jugados
    python3 scripts/equipos.py 2027-01-02 --cache X  # guarda o reusa las páginas bajadas en la carpeta X

Los marcadores salen de TeamRankings (una página por equipo, con pausa entre una y otra:
tarda unos 5 minutos). Las bajas salen de estados/ y de las jornadas de data/, que publica
Luis, así que se corre DESPUÉS de la jornada del día. Solo usa la biblioteca estándar.

La cuenta está explicada en docs/EQUIPOS.md.
"""
import argparse
import datetime as dt
import html
import json
import re
import sys
import time
import unicodedata
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PAUSA = 10  # segundos entre páginas: lo que pide su robots.txt

# Números ajustables (cómo se eligieron: docs/EQUIPOS.md)
VIDA_MEDIA = 90      # días en que un partido pasa a pesar la mitad
FRENO = 20           # qué tanto se jala cada equipo hacia el promedio cuando hay pocos partidos
PESO_ANTERIOR = 0.5  # parte de la temporada pasada que se usa como punto de partida
CASA = 0.6           # puntos que gana el local y pierde el visitante
SEGUIDOS = 0.9       # puntos que pierde quien jugó ayer
FORMA = 0.1          # parte de lo que se ha desviado en sus últimos 5 que se suma
BAJA_PROPIA = 0.07   # puntos que pierde el equipo por cada punto proyectado del que falta
BAJA_RIVAL = 0.03    # puntos que gana el rival por lo mismo
DIAS_BAJA = 14       # quien lleva más tiempo fuera ya está descontado en los marcadores

EQUIPOS = {
    "ATL": ("atlanta-hawks", "Atlanta"), "BOS": ("boston-celtics", "Boston"), "BKN": ("brooklyn-nets", "Brooklyn"),
    "CHA": ("charlotte-hornets", "Charlotte"), "CHI": ("chicago-bulls", "Chicago"), "CLE": ("cleveland-cavaliers", "Cleveland"),
    "DAL": ("dallas-mavericks", "Dallas"), "DEN": ("denver-nuggets", "Denver"), "DET": ("detroit-pistons", "Detroit"),
    "GSW": ("golden-state-warriors", "Golden State"), "HOU": ("houston-rockets", "Houston"), "IND": ("indiana-pacers", "Indiana"),
    "LAC": ("los-angeles-clippers", "LA Clippers"), "LAL": ("los-angeles-lakers", "LA Lakers"), "MEM": ("memphis-grizzlies", "Memphis"),
    "MIA": ("miami-heat", "Miami"), "MIL": ("milwaukee-bucks", "Milwaukee"), "MIN": ("minnesota-timberwolves", "Minnesota"),
    "NOP": ("new-orleans-pelicans", "New Orleans"), "NYK": ("new-york-knicks", "New York"), "OKC": ("oklahoma-city-thunder", "Okla City"),
    "ORL": ("orlando-magic", "Orlando"), "PHI": ("philadelphia-76ers", "Philadelphia"), "PHX": ("phoenix-suns", "Phoenix"),
    "POR": ("portland-trail-blazers", "Portland"), "SAC": ("sacramento-kings", "Sacramento"), "SAS": ("san-antonio-spurs", "San Antonio"),
    "TOR": ("toronto-raptors", "Toronto"), "UTA": ("utah-jazz", "Utah"), "WAS": ("washington-wizards", "Washington"),
}
ABREV = {ciudad: a for a, (_, ciudad) in EQUIPOS.items()}
UN_DIA = dt.timedelta(1)


# ---------- Lectura ----------

def pagina(ruta, cache):
    guardada = cache and cache / (ruta.replace("/", "_") + ".html")
    if guardada and guardada.exists():
        return guardada.read_text(encoding="utf-8")
    req = urllib.request.Request(f"https://www.teamrankings.com/nba/{ruta}", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=40) as r:
        texto = r.read().decode("utf-8", "replace")
    if guardada:
        cache.mkdir(parents=True, exist_ok=True)
        guardada.write_text(texto, encoding="utf-8")
    time.sleep(PAUSA)
    return texto


def tablas(texto):
    limpia = lambda c: html.unescape(re.sub(r"<[^>]+>", "", c)).strip()
    return [[[limpia(c) for c in re.findall(r"<t[dh].*?</t[dh]>", f, re.S)] for f in re.findall(r"<tr.*?</tr>", t, re.S)]
            for t in re.findall(r"<table.*?</table>", texto, re.S)]


def lee_temporada(cache, inicio):
    """Un renglón por equipo y partido, jugado o por jugar. Revisa que los dos equipos cuenten lo mismo."""
    partidos = []
    for eq, (ruta, _) in EQUIPOS.items():
        tabla = next((t for t in tablas(pagina(f"team/{ruta}", cache)) if t and t[0][:3] == ["Date", "Opponent", "Result"]), None)
        if not tabla:
            sys.exit(f"ERROR: la página de {eq} ya no trae la tabla de partidos.")
        for f in tabla[1:]:
            mes, dia = map(int, f[0].split("/"))
            m = re.match(r"[WL] (\d+)-(\d+)", f[2])
            numero = lambda t: float(x[0]) if (x := re.search(r"-?\d+(\.\d+)?", t)) else None
            partidos.append({
                "fecha": dt.date(inicio if mes >= 9 else inicio + 1, mes, dia), "eq": eq, "rival": ABREV[f[1]], "sede": f[3],
                "pts": int(m[1]) if m else None, "rec": int(m[2]) if m else None,
                "handicap": 0.0 if f[6] in ("PK", "Ev") else numero(f[6]), "total": numero(f[7]),
            })
    por = {(p["fecha"], p["eq"]): p for p in partidos}
    for p in partidos:
        q = por.get((p["fecha"], p["rival"]))
        if p["pts"] is not None and (not q or (q["pts"], q["rec"]) != (p["rec"], p["pts"])):
            sys.exit(f"ERROR: no cuadra {p['eq']} contra {p['rival']} del {p['fecha']}. Borra el cache y vuelve a bajar.")
    return partidos


def lee_anterior(cache):
    """Puntos anotados y recibidos por juego la temporada pasada, contra el promedio de la liga."""
    salida = []
    for s in ("points-per-game", "opponent-points-per-game"):
        filas = tablas(pagina(f"stat/{s}", cache))[0][1:]
        v = {ABREV[f[1]]: float(f[7]) for f in filas}
        if len(v) != 30:
            sys.exit(f"ERROR: {s} no trae los 30 equipos.")
        media = sum(v.values()) / 30
        salida.append({e: x - media for e, x in v.items()})
    return salida


# ---------- Modelo ----------

def resuelve(A, y):
    """Sistema lineal por eliminación de Gauss."""
    n = len(y)
    M = [f[:] + [v] for f, v in zip(A, y)]
    for i in range(n):
        p = max(range(i, n), key=lambda r: abs(M[r][i]))
        M[i], M[p] = M[p], M[i]
        for r in range(i + 1, n):
            k = M[r][i] / M[i][i]
            if k:
                M[r] = [a - k * b for a, b in zip(M[r], M[i])]
    x = [0.0] * n
    for i in reversed(range(n)):
        x[i] = (M[i][n] - sum(M[i][j] * x[j] for j in range(i + 1, n))) / M[i][i]
    return x


class Modelo:
    """Ataque y defensa de cada equipo con lo jugado antes de `dia`, tomando en cuenta contra quién jugó."""

    def __init__(self, partidos, anterior, dia):
        self.fechas = {}
        for p in partidos:
            self.fechas.setdefault(p["eq"], set()).add(p["fecha"])
        nombres = list(EQUIPOS)
        ix = {e: i for i, e in enumerate(nombres)}
        base = [PESO_ANTERIOR * anterior[0][e] for e in nombres] + [PESO_ANTERIOR * anterior[1][e] for e in nombres]
        filas = []
        for p in partidos:
            if p["pts"] is None or p["fecha"] >= dia:
                continue
            limpio = p["pts"] - self.casa(p) + (SEGUIDOS if self.seguido(p["eq"], p["fecha"]) else 0)
            filas.append((p["fecha"], ix[p["eq"]], 30 + ix[p["rival"]], limpio, 0.5 ** ((dia - p["fecha"]).days / VIDA_MEDIA)))
        filas.sort()
        self.n = len(filas) // 2
        self.media = sum(f[4] * f[3] for f in filas) / sum(f[4] for f in filas)
        A = [[FRENO if i == j else 0.0 for j in range(60)] for i in range(60)]
        y = [0.0] * 60
        for _, i, j, pts, w in filas:
            r = w * (pts - self.media - base[i] - base[j])
            for a in (i, j):
                y[a] += r
                A[a][i] += w
                A[a][j] += w
        b = [v + k for v, k in zip(resuelve(A, y), base)]
        falta = [f[3] - self.media - b[f[1]] - b[f[2]] for f in filas]
        for k in range(60):
            ultimos = [r for f, r in zip(filas, falta) if k in (f[1], f[2])][-5:]
            b[k] += FORMA * sum(ultimos) / max(1, len(ultimos))
        self.ataque = {e: b[ix[e]] for e in nombres}
        self.defensa = {e: b[30 + ix[e]] for e in nombres}

    @staticmethod
    def casa(p):
        return {"Home": CASA, "Away": -CASA}.get(p["sede"], 0)

    def seguido(self, eq, fecha):
        return fecha - UN_DIA in self.fechas[eq]

    def puntos(self, p):
        return (self.media + self.ataque[p["eq"]] + self.defensa[p["rival"]] + self.casa(p)
                - (SEGUIDOS if self.seguido(p["eq"], p["fecha"]) else 0))


# ---------- Bajas ----------

def clave(nombre):
    t = unicodedata.normalize("NFD", nombre).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z]", "", re.sub(r" (jr|sr|ii|iii|iv)\.?$", "", t))


def lee_bajas(dia):
    """{equipo: [(jugador, puntos)]} con los que faltan hoy y jugaron hace poco. None si no hay estado del día."""
    archivo = RAIZ / "estados" / f"{dia}.json"
    if not archivo.exists():
        return None
    jornadas = []
    for f in sorted((RAIZ / "data").glob("20*.json"), reverse=True):
        if f.stem < str(dia) and f.stem >= str(dia - dt.timedelta(60)):
            jornadas.append((dt.date.fromisoformat(f.stem), {clave(p["name"]): p for p in json.loads(f.read_text(encoding="utf-8"))["players"]}))
    salida = {}
    for eq, lista in json.loads(archivo.read_text(encoding="utf-8")).get("out", {}).items():
        for nombre in lista:
            fecha, p = next(((f, j[clave(nombre)]) for f, j in jornadas if clave(nombre) in j), (None, None))
            if not p or p["team"] != eq or not p["proj"].get("pts"):
                continue
            # La jornada en que salió proyectado cuenta como su último juego
            if (dia - fecha).days <= DIAS_BAJA:
                salida.setdefault(eq, []).append((p["name"], p["proj"]["pts"]))
    return salida


# ---------- Salidas ----------

def proyecta(partidos, anterior, dia):
    modelo = Modelo(partidos, anterior, dia)
    bajas = lee_bajas(dia)
    if bajas is None:
        print(f"AVISO: no hay estados/{dia}.json; la proyección sale SIN bajas.")
    hoy = {p["eq"]: p for p in partidos if p["fecha"] == dia}
    salida = []
    for p in hoy.values():
        if p["sede"] == "Away" or (p["sede"] == "Neutral" and p["eq"] > p["rival"]):
            continue
        q = hoy[p["rival"]]
        fuera = {x["eq"]: (bajas or {}).get(x["eq"], []) for x in (p, q)}
        pierde = {e: sum(pts for _, pts in l) for e, l in fuera.items()}
        puntos = {x["eq"]: round(modelo.puntos(x) - BAJA_PROPIA * pierde[x["eq"]] + BAJA_RIVAL * pierde[x["rival"]], 1) for x in (p, q)}
        salida.append({
            "local": p["eq"], "visitante": q["eq"], "neutral": p["sede"] == "Neutral", "puntos": puntos,
            "seguidos": [e for e in puntos if modelo.seguido(e, dia)],
            "bajas": {e: [n for n, _ in sorted(l, key=lambda x: -x[1])] for e, l in fuera.items() if l},
        })
    return modelo, bajas is not None, sorted(salida, key=lambda s: s["local"])


def mide(partidos, anterior, desde):
    """Proyecta cada día solo con lo jugado antes y lo compara con el marcador y con la línea de la casa (sin bajas)."""
    jugados = [p for p in partidos if p["pts"] is not None and p["fecha"] >= desde and p["handicap"] is not None and p["total"] is not None
               and (p["sede"] == "Home" or (p["sede"] == "Neutral" and p["eq"] < p["rival"]))]
    por = {(p["fecha"], p["eq"]): p for p in partidos}
    modelos = {}
    e = {k: 0.0 for k in ("dif", "dif_casa", "tot", "tot_casa", "gana", "gana_casa")}
    cubre = {"handicap": [0, 0], "total": [0, 0]}
    for p in jugados:
        if p["fecha"] not in modelos:
            modelos[p["fecha"]] = Modelo(partidos, anterior, p["fecha"])
        m = modelos[p["fecha"]]
        a, b = m.puntos(p), m.puntos(por[(p["fecha"], p["rival"])])
        real, linea = p["pts"] - p["rec"], -p["handicap"]
        suma = p["pts"] + p["rec"]
        e["dif"] += abs(a - b - real); e["dif_casa"] += abs(linea - real)
        e["tot"] += abs(a + b - suma); e["tot_casa"] += abs(p["total"] - suma)
        e["gana"] += (a > b) == (real > 0); e["gana_casa"] += (linea > 0) == (real > 0)
        for k, nuestro, suyo, fue in (("handicap", a - b, linea, real), ("total", a + b, p["total"], suma)):
            if fue != suyo:
                cubre[k][(nuestro > suyo) != (fue > suyo)] += 1
    n = len(jugados)
    print(f"{n} partidos desde {desde}, sin contar bajas")
    print(f"  Diferencia: falla {e['dif']/n:.1f} pts (la casa {e['dif_casa']/n:.1f})")
    print(f"  Total:      falla {e['tot']/n:.1f} pts (la casa {e['tot_casa']/n:.1f})")
    print(f"  Ganador:    acierta {e['gana']/n:.0%} (la casa {e['gana_casa']/n:.0%})")
    for k, (g, p) in cubre.items():
        print(f"  Apostar siempre del lado de la proyección, {k}: {g}-{p} ({g/(g+p):.1%}; a -110 se necesita 52.4%)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("fecha", nargs="?", type=dt.date.fromisoformat)
    ap.add_argument("--cache", type=Path)
    ap.add_argument("--medir", action="store_true")
    a = ap.parse_args()
    if not a.fecha and not a.medir:
        ap.error("falta la fecha (AAAA-MM-DD) o --medir")
    dia = a.fecha or dt.date.today()
    inicio = dia.year if dia.month >= 9 else dia.year - 1
    partidos, anterior = lee_temporada(a.cache, inicio), lee_anterior(a.cache)
    if a.medir:
        mide(partidos, anterior, dt.date(inicio, 11, 10))
    if not a.fecha:
        return
    modelo, con_bajas, lista = proyecta(partidos, anterior, dia)
    if not lista:
        print(f"No hay partidos el {dia}.")
        return
    destino = RAIZ / "data" / "equipos" / f"{dia}.json"
    destino.parent.mkdir(exist_ok=True)
    destino.write_text(json.dumps({
        "schema_version": 1, "gameday": str(dia), "generado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "fuente": "TeamRankings", "partidos_usados": modelo.n, "con_bajas": con_bajas, "partidos": lista,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for s in lista:
        print(f"  {s['visitante']} {s['puntos'][s['visitante']]} en {s['local']} {s['puntos'][s['local']]}  bajas: {s['bajas'] or '-'}")
    print(f"Listo: {destino.relative_to(RAIZ)} ({len(lista)} partidos, {modelo.n} jugados)")


if __name__ == "__main__":
    main()
