/* Boleto. Dueño: Edgardo.
   Como el de las casas: cada toque guarda una selección, sin abrir ventanas. Se
   quedan en este navegador hasta que decides qué hacer con ellas, aunque cambies
   de partido, jornada o página. En el boleto eliges para cada una si va simple,
   en un parlay o en ambos, y se registra todo junto. Las que no eliges se quedan.

   - app.js llama a window.Boleto.alternar(seleccion) al tocar una estadística o
     un mercado del partido, y pinta las marcas con el evento 'boleto-cambio'.
   - registro.js llama a agregarAlBoleto(seleccion) desde su formulario. */

import {
  almacen, alCambiar, iniciarAlmacen, entrarConGoogle, guardarApuesta, evaluarContraModelo, construirSeleccion,
  CASAS, PERIODOS, aDecimal, calcularEV, clasificarEV, esMercadoEquipo, fechaCorta, hoyISO, escapar,
} from './almacen.js';
import { calcularParlay, resumenParlay, errorParlay, armarParlay } from './parlay.js';
import { crearVentana, leerPreferencias, guardarPreferencias, avisar, pintarAcceso, hayUsuario } from './ventana.js';

const CLAVE_BOLETO = 'nba_boleto_v1';
const MAX_SELECCIONES = 20;
const MAX_PARLAYS = 4;
const SIMPLE = 'S';
const LETRAS = Array.from({ length: MAX_PARLAYS }, (_, i) => String(i + 1)); // parlays '1', '2'…

// =========================================================
// Estado
// =========================================================
/* selecciones: [{ id, fecha, mercado, periodo, stat, jugador, jugadorId, equipo, rival,
     lado, linea, momio, momios, prob, unidades, texto, modelo, deporte, grupos: ['S', '1'] }]
   deporte 'Otro' = escrita a mano, fuera de la NBA: solo texto, fecha y momio, y solo va en parlay.
   linea, momio, prob y unidades se guardan como se escribieron.
   momios: { OVER, UNDER } que tenía la casa para esa línea, o null. Solo sirve para cambiar de lado.
   parlays: { '1': { unidades, momioTotal, prob } } */
let boleto = leer();

function leer() {
  try {
    const b = JSON.parse(localStorage.getItem(CLAVE_BOLETO) || 'null');
    if (Array.isArray(b?.selecciones)) return { casa: null, parlays: {}, ...b };
  } catch { /* boleto dañado: se empieza otro */ }
  return { selecciones: [], parlays: {}, casa: null };
}

function guardar() {
  try { localStorage.setItem(CLAVE_BOLETO, JSON.stringify(boleto)); } catch { /* sin almacenamiento */ }
  pintarBarra();
}

const partido = (s) => (s.equipo && s.rival ? idPartido(s.equipo, s.rival) : '');

/** El mercado al que pertenece: solo cabe una selección de cada uno. */
const claveDe = (s) => (esAjena(s) ? s.id : [
  s.fecha, s.mercado, s.periodo || 'Partido', s.stat || '',
  s.texto || s.jugador || (s.mercado === 'Total de equipo' ? s.equipo : partido(s)),
].join('|'));

const unidadesUsuales = () => leerPreferencias().unidades ?? 1;

function nueva(s) {
  return {
    id: crypto.randomUUID(), fecha: s.fecha, mercado: s.mercado, periodo: s.periodo ?? null, stat: s.stat ?? null,
    jugador: s.jugador ?? '', jugadorId: s.jugadorId ?? null, equipo: s.equipo ?? '', rival: s.rival ?? '',
    lado: s.lado ?? null, linea: s.linea ?? '', momio: s.momio ?? '', momios: s.momios ?? null, prob: s.prob ?? '',
    unidades: unidadesUsuales(), texto: s.texto ?? null, modelo: s.modelo ?? null, deporte: s.deporte ?? 'NBA', grupos: [],
  };
}

const cabeOtra = () => {
  if (boleto.selecciones.length < MAX_SELECCIONES) return true;
  avisar(`El boleto lleva máximo ${MAX_SELECCIONES} selecciones.`);
  return false;
};

