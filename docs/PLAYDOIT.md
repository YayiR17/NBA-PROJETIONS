# Líneas de Playdoit

Claude abre Playdoit sin iniciar sesión, lee las líneas de los partidos de la NBA
del día que no han empezado y las guarda en `data/playdoit/AAAA-MM-DD.json`. La
página las suma a la jornada: no cambian `data/AAAA-MM-DD.json` ni su contrato.

- **Dónde corre:** en el navegador de la app de Claude, en la computadora de
  Edgardo. Desde la nube Playdoit responde "Acceso bloqueado" y no se rodea.
- **Pasos:** pegar `scripts/lineas_playdoit.js` en la página de la NBA, llamar
  `partidos('DD/MM')`, luego `jugadores('Equipo visitante')` por partido y
  guardar `texto()`. Después:
  `python scripts/lineas_playdoit.py lectura.txt AAAA-MM-DD`.
- **Ventana:** pestaña recién cargada y de 1280x5000, porque Playdoit solo dibuja
  los partidos a la vista. Si el navegador está oculto, entre partido y partido
  hay que volver a la lista y tomar una captura para que se dibuje.
- **Top 10:** al final, `node scripts/top10.js` y subir `data/top10.json` en el
  mismo pull request. Así las jugadas del día quedan fijas antes de los partidos.
- **Qué lee:** ganador, hándicap y total del partido; puntos, rebotes,
  asistencias, triples y rebotes + asistencias (`ra`) por jugador, con el momio de
  cada lado. También doble doble (`dd`) y triple doble (`td`): van como línea 0.5,
  donde `over` es el SÍ y `under` el NO; `null` es que ese lado estaba suspendido.
- **Si falta:** `Reb + ast` o `Doble doble` en `falta` no detiene la publicación:
  se repite ese partido una vez y, si sigue igual, Playdoit no los ofrece.
- Si una línea ya viene en la jornada (`lines`) o la escribió el usuario, esa gana.
- Si ese día no hubo lectura, la página funciona igual que antes.
