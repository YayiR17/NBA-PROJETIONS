/* Portada de la jornada. Dueño: Edgardo.
   Arriba de los partidos: el jugador con más puntos proyectados, los líderes de
   cada estadística y quién sale más lejos de lo que viene promediando.
   Todo sale del JSON de la jornada; lo que falte (por ejemplo "recent" en las
   jornadas viejas) simplemente no se pinta.
   Se carga DESPUÉS de app.js (usa S, render y sus ayudas) y define barrasMini,
   que usa la tarjeta de cada jugador. */

const MIN_JUEGOS_RACHA = 3;   // con menos partidos el promedio no dice nada
const MIN_MINUTOS_RACHA = 20; // fuera quienes casi no juegan
const FILAS_RACHA = 4;

/* ---------- Datos derivados ---------- */

/** Últimos partidos con esa estadística, del más viejo al más reciente. */
const ultimosDe = (p, clave) => (p.recent || []).filter((g) => typeof g[clave] === 'number').slice(0, 5).reverse();

const promedioDe = (juegos, clave) => juegos.reduce((n, g) => n + g[clave], 0) / juegos.length;

const lideresDe = (datos, clave, cuantos) => datos.players
  .filter((p) => typeof p.proj[clave] === 'number')
  .sort((a, b) => b.proj[clave] - a.proj[clave])
  .slice(0, cuantos);

/** Diferencia entre los puntos proyectados y el promedio reciente. */
function rachasDe(datos) {
  const filas = datos.players
    .filter((p) => typeof p.proj.pts === 'number' && (p.minutes ?? 0) >= MIN_MINUTOS_RACHA)
    .map((p) => ({ p, juegos: ultimosDe(p, 'pts') }))
    .filter((f) => f.juegos.length >= MIN_JUEGOS_RACHA)
    .map(({ p, juegos }) => {
      const promedio = promedioDe(juegos, 'pts');
      return { p, promedio, dif: p.proj.pts - promedio };
    })
    .sort((a, b) => b.dif - a.dif);
  return {
    arriba: filas.filter((f) => f.dif >= 0.5).slice(0, FILAS_RACHA),
    abajo: filas.filter((f) => f.dif <= -0.5).reverse().slice(0, FILAS_RACHA),
  };
}

/* ---------- Piezas ---------- */

/** "los Warriors", pero "el Heat". */
const conArticulo = (eq) => `${['MIA', 'OKC', 'ORL', 'UTA'].includes(eq) ? 'el' : 'los'} ${apodoEquipo(eq)}`;

/** Barras chicas de los últimos partidos; la raya es la proyección de hoy. */
function barrasMini(p, clave = 'pts') {
  const juegos = ultimosDe(p, clave);
  const proy = p.proj[clave];
  if (!juegos.length || typeof proy !== 'number') return '';
  const tope = Math.max(proy, ...juegos.map((g) => g[clave])) || 1;
  const alto = (v) => `${Math.max(4, (v / tope) * 100).toFixed(1)}%`;
  const texto = `${statInfo(clave).nombre} en sus últimos ${juegos.length}: ${juegos.map((g) => g[clave]).join(', ')}`;
  return `
    <span class="mini" role="img" aria-label="${esc(texto)}" title="${esc(texto)}">
      ${juegos.map((g) => `<i class="${g[clave] > proy ? 'paso' : ''}" style="height:${alto(g[clave])}"></i>`).join('')}
      <span class="mini-raya" style="bottom:${((proy / tope) * 100).toFixed(1)}%"></span>
    </span>`;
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
        <div class="po-txt">
          <p class="po-dia">${esc(dia[0].toUpperCase() + dia.slice(1))}</p>
          <h1>${esc(p.name)}</h1>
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
        <div class="li-cols">${datos.stats.map(columna).join('')}</div>
      </div>
    </section>`;
}

function rachas(datos) {
  const { arriba, abajo } = rachasDe(datos);
  if (!arriba.length && !abajo.length) return '';
  const tope = Math.max(...[...arriba, ...abajo].flatMap((f) => [f.promedio, f.p.proj.pts])) * 1.04;
  const pos = (v) => `${((v / tope) * 100).toFixed(1)}%`;
  const fila = ({ p, promedio, dif }) => `
    <button type="button" class="ra-fila" data-ir="${esc(p.id)}"
      style="--de:${pos(promedio)};--a:${pos(p.proj.pts)};--ini:${pos(Math.min(promedio, p.proj.pts))};--largo:${pos(Math.abs(dif))}">
      <span class="ra-nom">${esc(p.name)} <small>${esc(p.team)} vs ${esc(p.opponent)}</small></span>
      <b class="ra-dif">${dif > 0 ? '+' : '−'}${fmt(Math.abs(dif))}</b>
      <span class="ra-via" aria-hidden="true"><i class="ra-tramo"></i><i class="ra-prom"></i><i class="ra-hoy"></i></span>
      <span class="ra-num">Promedia ${fmt(promedio)}, proyecta ${fmt(p.proj.pts)}</span>
    </button>`;
  const lado = (titulo, filas) => (filas.length ? `<div><h3>${titulo}</h3>${filas.map(fila).join('')}</div>` : '');
  return `
    <section class="po-rachas">
      <div class="po-in">
        <h2>Lejos de lo que vienen haciendo</h2>
        <p class="po-nota">Puntos proyectados contra el promedio de sus últimos partidos. Una diferencia grande puede ser una oportunidad o un error del modelo, así que revisa minutos y lesiones.
          <span class="ra-clave"><i class="ra-prom"></i> promedio reciente <i class="ra-hoy"></i> proyección</span></p>
        <div class="ra-cols">${lado('El modelo espera más', arriba)}${lado('El modelo espera menos', abajo)}</div>
      </div>
    </section>`;
}

/* ---------- Eventos ---------- */

const caidaSuave = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

function irA(idPart, idJugador) {
  S.partido = idPart;
  render();
  const destino = (idJugador && document.getElementById(`jug-${idJugador}`)) || $('app');
  destino.scrollIntoView({ behavior: caidaSuave(), block: idJugador ? 'center' : 'start' });
  if (!idJugador) return;
  destino.classList.add('llego');
  destino.focus({ preventScroll: true });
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
  $('portada').innerHTML = heroe(datos) + lideres(datos) + rachas(datos);
});
