/* Parlays. Dueño: Edgardo.
   Un parlay es UNA apuesta (mercado "Parlay") con su lista en "selecciones":
   props, moneyline, hándicaps y totales, del mismo partido o de varios.

   - agregarAlParlay(jugada) la mete al boleto. El boleto se queda en este
     navegador hasta registrarlo, aunque cambies de partido, jornada o página.
   - La barra de abajo muestra el boleto y abre la ventana para registrarlo.
   - Cada selección tiene su propio resultado y de ahí sale el del parlay. */

import {
  almacen, alCambiar, entrarConGoogle, guardarApuesta, CASAS, ESTADOS,
  aDecimal, aAmericano, calcularEV, calcularGanancia, clasificarEV, redondear,
  unidadesDe, formatoUnidades, fechaCorta, escapar,
} from './almacen.js';
import { crearVentana, leerPreferencias, guardarPreferencias, avisar, pintarAcceso, hayUsuario } from './ventana.js';

const CLAVE_BOLETO = 'nba_parlay_boleto_v1';
const ESTADOS_SELECCION = ['pendiente', 'ganada', 'perdida', 'anulada'];
const MAX_SELECCIONES = 20;
const MOMIO_MAXIMO = 1000; // tope de firestore.rules
const CAMPOS = ['fecha', 'mercado', 'periodo', 'stat', 'jugador', 'jugadorId', 'equipo', 'rival', 'lado', 'linea',
  'momioDecimal', 'proyeccion', 'probModelo', 'segunModelo', 'probManual', 'seleccion'];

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
// Boleto (lo que se está armando)
// =========================================================
let boleto = leerBoleto();

function leerBoleto() {
  try {
    const l = JSON.parse(localStorage.getItem(CLAVE_BOLETO) || '[]');
    return Array.isArray(l) ? l : [];
  } catch { return []; }
}

function cambiarBoleto(selecciones) {
  boleto = selecciones;
  try { localStorage.setItem(CLAVE_BOLETO, JSON.stringify(boleto)); } catch { /* sin almacenamiento */ }
  pintarBarra();
}

/** Lo que no puede repetirse en un parlay: mismo mercado de la misma cosa. */
function claveDe(s) {
  const de = s.jugador || (s.mercado === 'Total de equipo' ? s.equipo : partidoDe(s)) || s.seleccion;
  return [s.fecha, s.mercado, s.periodo || 'Partido', s.stat, de].join('|');
}

/** Mete una jugada al boleto. Si ya estaba ese mercado, lo reemplaza. Devuelve si se pudo. */
export function agregarAlParlay(jugada) {
  const s = { ...Object.fromEntries(CAMPOS.map((k) => [k, jugada[k] ?? null])), estado: 'pendiente' };
  const i = boleto.findIndex((x) => claveDe(x) === claveDe(s));
  if (i < 0 && boleto.length >= MAX_SELECCIONES) { avisar(`Un parlay lleva máximo ${MAX_SELECCIONES} selecciones.`); return false; }
  cambiarBoleto(i < 0 ? [...boleto, s] : boleto.map((x, j) => (j === i ? s : x)));
  avisar(i < 0 ? `Al parlay: ${s.seleccion}` : `Actualicé en el parlay: ${s.seleccion}`);
  return true;
}

const barra = document.createElement('div');
barra.className = 'parlay-barra';
document.body.appendChild(barra);

function pintarBarra() {
  const n = boleto.length;
  document.body.classList.toggle('con-parlay', n > 0);
  barra.hidden = !n;
  if (n) {
    const momio = momioCalculado(boleto);
    barra.innerHTML = `
      <div class="pl-txt">
        <b>Parlay · ${n} ${n === 1 ? 'selección' : 'selecciones'}${momio && n > 1 ? ` · ${aAmericano(momio)}` : ''}</b>
        <span>${boleto.map((s) => escapar(s.seleccion)).join(' + ')}</span>
      </div>
      <button type="button" class="btn">${n === 1 ? 'Ver' : 'Ver y registrar'}</button>`;
  }
  window.dispatchEvent(new CustomEvent('parlay-cambio', { detail: boleto }));
}
barra.addEventListener('click', (e) => { if (e.target.closest('button')) abrir(); });
window.addEventListener('storage', (e) => { if (e.key === CLAVE_BOLETO) { boleto = leerBoleto(); pintarBarra(); } });

