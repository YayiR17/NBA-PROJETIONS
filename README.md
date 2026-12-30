# NBA Player Projections Hub

Dashboard de proyecciones de jugadores de la NBA por jornada, con comparación
contra las líneas del casino. Proyecto de dos: **Luis** (proyecciones y datos) y
**Edgardo** (diseño y página).

La página son archivos estáticos que leen los JSON de `data/`. Las apuestas se
guardan en Firebase, y lo único con servidor es el Analista (`docs/ANALISTA.md`).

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
| `assets/css/revista.css` | Edgardo | Diseño "Revista", el que se ve hoy (se carga al final, encima de los demás) |
| `assets/js/app.js` | Edgardo | Interfaz: tablas, filtros, gráfico |
| `assets/js/stats.js` | Edgardo | Nombre y color de cada estadística |
| `assets/js/data.js` | Los dos | Carga y validación de los JSON |
| `assets/js/betting.js` | Los dos | Reglas de apuesta y probabilidad |
| `apuestas.html` | Edgardo | Página "Mis apuestas" |
| `assets/js/registro.js` | Edgardo | Registro, calendario de P&L y análisis |
| `assets/js/almacen.js` | Edgardo | Guardado de apuestas (Firebase o navegador), compartido por las dos páginas |
| `assets/js/top10.js` y `scripts/top10.js` | Edgardo | Top 10 del modelo y su historial |
| `analista.html`, `assets/js/analista*.js`, `worker/`, `wrangler.toml` | Edgardo | Analista: chat con IA que analiza y anota apuestas (ver `docs/ANALISTA.md`) |
| `assets/js/boleto.js` | Edgardo | Boleto: junta selecciones y las registra como simples o parlays |
| `assets/js/parlay.js` | Edgardo | Cuentas, resultado y edición de los parlays |
| `assets/js/ventana.js` | Edgardo | Piezas comunes de las ventanas de apuesta |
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
dos plantillas. Tocar una estadística de un jugador, o un mercado del partido, la
guarda en **Mi boleto** (barra de abajo) sin abrir nada. Las selecciones se quedan
ahí hasta que decides: en el boleto se escribe línea y momio, se ve lo que dice el
modelo y el EV, y se elige para cada una si va **simple**, en un **parlay** o en
ambos (caben varios parlays). Todo se registra junto; lo que no se elige se queda. Se guarda la proyección y la probabilidad del
modelo para medir después si seguirlo deja ganancia.

**Parlays:** props, ganador, hándicaps y totales en una sola apuesta (`mercado: "Parlay"`, con la lista en `selecciones`). El momio se
calcula multiplicando, o se escribe el total de la casa. Un parlay puede llevar
selecciones de otros deportes, escritas a mano (`deporte: "Otro"`): solo texto,
fecha y momio, y no entran al análisis. Cada selección se marca
ganada, perdida o anulada, y de ahí sale el resultado del parlay; las anuladas se
descuentan del momio. El EV se calcula únicamente cuando todas las selecciones son de
partidos distintos y tienen probabilidad: las de un mismo partido no son
independientes y multiplicarlas daría un EV falso.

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

**El modelo vive en Google Sheets, privado:** `Modelo_Proyecciones_NBA_V10_FINAL`,
en el Drive de Luis. No está en este repositorio; aquí solo se publican las
proyecciones de cada día.

Cada día a la 1:39 PM (hora de Mazatlán) corre una tarea programada de Claude
con los conectores de Google Sheets y GitHub:

1. Busca los partidos del día y el reporte oficial de lesiones de la NBA.
2. En la hoja, escribe los partidos en **CALENDARIO** y las bajas en **BAJAS**
   (equipo y jugador). La columna ESTADO de JUGADORES es una fórmula: queda OUT
   quien esté en BAJAS con su mismo equipo, y ACTIVO todos los demás.
