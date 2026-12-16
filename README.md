# NBA Player Projections Hub

Dashboard de proyecciones de jugadores de la NBA por jornada, con comparación
contra las líneas del casino. Proyecto de dos: **Luis** (proyecciones y datos) y
**Edgardo** (diseño y página).

La página no tiene servidor ni base de datos. Son archivos estáticos que leen
los JSON de `data/`, así que se publica gratis en GitHub Pages.

---

## Cómo lo vemos funcionando

Los datos se cargan con `fetch`, y el navegador bloquea eso cuando abres el
archivo con doble clic. Hay que levantar un servidor local:

```bash
cd NBA-PROJETIONS
python3 -m http.server 8000
```

Luego abre <http://localhost:8000>. Para verlo en el celular estando en la
misma red wifi, usa la IP de la computadora: `http://192.168.x.x:8000`.

Cuando esté publicado en GitHub Pages esto ya no hace falta.

---

## Quién toca qué

La regla que evita que nos pisemos: **cada quien edita sus archivos.** Si
necesitas un cambio en los archivos del otro, se pide por issue.

| Carpeta / archivo | Dueño | Qué hay ahí |
|---|---|---|
| `data/*.json` | Luis | Las proyecciones de cada jornada |
| `scripts/excel_to_json.py` | Luis | Convertidor del Excel al JSON |
| `data/SCHEMA.md` | Los dos | El contrato entre ambas partes |
| `index.html` | Edgardo | Estructura de la página |
| `assets/css/styles.css` | Edgardo | Todo el diseño |
| `assets/css/diseno.css` | Edgardo | Diseño claro "Cara a cara" (se carga encima de styles.css) |
| `assets/js/app.js` | Edgardo | Interfaz: tablas, filtros, gráfico |
| `assets/js/stats.js` | Edgardo | Nombre y color de cada estadística |
| `assets/js/data.js` | Los dos | Carga y validación de los JSON |
| `assets/js/betting.js` | Los dos | Reglas de apuesta y probabilidad |
| `apuestas.html` | Edgardo | Página "Mis apuestas" |
| `assets/js/registro.js` | Edgardo | Registro, calendario de P&L y análisis |
| `assets/js/almacen.js` | Edgardo | Guardado de apuestas (Firebase o navegador), compartido por las dos páginas |
| `assets/js/apuesta-rapida.js` | Edgardo | Botón Apostar en cada jugador de las proyecciones |
| `assets/js/equipos.js` | Edgardo | Nombres de los 30 equipos y partidos de cada jornada |
| `assets/js/firebase-config.js` | Edgardo | Configuración de Firebase (ver `docs/FIREBASE.md`) |
| `firestore.rules` | Edgardo | Quién puede leer y escribir apuestas |

Lo que hace que esto funcione es que **la página no sabe qué estadísticas
existen**: las lee del campo `stats` del JSON. Cuando Luis agregue rebotes,
robos y bloqueos, aparecen solos como pestañas y columnas. Edgardo no tiene que
tocar nada.

El detalle del formato está en [`data/SCHEMA.md`](data/SCHEMA.md). **Ese archivo
es el acuerdo: si hay que cambiarlo, se habla antes.**

---

## Mis apuestas

`apuestas.html` es el registro de apuestas de cada quien: jugador, mercado,
línea, momio, stake y resultado. Tiene un calendario mensual con la ganancia o
pérdida de cada día y un análisis de dónde nos va bien (por jugador, equipo,
tipo de prop, over/under, rango de momio, casa, y a favor o en contra del modelo).

Las proyecciones se ven **por partido**: los partidos de la jornada salen del
JSON (cada jugador trae `team` y `opponent`), y al elegir uno la tabla muestra las
dos plantillas. Cada jugador tiene un botón **Apostar** que abre el registro ahí
mismo, sin cambiar de página, con lo que dice el modelo y el EV; los jugadores
que ya apostaste quedan marcados. Se guarda la proyección y la probabilidad del
modelo para medir después si seguirlo deja ganancia.

