/* Portada de la jornada. Dueño: Edgardo.
   Arriba de los partidos: el jugador con más puntos proyectados y los líderes
   de cada estadística.
   Todo sale del JSON de la jornada; lo que falte (por ejemplo "recent" en las
   jornadas viejas) simplemente no se pinta.
   Se carga DESPUÉS de app.js (usa S, render y sus ayudas) y define barrasMini,
   que usa la tarjeta de cada jugador. */

const MIN_JUEGOS_RACHA = 3;   // con menos partidos el promedio no dice nada

/* ---------- Datos derivados ---------- */

/** Últimos partidos con esa estadística, del más viejo al más reciente. */
const ultimosDe = (p, clave) => (p.recent || []).filter((g) => typeof g[clave] === 'number').slice(0, 5).reverse();

const promedioDe = (juegos, clave) => juegos.reduce((n, g) => n + g[clave], 0) / juegos.length;

const lideresDe = (datos, clave, cuantos) => datos.players
  .filter((p) => typeof p.proj[clave] === 'number')
  .sort((a, b) => b.proj[clave] - a.proj[clave])
  .slice(0, cuantos);

/* ---------- Piezas ---------- */

/** "los Warriors", pero "el Heat". */
const conArticulo = (eq) => `${['MIA', 'OKC', 'ORL', 'UTA'].includes(eq) ? 'el' : 'los'} ${apodoEquipo(eq)}`;

/** Barras chicas de los últimos partidos. La raya es la línea a jugar; si no hay, la proyección. */
function barrasMini(p, clave) {
  const juegos = ultimosDe(p, clave);
  const suLinea = linea(p, clave);
  const raya = suLinea ?? p.proj[clave];
  if (!juegos.length || typeof raya !== 'number') return '';
  const tope = Math.max(raya, ...juegos.map((g) => g[clave])) || 1;
  const alto = (v) => `${Math.max(4, (v / tope) * 100).toFixed(1)}%`;
  const pasados = juegos.filter((g) => g[clave] > raya).length;
  const cuantos = `<b>${pasados} de ${juegos.length}</b>`;
  const detalle = `${statInfo(clave).nombre} en sus últimos ${juegos.length}: ${juegos.map((g) => g[clave]).join(', ')}`;
  return `
    <span class="mini" role="img" aria-label="${esc(detalle)}" title="${esc(detalle)}">
      ${juegos.map((g) => `<i class="${g[clave] > raya ? 'paso' : ''}" style="height:${alto(g[clave])}"></i>`).join('')}
      <span class="mini-raya" style="bottom:${((raya / tope) * 100).toFixed(1)}%"></span>
    </span>
    <p class="mini-txt">${suLinea !== undefined
    ? `Pasó ${suLinea} ${esc(statInfo(clave).label)} en ${cuantos}`
    : `Sin línea. Pasó su proyección (${fmt(raya)} ${esc(statInfo(clave).label)}) en ${cuantos}`}</p>`;
}

function graficaPrincipal(p) {
  const juegos = ultimosDe(p, 'pts');
  if (!juegos.length) return '';
  const tope = Math.max(p.proj.pts, ...juegos.map((g) => g.pts)) || 1;
  const barra = (valor, pie, hoy = false) => `
    <li class="${hoy ? 'hoy' : ''}">
      <b>${hoy ? fmt(valor) : valor}</b>
      <i style="height:${((valor / tope) * 100).toFixed(1)}%"></i>
      <span>${esc(pie)}</span>
    </li>`;
  return `
    <figure class="po-graf">
      <figcaption>Puntos en sus últimos ${juegos.length} partidos y la proyección</figcaption>
      <ol>${juegos.map((g) => barra(g.pts, g.opp)).join('')}${barra(p.proj.pts, 'Proy.', true)}</ol>
    </figure>`;
}