/** Un toque: la agrega; si ya estaba igual, la quita; si era el otro lado o equipo, la cambia. */
function alternar(sel) {
  const s = nueva(sel);
  const i = boleto.selecciones.findIndex((x) => claveDe(x) === claveDe(s));
  const actual = boleto.selecciones[i];
  if (!actual) {
    if (!cabeOtra()) return;
    boleto.selecciones.push(s);
  } else if (s.jugadorId || (actual.lado === s.lado && actual.equipo === s.equipo)) {
    boleto.selecciones.splice(i, 1);
  } else {
    // En el total del partido la línea es la misma; en lo demás hay que escribirla de nuevo
    boleto.selecciones[i] = { ...actual, lado: s.lado, equipo: s.equipo, rival: s.rival, momio: s.momio, momios: s.momios, prob: '', linea: s.linea !== '' ? s.linea : s.mercado === 'Hándicap' ? '' : actual.linea };
  }
  guardar();
}

/** Momio que tenía la casa para ese lado, como se escribe; '' si no se leyó. */
const deCasa = (s, lado) => { const n = s.momios?.[lado]; return n ? `${n > 0 ? '+' : ''}${n}` : ''; };

/** Cambia de lado. El momio de la casa se cambia por el del otro lado; uno escrito a mano se respeta. */
function cambiarLado(s, lado) {
  if (s.momios && s.momio === deCasa(s, s.lado)) s.momio = deCasa(s, lado); // vacío si la casa no lo ofrece
  s.lado = lado;
}

/** Agrega (o reemplaza) una selección ya escrita. Devuelve si se pudo. */
export function agregarAlBoleto(sel) {
  const s = nueva(sel);
  const i = boleto.selecciones.findIndex((x) => claveDe(x) === claveDe(s));
  if (i < 0 && !cabeOtra()) return false;
  if (i < 0) boleto.selecciones.push(s);
  else boleto.selecciones[i] = { ...s, id: boleto.selecciones[i].id, grupos: boleto.selecciones[i].grupos };
  guardar();
  avisar(`En tu boleto: ${jugadaDe(s).seleccion}`);
  return true;
}

// =========================================================
// Cálculos
// =========================================================
const esAjena = (s) => s.deporte === 'Otro';
const usaLinea = (s) => (s.mercado === 'Prop de jugador' && !esSiNo(s.stat)) || (esMercadoEquipo(s.mercado) && s.mercado !== 'Moneyline');
const momioMalo = (s) => String(s.momio).trim() !== '' && !aDecimal(s.momio);
const probEscrita = (t) => (Number(t) > 0 && Number(t) < 100 ? Number(t) : null);
const redondeo = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/** La selección con su probabilidad del modelo y EV, en el formato en que se guarda una apuesta. */
function jugadaDe(s) {
  const linea = esSiNo(s.stat) ? LINEA_SI_NO : usaLinea(s) && String(s.linea).trim() !== '' && Number.isFinite(Number(s.linea)) ? Number(s.linea) : null;
  const decimal = aDecimal(s.momio);
  const m = s.modelo && linea !== null
    // La probabilidad no depende del momio; sin él se evalúa con uno parejo
    ? evaluarContraModelo({
        jugadorProy: { proj: { [s.stat]: s.modelo.proyeccion }, blowout_risk: s.modelo.riesgo, b2b: s.modelo.b2b },
        stat: s.stat, linea, decimal: decimal ?? 2, lado: s.lado, margen: s.modelo.margen,
      })
    : null;
  const probManual = probEscrita(s.prob);
  const prob = probManual ? probManual / 100 : m?.prob ?? null;
  const ev = calcularEV(prob, decimal);
  const d = {
    deporte: s.deporte ?? 'NBA', fecha: s.fecha, mercado: s.mercado, periodo: s.periodo, stat: s.stat, jugador: s.jugador, jugadorId: s.jugadorId,
    equipo: s.equipo, rival: s.rival, lado: s.lado, linea,
    momioDecimal: decimal ? redondeo(decimal, 3) : null,
    proyeccion: s.modelo?.proyeccion ?? null,
    probModelo: m ? redondeo(m.prob, 3) : null,
    segunModelo: m?.segunModelo ?? null,
    probManual,
    ev: ev === null ? null : redondeo(ev, 4),
  };
  return { ...d, seleccion: s.texto?.trim() || (esAjena(s) ? 'Otro deporte' : construirSeleccion(d)), regla: m?.regla ?? null };
}

