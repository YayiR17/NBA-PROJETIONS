# Registro diario

Un archivo por jornada con qué partidos y qué bajas se cargaron en la hoja
BAJAS del modelo, y de qué reporte salieron. Es solo un registro: el cálculo lo
hace Google Sheets.

```json
{
  "fecha": "2026-12-16",
  "fuente": "Reporte oficial de lesiones NBA, 2:00 PM ET (vía TalkBasket) + bajas posteriores",
  "partidos": [["ORL", "CLE"], ["IND", "GSW"]],
  "out": { "GSW": ["Stephen Curry"], "CLE": ["Khalifa Diop"] },
  "questionable": { "IND": ["Tyrese Haliburton"] },
  "no_en_modelo": { "GSW": ["Jimmy Butler III"] },
  "control": { "partidos": 13, "jugadores": 156, "suma_pts": 2593.7039, "suma_ast": 567.2106 }
}
```

| Campo | Qué es |
|---|---|
| `partidos` | `[LOCAL, VISITANTE]`, igual que en CALENDARIO. |
| `out` | Lo que se escribió en BAJAS, con el nombre tal como está en el modelo. Out, Doubtful, G League, two-way y "not with team". |
| `questionable` | Solo informativo: quedan ACTIVO. |
| `no_en_modelo` | Bajas del reporte que no existen en la hoja JUGADORES. |
| `control` | Totales de EXPORT con los que se generó la jornada. |
