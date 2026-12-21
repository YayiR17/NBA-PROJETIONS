/* Parlays. Dueño: Edgardo.
   Un parlay es UNA apuesta (mercado "Parlay") con su lista en "selecciones":
   props, moneyline, hándicaps y totales, del mismo partido o de varios.
   Se arman en el boleto (boleto.js). Aquí están las cuentas, el resultado por
   selección (de ahí sale el del parlay) y la ventana para editar uno registrado. */

import {
  almacen, guardarApuesta, CASAS, ESTADOS,
  aDecimal, aAmericano, calcularEV, calcularGanancia, clasificarEV, redondear,
  unidadesDe, formatoUnidades, fechaCorta, escapar,
} from './almacen.js';
import { crearVentana, avisar } from './ventana.js';

const ESTADOS_SELECCION = ['pendiente', 'ganada', 'perdida', 'anulada'];
const MOMIO_MAXIMO = 1000; // tope de firestore.rules

// =========================================================
// Cálculos
// =========================================================
export const esParlay = (a) => Array.isArray(a?.selecciones) && a.selecciones.length > 0;

/** Partido de una selección; null si no se sabe (mercado "Otro" sin equipos). */
const partidoDe = (s) => (s.equipo && s.rival ? `${s.fecha} ${idPartido(s.equipo, s.rival)}` : null);

/** Probabilidad (0 a 1) de una selección: la tuya si la escribiste; si no, la del modelo. */
const probDe = (s) => (s.probManual ? s.probManual / 100 : s.probModelo ?? null);

/** Producto de los momios; null si a alguna selección le falta el suyo. */
function momioCalculado(selecciones) {
  return selecciones.every((s) => s.momioDecimal) ? selecciones.reduce((m, s) => m * s.momioDecimal, 1) : null;
}

/** Partidos con más de una selección, como 'BOS vs TOR'. */
function partidosRepetidos(selecciones) {
  const cuenta = {};
  selecciones.forEach((s) => { const p = partidoDe(s); if (p) (cuenta[p] ??= []).push(s); });
  return Object.values(cuenta).filter((l) => l.length > 1).map(([s]) => [s.equipo, s.rival].sort().join(' vs '));
}

/* Probabilidad del parlay. Multiplicar solo vale entre selecciones
   independientes: dos del mismo partido se mueven juntas (si anota mucho la
   estrella, también sube el total), así que ahí devuelve null en vez de
   inventar un EV. */
function probabilidadConjunta(selecciones) {
  if (partidosRepetidos(selecciones).length || selecciones.some((s) => !partidoDe(s))) return null;
  const probs = selecciones.map(probDe);
  return probs.every((p) => p !== null) ? probs.reduce((m, p) => m * p, 1) : null;
}

/* Sin signo, 150 puede ser +150 o 150 decimal, y en un parlay los dos pasan.
   Se toma el que quede más cerca de lo que dan las selecciones. */
function leerMomioTotal(texto, calculado) {
  const t = String(texto ?? '').replace(',', '.').trim();
  const n = Number(t);
  if (calculado && n >= 100 && !t.startsWith('+')) {
    const lejos = (d) => Math.abs(Math.log(d / calculado));
    return lejos(n) < lejos(1 + n / 100) ? n : 1 + n / 100;
  }
  return aDecimal(t);
}

const anuladas = (a) => a.selecciones.filter((s) => s.estado === 'anulada');
const faltaMomioAnulada = (a) => anuladas(a).some((s) => !s.momioDecimal);

/** Momio que paga: una selección anulada sale del parlay y se descuenta su momio. */
function momioQuePaga(a) {
  return Math.max(1, anuladas(a).reduce((m, s) => m / (s.momioDecimal || 1), a.momioDecimal));
}

function estadoSegunSelecciones(selecciones) {
  const hay = (e) => selecciones.some((s) => s.estado === e);
  if (hay('perdida')) return 'perdida';
  if (hay('pendiente')) return 'pendiente';
  return hay('ganada') ? 'ganada' : 'anulada';
}

const conGanancia = (a) => ({
  estado: a.estado,
  cobrado: a.cobrado ?? null,
  selecciones: a.selecciones,
  ganancia: calcularGanancia(a.monto, momioQuePaga(a), a.estado, a.cobrado),
});

/** Cambios a guardar cuando se marca el resultado de una apuesta, sea simple o parlay. */
export function cambiosPorEstado(a, estado) {
  if (!esParlay(a)) return { estado, ganancia: calcularGanancia(a.monto, a.momioDecimal, estado, a.cobrado) };
  const selecciones = a.selecciones.map((s) => {
    if (estado === 'ganada') return { ...s, estado: s.estado === 'anulada' ? 'anulada' : 'ganada' };
    if (estado === 'pendiente' || estado === 'anulada') return { ...s, estado };
    return s; // perdida o cashout: cuál falló se marca aparte
  });
  // Ganar con todas anuladas no existe: se toman como ganadas
  if (estado === 'ganada' && selecciones.every((s) => s.estado === 'anulada')) selecciones.forEach((s) => { s.estado = 'ganada'; });
  return conGanancia({ ...a, estado, selecciones });
}

