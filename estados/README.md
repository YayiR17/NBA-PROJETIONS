# Estados diarios

Un archivo por jornada con los partidos y quién no juega. Es la entrada de
`scripts/actualiza_jornada.py`, y queda guardado como registro de qué reporte se usó.

```json
{
  "fecha": "2026-12-16",
  "fuente": "Reporte oficial de lesiones NBA, 4:30 PM ET",
  "partidos": [["BOS", "WAS"], ["CHA", "LAC"]],
  "out": {
    "BOS": ["Derrick White"],
    "LAC": ["Bradley Beal", "Konan Niederhauser"]
  },
  "questionable": { "BOS": ["Jayson Tatum"] },
  "no_en_modelo": { "LAC": ["Bradley Beal"] }
}
```

| Campo | Qué es |
|---|---|
| `partidos` | `[LOCAL, VISITANTE]` con las abreviaturas de la hoja EQUIPOS (`SAS`, `NYK`, `NOP`, `GSW`, `PHX`, `UTA`, `BKN`, `WAS`...). |
| `out` | Por equipo. Out, Doubtful, liga de desarrollo (G League, two-way) y "not with team". Quedan **OUT**. |
| `questionable` | Por equipo. Solo informativo: quedan **ACTIVO**. Probable y Available también son ACTIVO. |
| `no_en_modelo` | Por equipo. Bajas que no existen en la hoja JUGADORES; no afectan el cálculo. |

Para los equipos que juegan ese día, todo jugador que no esté en `out` queda
ACTIVO. Los equipos que no juegan no se tocan.

Los nombres pueden venir como en el reporte oficial (`Krejci, Vit`, `Hansen Yang`,
sin acentos): el script los reconoce. Cada nombre se busca solo en su equipo.

```bash
python scripts/actualiza_jornada.py estados/2026-12-16.json --revisar          # ver cambios sin escribir
python scripts/actualiza_jornada.py estados/2026-12-16.json --mover-ausentes   # aplicar
```

`--mover-ausentes` pasa a `no_en_modelo` los nombres que no se parecen a nadie
del equipo, y reescribe el archivo de estados. Si un nombre se parece a otro
jugador del modelo, el script se detiene para que se revise a mano.
