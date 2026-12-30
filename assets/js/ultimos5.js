/* Página "Últimos 5".
   Cada quien elige hasta 5 jugadores de la jornada. Por jugador se muestra su
   proyección, la línea que escribió (la misma que en Partidos), cuántas veces la
   superó en sus últimos partidos y el error promedio del modelo con él.
   Los partidos vienen en el JSON de la jornada (campo "recent" de cada jugador). */

import { almacen, alCambiar, iniciarAlmacen, leerUltimos5, guardarUltimos5, MAX_ULTIMOS5 } from './almacen.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uno = (x) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(1) : '–');
const quitarAcentos = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const S = {
  datos: null,
  lineas: {},       // { idJugador: { pts: 27.5 } }, compartidas con Partidos
  elegidos: [],     // ids de jugador
  donde: null,      // 'cuenta' | 'navegador'
  q: '',
  cargoSeleccion: false,
};

const jugador = (id) => S.datos?.players.find((p) => p.id === id);
const lineaDe = (p, k) => S.lineas[p.id]?.[k] ?? p.lines?.[k];

function guardaLinea(p, k, valor) {
  const v = Number(valor);
  S.lineas[p.id] = { ...(S.lineas[p.id] || {}) };
  if (Number.isFinite(v) && v > 0) S.lineas[p.id][k] = Math.round(v * 2) / 2;
  else delete S.lineas[p.id][k];
  Datos.lineas.guardar(S.datos.gameday, S.lineas);
}

/* ---------- Selección ---------- */

function pintaDonde() {
  if (!almacen.listo) {
    $('donde').textContent = S.donde === 'navegador' ? 'Tu selección se guarda en este navegador.' : '';
    return;
  }
  if (S.donde === 'cuenta' || (almacen.usuario && Array.isArray(almacen.usuario.ultimos5))) {
    $('donde').textContent = `Tu selección se guarda en tu cuenta${almacen.usuario?.nombre ? ` (${almacen.usuario.nombre})` : ''}.`;
  } else if (almacen.usuario) {
    $('donde').textContent = 'Tu selección se guarda en este navegador.';
  } else {
    $('donde').innerHTML = 'Tu selección se guarda en este navegador. <a href="apuestas.html">Entra con tu cuenta</a> para tenerla en todos tus dispositivos.';
  }
}

async function cambiaSeleccion(lista) {
  S.elegidos = lista.slice(0, MAX_ULTIMOS5);
  render();
  S.donde = await guardarUltimos5(S.elegidos);
  pintaDonde();
}

function pintaEleccion() {
  $('cuenta').textContent = `${S.elegidos.length}/${MAX_ULTIMOS5}`;
  $('elegidos').innerHTML = S.elegidos.length
    ? S.elegidos.map((id) => {
        const p = jugador(id);
        const nombre = p ? p.name : id.replace(/-/g, ' ');
        return `<span class="u5-elegido ${p ? '' : 'fuera'}">${p ? imagenJugador(p) : ''}<span>${esc(nombre)}</span>
          <button type="button" data-quitar="${esc(id)}" aria-label="Quitar ${esc(nombre)}">×</button></span>`;
      }).join('')
    : '';

  const lleno = S.elegidos.length >= MAX_ULTIMOS5;
  $('buscar').disabled = lleno;
  $('buscar').placeholder = lleno ? 'Ya tienes 5: quita uno para cambiarlo' : 'Busca un jugador o equipo de la jornada';
  const q = quitarAcentos(S.q.trim());
  if (!q || lleno || !S.datos) { $('sugerencias').innerHTML = ''; return; }
  const opciones = S.datos.players
    .filter((p) => !S.elegidos.includes(p.id))
    .filter((p) => [p.name, p.team, nombreEquipo(p.team)].some((v) => quitarAcentos(v).includes(q)))
    .sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))
    .slice(0, 8);
  $('sugerencias').innerHTML = opciones.length
    ? opciones.map((p) => `<button type="button" class="u5-sug" data-agregar="${esc(p.id)}">
        <b>${esc(p.name)}</b><span>${esc(p.team)} vs ${esc(p.opponent)} · ${uno(p.minutes)} min</span></button>`).join('')
    : '<p class="dim">Nadie de la jornada coincide.</p>';
}

/* ---------- Tarjetas ---------- */

/** Doble doble y triple doble: sin línea, solo cuántas veces lo hizo y la probabilidad. */
function filaSiNo(p, k) {
  const prob = p.proj[k];
  const juegos = (p.recent || []).filter((g) => typeof g[k] === 'number');
  const veces = juegos.filter((g) => g[k]).length;
  if (prob === undefined || (prob < 0.01 && !veces)) return '';
  const info = statInfo(k);
  return `<p class="u5-sino"><b>${esc(info.nombre)}</b> ${juegos.length ? `${veces} de ${juegos.length}` : 'sin partidos guardados'}, modelo ${enPorciento(prob)}</p>`;
}

