# Marcador proyectado por equipo

`scripts/equipos.py` calcula cuántos puntos hará cada equipo y lo guarda en
`data/equipos/AAAA-MM-DD.json`. La página lo suma a la jornada y lo compara con la
línea de Playdoit. No cambia las proyecciones de jugadores. Si un día no hay
archivo, la página funciona igual que antes.

```bash
python3 scripts/equipos.py 2027-01-02   # unos 5 minutos
python3 scripts/equipos.py --medir      # qué tanto falla con lo ya jugado
```

Se corre **después** de la jornada de Luis, porque las bajas salen de
`estados/AAAA-MM-DD.json` y los puntos de quien falta, de las jornadas anteriores.

**Fuente:** los marcadores de TeamRankings, leídos con el permiso que Edgardo tiene
del sitio, una página por equipo con 10 segundos de pausa (lo que pide su
robots.txt). Aquí solo se publica el resultado de la cuenta, no sus tablas.

## Qué toma en cuenta

| Dato | Cómo pesa |
|---|---|
| Ataque y defensa | De todos los marcadores de la temporada, corregidos por el rival. Lo viejo pesa menos y se parte de la mitad de la temporada pasada |
| Casa o visita | 0.6 puntos a favor del local y 0.6 en contra del visitante |
| Jugó ayer | 0.9 puntos menos |
| Últimos 5 | Se suma el 10% de lo que se ha desviado de lo esperado |
| Bajas | Por cada 10 puntos proyectados del que falta, su equipo pierde 0.7 y el rival gana 0.3. Solo cuenta quien salió proyectado en los últimos 14 días; el resto ya está descontado |

## Qué se probó (al 1 de enero de 2027, 352 partidos desde el 10 de noviembre)

Cada partido se proyectó solo con lo jugado antes, sin bajas.

| | Proyección | Línea de la casa |
|---|---|---|
| Error en la diferencia | 10.9 pts | 10.8 pts |
| Error en el total | 14.2 pts | 13.9 pts |
| Acierta el ganador | 64% | 66% |

- **Todavía no le gana a la casa.** Del lado de la proyección, el hándicap salió
  180-172 (51.1%) y el total 170-182 (48.3%); a -110 se necesita 52.4%. Las
  diferencias grandes tampoco acertaron más. Por eso la página no calcula
  EV ni recomienda la apuesta.
- **Últimos 5:** darles más peso empeora: con 50%, el error en la diferencia sube
  de 10.5 a 11.5 en la primera mitad de los partidos.
- **Triples permitidos:** lo que permite el rival casi no explica lo que le faltó a la
  proyección (correlación 0.07, dentro de lo que da el azar), y cruzarlo con lo que tira el equipo,
  nada (0.01). Lo que meten de tres ya viene en los puntos recibidos. No se usa.
- **Bajas:** solo hay 123 partidos con bajas guardadas, pocos para medirlas contra el
  marcador. El peso salió de cuánto mueven las bajas la línea de la casa. Con él, la distancia
  promedio a la línea bajó de 2.7 a 2.2 puntos, pero el error contra el marcador no mejoró.
- Los números se eligieron con estos mismos partidos, así que hay que volver a medir
  con partidos nuevos.