3. Google Sheets recalcula con las fórmulas reales del modelo.
4. Lee la hoja **EXPORT** (solo los jugadores con partido) y sus totales de
   control, y corre `scripts/jornada_desde_hoja.py`, que comprueba que se copió
   completo y genera `data/AAAA-MM-DD.json`.
5. Guarda el registro del día en `estados/AAAA-MM-DD.json`, abre un pull request
   y lo fusiona a `main`. La página se actualiza sola.

Si un día no hay partidos, no hace nada.

**Hojas que usa la automatización (no las borres ni les cambies el nombre):**

| Hoja | Qué hace |
|---|---|
| CALENDARIO | `LOCAL`, `VISITANTE` con abreviaturas (`LAL`, `NYK`...). |
| BAJAS | Quién no juega: `EQUIPO`, `JUGADOR`. La columna `EN MODELO` avisa si un nombre no coincide con JUGADORES y, al lado, muestra los nombres del equipo en el modelo. |
| JUGADORES, columna J | Fórmula que lee BAJAS. Para marcar a alguien OUT a mano, agrégalo en BAJAS. |
| EXPORT | Jugadores con partido y totales de control (`PARTIDOS`, `JUGADORES`, `SUMA PTS`, `SUMA AST`, `BAJAS SIN COINCIDENCIA`). |

Puedes cambiar fórmulas, estadísticas y pesos del modelo cuando quieras: la
tarea solo escribe en CALENDARIO y BAJAS, y lee lo que la hoja calcula. Si
cambias las columnas del DASHBOARD, revisa que EXPORT siga tomando nombre,
equipo, posición, rival, minutos, PTS, AST y riesgo.

## Actualización semanal de estadísticas

Cada lunes a las 6:17 AM (hora de Mazatlán) otra tarea programada refresca las
estadísticas base del modelo en Google Sheets. Nadie copia ni pega tablas.

| Hoja del modelo | Fuente | Pestaña que importa | Pestaña que convierte |
|---|---|---|---|
| JUGADORES_PTS (PTS, AST, MIN, POS) | Basketball-Reference, promedios por partido | IMP_BR_JUGADORES | PREP_JUGADORES_PTS |
| USG% | Basketball-Reference, avanzadas | IMP_BR_AVANZADAS | PREP_USG |
| EQUIPOS (NetRtg y ritmo) | Basketball-Reference, ratings + TeamRankings, posesiones por partido | IMP_BR_EQUIPOS, IMP_TR_RITMO | PREP_EQUIPOS |
| DEFENSA POS RAW | Hashtag Basketball, defensa por posición | IMP_DVP | (directo) |

nba.com no permite que Google Sheets lea sus tablas, por eso se usan estas
fuentes. Antes del cambio se compararon contra los datos de nba.com: con los
mismos partidos jugados, PTS y AST coinciden en los 205 jugadores comparables.

La pestaña **ACTUALIZACION** del modelo tiene los controles (jugadores, equipos,
filas de defensa, errores). La tarea solo copia si dicen **SÍ**; si no, avisa qué
falló y no toca los datos.

Ajuste anti-inflación de la V10 (PTS y AST), 23 de diciembre de 2026, en
**PROYECCIONES** columnas O, P, Q, S y T:
- **Defensa del rival a la mitad** (O y P): `1 + (proporción − 1) × 0.5`. Antes se
  aplicaba la proporción completa (NOP contra bases daba ×1.21).
- **Uso por bajas solo con bajas recientes** (Q): solo suma el USG% de los OUT
  que jugaron en los últimos 14 días según RESULTADOS; quien lleva más tiempo
  fuera ya está descontado en el promedio de sus compañeros. Tope 1.10 (antes
  1.18, contando todas las bajas).
- **Promedio + 25% de los factores** (S y T): `base × (1 + 0.25 × (pace × defensa × descanso × bajas − 1))`.
  Con las proyecciones guardadas del 16 al 22 de diciembre, el promedio de
  temporada solo falló menos (5.01 PTS) que la V10 completa (5.49), que se pasaba
  +1.7 PTS en promedio; con 25% de los factores el error fue 5.05. Usar los últimos
  5 o 10 partidos como base salió peor (5.3), por eso la base sigue siendo la
  temporada. La línea del casino no entra en el cálculo.