function heroe(datos) {
  const [p] = lideresDe(datos, 'pts', 1);
  if (!p) return '';
  const partidos = partidosDe(datos);
  const juegos = ultimosDe(p, 'pts');
  const dia = new Date(`${datos.gameday}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  const promedio = juegos.length >= MIN_JUEGOS_RACHA
    ? ` Viene promediando ${fmt(promedioDe(juegos, 'pts'))} en sus últimos ${juegos.length}.` : '';
  return `
    <div class="po-heroe" style="--c1:${coloresEquipo(p.team)[0]}">
      <div class="po-in">
        ${imagenJugador(p, true)}
        <div class="po-txt">
          <p class="po-dia">${esc(dia[0].toUpperCase() + dia.slice(1))}</p>
          <h1 style="--largo:${Math.max(...p.name.split(/[ -]/).map((x) => x.length))}">${esc(p.name)}</h1>
          <p class="po-frase"><strong>${fmt(p.proj.pts)} puntos</strong> proyectados contra ${esc(conArticulo(p.opponent))}, la cifra más alta de la jornada.${promedio}</p>
          <button type="button" class="po-ver" data-ir="${esc(p.id)}">Ver su partido</button>
        </div>
        ${graficaPrincipal(p)}
      </div>
      <nav class="po-juegos" aria-label="Ir a un partido">
        <div>${partidos.map((m) => `
          <button type="button" data-ir-partido="${esc(m.id)}">
            ${m.equipos.map((eq) => esc(apodoEquipo(eq))).join('<span> vs </span>')}
          </button>`).join('')}</div>
      </nav>
    </div>`;
}

function lideres(datos) {
  const columna = (clave) => {
    const [uno, ...resto] = lideresDe(datos, clave, 4);
    if (!uno) return '';
    return `
      <section class="li-col">
        <h3>${esc(statInfo(clave).nombre)}</h3>
        <button type="button" class="li-uno" data-ir="${esc(uno.id)}" style="--c1:${coloresEquipo(uno.team)[0]}">
          <b>${fmt(uno.proj[clave])}</b>
          ${imagenJugador(uno)}
          <span>${esc(uno.name)}<small>${esc(uno.team)} vs ${esc(uno.opponent)}</small></span>
        </button>
        ${resto.map((p) => `
          <button type="button" class="li-fila" data-ir="${esc(p.id)}">
            <span>${esc(p.name)} <small>${esc(p.team)}</small></span><b>${fmt(p.proj[clave])}</b>
          </button>`).join('')}
      </section>`;
  };
  return `
    <section class="po-lideres">
      <div class="po-in">
        <h2>Los más altos de la jornada</h2>
        <div class="li-cols">${datos.stats.filter((k) => k !== 'ra').map(columna).join('')}</div>
      </div>
    </section>`;
}

/* ---------- Eventos ---------- */

const caidaSuave = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** Baja a un partido o, si se pide, a un jugador de ese partido. */
function irA(idPart, idJugador) {
  const jugador = idJugador && document.getElementById(`jug-${idJugador}`);
  const destino = jugador || document.getElementById(`partido-${idPart}`);
  if (!destino) return;
  destino.scrollIntoView({ behavior: caidaSuave(), block: jugador ? 'center' : 'start' });
  if (!jugador) return;
  jugador.classList.add('llego');
  jugador.focus({ preventScroll: true });
}

$('portada').addEventListener('click', (e) => {
  const aPartido = e.target.closest('[data-ir-partido]');
  if (aPartido) { irA(aPartido.dataset.irPartido); return; }
  const aJugador = e.target.closest('[data-ir]');
  const p = aJugador && S.datos.players.find((x) => x.id === aJugador.dataset.ir);
  if (p) irA(idPartido(p.team, p.opponent), p.id);
});

window.addEventListener('jornada-cargada', (e) => {
  const datos = e.detail;
  $('portada').innerHTML = heroe(datos) + lideres(datos);
});

/* Desde Tendencias se llega con index.html#2026-12-22/rj-barrett: app.js abre esa
   jornada y aquí se baja al jugador, una sola vez. */
window.addEventListener('jornada-lista', () => {
  const p = S.datos.players.find((x) => x.id === location.hash.split('/')[1]);
  if (p) irA(idPartido(p.team, p.opponent), p.id);
}, { once: true });
