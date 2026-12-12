# Cómo trabajamos

Somos dos y el proyecto es chico, así que el proceso es corto. Lo importante es
no editar los dos el mismo archivo al mismo tiempo.

## Una rama por cambio

Nadie sube directo a `main`.

```bash
git checkout main
git pull
git checkout -b datos/jornada-11-nov     # Luis
git checkout -b diseno/tabla-movil       # Edgardo
```

Prefijos: `datos/` para proyecciones y convertidor, `diseno/` para página y
estilos, `fix/` para arreglos.

## Subir y abrir el pull request

```bash
git add .
git commit -m "Jornada del 11 de noviembre: 139 jugadores"
git push -u origin datos/jornada-11-nov
```

GitHub te da un enlace para abrir el pull request. Ponle una descripción de una
o dos líneas y asigna al otro como revisor.

Quien revisa no tiene que entender el código del otro. Basta con bajar la rama,
levantar el servidor y ver que la página sigue funcionando.

## Antes de pedir revisión

**Luis, si tocaste datos:**

- [ ] El convertidor corrió sin errores.
- [ ] `data/index.json` quedó actualizado (lo hace el script solo).
- [ ] Abriste la página y la jornada nueva carga, con el número de jugadores que esperabas.
- [ ] Ningún jugador sin partido se coló en la tabla.

**Edgardo, si tocaste la página:**

- [ ] Se ve bien en computadora y en celular angosto (390 px).
- [ ] Las pestañas, el buscador, el filtro de equipo y el orden por columnas funcionan.
- [ ] Probaste con una jornada que tenga varias estadísticas, no solo PTS y AST.
- [ ] La consola del navegador no tira errores.

## Conflictos

Si los dos editan el mismo archivo a la vez, git se queja al hacer merge. Para
evitarlo:

- `data/*.json` los genera el script. Nunca los edites a mano: si hay que
  corregir algo, se corrige en el Excel o en el convertidor y se vuelve a generar.
- Los archivos de `assets/` son de Edgardo. Si necesitas un cambio ahí, abre un
  issue en vez de editarlo.
- Antes de empezar a trabajar: `git checkout main && git pull`.

## Cambiar el formato de los datos

`data/SCHEMA.md` es el contrato. Un cambio ahí rompe la página del otro, así que:

1. Se abre un issue explicando qué cambia y por qué.
2. Se acuerda entre los dos.
3. El cambio entra en un solo pull request que toca **las dos partes** a la vez:
   el convertidor, el schema y la página.

Si el cambio rompe los archivos que ya existen, sube `schema_version` a `2` y
regenera las jornadas anteriores.

## Cosas que conviene discutir, no decidir solo

La lógica de `assets/js/betting.js` decide qué se recomienda apostar. Los
márgenes, la varianza supuesta y el umbral de probabilidad son decisiones del
modelo, no de diseño. Cualquier cambio ahí se comenta en el pull request con el
razonamiento.
