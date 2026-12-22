/* Página "Tendencias". Dueño: Edgardo.
   De cada estadística, los jugadores cuya proyección se aleja más de lo que
   vienen promediando en sus últimos partidos (campo "recent" del JSON). */

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x) => x.toFixed(1);

const MIN_JUEGOS = 3;    // con menos partidos el promedio no dice nada
const MIN_MINUTOS = 20;  // fuera quienes casi no juegan
const FILAS = 8;

const S = { datos: null, stat: 'pts' };

function diferencias(datos, clave) {
  const filas = datos.players
    .filter((p) => typeof p.proj[clave] === 'number' && (p.minutes ?? 0) >= MIN_MINUTOS)
    .map((p) => ({ p, juegos: (p.recent || []).filter((g) => typeof g[clave] === 'number').slice(0, 5) }))
    .filter((f) => f.juegos.length >= MIN_JUEGOS)
    .map(({ p, juegos }) => {
      const promedio = juegos.reduce((n, g) => n + g[clave], 0) / juegos.length;
      return { p, promedio, proy: p.proj[clave], dif: p.proj[clave] - promedio };
    })
    .sort((a, b) => b.dif - a.dif);
  return {
    mas: filas.filter((f) => f.dif >= 0.1).slice(0, FILAS),
    menos: filas.filter((f) => f.dif <= -0.1).reverse().slice(0, FILAS),
  };
}

function fila({ p, promedio, proy, dif }, tope) {
  const pos = (v) => `${((v / tope) * 100).toFixed(1)}%`;
  return `
    <a class="ra-fila" href="index.html#${esc(S.datos.gameday)}/${esc(p.id)}"
      style="--de:${pos(promedio)};--a:${pos(proy)};--ini:${pos(Math.min(promedio, proy))};--largo:${pos(Math.abs(dif))}">
      ${imagenJugador(p)}
      <span class="ra-nom">${esc(p.name)} <small>${esc(p.team)} vs ${esc(p.opponent)}</small></span>
      <b class="ra-dif">${dif > 0 ? '+' : '−'}${fmt(Math.abs(dif))}</b>
      <span class="ra-via" aria-hidden="true"><i class="ra-tramo"></i><i class="ra-prom"></i><i class="ra-hoy"></i></span>
      <span class="ra-num">Promedia ${fmt(promedio)}, proyecta ${fmt(proy)}</span>
    </a>`;
}

function render() {
  const { stats } = S.datos;
  if (!stats.includes(S.stat)) S.stat = stats[0];
  $('stats').innerHTML = stats.map((k) => `
    <button type="button" class="tab ${k === S.stat ? 'on' : ''}" aria-pressed="${k === S.stat}" data-stat="${esc(k)}">${esc(statInfo(k).nombre)}</button>`).join('');

  const { mas, menos } = diferencias(S.datos, S.stat);
  if (!mas.length && !menos.length) {
    $('tendencias').innerHTML = '<p class="card pad dim">Esta jornada no trae los últimos partidos de los jugadores. Elige una más reciente.</p>';
    return;
  }
  const tope = Math.max(...[...mas, ...menos].flatMap((f) => [f.promedio, f.proy])) * 1.04;
  const lado = (titulo, filas) => (filas.length
    ? `<section><h2>${titulo}</h2>${filas.map((f) => fila(f, tope)).join('')}</section>` : '');
  $('tendencias').innerHTML = `<div class="ra-cols">${lado('El modelo espera más', mas)}${lado('El modelo espera menos', menos)}</div>`;
}

/* ---------- Eventos y arranque ---------- */

$('stats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-stat]');
  if (!b) return;
  S.stat = b.dataset.stat;
  render();
  $('stats').querySelector('.on').focus();
});
$('gameday').addEventListener('change', (e) => cargaJornada(e.target.value));

function avisa(texto) {
  $('aviso').classList.toggle('hidden', !texto);
  $('aviso').textContent = texto || '';
}

async function cargaJornada(fecha) {
  try {
    S.datos = await Datos.jornada(fecha);
  } catch (err) {
    avisa(`No pude leer esa jornada: ${err.message}`);
    $('tendencias').innerHTML = '';
    return;
  }
  avisa('');
  render();
}

(async function inicia() {
  const jornadas = await Datos.jornadas();
  if (!jornadas.length) { avisa('Todavía no hay proyecciones.'); return; }
  $('gameday').innerHTML = jornadas.map((f) => `<option value="${f}">${f}</option>`).join('');
  cargaJornada(jornadas[0]);
})();
