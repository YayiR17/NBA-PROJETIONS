# Contrato de datos

Este archivo es el acuerdo entre las dos partes del proyecto. Luis genera los
archivos de `data/`, Edgardo construye la página que los lee. Mientras el JSON
respete este formato, ninguno de los dos necesita tocar el código del otro.

**Si algo de este formato tiene que cambiar, se discute en un issue antes de
cambiarlo.** Un cambio silencioso aquí rompe la página.

## Archivos

| Archivo | Qué contiene | Quién lo genera |
|---|---|---|
| `data/index.json` | Lista de jornadas disponibles | `scripts/excel_to_json.py` |
| `data/YYYY-MM-DD.json` | Proyecciones de una jornada | `scripts/excel_to_json.py` |
| `data/top10.json` | Top 10 del modelo por día y resultados (lo lee `top10.html`) | `scripts/top10.js` |

Los nombres de archivo usan la fecha del partido en formato ISO: `2026-11-11.json`.

## `index.json`

```json
{
  "schema_version": 1,
  "updated_at": "2026-12-11T23:00:00-07:00",
  "gamedays": ["2026-11-11", "2026-11-12"]
}
```

`gamedays` va de la más reciente a la más antigua. La página carga la primera
por defecto.

## `YYYY-MM-DD.json`

```json
{
  "schema_version": 1,
  "gameday": "2026-11-11",
  "generated_at": "2026-12-11T23:00:00-07:00",
  "source": "PROYECCIONES_11112026.xlsx",
  "stats": ["pts", "reb", "ast", "stl", "blk"],
  "thresholds": { "pts": 1.5, "reb": 1.0, "ast": 1.0, "stl": 0.5, "blk": 0.5 },
  "players": [
    {
      "id": "luka-doncic",
      "name": "Luka Dončić",
      "team": "LAL",
      "pos": "PG",
      "opponent": "MIL",
      "minutes": 36.3,
      "blowout_risk": "high",
      "b2b": false,
      "proj": { "pts": 39.5, "ast": 7.9 },
      "lines": { "pts": 34.5 }
    }
  ]
}
```

### Campos del nivel superior

| Campo | Tipo | Obligatorio | Notas |
|---|---|---|---|
| `schema_version` | entero | sí | Vale `1`. Sube a `2` solo con un cambio que rompa compatibilidad. |
| `gameday` | `YYYY-MM-DD` | sí | Fecha de los partidos. |
| `generated_at` | ISO 8601 | sí | Cuándo se generó el archivo. |
| `source` | texto | no | Nombre del Excel de origen. |
| `stats` | lista de claves | sí | **Define las columnas y pestañas de la página, en este orden.** |
| `thresholds` | objeto | sí | Margen de cada estadística para decidir OVER / UNDER / NO BET. Una clave por cada entrada de `stats`. |
| `players` | lista | sí | Solo jugadores con partido. |

### Claves de estadísticas

Minúsculas, sin acentos. Las reconocidas por la página, con su color y etiqueta:

| Clave | Etiqueta | Clave | Etiqueta |
|---|---|---|---|
| `pts` | PTS | `tov` | TOV |
| `reb` | REB | `fg3m` | 3PM |
| `ast` | AST | `pra` | PTS+REB+AST |
| `stl` | STL | `pr` | PTS+REB |
| `blk` | BLK | `pa` | PTS+AST |

Una clave nueva que no esté en la tabla **igual funciona**: la página la muestra
en mayúsculas con un color de reserva. Si quieres etiqueta y color propios,
agrégala en `assets/js/stats.js` (es un cambio de diseño, va del lado de Edgardo).

La página calcula sola `ra` (REB+AST), `dd` (doble doble) y `td` (triple doble) a
partir de `pts`, `reb` y `ast`: **no hace falta mandarlas**. `dd` y `td` son
probabilidades de 0 a 1. Si algún día vienen en `proj`, se usan las del archivo.

### Campos de cada jugador

| Campo | Tipo | Obligatorio | Notas |
|---|---|---|---|
| `id` | texto | sí | Slug único y estable del nombre: `luka-doncic`. Es la llave para guardar las líneas, así que no debe cambiar entre jornadas. |
| `name` | texto | sí | Nombre completo, con acentos. |
| `team` | 3 letras | sí | `LAL`, `BOS`, `GSW`. |
| `pos` | texto | no | `PG`, `SG`, `SF`, `PF`, `C`. |
| `opponent` | 3 letras | sí | Rival de esa jornada. |
| `minutes` | número | sí | Minutos proyectados. |
| `blowout_risk` | `"high"` o `"normal"` | no | Por defecto `"normal"`. |
| `b2b` | booleano | no | Segundo partido en días seguidos. Por defecto `false`. |
| `proj` | objeto | sí | Una entrada por estadística proyectada. Puede traer menos claves que `stats`; lo que falte se muestra como `–`. |
| `lines` | objeto | no | Líneas del casino que ya conoces. El usuario puede escribir las suyas en la página; esas ganan. |
| `recent` | lista | no | Últimos partidos reales (máximo 5), del más reciente al más viejo: `{"date": "2026-12-16", "opp": "@BKN", "min": 41.1, "pts": 35, "reb": 7, "ast": 13, "fg3m": 1}`. `opp` lleva `@` cuando jugó de visitante. Lo usa la página Últimos 5. |
| `model_error` | objeto | no | Error promedio de la proyección de puntos con ese jugador: `{"pts": 4.6, "n": 3}` (`n` = jornadas medidas). Falta si aún no hay medición. |

### Reglas que la página da por hechas

- Los jugadores que no juegan **no van en el archivo**. Filtrarlos es trabajo del
  convertidor, no de la página.
- Los números vienen redondeados a un decimal. No mandes `39.46243076810352`.
- `proj` nunca trae `0` para alguien que sí juega. Si no hay proyección, omite la clave.
- Un `id` repetido dentro de la misma jornada es un error. El convertidor avisa.