// «@MIN» es de visita
const esAfuera = (g) => String(g.opp).startsWith('@');
const sinArroba = (t) => String(t ?? '').replace('@', '');

/** Barras de sus últimos partidos, del más viejo al más nuevo, con la línea cruzando.
    Llena: superó la línea. Clara: no. */
function barras(p, k, l) {
  const juegos = (p.recent || []).filter((g) => typeof g[k] === 'number').slice().reverse();
  if (!juegos.length) return '<p class="u5-nada">Sin partidos guardados</p>';
  const tope = Math.max(l ?? 0, ...juegos.map((g) => g[k])) || 1;
  return `
    <div class="u5-barras" role="img" aria-label="${juegos.map((g) => `${g[k]} contra ${esc(sinArroba(g.opp))}`).join(', ')}">
      <div class="u5-zona">${juegos.map((g) => `<i class="${l === undefined || g[k] > l ? 'paso' : ''}" style="height:${(g[k] / tope * 100).toFixed(1)}%"></i>`).join('')}
        ${l === undefined ? '' : `<em style="bottom:${(l / tope * 100).toFixed(1)}%"></em>`}</div>
      <div class="u5-rivales">${juegos.map((g) => `<span><b>${g[k]}</b>${esc(sinArroba(g.opp))}</span>`).join('')}</div>
    </div>`;
}

function filaStat(p, k) {
  const proy = p.proj[k];
  if (proy === undefined) return '';
  const info = statInfo(k);
  const l = lineaDe(p, k);
  const juegos = (p.recent || []).filter((g) => typeof g[k] === 'number');
  let supero = '<b class="falta">Ponle línea</b>';
  let lado = '';
  if (l !== undefined) {
    if (juegos.length) supero = `<b>${juegos.filter((g) => g[k] > l).length} de ${juegos.length}</b> <small>arriba de ${l}</small>`;
    lado = Apuesta.regla(proy, l, S.datos.thresholds[k] ?? 1).lado;
  }
  return `
    <section class="u5-stat">
      <h3>${info.nombre}</h3>
      <p class="u5-supero">${supero}</p>
      ${barras(p, k, l)}
      <div class="u5-paso">
        <button type="button" data-paso="-0.5" data-id="${esc(p.id)}" data-k="${k}" aria-label="Bajar línea de ${info.nombre}">−</button>
        <input type="number" inputmode="decimal" step="0.5" min="0" value="${l ?? ''}" placeholder="línea"
          data-linea="${esc(p.id)}" data-k="${k}" aria-label="Línea de ${info.nombre} de ${esc(p.name)}">
        <button type="button" data-paso="0.5" data-id="${esc(p.id)}" data-k="${k}" aria-label="Subir línea de ${info.nombre}">+</button>
      </div>
      <p class="u5-modelo">Modelo ${uno(proy)}${lado ? ` <span class="u5-rec ${lado === 'NO BET' ? '' : 'over'}">${lado}</span>` : ''}</p>
    </section>`;
}

const fechaDe = (f) => String(f || '').split('-').reverse().join('/');

function listaJuegos(p) {
  const juegos = p.recent || [];
  if (!juegos.length) return '<p class="dim">Aún no hay partidos guardados de este jugador.</p>';
  return `<ul class="u5-juegos">${juegos.map((g) => `<li><span>${esc(fechaDe(g.date))}</span><span>${esAfuera(g) ? 'en' : 'vs'} ${esc(sinArroba(g.opp))}</span><span>${Math.round(g.min)} min</span></li>`).join('')}</ul>`;
}

function tarjeta(id) {
  const p = jugador(id);
  if (!p) {
    return `<article class="u5-card fuera"><h2>${esc(id.replace(/-/g, ' '))}</h2>
      <p class="dim">No juega en esta jornada (o está fuera por lesión).</p>
      <button type="button" class="btn" data-quitar="${esc(id)}">Quitar de mis jugadores</button></article>`;
  }
  const err = p.model_error
    ? `El modelo se ha equivocado por ${uno(p.model_error.pts)} puntos en promedio con él (${p.model_error.n} ${p.model_error.n === 1 ? 'jornada' : 'jornadas'}).`
    : 'El error del modelo con él aún no está medido.';
  return `
    <article class="u5-card" style="--c1:${coloresEquipo(p.team)[0]}">
      <header class="u5-card-cab">
        ${imagenJugador(p, true)}
        <div><h2>${esc(p.name)}</h2><p>${esc(nombreEquipo(p.team))} vs ${esc(p.opponent)}</p><p>${uno(p.minutes)} min proyectados${p.b2b ? ', segundo día seguido' : ''}</p></div>
      </header>
      <div class="u5-stats">${S.datos.stats.map((k) => filaStat(p, k)).join('')}</div>
      <footer class="u5-pie">
        ${S.datos.siNo.map((k) => filaSiNo(p, k)).join('')}
        ${listaJuegos(p)}
        <p class="dim">${err}</p>
      </footer>
    </article>`;
}