// =========================================================
// Ventana
// =========================================================
const dlg = crearVentana('Parlay');
let ventana = null; // { id, selecciones, campos } · id null = parlay nuevo

/** Abre el boleto, o un parlay ya registrado para editarlo. */
function abrir(apuesta = null, estado = null) {
  const pref = leerPreferencias();
  ventana = apuesta
    ? {
        id: apuesta.id,
        selecciones: apuesta.selecciones.map((s) => ({ ...s })),
        campos: {
          momioTotal: apuesta.momioCasa ? aAmericano(apuesta.momioCasa) : '',
          unidades: redondear(unidadesDe(apuesta)), casa: apuesta.casa, prob: apuesta.probManual ?? '',
          notas: apuesta.notas || '', estado: estado || apuesta.estado, cobrado: apuesta.cobrado ?? '',
        },
      }
    : { id: null, selecciones: boleto.map((s) => ({ ...s })), campos: { momioTotal: '', unidades: pref.unidades ?? 1, casa: pref.casa, prob: '', notas: '' } };
  pintar();
  if (!dlg.open) dlg.showModal();
}
export const editarParlay = (apuesta, estado) => abrir(apuesta, estado);

function pintar() {
  const { id, selecciones, campos: c } = ventana;
  const n = selecciones.length;
  dlg.innerHTML = `
    <form method="dialog" class="apuesta-form" autocomplete="off" novalidate>
      <div class="apuesta-head">
        <p class="dim small" style="margin:0">${id ? 'Editar parlay' : 'Nuevo parlay'}</p>
        <h2>Parlay de ${n}</h2>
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
          ${id ? `
            <label>Resultado<select name="estado">${ESTADOS.map((x) => `<option ${x === c.estado ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
            <label data-cobrado>Cobrado en el cashout (u)<input type="number" step="0.01" min="0" name="cobrado" value="${escapar(c.cobrado)}"></label>` : ''}
          <label class="span-2">Notas<input name="notas" value="${escapar(c.notas)}"></label>
        </div>
        <div class="modelo-box" id="pl-resumen"></div>
        ${almacen.usuario ? '' : pintarAcceso()}
        <div class="apuesta-foot">
          <button type="button" class="btn" data-r="cerrar">${id ? 'Cancelar' : 'Seguir agregando'}</button>
          <button type="submit" class="btn btn-main">${id ? 'Guardar cambios' : 'Registrar parlay'}</button>
        </div>
        ${id ? '' : '<button type="button" class="link danger" data-r="vaciar">Vaciar parlay</button>'}
      </div>
    </form>`;
  resumir();
}

function guardarCampos() {
  const f = dlg.querySelector('form');
  Object.keys(ventana.campos).forEach((k) => { if (f.elements[k]) ventana.campos[k] = f.elements[k].value; });
}

/** Momio, probabilidad y EV con lo que está escrito. */
function calcular() {
  const { selecciones, campos: c } = ventana;
  const calculado = momioCalculado(selecciones);
  const escrito = String(c.momioTotal).trim();
  const momioCasa = escrito ? leerMomioTotal(escrito, calculado) : null;
  const momio = escrito ? momioCasa : calculado;
  const probManual = Number(c.prob) > 0 && Number(c.prob) < 100 ? Number(c.prob) : null;
  const conjunta = probabilidadConjunta(selecciones);
  const prob = probManual ? probManual / 100 : conjunta;
  return { calculado, momioCasa, momio, probManual, conjunta, prob, ev: calcularEV(prob, momio) };
}

function resumir() {
  guardarCampos();
  const { selecciones, campos: c } = ventana;
  const f = dlg.querySelector('form');
  const r = calcular();
  f.elements.momioTotal.placeholder = r.calculado ? `${aAmericano(r.calculado)} (calculado)` : 'Ej. +600';
  f.querySelector('[data-cobrado]')?.classList.toggle('hidden', c.estado !== 'cashout');

  const partes = [];
  if (selecciones.length < 2) partes.push('Agrega al menos 2 selecciones para registrar el parlay.');
  if (r.momio) {
    const u = Number(c.unidades);
    partes.push(`<div class="veredicto">${aAmericano(r.momio)} <span class="dim">· ${r.momio.toFixed(2)}</span></div>${u > 0 ? `Si gana: <b class="pos-txt">${formatoUnidades(u * (r.momio - 1), true)}</b> · ` : ''}prob. implícita ${(100 / r.momio).toFixed(1)}%`);
  } else if (String(c.momioTotal).trim() || selecciones.some((s) => s.momioTexto && !s.momioDecimal)) {
    partes.push('<span class="neg-txt">Momio no válido: usa -110, +120 o 1.91.</span>');
  } else partes.push('<span class="dim">Pon el momio de cada selección, o solo el momio total de tu casa.</span>');

  const repetidos = partidosRepetidos(selecciones);
  if (r.ev !== null) {
    const k = clasificarEV(r.ev);
    partes.push(`Prob. del parlay <b>${(r.prob * 100).toFixed(1)}%</b> · <span class="ev-pill ${k.clase}">${k.texto}</span>${r.probManual ? ' (con tu probabilidad)' : ''}`);
  }
  if (repetidos.length) {
    partes.push(`<span class="dim">Van varias de ${escapar(repetidos.join(' y '))}. Las del mismo partido dependen entre sí:${r.probManual ? '' : ' no calculo el EV multiplicándolas, y'} tu casa puede pagar distinto al momio calculado. Pon el total de tu boleto${r.probManual ? '' : ' y, si la tienes, tu probabilidad'}.</span>`);
  } else if (r.prob === null && selecciones.length > 1) {
    partes.push('<span class="dim">Sin EV: hay selecciones sin probabilidad. Puedes poner la tuya para todo el parlay.</span>');
  }
  if (selecciones.some((s) => s.estado === 'anulada')) partes.push('<span class="dim">El momio total es el original; la selección anulada se descuenta sola del pago.</span>');
  dlg.querySelector('#pl-resumen').innerHTML = partes.join('<br>');
}

async function registrar() {
  const f = dlg.querySelector('form');
  resumir();
  const { id, campos: c } = ventana;
  if (ventana.selecciones.length < 2) { avisar('Un parlay lleva al menos 2 selecciones.'); return; }
  const mala = ventana.selecciones.findIndex((s) => s.momioTexto && !s.momioDecimal);
  if (mala >= 0) { f.querySelector(`[data-momio="${mala}"]`).focus(); avisar('Ese momio no es válido: usa -110, +120 o 1.91.'); return; }
  const r = calcular();
  if (!r.momio) { f.elements.momioTotal.focus(); avisar('Pon el momio de cada selección o el momio total.'); return; }
  if (r.momio >= MOMIO_MAXIMO) { f.elements.momioTotal.focus(); avisar(`El momio debe ser menor a ${aAmericano(MOMIO_MAXIMO)}.`); return; }
  const unidades = Number(c.unidades);
  if (!(unidades > 0)) { f.elements.unidades.focus(); avisar('Escribe cuántas unidades apostaste.'); return; }
  if (c.estado === 'cashout' && c.cobrado === '') { f.elements.cobrado.focus(); avisar('Escribe cuánto cobraste en el cashout.'); return; }
  if (!hayUsuario(f)) return;

  const selecciones = ventana.selecciones.map(({ momioTexto, ...s }) => s);
  const soloModelo = selecciones.every((s) => !s.probManual);
  const datos = {
    fecha: selecciones.map((s) => s.fecha).sort().at(-1), // se decide con el último partido
    casa: c.casa,
    mercado: 'Parlay',
    selecciones,
    seleccion: `Parlay de ${selecciones.length}: ${selecciones.map((s) => s.seleccion).join(' + ')}`,
    stat: null, jugador: '', jugadorId: null, periodo: null, equipo: '', rival: '', lado: null, linea: null,
    momioDecimal: Math.round(r.momio * 1000) / 1000,
    momioCasa: r.momioCasa,
    unidades,
    monto: unidades, // todo va en unidades
    proyeccion: null,
    probModelo: r.conjunta !== null && soloModelo ? Math.round(r.conjunta * 10000) / 10000 : null,
    segunModelo: null, // va en cada selección
    probManual: r.probManual,
    ev: r.ev === null ? null : Math.round(r.ev * 10000) / 10000,
    estado: 'pendiente',
    cobrado: null,
    ganancia: 0,
    notas: c.notas.trim(),
  };
  if (id) {
    const original = almacen.apuestas.find((x) => x.id === id);
    const cobrado = c.estado === 'cashout' ? Number(c.cobrado) || 0 : null;
    if (c.estado !== original?.estado) Object.assign(datos, cambiosPorEstado({ ...datos, cobrado }, c.estado));
    else {
      // No se tocó el resultado: vuelve a salir de las selecciones (pudo quitarse una),
      // salvo cashout o un perdido en el que no se anotó cuál falló
      const fijo = c.estado === 'cashout' || (c.estado === 'perdida' && !original.selecciones.some((s) => s.estado === 'perdida'));
      Object.assign(datos, conGanancia({ ...datos, cobrado, estado: fijo ? c.estado : estadoSegunSelecciones(selecciones) }));
    }
  }
  const boton = f.querySelector('[type="submit"]');
  boton.disabled = true;
  try {
    await guardarApuesta(datos, id);
    if (!id) { guardarPreferencias({ casa: datos.casa, unidades }); cambiarBoleto([]); }
    dlg.close();
    avisar(id ? 'Parlay actualizado.' : `Parlay de ${selecciones.length} registrado a ${aAmericano(datos.momioDecimal)}.`);
  } catch (err) {
    boton.disabled = false;
    avisar(`No se pudo guardar: ${err.message}`);
  }
}

// En un parlay nuevo, lo que se cambia en la ventana queda en el boleto
function sincronizarBoleto() {
  if (!ventana.id) cambiarBoleto(ventana.selecciones.map(({ momioTexto, ...s }) => s));
}

dlg.addEventListener('click', async (e) => {
  if (e.target === dlg) { dlg.close(); return; } // clic fuera de la ventana
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.quitarSel !== undefined) {
    guardarCampos();
    ventana.selecciones.splice(Number(b.dataset.quitarSel), 1);
    sincronizarBoleto();
    if (ventana.selecciones.length) pintar(); else dlg.close();
  }
  if (b.dataset.r === 'cerrar') dlg.close();
  if (b.dataset.r === 'vaciar') { cambiarBoleto([]); dlg.close(); }
  if (b.dataset.r === 'google') {
    try { await entrarConGoogle(); } catch (err) { avisar(`No se pudo iniciar sesión: ${err.message}`); }
  }
});
dlg.addEventListener('input', (e) => {
  const i = e.target.dataset.momio;
  if (i !== undefined) {
    const s = ventana.selecciones[Number(i)];
    s.momioTexto = e.target.value.trim();
    const d = aDecimal(s.momioTexto);
    s.momioDecimal = d ? Math.round(d * 10000) / 10000 : null;
    sincronizarBoleto();
  }
  resumir();
});
dlg.addEventListener('submit', (e) => { e.preventDefault(); registrar(); });

// Al entrar con la cuenta, la ventana abierta deja de pedir el acceso
let habiaUsuario = false;
alCambiar(() => {
  const hay = !!almacen.usuario;
  if (dlg.open && hay !== habiaUsuario) { guardarCampos(); pintar(); }
  habiaUsuario = hay;
});

pintarBarra();
