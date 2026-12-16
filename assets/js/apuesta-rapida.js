/* Registro rápido de apuesta desde la página de proyecciones. Dueño: Edgardo.
   app.js llama a window.ApuestaRapida.abrir({ datos, jugador, clave, linea, momio, lado })
   desde el botón Apostar de cada jugador, y a
   window.ApuestaRapida.abrirPartido({ datos, equipos: ['BOS', 'TOR'] }) desde la barra
   "Apostar al partido" (moneyline, hándicap, totales, por mitad o cuarto). Se guarda en el mismo almacén que
   apuestas.html (almacen.js), sin salir de la página. */

import {
  almacen, iniciarAlmacen, entrarConGoogle, entrarLocal, guardarApuesta, misApuestas,
  CASAS, PERIODOS, MERCADOS_EQUIPO, aDecimal, calcularEV, clasificarEV, evaluarContraModelo, construirSeleccion, escapar,
} from './almacen.js';

const CLAVE_PREFERENCIAS = 'nba_apuesta_rapida_v1'; // última casa y stake usados
const actual = {
  modo: 'jugador',     // jugador | equipo
  datos: null, jugador: null, lado: 'OVER',
  equipos: [],         // modo equipo: los dos equipos del partido
  mercado: 'Moneyline', equipo: null,
};
// Nombre corto de cada mercado de equipo en los botones
const NOMBRE_MERCADO = { Moneyline: 'Ganador (ML)', 'Hándicap': 'Hándicap', 'Total (O/U)': 'Total del partido', 'Total de equipo': 'Total de un equipo' };

// ---------- Ventana ----------
const dlg = document.createElement('dialog');
dlg.className = 'apuesta';
dlg.setAttribute('aria-label', 'Registrar apuesta');
document.body.appendChild(dlg);

function leerPreferencias() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PREFERENCIAS) || '{}'); } catch { return {}; }
}

function guardarPreferencias(p) {
  try { localStorage.setItem(CLAVE_PREFERENCIAS, JSON.stringify(p)); } catch { /* sin almacenamiento */ }
}