function cambiosPorSeleccion(a, i, estadoNuevo) {
  const selecciones = a.selecciones.map((s, j) => (j === i ? { ...s, estado: estadoNuevo } : s));
  let estado = estadoSegunSelecciones(selecciones);
  if (a.estado === 'cashout') estado = 'cashout';
  // Se marcó perdido completo y apenas se está anotando cuál falló: sigue perdido
  else if (estado === 'pendiente' && a.estado === 'perdida' && !a.selecciones.some((s) => s.estado === 'perdida')) estado = 'perdida';
  return conGanancia({ ...a, estado, selecciones });
}

/** Lista de selecciones de un parlay, con su resultado editable si es mío. */
export function pintarSelecciones(a, editable) {
  return `
    <ul class="parlay-sel">
      ${a.selecciones.map((s, i) => `
        <li class="${escapar(s.estado)}">
          <span>${escapar(s.seleccion)}${s.momioDecimal ? ` <small>${aAmericano(s.momioDecimal)}</small>` : ''}</span>
          ${editable
            ? `<select data-parlay="${escapar(a.id)}" data-indice="${i}" aria-label="Resultado de ${escapar(s.seleccion)}">${ESTADOS_SELECCION.map((e) => `<option ${e === s.estado ? 'selected' : ''}>${e}</option>`).join('')}</select>`
            : `<small>${escapar(s.estado)}</small>`}
        </li>`).join('')}
    </ul>
    ${faltaMomioAnulada(a) ? '<p class="small neg-txt parlay-nota">A la selección anulada le falta su momio: agrégalo en «Editar» (Mis apuestas) para descontarla del pago.</p>' : ''}`;
}

document.addEventListener('change', async (e) => {
  const { parlay, indice } = e.target.dataset;
  if (!parlay) return;
  const a = almacen.apuestas.find((x) => x.id === parlay);
  if (!a) return;
  const antes = a.selecciones[Number(indice)].estado;
  try {
    await guardarApuesta(cambiosPorSeleccion(a, Number(indice), e.target.value), a.id);
  } catch (err) {
    e.target.value = antes;
    avisar(`No se pudo guardar: ${err.message}`);
  }
});

// =========================================================
// Armar
// =========================================================
/** Momio, probabilidad y EV. momioTotal y prob llegan como se escribieron. */
export function calcularParlay(selecciones, momioTotal, probEscrita) {
  const calculado = momioCalculado(selecciones);
  const escrito = String(momioTotal ?? '').trim();
  const momioCasa = escrito ? leerMomioTotal(escrito, calculado) : null;
  const momio = escrito ? momioCasa : calculado;
  const probManual = Number(probEscrita) > 0 && Number(probEscrita) < 100 ? Number(probEscrita) : null;
  const conjunta = probabilidadConjunta(selecciones);
  const prob = probManual ? probManual / 100 : conjunta;
  return {
    calculado, momioCasa, momio, probManual, conjunta, prob, ev: calcularEV(prob, momio),
    malEscrito: !!escrito && !momioCasa,
    textoCalculado: calculado ? `${aAmericano(calculado)} (calculado)` : '',
  };
}

/** Lo que se muestra debajo de un parlay mientras se arma o se edita. */
export function resumenParlay(selecciones, r, unidades) {
  if (selecciones.length < 2) return '<span class="dim">Un parlay lleva al menos 2 selecciones.</span>';
  const partes = [];
  if (r.momio) {
    const u = Number(unidades);
    partes.push(`<div class="veredicto">${aAmericano(r.momio)} <span class="dim">· ${r.momio.toFixed(2)}</span></div>${u > 0 ? `Si gana: <b class="pos-txt">${formatoUnidades(u * (r.momio - 1), true)}</b> · ` : ''}prob. implícita ${(100 / r.momio).toFixed(1)}%`);
  } else if (r.malEscrito) partes.push('<span class="neg-txt">Momio total no válido: usa +600 o 7.00.</span>');
  else partes.push('<span class="dim">Pon el momio de cada selección, o solo el momio total de tu casa.</span>');

  const repetidos = partidosRepetidos(selecciones);
  if (r.ev !== null) {
    const k = clasificarEV(r.ev);
    partes.push(`Prob. del parlay <b>${(r.prob * 100).toFixed(1)}%</b> · <span class="ev-pill ${k.clase}">${k.texto}</span>${r.probManual ? ' (con tu probabilidad)' : ''}`);
  }
  if (repetidos.length) {
    partes.push(`<span class="dim">Van varias de ${escapar(repetidos.join(' y '))}. Las del mismo partido dependen entre sí:${r.probManual ? '' : ' no calculo el EV multiplicándolas, y'} tu casa puede pagar distinto al momio calculado. Pon el total que te da${r.probManual ? '' : ' y, si la tienes, tu probabilidad'}.</span>`);
  } else if (r.prob === null) {
    partes.push('<span class="dim">Sin EV: hay selecciones sin probabilidad.</span>');
  }
  if (selecciones.some((s) => s.estado === 'anulada')) partes.push('<span class="dim">El momio total es el original; la selección anulada se descuenta sola del pago.</span>');
  return partes.join('<br>');
}