- Efecto el 23 de diciembre: Shai Gilgeous-Alexander pasa de 44.5 a 32.7 PTS (la
  línea de Playdoit era 32.5) y la suma de PTS de la jornada baja de 2,784 a
  2,558. Contra las líneas de Playdoit del día el sesgo quedó en +0.03 PTS (antes
  +1.43). Revisar MEDICION en 2 a 3 semanas; para revertir, las fórmulas
  anteriores eran:
  - O: `=IFERROR(AVERAGEIFS('DEFENSA POS'!C:C, 'DEFENSA POS'!A:A, C2, 'DEFENSA POS'!B:B, D2)/AVERAGEIFS('DEFENSA POS'!C:C, 'DEFENSA POS'!A:A, C2), 1)` (P igual con la columna H)
  - Q: `=IF(OR(D2="", XLOOKUP(A2, JUGADORES!A:A, JUGADORES!D:D, 0)<18, XLOOKUP(A2, JUGADORES!A:A, JUGADORES!J:J, "")="OUT"), 1, MIN(1.18, 1 + (SUMIFS(JUGADORES!I:I, JUGADORES!B:B, B2, JUGADORES!J:J, "OUT") / SUMIFS(JUGADORES!I:I, JUGADORES!B:B, B2, JUGADORES!J:J, "<>OUT", JUGADORES!D:D, ">=18")) * 0.35))`
  - S: `=IF(OR(D2="", XLOOKUP(A2, JUGADORES!A:A, JUGADORES!J:J, "")="OUT"), 0, G2 * N2 * O2 * R2 * Q2)` (T igual con I2 y P2)

Correcciones aplicadas al modelo el 16 de diciembre de 2026:
- **DEFENSA POS** traduce las abreviaturas de Hashtag (`NY`, `NO`, `SA`, `GS`,
  `PHO`) a las del modelo. Antes, los rivales Knicks, Pelicans, Spurs, Warriors y
  Suns no recibían ajuste de defensa.
- **POS** en JUGADORES: si el jugador no está en GLOSARIO_POSICIONES, se usa la
  posición de Basketball-Reference en vez de "PG".

Al empezar la temporada 2027-28 hay que cambiar `NBA_2027` por `NBA_2028` en
las tres pestañas IMP_BR_ y en la tarea semanal.

---

## V11: rebotes, triples y medición

La V11 vive en pestañas nuevas del modelo (azules) y no cambia la V10:

- **V11**: proyecta PTS, AST, REB y 3PM por jugador. Parte del promedio de la
  temporada y ajusta por bajas (lo que producía cada baja se reparte entre sus
  compañeros activos, el doble a los de su misma posición, contando solo la
  parte que el equipo aún no ha absorbido), defensa rival por posición
  (amortiguada), ritmo, local/visitante, back-to-back y riesgo de paliza.
- **PARAM_V11**: los números ajustables de la V11, con su explicación.
- **EXPORT_V11**: lo que se publica y se guarda, con sus controles en N1:N8.

La página muestra **PTS y AST de la V10** y **REB y 3PM de la V11**
(`scripts/jornada_desde_hoja.py --v11 ...`).

Para medir, la tarea diaria guarda cada día en **RESULTADOS** el box score real
de ayer (Basketball-Reference, pestaña IMP_BR_RESULTADOS) y en **HISTORIAL** las
proyecciones V10 y V11 de hoy. **MEDICION** cruza las dos (resumen en W1:AA7).

## Página Últimos 5

`ultimos5.html`: cada quien elige hasta 5 jugadores de la jornada y ve sus
últimos 5 partidos reales contra la línea que escribe (la misma que en
Partidos), la proyección del modelo y el error promedio del modelo con él.