/** Con lugar libre, los de más puntos proyectados para elegirlos de un toque. */
function sugeridos() {
  if (S.elegidos.length >= MAX_ULTIMOS5) return '';
  const lista = S.datos.players.filter((p) => !S.elegidos.includes(p.id) && p.recent?.length)
    .sort((a, b) => (b.proj.pts ?? 0) - (a.proj.pts ?? 0)).slice(0, S.elegidos.length ? 6 : 12);
  if (!lista.length) return '';
  return `
    <section class="u5-suger">
      <h2>${S.elegidos.length ? 'Agrega a otro' : 'Empieza con uno de estos'}</h2>
      <div>${lista.map((p) => `
        <button type="button" data-agregar="${esc(p.id)}" style="--c1:${coloresEquipo(p.team)[0]}">
          <span class="u5-foto">${imagenJugador(p, true)}</span><b>${esc(p.name)}</b><small>${esc(p.team)} vs ${esc(p.opponent)}, ${uno(p.proj.pts)} pts</small>
        </button>`).join('')}</div>
    </section>`;
}

function render() {
  pintaEleccion();
  if (!S.datos) return;
  const f = document.activeElement?.dataset || {}; // para no perder el foco al mover una línea
  $('tarjetas').innerHTML = S.elegidos.map(tarjeta).join('') + sugeridos();
  const de = (attr, id) => $('tarjetas').querySelector(`[data-${attr}][data-k="${f.k}"][data-${attr === 'paso' ? 'id' : 'linea'}="${CSS.escape(id)}"]${attr === 'paso' ? `[data-paso="${f.paso}"]` : ''}`);
  if (f.paso) de('paso', f.id)?.focus({ preventScroll: true });
  else if (f.linea) de('linea', f.linea)?.focus({ preventScroll: true });
}

/* ---------- Eventos ---------- */

$('buscar').addEventListener('input', (e) => { S.q = e.target.value; pintaEleccion(); });

document.addEventListener('click', (e) => {
  const agregar = e.target.closest('[data-agregar]');
  if (agregar) {
    S.q = ''; $('buscar').value = '';
    const desdeBuscador = !!agregar.closest('#sugerencias');
    cambiaSeleccion([...S.elegidos, agregar.dataset.agregar]);
    if (desdeBuscador) $('buscar').focus();
    else document.querySelector('.u5-card:last-of-type')?.scrollIntoView({ block: 'start' });
    return;
  }
  const quitar = e.target.closest('[data-quitar]');
  if (quitar) { cambiaSeleccion(S.elegidos.filter((id) => id !== quitar.dataset.quitar)); return; }
  const paso = e.target.closest('[data-paso]');
  if (paso) {
    const p = jugador(paso.dataset.id);
    if (!p) return;
    const k = paso.dataset.k;
    const actual = lineaDe(p, k);
    // Sin línea, el primer toque propone la .5 más cercana a la proyección (como las del casino).
    const nueva = actual === undefined ? Math.floor(p.proj[k] ?? 0) + 0.5 : actual + Number(paso.dataset.paso);
    guardaLinea(p, k, Math.max(0.5, nueva));
    render();
  }
});

document.addEventListener('change', (e) => {
  const input = e.target.closest('[data-linea]');
  if (!input) return;
  const p = jugador(input.dataset.linea);
  if (!p) return;
  guardaLinea(p, input.dataset.k, input.value);
  render();
});

$('gameday').addEventListener('change', (e) => cargaJornada(e.target.value));

/* ---------- Arranque ---------- */

async function cargaJornada(fecha) {
  try {
    S.datos = await Datos.jornada(fecha);
  } catch (err) {
    $('aviso').classList.remove('hidden');
    $('aviso').innerHTML = `<h2>No pude leer esa jornada</h2><p class="dim">${esc(err.message)}</p>`;
    return;
  }
  $('aviso').classList.add('hidden');
  S.lineas = Datos.lineas.leer(S.datos.gameday);
  render();
}

alCambiar(() => {
  if (!almacen.listo) return;
  if (!S.cargoSeleccion || almacen.usuario?.uid !== S.uidCargado) {
    S.elegidos = leerUltimos5();
    S.cargoSeleccion = true;
    S.uidCargado = almacen.usuario?.uid;
    render();
  }
  pintaDonde();
});

(async function inicia() {
  const jornadas = await Datos.jornadas();
  if (!jornadas.length) {
    $('aviso').classList.remove('hidden');
    $('aviso').innerHTML = '<h2>Todavía no hay proyecciones</h2>';
    return;
  }
  $('gameday').innerHTML = jornadas.map((f) => `<option value="${f}">${f}</option>`).join('');
  await cargaJornada(jornadas[0]);
  iniciarAlmacen().catch((err) => {
    console.error('No se pudo iniciar la sesión:', err);
    S.elegidos = leerUltimos5(); // sin conexión a Firebase: lo guardado en este navegador
    S.cargoSeleccion = true;
    render();
    $('donde').textContent = 'Tu selección se guarda en este navegador.';
  });
})();