/** Qué falta para registrarlo: { texto, campo } o null. */
export function errorParlay(selecciones, { momioTotal, prob, unidades }) {
  const r = calcularParlay(selecciones, momioTotal, prob);
  if (selecciones.length < 2) return { texto: 'lleva al menos 2 selecciones.', campo: 'unidades' };
  if (r.malEscrito) return { texto: 'el momio total no es válido.', campo: 'momioTotal' };
  if (!r.momio) return { texto: 'pon el momio de cada selección o el momio total.', campo: 'momioTotal' };
  if (r.momio >= MOMIO_MAXIMO) return { texto: `el momio debe ser menor a ${aAmericano(MOMIO_MAXIMO)}.`, campo: 'momioTotal' };
  if (!(Number(unidades) > 0)) return { texto: 'escribe cuántas unidades apostaste.', campo: 'unidades' };
  return null;
}

/** La apuesta lista para guardar, sin casa, notas ni resultado. */
export function armarParlay(selecciones, { momioTotal, prob, unidades }) {
  const r = calcularParlay(selecciones, momioTotal, prob);
  const u = Number(unidades);
  return {
    fecha: selecciones.map((s) => s.fecha).sort().at(-1), // se decide con el último partido
    mercado: 'Parlay',
    selecciones,
    seleccion: `Parlay de ${selecciones.length}: ${selecciones.map((s) => s.seleccion).join(' + ')}`,
    stat: null, jugador: '', jugadorId: null, periodo: null, equipo: '', rival: '', lado: null, linea: null,
    momioDecimal: Math.round(r.momio * 1000) / 1000,
    momioCasa: r.momioCasa,
    unidades: u,
    monto: u, // todo va en unidades
    proyeccion: null,
    probModelo: r.conjunta !== null && selecciones.every((s) => !s.probManual) ? Math.round(r.conjunta * 10000) / 10000 : null,
    segunModelo: null, // va en cada selección
    probManual: r.probManual,
    ev: r.ev === null ? null : Math.round(r.ev * 10000) / 10000,
  };
}

// =========================================================
// Editar un parlay registrado
// =========================================================
const dlg = crearVentana('Editar parlay');
let ventana = null; // { id, selecciones, campos }

export function editarParlay(apuesta, estado) {
  ventana = {
    id: apuesta.id,
    selecciones: apuesta.selecciones.map((s) => ({ ...s })),
    campos: {
      momioTotal: apuesta.momioCasa ? aAmericano(apuesta.momioCasa) : '',
      unidades: redondear(unidadesDe(apuesta)), casa: apuesta.casa, prob: apuesta.probManual ?? '',
      notas: apuesta.notas || '', estado: estado || apuesta.estado, cobrado: apuesta.cobrado ?? '',
    },
  };
  pintar();
  if (!dlg.open) dlg.showModal();
}