- La selección se guarda en `usuarios/{uid}.ultimos5` (Firebase). Si la cuenta
  no puede guardarla (por ejemplo, reglas sin publicar), queda en el navegador.
- Los partidos salen de la pestaña **ULTIMOS5** del modelo; la tarea diaria los
  agrega a la jornada con `--ultimos5` (campos `recent` y `model_error`, ver
  `data/SCHEMA.md`).

## Tendencias y retratos

`tendencias.html`: por estadística, los jugadores cuya proyección se aleja más
del promedio de sus últimos partidos (campo `recent`).

Los retratos van en `assets/img/jugadores/<id del jugador>.webp` y su id se
agrega a `assets/js/retratos.js`. Quien no tenga retrato sale con la camiseta
de su equipo.

## Página Top 10

`top10.html`: las 10 jugadas del día con más EV según el modelo (una por jugador)
y el historial de cómo han salido, a 1 unidad cada una.

- `scripts/top10.js` las calcula con la regla de `assets/js/betting.js` y las líneas
  de `data/playdoit/`, y las guarda en `data/top10.json`. Un día ya guardado no se
  recalcula, para que el historial sea lo que se dijo antes del partido.
- El resultado sale del campo `recent` de las jornadas siguientes: llega cuando el
  jugador vuelve a tener partido. Si no jugó, la jugada no cuenta.
- Cloudflare Pages corre el script en cada publicación, así que los resultados se
  ponen al día solos con la jornada diaria.

## Dónde se publica: Cloudflare

El sitio está en **https://proyeccioneshub.luisenriqueruizn08.workers.dev** (Cloudflare Workers con archivos
estáticos, plan gratis: las visitas a la página no se cobran). Cada vez que algo
entra a `main`, incluida la jornada de la tarea diaria, Cloudflare publica solo.
Cuenta de Cloudflare: Luis.

Configuración del proyecto en Cloudflare (Workers & Pages → proyeccioneshub →
Settings → Build):

- Production branch: `main`. Root directory: `/`.
- Build command:

  ```
  rm -rf _sitio && mkdir _sitio && cp -r index.html apuestas.html ultimos5.html tendencias.html top10.html assets data _sitio/ && rm -f _sitio/data/SCHEMA.md && printf '/data/*\n  Cache-Control: no-cache\n' > _sitio/_headers && (node scripts/top10.js _sitio/data/top10.json || echo 'No se pudo actualizar el top 10; se publica el guardado')
  ```

- Deploy command:

  ```
  npx wrangler deploy --name proyeccioneshub --assets ./_sitio --compatibility-date 2026-12-01
  ```

- `wrangler.toml` completa ese comando: agrega el servidor del Analista (`worker/`) y
  copia `analista.html`. No hay que cambiar nada en el panel, solo poner los dos
  secretos de `docs/ANALISTA.md`.
- Domains & Routes: workers.dev de Production encendido; Preview URLs apagado.

Solo se publica la página: los scripts, `estados/` y el resto del repositorio no
se pueden descargar desde el sitio. Si agregas una página `.html` nueva, súmala
al `cp` del comando. El dominio tiene que estar en Firebase (Authentication →
Settings → Authorized domains) para que funcione "Mis apuestas".

Antes se publicaba en Netlify (`proyeccioneshub.netlify.app`), pero el plan gratis cobra 15 créditos por
publicación y solo da 300 al mes (unas 20 publicaciones); `netlify.toml` ahora
cancela sus publicaciones. GitHub Pages
(`https://yayir17.github.io/NBA-PROJETIONS/`) sigue activo, pero algunas redes
de celular bloquean `github.io` con datos móviles.

---

## Cómo trabajamos

Está en [`CONTRIBUTING.md`](CONTRIBUTING.md): ramas, pull requests y qué revisar
antes de subir.

---

## Aviso

Las proyecciones son estimaciones y la probabilidad que calcula la página es un
modelo simple, no una garantía. Esto no es asesoría financiera. Solo para
mayores de edad: apuesta únicamente lo que puedas perder.