Usa Firebase con cuenta propia (correo y contraseña, o Google); mientras no esté configurado, guarda en el
navegador. Los pasos están en [`docs/FIREBASE.md`](docs/FIREBASE.md).

---

## Agregar una jornada (Luis)

```bash
pip install -r scripts/requirements.txt       # solo la primera vez
python scripts/excel_to_json.py ~/Descargas/PROYECCIONES_11112026.xlsx
```

El script:

1. Lee la hoja `DASHBOARD` del Excel (o la primera, si no existe).
2. Encuentra solo las columnas `PROY <STAT>` y `LINEA <STAT>`, así que agregar
   `PROY REBOTES` al Excel basta para que aparezcan los rebotes en la página.
3. Descarta a quien no juega (`ESTADO = NO JUEGA` o sin rival).
4. Escribe `data/2026-11-11.json` y actualiza `data/index.json`.

La fecha sale del nombre del archivo. Si el nombre no la trae, pásala a mano:

```bash
python scripts/excel_to_json.py proyecciones.xlsx --gameday 2026-11-12
```

Nombres de columna que ya entiende, en español o en inglés: `PROY PTS`,
`PROY PUNTOS`, `PROY REBOTES`, `PROY REB`, `PROY ASISTENCIAS`, `PROY ROBOS`,
`PROY BLOQUEOS`, `PROY TRIPLES`, `PROY PERDIDAS`, más su `LINEA` equivalente.

---

## Agregar una estadística nueva (Luis)

1. Agrega la columna `PROY <STAT>` en tu Excel.
2. Corre el convertidor.
3. Listo: la pestaña aparece sola.

Si la estadística es nueva de verdad (no está en la tabla de `SCHEMA.md`), la
página la muestra en gris con su clave en mayúsculas. Para darle nombre y color,
Edgardo agrega una línea en `assets/js/stats.js`. Eso se pide por issue.

---

## Actualización diaria automática

Cada día a las 2:00 PM (hora de Mazatlán) corre una tarea programada de Claude:

1. Busca los partidos del día y el reporte oficial de lesiones de la NBA.
2. Escribe `estados/AAAA-MM-DD.json` (formato en [`estados/README.md`](estados/README.md)).
3. Corre `scripts/actualiza_jornada.py`, que pone el calendario y los estados en
   `modelo/Modelo_Proyecciones_NBA_V10.xlsx`, recalcula y genera `data/AAAA-MM-DD.json`.
4. Abre un pull request y lo fusiona a `main`, así que la página se actualiza sola.

Si un día no hay partidos, no hace nada.

**El modelo base es `modelo/Modelo_Proyecciones_NBA_V10.xlsx`.** La tarea solo
cambia CALENDARIO y la columna ESTADO de JUGADORES. Para actualizar las
estadísticas de temporada, reemplaza ese archivo con tu versión nueva desde Excel
o Google Sheets (Archivo → Descargar → .xlsx), con el mismo nombre.

Las proyecciones se recalculan con `scripts/modelo_v10.py`, una réplica en
Python de las fórmulas del Excel, porque el Excel usa XLOOKUP. Si cambias las
fórmulas, la réplica tiene que cambiar también. Para comprobar que sigue
cuadrando, abre el modelo en Google Sheets, descárgalo ya recalculado y corre:

```bash
python scripts/modelo_v10.py --validar modelo_recalculado.xlsx
```

Debe decir `distintos: 0`.

---

## Publicar en GitHub Pages

En el repositorio: **Settings → Pages → Source: Deploy from a branch →
Branch: `main` / `root` → Save**.

En uno o dos minutos queda en
`https://yayir17.github.io/NBA-PROJETIONS/`. Cada vez que subamos un
cambio a `main` se actualiza solo. Ese enlace sirve en el celular sin instalar
nada.

---

## Cómo trabajamos

Está en [`CONTRIBUTING.md`](CONTRIBUTING.md): ramas, pull requests y qué revisar
antes de subir.

---

## Aviso

Las proyecciones son estimaciones y la probabilidad que calcula la página es un
modelo simple, no una garantía. Esto no es asesoría financiera. Solo para
mayores de edad: apuesta únicamente lo que puedas perder.