function avisar(texto) {
  const t = Object.assign(document.createElement('div'), { className: 'toast', textContent: texto });
  t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function apuestasDelJugador() {
  return misApuestas().filter((a) => a.jugadorId === actual.jugador.id && a.fecha === actual.datos.gameday);
}

function pintarAcceso() {
  if (almacen.modo === 'firebase') {
    return `<div class="modelo-box">Para guardar tus apuestas entra con tu cuenta.
      <div style="margin-top:.6rem;display:flex;gap:.5rem;flex-wrap:wrap"><button type="button" class="btn btn-main" data-r="google">Entrar con Google</button><a class="btn" href="apuestas.html">Crear cuenta o entrar con correo</a></div></div>`;
  }
  return `<label class="modelo-box" style="display:flex;flex-direction:column;gap:.35rem">
      <span class="dim small">Modo local: ¿a nombre de quién guardo la apuesta?</span>
      <input name="nombre" placeholder="Tu nombre" autocomplete="name">
    </label>`;
}

function pintar(opciones) {
  const { jugador: p, datos } = actual;
  const pref = leerPreferencias();
  const stats = datos.stats.filter((k) => p.proj[k] !== undefined);
  const clave = stats.includes(opciones.clave) ? opciones.clave : stats[0];
  // La línea es la de tu casa: si no la capturaste en la tabla, queda vacía para escribirla
  const linea = Number.isFinite(opciones.linea) ? opciones.linea : (p.lines?.[clave] ?? '');
  actual.lado = opciones.lado === 'UNDER' || opciones.lado === 'OVER'
    ? opciones.lado
    : (linea !== '' && Apuesta.regla(p.proj[clave], linea, datos.thresholds?.[clave] ?? 1).lado === 'UNDER' ? 'UNDER' : 'OVER');
  const ya = apuestasDelJugador();
  const fecha = new Date(`${datos.gameday}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

  dlg.innerHTML = `
    <form method="dialog" class="apuesta-form" autocomplete="off">
      <div class="apuesta-head">
        <p class="dim small" style="margin:0">${escapar(p.team)} vs ${escapar(p.opponent)} · ${escapar(fecha)}</p>
        <h2>${escapar(p.name)}</h2>
        ${ya.length ? `<p class="ya-apostado">✓ Ya registraste: ${ya.map((a) => escapar(a.seleccion)).join(' · ')}</p>` : ''}
      </div>
      <div class="apuesta-body">
        <div class="apuesta-grid">
          <label>Estadística<select name="stat">${stats.map((k) => `<option value="${k}" ${k === clave ? 'selected' : ''}>${statInfo(k).nombre} · proy. ${p.proj[k].toFixed(1)}</option>`).join('')}</select></label>
          <label>Línea<input type="number" step="0.5" name="linea" value="${linea}"></label>
        </div>
        <div class="lados" role="group" aria-label="Lado">
          <button type="button" data-lado="OVER" class="${actual.lado === 'OVER' ? 'on' : ''}">OVER</button>
          <button type="button" data-lado="UNDER" class="under ${actual.lado === 'UNDER' ? 'on' : ''}">UNDER</button>
        </div>
        <div class="apuesta-grid">
          <label>Momio<input name="momio" inputmode="decimal" value="${escapar(opciones.momio ?? '')}"></label>
          <label>Unidades<input type="number" step="0.25" min="0" name="unidades" value="${escapar(pref.unidades ?? 1)}"></label>
          <label>Casa<select name="casa">${CASAS.map((c) => `<option ${c === pref.casa ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Notas<input name="notas"></label>
        </div>
        <div class="modelo-box" id="ar-modelo"></div>
        ${almacen.usuario ? '' : pintarAcceso()}
        <div class="apuesta-foot">
          <button type="button" class="btn" data-r="cerrar">Cancelar</button>
          <button type="submit" class="btn btn-main" value="guardar">Registrar</button>
        </div>
      </div>
    </form>`;
  calcular();
}

// Proyección, lo que dice el modelo y EV del lado elegido, mientras se escribe
function calcular() {
  const f = dlg.querySelector('form');
  if (!f) return null;
  const clave = f.stat.value;
  const decimal = aDecimal(f.momio.value);
  const linea = f.linea.value === '' ? NaN : Number(f.linea.value);
  const margen = actual.datos.thresholds?.[clave] ?? 1;
  const caja = dlg.querySelector('#ar-modelo');
  const regla = Number.isFinite(linea) ? Apuesta.regla(actual.jugador.proj[clave], linea, margen) : null;
  const m = evaluarContraModelo({ jugadorProy: actual.jugador, stat: clave, linea, decimal, lado: actual.lado, margen });
  if (!regla) { caja.innerHTML = '<span class="dim">Escribe la línea y el momio de tu casa.</span>'; return null; }
  const tono = regla.lado === 'NO BET' ? 'var(--mute)' : regla.lado === actual.lado ? 'var(--green)' : 'var(--red)';
  let html = `Proyección <b>${actual.jugador.proj[clave].toFixed(1)}</b> vs línea <b>${linea}</b> (${regla.dif >= 0 ? '+' : ''}${regla.dif.toFixed(1)}) · el modelo dice <b style="color:${tono}">${regla.lado}</b>`;
  if (f.momio.value && !decimal) html += '<br><span class="neg-txt">Momio no válido: usa -110, +120 o 1.91.</span>';
  if (m) {
    const ev = calcularEV(m.prob, decimal);
    const c = clasificarEV(ev);
    html = `<div class="veredicto" style="color:${m.color}">${escapar(m.veredicto)}</div>${html}<br>Prob. de tu lado <b>${(m.prob * 100).toFixed(0)}%</b> · implícita ${(100 / decimal).toFixed(1)}% · <span class="ev-pill ${c.clase}">${c.texto}</span>`;
    if (m.segunModelo === 'no') html += '<br><span class="neg-txt">Vas en contra del modelo.</span>';
  }
  caja.innerHTML = html;
  return { m, decimal, linea, clave };
}

async function registrar() {
  const f = dlg.querySelector('form');
  if (!almacen.usuario) {
    if (almacen.modo === 'firebase') { avisar('Primero entra a tu cuenta.'); return; }
    const nombre = f.nombre?.value.trim();
    if (!nombre) { f.nombre?.focus(); return; }
    entrarLocal(nombre);
  }
  const r = calcular();
  if (!r?.decimal) { f.momio.focus(); avisar('Escribe un momio válido: -110, +120 o 1.91.'); return; }
  if (!Number.isFinite(r.linea)) { f.linea.focus(); return; }
  const unidades = Number(f.unidades.value);
  if (!(unidades > 0)) { f.unidades.focus(); avisar('Escribe cuántas unidades apostaste.'); return; }
  const monto = unidades; // todo va en unidades
  const p = actual.jugador;
  const datos = {
    fecha: actual.datos.gameday,
    casa: f.casa.value,
    mercado: 'Prop de jugador',
    stat: r.clave,
    jugador: p.name,
    jugadorId: p.id,
    equipo: p.team,
    rival: p.opponent,
    lado: actual.lado,
    linea: r.linea,
    momioDecimal: Math.round(r.decimal * 1000) / 1000,
    unidades,
    monto,
    proyeccion: r.m?.proyeccion ?? p.proj[r.clave],
    probModelo: r.m ? Math.round(r.m.prob * 1000) / 1000 : null,
    segunModelo: r.m?.segunModelo ?? null,
    probManual: null,
    ev: r.m ? Math.round(calcularEV(r.m.prob, r.decimal) * 10000) / 10000 : null,
    estado: 'pendiente',
    cobrado: null,
    ganancia: 0,
    notas: f.notas.value.trim(),
  };
  datos.seleccion = construirSeleccion(datos);
  try {
    await guardarApuesta(datos);
    guardarPreferencias({ casa: datos.casa, unidades });
    dlg.close();
    avisar(`Apuesta registrada: ${datos.seleccion}`);
  } catch (err) {
    avisar(`No se pudo guardar: ${err.message}`);
  }
}

// ---------- Apuestas de equipo (por partido) ----------
/* Moneyline, hándicap, total del partido y total de un equipo, de todo el
   partido o de una mitad o cuarto. Luis todavía no proyecta equipos, así que
   probModelo y segunModelo se guardan vacíos; si escribes tu probabilidad se
   calcula el EV con ella (probManual). */
let borrador = {}; // lo escrito, para no perderlo al cambiar de mercado

function leerBorrador() {
  const f = dlg.querySelector('form');
  if (!f) return;
  ['periodo', 'linea', 'momio', 'unidades', 'casa', 'notas', 'prob'].forEach((k) => { if (f[k]) borrador[k] = f[k].value; });
}

function apuestasDelPartido() {
  const [a, b] = actual.equipos;
  return misApuestas().filter((x) => x.fecha === actual.datos.gameday && !x.jugadorId
    && [a, b].includes(x.equipo) && (!x.rival || [a, b].includes(x.rival)));
}

function pintarEquipo() {
  const { datos, equipos: [a, b], mercado } = actual;
  const pref = leerPreferencias();
  const v = (k, def = '') => escapar(borrador[k] ?? def);
  const fecha = new Date(`${datos.gameday}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  const ya = apuestasDelPartido();
  const usaEquipo = mercado !== 'Total (O/U)';
  const usaLado = mercado === 'Total (O/U)' || mercado === 'Total de equipo';
  const usaLinea = mercado !== 'Moneyline';
  const botonEquipo = (eq) => {
    const [c1] = coloresEquipo(eq);
    return `<button type="button" data-equipo="${eq}" class="${eq === actual.equipo ? 'on' : ''}" style="--c1:${c1}"><b>${eq}</b><span>${escapar(apodoEquipo(eq))}</span></button>`;
  };
  const ayudaLinea = mercado === 'Hándicap' ? 'Ej. −5.5 o +3.5' : mercado === 'Total de equipo' ? 'Ej. 112.5' : 'Ej. 224.5';

  dlg.innerHTML = `
    <form method="dialog" class="apuesta-form" autocomplete="off">
      <div class="apuesta-head">
        <p class="dim small" style="margin:0">Apuesta al partido · ${escapar(fecha)}</p>
        <h2>${a} vs ${b}</h2>
        ${ya.length ? `<p class="ya-apostado">✓ Ya registraste: ${ya.map((x) => escapar(x.seleccion)).join(' · ')}</p>` : ''}
      </div>
      <div class="apuesta-body">
        <div class="mercados" role="group" aria-label="Mercado">
          ${MERCADOS_EQUIPO.map((m) => `<button type="button" data-mercado="${m}" class="${m === mercado ? 'on' : ''}">${NOMBRE_MERCADO[m]}</button>`).join('')}
        </div>
        <div class="apuesta-grid">
          <label>Periodo<select name="periodo">${PERIODOS.map((p) => `<option ${p === (borrador.periodo || 'Partido') ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
          ${usaLinea ? `<label>${mercado === 'Hándicap' ? 'Hándicap' : 'Línea'}<input type="number" step="0.5" name="linea" placeholder="${ayudaLinea}" value="${v('linea')}"></label>` : '<span></span>'}
        </div>
        ${usaEquipo ? `<div class="eq-elegir" role="group" aria-label="Equipo">${botonEquipo(a)}${botonEquipo(b)}</div>` : ''}
        ${usaLado ? `<div class="lados" role="group" aria-label="Lado">
          <button type="button" data-lado="OVER" class="${actual.lado === 'OVER' ? 'on' : ''}">OVER</button>
          <button type="button" data-lado="UNDER" class="under ${actual.lado === 'UNDER' ? 'on' : ''}">UNDER</button>
        </div>` : ''}
        <div class="apuesta-grid">
          <label>Momio<input name="momio" inputmode="decimal" value="${v('momio')}"></label>
          <label>Unidades<input type="number" step="0.25" min="0" name="unidades" value="${v('unidades', pref.unidades ?? 1)}"></label>
          <label>Casa<select name="casa">${CASAS.map((c) => `<option ${c === (borrador.casa || pref.casa) ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Tu prob. %<input type="number" step="0.1" min="0" max="100" name="prob" placeholder="Opcional" value="${v('prob')}"></label>
          <label class="span-2">Notas<input name="notas" value="${v('notas')}"></label>
        </div>
        <div class="modelo-box" id="ar-modelo"></div>
        ${almacen.usuario ? '' : pintarAcceso()}
        <div class="apuesta-foot">
          <button type="button" class="btn" data-r="cerrar">Cancelar</button>
          <button type="submit" class="btn btn-main" value="guardar">Registrar</button>
        </div>
      </div>
    </form>`;
  calcularEquipo();
}

/** Arma la apuesta de equipo con lo escrito, sin guardarla. */
function leerApuestaEquipo() {
  const f = dlg.querySelector('form');
  const { mercado, equipos: [a, b] } = actual;
  const equipo = mercado === 'Total (O/U)' ? a : actual.equipo;
  const linea = f.linea && f.linea.value !== '' ? Number(f.linea.value) : null;
  const prob = Number(f.prob.value) > 0 && Number(f.prob.value) < 100 ? Number(f.prob.value) : null;
  const d = {
    mercado,
    periodo: f.periodo.value,
    equipo,
    rival: equipo === a ? b : a,
    lado: mercado === 'Total (O/U)' || mercado === 'Total de equipo' ? actual.lado : null,
    linea,
  };
  return { d, decimal: aDecimal(f.momio.value), prob, f };
}

function calcularEquipo() {
  const caja = dlg.querySelector('#ar-modelo');
  if (!caja) return;
  const { d, decimal, prob, f } = leerApuestaEquipo();
  const falta = d.mercado !== 'Moneyline' && d.linea === null;
  const partes = [`<b>${escapar(construirSeleccion(d))}</b>`];
  if (falta) partes.push('<span class="dim">Escribe la línea de tu casa.</span>');
  if (f.momio.value && !decimal) partes.push('<span class="neg-txt">Momio no válido: usa -110, +120 o 1.91.</span>');
  if (decimal) partes.push(`Prob. implícita ${(100 / decimal).toFixed(1)}%`);
  if (decimal && prob) {
    const c = clasificarEV(calcularEV(prob / 100, decimal));
    partes.push(`Con tu ${prob}%: <span class="ev-pill ${c.clase}">${c.texto}</span>`);
  } else {
    partes.push('<span class="dim">Aún no hay proyección de equipos: se guarda sin probabilidad del modelo.</span>');
  }
  caja.innerHTML = partes.join('<br>');
}

async function registrarEquipo() {
  const f = dlg.querySelector('form');
  if (!almacen.usuario) {
    if (almacen.modo === 'firebase') { avisar('Primero entra a tu cuenta.'); return; }
    const nombre = f.nombre?.value.trim();
    if (!nombre) { f.nombre?.focus(); return; }
    entrarLocal(nombre);
  }
  const { d, decimal, prob } = leerApuestaEquipo();
  if (d.mercado !== 'Moneyline' && d.linea === null) { f.linea.focus(); avisar('Escribe la línea de tu casa.'); return; }
  if (!decimal) { f.momio.focus(); avisar('Escribe un momio válido: -110, +120 o 1.91.'); return; }
  const unidades = Number(f.unidades.value);
  if (!(unidades > 0)) { f.unidades.focus(); avisar('Escribe cuántas unidades apostaste.'); return; }
  const datos = {
    fecha: actual.datos.gameday,
    casa: f.casa.value,
    ...d,
    stat: null,
    jugador: '',
    jugadorId: null,
    momioDecimal: Math.round(decimal * 1000) / 1000,
    unidades,
    monto: unidades, // todo va en unidades
    proyeccion: null,
    probModelo: null,
    segunModelo: null,
    probManual: prob,
    ev: prob ? Math.round(calcularEV(prob / 100, decimal) * 10000) / 10000 : null,
    estado: 'pendiente',
    cobrado: null,
    ganancia: 0,
    notas: f.notas.value.trim(),
  };
  datos.seleccion = construirSeleccion(datos);
  try {
    await guardarApuesta(datos);
    guardarPreferencias({ casa: datos.casa, unidades });
    dlg.close();
    avisar(`Apuesta registrada: ${datos.seleccion}`);
  } catch (err) {
    avisar(`No se pudo guardar: ${err.message}`);
  }
}

// ---------- Eventos ----------
dlg.addEventListener('click', async (e) => {
  if (e.target === dlg) { dlg.close(); return; } // clic fuera de la ventana
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.lado) {
    actual.lado = b.dataset.lado;
    dlg.querySelectorAll('[data-lado]').forEach((x) => x.classList.toggle('on', x === b));
    recalcular();
  }
  if (b.dataset.mercado) { leerBorrador(); actual.mercado = b.dataset.mercado; pintarEquipo(); }
  if (b.dataset.equipo) {
    actual.equipo = b.dataset.equipo;
    dlg.querySelectorAll('[data-equipo]').forEach((x) => x.classList.toggle('on', x === b));
    recalcular();
  }
  if (b.dataset.r === 'cerrar') dlg.close();
  if (b.dataset.r === 'google') {
    try {
      await entrarConGoogle();
      if (actual.modo === 'equipo') pintarEquipo(); else pintar({ clave: dlg.querySelector('form').stat.value, linea: Number(dlg.querySelector('form').linea.value) });
    } catch (err) { avisar(`No se pudo iniciar sesión: ${err.message}`); }
  }
});
const recalcular = () => (actual.modo === 'equipo' ? calcularEquipo() : calcular());
dlg.addEventListener('input', recalcular);
dlg.addEventListener('change', (e) => {
  if (actual.modo !== 'jugador' || e.target.name !== 'stat') return;
  const f = dlg.querySelector('form');
  f.linea.value = actual.jugador.lines?.[f.stat.value] ?? '';
  calcular();
});
dlg.addEventListener('submit', (e) => { e.preventDefault(); if (actual.modo === 'equipo') registrarEquipo(); else registrar(); });

// Cuando cambia la jornada, app.js necesita recalcular las marcas de "ya aposté"
window.addEventListener('jornada-cargada', () => {
  window.dispatchEvent(new CustomEvent('apuestas-cambiaron', { detail: almacen }));
});

// ---------- API para app.js ----------
window.ApuestaRapida = {
  abrir(opciones) {
    actual.modo = 'jugador';
    actual.datos = opciones.datos;
    actual.jugador = opciones.jugador;
    pintar(opciones);
    dlg.showModal();
    const vacio = [...dlg.querySelectorAll('[name="linea"], [name="momio"]')].find((x) => !x.value);
    vacio?.focus();
  },
  abrirPartido(opciones) {
    actual.modo = 'equipo';
    actual.datos = opciones.datos;
    actual.equipos = opciones.equipos;
    actual.mercado = MERCADOS_EQUIPO.includes(opciones.mercado) ? opciones.mercado : 'Moneyline';
    actual.equipo = opciones.equipos.includes(opciones.equipo) ? opciones.equipo : opciones.equipos[0];
    actual.lado = 'OVER';
    borrador = {};
    pintarEquipo();
    dlg.showModal();
    dlg.querySelector('[name="momio"]')?.focus();
  },
};

iniciarAlmacen().catch((err) => console.error('No se pudo iniciar el registro de apuestas:', err));