function pintar() {
  const { selecciones, campos: c } = ventana;
  dlg.innerHTML = `
    <form method="dialog" class="apuesta-form" autocomplete="off" novalidate>
      <div class="apuesta-head">
        <p class="dim small" style="margin:0">Editar parlay</p>
        <h2>Parlay de ${selecciones.length}</h2>
      </div>
      <div class="apuesta-body">
        <ol class="parlay-lista">
          ${selecciones.map((s, i) => `
            <li>
              <div><b>${escapar(s.seleccion)}</b><small>${[s.equipo && s.rival ? `${s.equipo} vs ${s.rival}` : s.mercado, fechaCorta(s.fecha).slice(0, 5), probDe(s) !== null ? `prob. ${Math.round(probDe(s) * 100)}%` : ''].filter(Boolean).map(escapar).join(' · ')}</small></div>
              <input data-momio="${i}" aria-label="Momio de ${escapar(s.seleccion)}" placeholder="Momio" value="${escapar(s.momioTexto ?? aAmericano(s.momioDecimal))}">
              <button type="button" class="quitar" data-quitar-sel="${i}" aria-label="Quitar ${escapar(s.seleccion)}">×</button>
            </li>`).join('')}
        </ol>
        <div class="apuesta-grid">
          <label>Momio total de tu casa<input name="momioTotal" value="${escapar(c.momioTotal)}"></label>
          <label>Unidades<input type="number" step="0.25" min="0" name="unidades" value="${escapar(c.unidades)}"></label>
          <label>Casa<select name="casa">${CASAS.map((x) => `<option ${x === c.casa ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label>Tu prob. %<input type="number" step="0.1" min="0" max="100" name="prob" placeholder="Opcional" value="${escapar(c.prob)}"></label>
          <label>Resultado<select name="estado">${ESTADOS.map((x) => `<option ${x === c.estado ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label data-cobrado>Cobrado en el cashout (u)<input type="number" step="0.01" min="0" name="cobrado" value="${escapar(c.cobrado)}"></label>
          <label class="span-2">Notas<input name="notas" value="${escapar(c.notas)}"></label>
        </div>
        <div class="modelo-box" id="pl-resumen"></div>
        <div class="apuesta-foot">
          <button type="button" class="btn" data-r="cerrar">Cancelar</button>
          <button type="submit" class="btn btn-main">Guardar cambios</button>
        </div>
      </div>
    </form>`;
  resumir();
}

function guardarCampos() {
  const f = dlg.querySelector('form');
  Object.keys(ventana.campos).forEach((k) => { ventana.campos[k] = f.elements[k].value; });
}

function resumir() {
  guardarCampos();
  const { selecciones, campos: c } = ventana;
  const f = dlg.querySelector('form');
  const r = calcularParlay(selecciones, c.momioTotal, c.prob);
  f.elements.momioTotal.placeholder = r.textoCalculado || 'Ej. +600';
  f.querySelector('[data-cobrado]').classList.toggle('hidden', c.estado !== 'cashout');
  dlg.querySelector('#pl-resumen').innerHTML = resumenParlay(selecciones, r, c.unidades);
}

async function guardarEdicion() {
  const f = dlg.querySelector('form');
  resumir();
  const { id, campos: c } = ventana;
  const mala = ventana.selecciones.findIndex((s) => s.momioTexto && !s.momioDecimal);
  if (mala >= 0) { f.querySelector(`[data-momio="${mala}"]`).focus(); avisar('Ese momio no es válido: usa -110, +120 o 1.91.'); return; }
  const selecciones = ventana.selecciones.map(({ momioTexto, ...s }) => s);
  const error = errorParlay(selecciones, c);
  if (error) { f.elements[error.campo].focus(); avisar(`El parlay: ${error.texto}`); return; }
  if (c.estado === 'cashout' && c.cobrado === '') { f.elements.cobrado.focus(); avisar('Escribe cuánto cobraste en el cashout.'); return; }

  const original = almacen.apuestas.find((x) => x.id === id);
  const base = { ...armarParlay(selecciones, c), casa: c.casa, notas: c.notas.trim(), cobrado: c.estado === 'cashout' ? Number(c.cobrado) || 0 : null };
  let cambios;
  if (c.estado !== original?.estado) cambios = cambiosPorEstado(base, c.estado);
  else {
    // No se tocó el resultado: vuelve a salir de las selecciones (pudo quitarse una),
    // salvo cashout o un perdido en el que no se anotó cuál falló
    const fijo = c.estado === 'cashout' || (c.estado === 'perdida' && !original.selecciones.some((s) => s.estado === 'perdida'));
    cambios = conGanancia({ ...base, estado: fijo ? c.estado : estadoSegunSelecciones(selecciones) });
  }
  const boton = f.querySelector('[type="submit"]');
  boton.disabled = true;
  try {
    await guardarApuesta({ ...base, ...cambios }, id);
    dlg.close();
    avisar('Parlay actualizado.');
  } catch (err) {
    boton.disabled = false;
    avisar(`No se pudo guardar: ${err.message}`);
  }
}

dlg.addEventListener('click', (e) => {
  if (e.target === dlg) { dlg.close(); return; } // clic fuera de la ventana
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.quitarSel !== undefined) {
    if (ventana.selecciones.length <= 2) { avisar('Un parlay lleva al menos 2 selecciones.'); return; }
    guardarCampos();
    ventana.selecciones.splice(Number(b.dataset.quitarSel), 1);
    pintar();
  }
  if (b.dataset.r === 'cerrar') dlg.close();
});
dlg.addEventListener('input', (e) => {
  const i = e.target.dataset.momio;
  if (i !== undefined) {
    const s = ventana.selecciones[Number(i)];
    s.momioTexto = e.target.value.trim();
    const d = aDecimal(s.momioTexto);
    s.momioDecimal = d ? Math.round(d * 1000) / 1000 : null;
  }
  resumir();
});
dlg.addEventListener('submit', (e) => { e.preventDefault(); guardarEdicion(); });
