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
        return `<span class="u5-elegido ${p ? '' : 'fuera'}">${esc(nombre)}${p ? ` <small>${esc(p.team)}</small>` : ''}
          <button type="button" data-quitar="${esc(id)}" aria-label="Quitar ${esc(nombre)}">×</button></span>`;
      }).join('')
    : '<p class="dim">Todavía no eliges a nadie. Busca abajo.</p>';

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
  return `
    <div class="u5-stat" style="--stat:${info.color}">
      <span class="u5-stat-lbl">${info.label}</span>
      <span class="u5-sino">${esc(info.nombre)}</span>
      <div class="u5-stat-txt"><b>${juegos.length ? `Lo hizo ${veces}/${juegos.length}` : 'Sin partidos guardados'}</b><small>Modelo: ${enPorciento(prob)}</small></div>
    </div>`;
}

function filaStat(p, k) {
  const proy = p.proj[k];
  if (proy === undefined) return '';
  const info = statInfo(k);
  const l = lineaDe(p, k);
  const juegos = (p.recent || []).filter((g) => typeof g[k] === 'number');
  let superoTxt = 'Escribe la línea';
  let rec = '';
  if (l !== undefined) {
    const veces = juegos.filter((g) => g[k] > l).length;
    superoTxt = juegos.length ? `La superó ${veces}/${juegos.length}` : 'Sin partidos guardados';
    const { lado } = Apuesta.regla(proy, l, S.datos.thresholds[k] ?? 1);
    rec = `<span class="u5-rec ${lado === 'OVER' ? 'over' : lado === 'UNDER' ? 'under' : ''}">${lado}</span>`;
  }
  return `
    <div class="u5-stat" style="--stat:${info.color}">
      <span class="u5-stat-lbl">${info.label}</span>
      <div class="u5-paso">
        <button type="button" data-paso="-0.5" data-id="${esc(p.id)}" data-k="${k}" aria-label="Bajar línea de ${info.nombre}">−</button>
        <input type="number" inputmode="decimal" step="0.5" min="0" value="${l ?? ''}" placeholder="línea"
          data-linea="${esc(p.id)}" data-k="${k}" aria-label="Línea de ${info.nombre} de ${esc(p.name)}">
        <button type="button" data-paso="0.5" data-id="${esc(p.id)}" data-k="${k}" aria-label="Subir línea de ${info.nombre}">+</button>
      </div>
      <div class="u5-stat-txt"><b>${superoTxt}</b><small>Modelo: ${uno(proy)}</small></div>
      ${rec}
    </div>`;
}

function tablaJuegos(p) {
  const juegos = p.recent || [];
  if (!juegos.length) return '<p class="dim">Aún no hay partidos guardados de este jugador.</p>';
  const claves = ['pts', 'reb', 'ast', 'fg3m'];
  const celda = (g, k) => {
    const l = lineaDe(p, k);
    const clase = l === undefined || p.proj[k] === undefined ? '' : g[k] > l ? 'arriba' : 'abajo';
    return `<td class="${clase}">${g[k] ?? '–'}</td>`;
  };
  const fecha = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  return `
    <div class="u5-tabla"><table>
      <thead><tr><th>Fecha</th><th>Rival</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>3PM</th></tr></thead>
      <tbody>${juegos.map((g) => `<tr><td>${esc(fecha(g.date))}</td><td>${esc(g.opp)}</td><td class="dim">${Math.round(g.min)}</td>${claves.map((k) => celda(g, k)).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
}

function tarjeta(id) {
  const p = jugador(id);
  if (!p) {
    return `<article class="card pad u5-card fuera"><h2>${esc(id.replace(/-/g, ' '))}</h2>
      <p class="dim">No juega en esta jornada (o está fuera por lesión).</p>
      <button type="button" class="u5-quitar" data-quitar="${esc(id)}">Quitar de mis jugadores</button></article>`;
  }
  const err = p.model_error
    ? `Error del modelo: ±${uno(p.model_error.pts)} pts <small>(${p.model_error.n} ${p.model_error.n === 1 ? 'jornada' : 'jornadas'})</small>`
    : 'Error del modelo: aún sin medir';
  return `
    <article class="card pad u5-card">
      <header class="u5-card-cab">
        ${imagenJugador(p)}<div class="u5-quien"><h2>${esc(p.name)}</h2><p class="dim">${esc(p.team)} vs ${esc(p.opponent)} · ${uno(p.minutes)} min proyectados${p.b2b ? ' · B2B' : ''}</p></div>
        <span class="u5-err">${err}</span>
      </header>
      <div class="u5-stats">${S.datos.stats.map((k) => filaStat(p, k)).join('')}${S.datos.siNo.map((k) => filaSiNo(p, k)).join('')}</div>
      ${tablaJuegos(p)}
    </article>`;
}

function render() {
  pintaEleccion();
  if (!S.datos) return;
  $('tarjetas').innerHTML = S.elegidos.length
    ? S.elegidos.map(tarjeta).join('')
    : '<div class="card pad dim">Elige jugadores arriba para ver sus últimos 5 partidos.</div>';
}

/* ---------- Eventos ---------- */

$('buscar').addEventListener('input', (e) => { S.q = e.target.value; pintaEleccion(); });

document.addEventListener('click', (e) => {
  const agregar = e.target.closest('[data-agregar]');
  if (agregar) {
    S.q = ''; $('buscar').value = '';
    cambiaSeleccion([...S.elegidos, agregar.dataset.agregar]);
    $('buscar').focus();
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