const sinRegla = ({ regla, ...d }) => d;
const delGrupo = (g) => boleto.selecciones.filter((s) => s.grupos.includes(g));
const parlaysUsados = () => LETRAS.filter((g) => delGrupo(g).length);
const datosParlay = (g) => (boleto.parlays[g] ??= { unidades: unidadesUsuales(), momioTotal: '', prob: '' });

// =========================================================
// Barra fija
// =========================================================
const barra = document.createElement('div');
barra.className = 'boleto-barra';
document.body.appendChild(barra);

function pintarBarra() {
  const n = boleto.selecciones.length;
  document.body.classList.toggle('con-boleto', n > 0);
  barra.hidden = !n;
  if (n) {
    barra.innerHTML = `
      <span class="bol-num">${n}</span>
      <div class="bol-txt"><b>Mi boleto</b><span>${boleto.selecciones.map((s) => escapar(jugadaDe(s).seleccion)).join(' · ')}</span></div>
      <button type="button" class="btn">Ver boleto</button>`;
  }
  window.dispatchEvent(new CustomEvent('boleto-cambio', { detail: boleto.selecciones }));
}
barra.addEventListener('click', () => { pintar(); dlg.showModal(); });
window.addEventListener('storage', (e) => {
  if (e.key !== CLAVE_BOLETO) return;
  boleto = leer();
  pintarBarra();
  if (dlg.open) pintar();
});

// =========================================================
// Ventana
// =========================================================
const dlg = crearVentana('Mi boleto');

function filaSeleccion(s) {
  const id = escapar(s.id);
  const campo = (k, etiqueta, extra = '') => `<label>${etiqueta}<input data-id="${id}" data-k="${k}" value="${escapar(s[k])}" ${extra}></label>`;
  const usados = parlaysUsados();
  // Siempre se ofrece un parlay más de los que ya tienen selecciones
  const grupos = [...(esAjena(s) ? [] : [SIMPLE]), ...LETRAS.filter((g) => usados.includes(g) || g === LETRAS.find((x) => !usados.includes(x)))];
  const titulo = esAjena(s) ? s.texto || 'Otro deporte' : s.jugador || (s.texto ? s.texto : s.mercado.startsWith('Total (') ? `${s.equipo} vs ${s.rival}` : s.equipo);
  const detalle = [s.stat ? statInfo(s.stat).nombre : s.mercado, s.jugador && s.equipo ? `${s.equipo} vs ${s.rival}` : titulo === s.equipo && s.rival ? `vs ${s.rival}` : '', fechaCorta(s.fecha).slice(0, 5)];
  return `
    <li class="bol-sel" data-sel="${id}">
      <div class="bol-cab">
        ${esAjena(s)
          ? `<label class="bol-ajena">Otro deporte<input data-id="${id}" data-k="texto" maxlength="120" placeholder="Ej. Kansas City Chiefs -3.5" value="${escapar(s.texto)}"></label>`
          : `<div><b>${escapar(titulo)}</b><small>${detalle.filter(Boolean).map(escapar).join(' · ')}</small></div>`}
        <button type="button" class="quitar" data-quitar-sel="${id}" aria-label="Quitar ${escapar(titulo)}">×</button>
      </div>
      <div class="bol-campos">
        ${s.lado ? `<div class="lados" role="group" aria-label="Lado">${['OVER', 'UNDER'].map((l) => `<button type="button" data-id="${id}" data-lado="${l}" aria-pressed="${s.lado === l}" class="${l === 'UNDER' ? 'under' : ''} ${s.lado === l ? 'on' : ''}">${nombreLado(s.stat, l)}</button>`).join('')}</div>` : ''}
        ${esMercadoEquipo(s.mercado) ? `<label>Periodo<select data-id="${id}" data-k="periodo">${PERIODOS.map((p) => `<option ${p === (s.periodo || 'Partido') ? 'selected' : ''}>${p}</option>`).join('')}</select></label>` : ''}
        ${usaLinea(s) ? campo('linea', s.mercado === 'Hándicap' ? 'Hándicap' : 'Línea', `type="number" step="0.5" placeholder="${s.mercado === 'Hándicap' ? '-5.5' : ''}"`) : ''}
        ${esAjena(s) ? campo('fecha', 'Fecha', 'type="date"') : ''}
        ${campo('momio', 'Momio', 'placeholder="-110"')}
        ${s.modelo || esAjena(s) ? '' : campo('prob', 'Tu prob. %', 'type="number" step="0.1" min="0" max="100" placeholder="Opcional"')}
      </div>
      <p class="bol-info" data-info="${id}"></p>
      <div class="bol-grupos" role="group" aria-label="Cómo va ${escapar(titulo)}">
        ${grupos.map((g) => `<button type="button" data-id="${id}" data-grupo-sel="${g}" aria-pressed="${s.grupos.includes(g)}" class="${s.grupos.includes(g) ? 'on' : ''}">${g === SIMPLE ? 'Simple' : `Parlay ${g}`}</button>`).join('')}
        ${s.grupos.includes(SIMPLE) ? `<label class="bol-u">Unidades<input type="number" step="0.25" min="0" data-id="${id}" data-k="unidades" value="${escapar(s.unidades)}"></label>` : ''}
      </div>
    </li>`;
}

function cajaParlay(g) {
  const p = datosParlay(g);
  const campo = (k, etiqueta, extra) => `<label>${etiqueta}<input data-parlay-boleto="${g}" data-k="${k}" value="${escapar(p[k])}" ${extra}></label>`;
  return `
    <section class="modelo-box bol-parlay">
      <h3>Parlay ${g} · ${delGrupo(g).length} ${delGrupo(g).length === 1 ? 'selección' : 'selecciones'}</h3>
      <div class="bol-campos">
        ${campo('unidades', 'Unidades', 'type="number" step="0.25" min="0"')}
        ${campo('momioTotal', 'Momio total', '')}
        ${campo('prob', 'Tu prob. %', 'type="number" step="0.1" min="0" max="100" placeholder="Opcional"')}
      </div>
      <div data-resumen="${g}"></div>
    </section>`;
}

function pintar() {
  const n = boleto.selecciones.length;
  if (!n) { dlg.close(); return; }
  const casa = boleto.casa ?? leerPreferencias().casa;
  const arriba = dlg.scrollTop;
  const nombre = dlg.querySelector('[name="nombre"]')?.value ?? '';
  dlg.innerHTML = `
    <form method="dialog" class="apuesta-form" autocomplete="off" novalidate>
      <div class="apuesta-head bol-head">
        <h2>Mi boleto</h2>
        <button type="button" class="quitar" data-r="cerrar" aria-label="Cerrar">×</button>
      </div>
      <div class="apuesta-body">
        ${n > 1 ? `<div class="bol-todas"><span>Pasar todas a:</span><button type="button" class="btn btn-sm" data-todas="S">Simples</button><button type="button" class="btn btn-sm" data-todas="1">Un parlay</button></div>` : ''}
        <ul class="bol-lista">${boleto.selecciones.map(filaSeleccion).join('')}</ul>
        <button type="button" class="btn btn-sm bol-mas" data-r="ajena">＋ Agregar algo que no es NBA</button>
        ${parlaysUsados().map(cajaParlay).join('')}
        <label class="bol-casa">Casa<select data-casa>${CASAS.map((c) => `<option ${c === casa ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        ${almacen.usuario ? '' : pintarAcceso()}
        <p class="bol-que" id="bol-que"></p>
        <div class="apuesta-foot">
          <button type="button" class="btn" data-r="cerrar">Seguir eligiendo</button>
          <button type="submit" class="btn btn-main">Registrar</button>
        </div>
        <button type="button" class="link danger" data-r="vaciar">Vaciar boleto</button>
      </div>
    </form>`;
  if (nombre && dlg.querySelector('[name="nombre"]')) dlg.querySelector('[name="nombre"]').value = nombre;
  resumir();
  dlg.scrollTop = arriba;
}

/** Actualiza textos y totales sin tocar los campos que se están escribiendo. */
function resumir() {
  boleto.selecciones.forEach((s) => {
    const j = jugadaDe(s);
    const partes = [];
    if (s.modelo && esSiNo(s.stat)) partes.push(`Según el modelo, <b>${enPorciento(s.lado === 'UNDER' ? 1 - s.modelo.proyeccion : s.modelo.proyeccion)}</b> de que salga ${nombreLado(s.stat, s.lado)}`);
    else if (s.modelo) partes.push(`Proyección <b>${s.modelo.proyeccion.toFixed(1)}</b>`);
    if (j.regla) {
      const tono = j.segunModelo === 'si' ? 'pos-txt' : j.segunModelo === 'no' ? 'neg-txt' : 'dim';
      partes.push(`el modelo dice <b class="${tono}">${j.regla}</b>`, `prob. ${Math.round(j.probModelo * 100)}%`);
    }
    if (j.ev !== null) { const c = clasificarEV(j.ev); partes.push(`<span class="ev-pill ${c.clase}">${c.texto}</span>`); }
    if (momioMalo(s)) partes.push('<span class="neg-txt">Momio no válido: usa -110, +120 o 1.91.</span>');
    dlg.querySelector(`[data-info="${CSS.escape(s.id)}"]`).innerHTML = partes.join(' · ');
  });
  parlaysUsados().forEach((g) => {
    const p = datosParlay(g);
    const sel = delGrupo(g).map(jugadaDe);
    const r = calcularParlay(sel, p.momioTotal, p.prob);
    dlg.querySelector(`[data-resumen="${g}"]`).innerHTML = resumenParlay(sel, r, p.unidades);
    dlg.querySelector(`[data-parlay-boleto="${g}"][data-k="momioTotal"]`).placeholder = r.calculado && sel.length > 1 ? r.textoCalculado.split(' ')[0] : 'Ej. +600';
  });

  const simples = delGrupo(SIMPLE).length;
  const parlays = parlaysUsados().length;
  const quedan = boleto.selecciones.filter((s) => !s.grupos.length).length;
  const total = simples + parlays;
  const lista = [simples && `${simples} ${simples === 1 ? 'simple' : 'simples'}`, parlays && `${parlays} ${parlays === 1 ? 'parlay' : 'parlays'}`].filter(Boolean).join(' y ');
  dlg.querySelector('#bol-que').textContent = total
    ? `${quedan ? `${quedan} sin elegir ${quedan === 1 ? 'se queda' : 'se quedan'} en tu boleto.` : ''}`
    : 'Elige en cada selección si va simple, en parlay o en ambos.';
  const boton = dlg.querySelector('[type="submit"]');
  boton.textContent = total ? `Registrar ${lista}` : 'Registrar';
  boton.disabled = !total || registrando;
}

// =========================================================
// Registrar
// =========================================================
let registrando = false;

function fallar(texto, campo) {
  avisar(texto);
  dlg.querySelector(campo)?.focus();
  return null;
}

/** Arma todas las apuestas elegidas. Si algo falta avisa y devuelve null: o van todas o ninguna. */
function armarApuestas(casa) {
  const lista = [];
  const comun = { casa, estado: 'pendiente', cobrado: null, ganancia: 0, notas: '' };
  for (const s of boleto.selecciones.filter((x) => x.grupos.length)) {
    const campo = (k) => `[data-id="${CSS.escape(s.id)}"][data-k="${k}"]`;
    if (esAjena(s) && !s.texto.trim()) return fallar('Escribe qué apostaste en el otro deporte.', campo('texto'));
    if (!s.fecha) return fallar('Pon la fecha del partido.', campo('fecha'));
    const j = jugadaDe(s);
    if (usaLinea(s) && j.linea === null) return fallar(`Falta la línea de ${s.jugador || s.equipo}.`, campo('linea'));
    if (momioMalo(s)) return fallar('Ese momio no es válido: usa -110, +120 o 1.91.', campo('momio'));
    if (!s.grupos.includes(SIMPLE)) continue;
    if (!j.momioDecimal) return fallar(`Falta el momio de ${j.seleccion}.`, campo('momio'));
    const unidades = Number(s.unidades);
    if (!(unidades > 0)) return fallar(`Escribe cuántas unidades van en ${j.seleccion}.`, campo('unidades'));
    lista.push({ grupo: SIMPLE, ids: [s.id], datos: { ...sinRegla(j), ...comun, unidades, monto: unidades } }); // todo va en unidades
  }
  for (const g of parlaysUsados()) {
    const p = datosParlay(g);
    const sel = delGrupo(g);
    const jugadas = sel.map((s) => ({ ...sinRegla(jugadaDe(s)), estado: 'pendiente' }));
    const error = errorParlay(jugadas, p);
    if (error) return fallar(`Parlay ${g}: ${error.texto}`, `[data-parlay-boleto="${g}"][data-k="${error.campo}"]`);
    lista.push({ grupo: g, ids: sel.map((s) => s.id), datos: { ...comun, ...armarParlay(jugadas, p) } });
  }
  return lista;
}

async function registrar() {
  if (registrando) return;
  const f = dlg.querySelector('form');
  const casa = f.querySelector('[data-casa]').value;
  const lista = armarApuestas(casa);
  if (!lista?.length || !hayUsuario(f)) return;
  registrando = true;
  resumir();
  let hechas = 0;
  let ultima = null;
  let aviso;
  try {
    for (const { grupo, ids, datos } of lista) {
      await guardarApuesta(datos);
      hechas += 1;
      ultima = datos.unidades;
      // Lo ya guardado sale del boleto al momento: si algo falla después, no se duplica al reintentar
      boleto.selecciones.forEach((s) => { if (ids.includes(s.id)) { s.grupos = s.grupos.filter((g) => g !== grupo); s.registrada = true; } });
      if (grupo !== SIMPLE) delete boleto.parlays[grupo];
      boleto.selecciones = boleto.selecciones.filter((s) => !(s.registrada && !s.grupos.length));
      guardar();
    }
    boleto.selecciones.forEach((s) => { delete s.registrada; });
    guardar();
    dlg.close();
    aviso = hechas === 1 ? 'Apuesta registrada.' : `${hechas} apuestas registradas.`;
  } catch (err) {
    aviso = `${hechas ? `Se guardaron ${hechas} de ${lista.length}. ` : ''}No se pudo guardar: ${err.message}`;
  } finally {
    registrando = false;
    if (ultima !== null) guardarPreferencias({ casa, unidades: ultima });
    if (dlg.open) pintar();
  }
  avisar(aviso); // al final: repintar la ventana borra el aviso
}

// =========================================================
// Eventos
// =========================================================
const buscar = (id) => boleto.selecciones.find((s) => s.id === id);

dlg.addEventListener('click', async (e) => {
  if (e.target === dlg) { dlg.close(); return; } // clic fuera de la ventana
  const b = e.target.closest('button');
  if (!b || registrando) return;
  const { quitarSel, grupoSel, lado, todas, id, r } = b.dataset;
  if (quitarSel) boleto.selecciones = boleto.selecciones.filter((s) => s.id !== quitarSel);
  else if (grupoSel) {
    const s = buscar(id);
    s.grupos = s.grupos.includes(grupoSel) ? s.grupos.filter((g) => g !== grupoSel) : [...s.grupos, grupoSel];
  } else if (lado) cambiarLado(buscar(id), lado);
  else if (todas) boleto.selecciones.forEach((s) => { s.grupos = todas === SIMPLE && esAjena(s) ? [] : [todas]; });
  else if (r === 'ajena') {
    if (!cabeOtra()) return;
    // Entra al parlay que ya se está armando; si hay varios o ninguno, se elige a mano
    const usados = parlaysUsados();
    const s = { ...nueva({ fecha: hoyISO(), mercado: 'Otro', texto: '', deporte: 'Otro' }), grupos: usados.length === 1 ? usados : [] };
    boleto.selecciones.push(s);
    guardar();
    pintar();
    dlg.querySelector(`[data-id="${CSS.escape(s.id)}"][data-k="texto"]`).focus();
    return;
  } else if (r === 'vaciar') boleto = { selecciones: [], parlays: {}, casa: boleto.casa };
  else {
    if (r === 'cerrar') dlg.close();
    if (r === 'google') {
      try { await entrarConGoogle(); } catch (err) { avisar(`No se pudo iniciar sesión: ${err.message}`); }
    }
    return;
  }
  guardar();
  // Se repinta todo: se devuelve el foco al mismo botón para quien navega con teclado
  const mismo = grupoSel ? `[data-id="${CSS.escape(id)}"][data-grupo-sel="${grupoSel}"]` : lado ? `[data-id="${CSS.escape(id)}"][data-lado="${lado}"]` : null;
  pintar();
  if (mismo) dlg.querySelector(mismo)?.focus({ preventScroll: true });
});

dlg.addEventListener('input', (e) => {
  const { id, k, parlayBoleto, casa } = e.target.dataset;
  if (casa !== undefined) boleto.casa = e.target.value;
  else if (id && k === 'periodo') {
    const s = buscar(id);
    if (boleto.selecciones.some((x) => x !== s && claveDe(x) === claveDe({ ...s, periodo: e.target.value }))) {
      e.target.value = s.periodo || 'Partido';
      avisar('Ya tienes ese mercado de ese periodo en el boleto.');
      return;
    }
    s.periodo = e.target.value;
  } else if (id && k) {
    const s = buscar(id);
    // Con otra línea, el momio que traía la casa ya no vale
    if (k === 'linea' && s.momios && s.momio) {
      if (s.momio === deCasa(s, s.lado)) {
        s.momio = '';
        dlg.querySelector(`[data-id="${CSS.escape(id)}"][data-k="momio"]`).value = '';
      }
      s.momios = null;
    }
    s[k] = e.target.value;
  }
  else if (parlayBoleto) datosParlay(parlayBoleto)[k] = e.target.value;
  else return;
  guardar();
  resumir();
});

// Enter pasa al siguiente campo vacío en vez de registrar
dlg.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
  e.preventDefault();
  const campos = [...dlg.querySelectorAll('input[data-k="linea"], input[data-k="momio"]')];
  campos.slice(campos.indexOf(e.target) + 1).find((x) => !x.value)?.focus();
});
dlg.addEventListener('submit', (e) => { e.preventDefault(); registrar(); });

// Al entrar con la cuenta, la ventana abierta deja de pedir el acceso
let habiaUsuario = false;
alCambiar(() => {
  const hay = !!almacen.usuario;
  if (dlg.open && hay !== habiaUsuario && !registrando) pintar();
  habiaUsuario = hay;
});

// Cuando cambia la jornada, app.js necesita recalcular las marcas de "ya aposté"
window.addEventListener('jornada-cargada', () => {
  window.dispatchEvent(new CustomEvent('apuestas-cambiaron', { detail: almacen }));
});

window.Boleto = { alternar };
pintarBarra();
// En apuestas.html lo arranca registro.js
if (!document.querySelector('script[src$="registro.js"]')) {
  iniciarAlmacen().catch((err) => console.error('No se pudo iniciar el registro de apuestas:', err));
}
