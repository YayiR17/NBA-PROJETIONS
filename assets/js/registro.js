/* Mis apuestas: registro por persona, calendario de P&L y análisis.
   Dueño: Edgardo. Página: apuestas.html.

   Guarda en Firebase (cuenta con correo o Google) cuando FIREBASE_CONFIG trae datos
   (assets/js/firebase-config.js). Si vale null, guarda en este navegador.
   Lee las proyecciones de data/ con Datos (data.js) y calcula la probabilidad
   del modelo con Apuesta (betting.js), sin modificarlos. */

// =========================================================
// 1. CONFIG
// =========================================================
import {
  almacen, alCambiar, iniciarAlmacen, entrarConGoogle, entrarLocal, salir,
  crearCuenta, entrarConCorreo, recuperarContrasena,
  guardarApuesta as guardarEnAlmacen, CASAS, MERCADOS, LADOS, ESTADOS, PERIODOS, esMercadoEquipo,
  aDecimal, aAmericano, calcularEV, calcularGanancia, clasificarEV, evaluarContraModelo,
  construirSeleccion, porcentaje, hoyISO, aISO, fechaCorta, escapar,
  unidadesDe, gananciaEnUnidades, formatoUnidades,
} from './almacen.js';
import { esParlay, pintarSelecciones, cambiosPorEstado, editarParlay } from './parlay.js';
import { agregarAlBoleto } from './boleto.js';
import { pintarCurva } from './curva.js';

// Opción del formulario para lo que no es NBA: solo texto, fecha y momio, y va al boleto
const OTRO_DEPORTE = 'Otro deporte';
const PENDIENTES_A_LA_VISTA = 6;
const LISTA_CORTA = 24;   // apuestas que se pintan antes de «Ver todas»
const MUESTRA_MIN = 5;    // apuestas mínimas para entrar en "mejor / peor"
const EQUIPOS = Object.keys(EQUIPOS_NBA);

// Claves de estadística para props: las del catálogo (stats.js)
const STATS_PROPS = Object.keys(CATALOGO_STATS);
const nombreStat = (k) => (k ? statInfo(k).nombre : '');

// Formas de agrupar el análisis: [id, etiqueta, clave de cada apuesta]
const AGRUPACIONES = [
  ['jugador', 'Jugador', (a) => a.jugador],
  ['equipo', 'Equipo', (a) => a.equipo],
  ['mercado', 'Mercado', (a) => a.mercado],
  ['stat', 'Tipo de prop', (a) => (a.mercado === 'Prop de jugador' ? nombreStat(a.stat) : null)],
  ['jugadorStat', 'Jugador + prop', (a) => (a.jugador && a.stat ? `${a.jugador} · ${statInfo(a.stat).label}` : null)],
  ['lado', 'Over / Under', (a) => (a.lado && esSiNo(a.stat) ? `${nombreLado(a.stat, a.lado)} (dobles)` : a.lado)],
  ['periodo', 'Periodo (equipos)', (a) => (esMercadoEquipo(a.mercado) ? a.periodo || 'Partido' : null)],
  ['modelo', 'Contra el modelo', (a) => ({ si: 'A favor del modelo', no: 'En contra del modelo', nobet: 'El modelo decía NO BET' }[a.segunModelo] || null)],
  ['numSelecciones', 'Simple o parlay', (a) => (esParlay(a) ? `Parlay de ${a.selecciones.length}` : a.mercado === 'Parlay' ? 'Parlay (sin detalle)' : 'Simple')],
  ['rangoMomio', 'Rango de momio', (a) => rangoMomio(a.momioDecimal)],
  ['evClase', 'EV al apostar', (a) => clasificarEV(a.ev).grupo],
  ['casa', 'Casa', (a) => a.casa],
  ['diaSemana', 'Día de la semana', (a) => (a.fecha ? ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date(`${a.fecha}T12:00:00`).getDay()] : null)],
  ['usuarioNombre', 'Persona', (a) => a.usuarioNombre],
];

// =========================================================
// 2. ESTADO
// =========================================================
const state = {
  jornadas: [],              // fechas con proyecciones en data/
  proyecciones: {},          // { 'aaaa-mm-dd': datos de la jornada }
  vista: 'mes',              // mes | registrar | analisis | grupo
  mesVisible: inicioDeMes(new Date()),
  diaSeleccionado: null,
  filtroUsuario: 'yo',       // yo | todos | uid (Mi mes y ¿Dónde me va bien?)
  filtroGrupo: 'todos',      // lo mismo, en la pestaña Grupo
  verPendientes: false,
  verTodas: false,
  agruparPor: 'stat',
  periodo: 'todo',           // todo | mes | 30d | 7d
  filtroMercado: 'todos',
  grupoAbierto: null,
  editandoId: null,
  modoAcceso: 'crear',       // crear | entrar (pantalla de acceso)
  enviando: false,
  prellenado: null,          // datos que llegan desde la página de proyecciones
  formularioSucio: false,
  mensaje: null,
  cargando: true,
};


// =========================================================
// 3. ACCESO A DATOS
// =========================================================
// Guarda y muestra el error si falla; devuelve true si se guardó
async function guardarApuesta(datos, id) {
  try {
    await guardarEnAlmacen(datos, id);
    return true;
  } catch (err) {
    mostrarMensaje('error', `No se pudo guardar: ${err.message}`);
    return false;
  }
}

async function entrar() {
  try { await entrarConGoogle(); } catch (err) { mostrarMensaje('error', `No se pudo iniciar sesión: ${err.message}`); }
}

async function cerrarSesion() {
  try { await salir(); } catch (err) { mostrarMensaje('error', err.message); }
}

async function cambiarEstado(id, estado) {
  const a = almacen.apuestas.find((x) => x.id === id);
  if (!a) return;
  if (estado === 'cashout' && esParlay(a)) { render(); editarParlay(a, 'cashout'); return; }
  if (estado === 'cashout') { // necesita el monto cobrado: se abre la edición
    state.editandoId = id;
    state.prellenado = { estado: 'cashout' };
    state.vista = 'registrar';
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (await guardarApuesta(cambiosPorEstado(a, estado), id)) render();
}

// Botones de «Por liquidar»: la apuesta desaparece de la lista, así que se puede deshacer
const antesDeLiquidar = {};
async function liquidar(id, estado) {
  const a = almacen.apuestas.find((x) => x.id === id);
  if (!a) return;
  antesDeLiquidar[id] = { estado: a.estado, ganancia: a.ganancia ?? 0, ...(esParlay(a) ? { selecciones: a.selecciones, cobrado: a.cobrado ?? null } : {}) };
  if (!await guardarApuesta(cambiosPorEstado(a, estado), id)) return;
  render();
  mostrarMensaje('ok', `${esParlay(a) ? `Parlay de ${a.selecciones.length}` : a.seleccion}: ${estado}.`, id);
}

async function deshacerLiquidar(id) {
  if (!antesDeLiquidar[id] || !await guardarApuesta(antesDeLiquidar[id], id)) return;
  delete antesDeLiquidar[id];
  state.mensaje = null;
  render();
}

async function desactivarApuesta(id) {
  if (!confirm('¿Quitar esta apuesta del registro?')) return;
  if (await guardarApuesta({ activo: false }, id)) render();
}

// Proyecciones de Luis: se cargan por jornada solo para autocompletar
async function cargarJornadas() {
  state.jornadas = await Datos.jornadas();
}

async function proyeccionesDe(fecha) {
  if (!state.jornadas.includes(fecha)) return null;
  if (!state.proyecciones[fecha]) {
    try { state.proyecciones[fecha] = await Datos.jornada(fecha); } catch { return null; }
  }
  return state.proyecciones[fecha];
}

// =========================================================
// Cálculos
// =========================================================
const estaLiquidada = (a) => ['ganada', 'perdida', 'cashout'].includes(a.estado);

function rangoMomio(d) {
  if (!d) return null;
  if (d < 1.5) return '1 · Favorito fuerte (−200 o menos)';
  if (d < 1.87) return '2 · Favorito (−199 a −116)';
  if (d <= 2.15) return '3 · Parejo (−115 a +115)';
  if (d < 3) return '4 · Underdog (+116 a +199)';
  return '5 · Underdog grande (+200 o más)';
}

function sumarDias(f, n) { const x = new Date(f); x.setDate(x.getDate() + n); return x; }
function inicioDeMes(f) { return new Date(f.getFullYear(), f.getMonth(), 1); }
function dinero(n) { return formatoUnidades(n, true); } // todo se muestra en unidades
function montoCompacto(n) { return `${Math.abs(Math.round(n * 10) / 10)}u`; }
function claseSigno(n) { return n > 0 ? 'pos-txt' : n < 0 ? 'neg-txt' : 'dim'; }

// El mensaje va en su propio contenedor para no borrar lo que se escribe
function mostrarMensaje(tipo, texto, deshacer = null) {
  state.mensaje = { tipo, texto, deshacer };
  renderMensaje();
  clearTimeout(mostrarMensaje.t);
  mostrarMensaje.t = setTimeout(() => { state.mensaje = null; renderMensaje(); }, deshacer ? 8000 : 4500);
}

function apuestasFiltradas(filtro = state.filtroUsuario) {
  if (filtro === 'todos') return almacen.apuestas;
  const uid = filtro === 'yo' ? almacen.usuario?.uid : filtro;
  return almacen.apuestas.filter((a) => a.usuarioId === uid);
}

function apuestasDelPeriodo(lista) {
  if (state.periodo === 'todo') return lista;
  if (state.periodo === 'mes') { const p = hoyISO().slice(0, 7); return lista.filter((a) => a.fecha?.startsWith(p)); }
  const desde = aISO(sumarDias(new Date(), state.periodo === '7d' ? -6 : -29));
  return lista.filter((a) => (a.fecha || '') >= desde);
}

function listaUsuarios() {
  const m = new Map();
  almacen.apuestas.forEach((a) => m.set(a.usuarioId, a.usuarioNombre));
  return [...m.entries()];
}

function resumir(lista) {
  const r = { apuestas: 0, ganadas: 0, perdidas: 0, pendientes: 0, apostado: 0, ganancia: 0, sumaEV: 0, conEV: 0 };
  lista.forEach((a) => {
    if (a.estado === 'pendiente') { r.pendientes += 1; return; }
    if (a.estado === 'anulada') return;
    r.apuestas += 1;
    r.apostado += unidadesDe(a);
    r.ganancia += gananciaEnUnidades(a);
    if (a.estado === 'ganada') r.ganadas += 1;
    if (a.estado === 'perdida') r.perdidas += 1;
    if (a.ev !== null && a.ev !== undefined) { r.sumaEV += a.ev; r.conEV += 1; }
  });
  r.roi = r.apostado ? r.ganancia / r.apostado : null;
  r.acierto = r.ganadas + r.perdidas ? r.ganadas / (r.ganadas + r.perdidas) : null;
  return r;
}

function agrupar(lista, id) {
  const fn = AGRUPACIONES.find(([k]) => k === id)[2];
  const grupos = {};
  let sinDato = 0;
  lista.forEach((a) => {
    const clave = fn(a);
    if (!clave) { sinDato += 1; return; }
    (grupos[clave] ??= []).push(a);
  });
  return { grupos: Object.entries(grupos).map(([clave, aps]) => ({ clave, aps, r: resumir(aps) })), sinDato };
}

/* Selecciones NBA de los parlays, una por una y solo con aciertos: el dinero es del
   parlay completo. Las de otros deportes no cuentan. */
function jugadasEnParlay(apuestas) {
  return apuestas.filter(esParlay)
    .flatMap((a) => a.selecciones.map((s) => ({ ...s, casa: a.casa, usuarioNombre: a.usuarioNombre })))
    .filter((s) => s.deporte !== 'Otro' && ['ganada', 'perdida'].includes(s.estado))
    .filter((s) => ['todos', 'Parlay', s.mercado].includes(state.filtroMercado));
}

function renderEnParlay(apuestas, etiqueta) {
  if (state.agruparPor === 'numSelecciones') return '';
  const grupos = {};
  const fn = AGRUPACIONES.find(([k]) => k === state.agruparPor)[2];
  jugadasEnParlay(apuestas).forEach((s) => {
    const clave = fn(s);
    if (!clave) return;
    const g = (grupos[clave] ??= { ganadas: 0, total: 0 });
    g.total += 1;
    if (s.estado === 'ganada') g.ganadas += 1;
  });
  const filas = Object.entries(grupos).sort(([, x], [, y]) => y.total - x.total || y.ganadas - x.ganadas);
  if (!filas.length) return '';
  return `
    <section class="card">
      <h2 class="pad" style="margin:0;padding-bottom:0">Tus selecciones NBA en parlays</h2>
      <div class="scroll-x"><table>
        <thead><tr><th class="plain">${etiqueta}</th><th class="plain">Selecciones</th><th class="plain">Récord</th><th class="plain">Acierto</th></tr></thead>
        <tbody>${filas.map(([clave, g]) => `
          <tr><td class="name">${escapar(clave)}</td><td>${g.total}</td><td>${g.ganadas}-${g.total - g.ganadas}</td><td>${Math.round(g.ganadas / g.total * 100)}%</td></tr>`).join('')}
        </tbody>
      </table></div>
      <p class="note bordered">Cuenta cada selección por separado, aunque el parlay se haya perdido por otra. Las unidades se quedan en el parlay completo, y lo que no es NBA no aparece.</p>
    </section>`;
}

// =========================================================
// 4. RENDER
// =========================================================
const $app = document.getElementById('app');

function render() {
  if (state.cargando) { $app.innerHTML = '<div class="ap-in"><p class="dim">Cargando…</p></div>'; return; }
  if (!almacen.usuario) {
    $app.innerHTML = renderLogin();
    renderMensaje();
    return;
  }
  const dia = document.activeElement?.dataset?.dia; // para no perder el foco del calendario
  const vistas = { mes: renderMes, registrar: renderRegistrar, analisis: renderAnalisis, grupo: renderGrupo };
  $app.innerHTML = `${vistas[state.vista]()}
    <p class="ap-in ap-cuenta">${escapar(almacen.usuario.nombre)} · ${almacen.modo === 'local' ? 'modo local (solo este navegador)' : 'en línea'} · <button class="link" data-accion="salir">Salir</button></p>`;
  renderMensaje();
  if (dia) $app.querySelector(`[data-dia="${dia}"]`)?.focus({ preventScroll: true });
  dibujarCurva();
  if (state.vista === 'registrar') {
    const form = $app.querySelector('form[data-form="apuesta"]');
    actualizarCamposForm(form);
    actualizarListaJugadores(form);
    actualizarModelo(form);
  }
}

function renderSiNoSeEscribe() {
  if (state.vista === 'registrar' && state.formularioSucio) return;
  render();
}

function renderMensaje() {
  const caja = document.getElementById('mensaje');
  caja.innerHTML = state.mensaje ? `<div class="flash ${state.mensaje.tipo}">${escapar(state.mensaje.texto)}${state.mensaje.deshacer ? ` <button class="link" data-deshacer="${escapar(state.mensaje.deshacer)}">Deshacer</button>` : ''}</div>` : '';
}

function renderLogin() {
  if (almacen.modo === 'firebase') {
    const crear = state.modoAcceso === 'crear';
    return `${renderBienvenida()}
      <section class="card pad acceso">
        <h2>${crear ? 'Crea tu cuenta' : 'Entra a tu cuenta'}</h2>
        <p class="dim">Registra tus apuestas del día y lleva tu calendario y tu análisis. Las apuestas de todos se ven en "Grupo".</p>
        <form data-form="acceso" class="stack-sm">
          ${crear ? '<input name="nombre" required maxlength="40" placeholder="Tu nombre (lo ven los demás)" aria-label="Tu nombre" autocomplete="nickname">' : ''}
          <input name="correo" type="email" required placeholder="Correo" aria-label="Correo" autocomplete="email">
          <input name="contrasena" type="password" required minlength="6" placeholder="Contraseña (mínimo 6)" aria-label="Contraseña" autocomplete="${crear ? 'new-password' : 'current-password'}">
          <button class="btn btn-main" ${state.enviando ? 'disabled' : ''}>${crear ? 'Crear cuenta' : 'Entrar'}</button>
        </form>
        <div class="acceso-o"><span>o</span></div>
        <button class="btn" data-accion="entrar-google">Continuar con Google</button>
        <p class="small acceso-pie">
          ${crear
            ? '¿Ya tienes cuenta? <button class="link" data-accion="modo-entrar">Entra aquí</button>'
            : '¿No tienes cuenta? <button class="link" data-accion="modo-crear">Créala aquí</button> · <button class="link" data-accion="recuperar">Olvidé mi contraseña</button>'}
        </p>
      </section></div></section>`;
  }
  return `${renderBienvenida()}
    <section class="card pad acceso">
      <h2>Modo local</h2>
      <p class="dim">Firebase todavía no está configurado, así que las apuestas se guardan solo en este navegador. Escribe tu nombre para empezar.</p>
      <form data-form="login-local">
        <input name="nombre" required placeholder="Tu nombre" aria-label="Tu nombre">
        <button class="btn btn-main">Entrar</button>
      </form>
    </section></div></section>`;
}

// Abre la portada de quien no ha entrado; renderLogin la cierra después del formulario
const renderBienvenida = () => `
  <section class="ap-heroe"><div class="ap-in ap-bienvenida">
    <div>
      <h1>Lleva la cuenta de cada apuesta</h1>
      <p class="ap-frase">Regístralas desde Partidos y aquí ves cuánto llevas en el mes, día por día, y en qué jugadores y mercados te va mejor.</p>
    </div>`;

function renderPestanas() {
  const pestanas = [['mes', 'Mi mes'], ['registrar', 'Registrar'], ['analisis', '¿Dónde me va bien?'], ['grupo', 'Grupo']];
  return `
    <div class="ap-in ap-pestanas" role="tablist" aria-label="Secciones">
      ${pestanas.map(([id, t]) => `<button class="${state.vista === id ? 'on' : ''}" data-vista="${id}" role="tab" aria-selected="${state.vista === id}">${t}</button>`).join('')}
    </div>`;
}

function opciones(lista, valor, etiqueta = (x) => x) {
  return lista.map((o) => `<option value="${escapar(o)}" ${o === valor ? 'selected' : ''}>${escapar(etiqueta(o))}</option>`).join('');
}

function renderRegistrar() {
  const editando = state.editandoId ? almacen.apuestas.find((x) => x.id === state.editandoId) : null;
  const a = { ...(editando || {}), ...(state.prellenado || {}) };
  // Los parlays se arman en el boleto; la opción queda solo para editar los viejos, sin selecciones
  const mercadosForm = MERCADOS.filter((m) => m !== 'Parlay' || a.mercado === 'Parlay').concat(editando ? [] : OTRO_DEPORTE);
  const nombreMercado = (m) => ({ Otro: 'Otro de la NBA', [OTRO_DEPORTE]: 'Otro deporte (no NBA)' }[m] || m);
  const jugadoresUsados = [...new Set(almacen.apuestas.map((x) => x.jugador).filter(Boolean))];
  return `${renderPestanas()}
    <div class="ap-in ap-registrar"><section class="card pad">
      <h1>${editando ? 'Editar apuesta' : state.prellenado?.desdeProyeccion ? 'Registrar apuesta desde la proyección' : 'Nueva apuesta'}</h1>
      <form data-form="apuesta" class="form-grid" autocomplete="off">
        <label>Fecha del partido<input type="date" name="fecha" required value="${a.fecha || hoyISO()}"></label>
        <label data-campo="nba">Casa<select name="casa">${opciones(CASAS, a.casa)}</select></label>
        <label data-campo="nba" class="span-2">Partido<select name="partido" data-equipos="${escapar(idPartido(a.equipo || '', a.rival || ''))}"><option value="">Cargando partidos…</option></select></label>
        <label>Mercado<select name="mercado">${opciones(mercadosForm, a.mercado || 'Prop de jugador', nombreMercado)}</select></label>
        <label data-campo="stat">Estadística<select name="stat">${opciones(STATS_PROPS, a.stat || 'pts', (k) => `${statInfo(k).nombre} (${statInfo(k).label})`)}</select></label>
        <label data-campo="jugador" class="span-2">Jugador<input name="jugador" list="lista-jugadores" placeholder="Escribe y elige de la lista" value="${escapar(a.jugador)}"></label>
        <label data-campo="nba">Equipo<select name="equipo"><option value="">Elige equipo</option>${opciones(EQUIPOS, a.equipo, (e) => `${e} · ${nombreEquipo(e)}`)}</select></label>
        <label data-campo="nba">Rival<select name="rival"><option value="">Elige rival</option>${opciones(EQUIPOS, a.rival, (e) => `${e} · ${nombreEquipo(e)}`)}</select></label>
        <label data-campo="periodo">Periodo<select name="periodo">${opciones(PERIODOS, a.periodo || 'Partido')}</select></label>
        <label data-campo="lado">Lado<select name="lado">${LADOS.map((l) => `<option value="${l}" ${l === a.lado ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label data-campo="linea">Línea<input type="number" step="0.5" name="linea" value="${a.linea ?? ''}"></label>
        <label>Momio<input name="momio" required value="${a.momioDecimal ? aAmericano(a.momioDecimal) : escapar(a.momioTexto)}"></label>
        <label data-campo="nba">Unidades<input type="number" step="0.25" min="0" name="unidades" required value="${editando ? Math.round(unidadesDe(editando) * 100) / 100 : (a.unidades ?? 1)}"></label>
        <label class="span-2"><span data-campo="nba">Selección <span class="small">(se arma sola si la dejas vacía)</span></span><span data-campo="ajeno">¿Qué apostaste?</span><input name="seleccion" placeholder="Luka Dončić OVER 34.5 PTS" value="${escapar(a.seleccion)}"></label>
        <label data-campo="nba">Tu probabilidad % <span class="small">(opcional)</span><input type="number" step="0.1" min="0" max="100" name="probManual" placeholder="Usa la del modelo" value="${a.probManual ?? ''}"></label>
        <label data-campo="nba">Resultado<select name="estado">${opciones(ESTADOS, a.estado || 'pendiente')}</select></label>
        <label data-campo="cobrado">Cobrado en el cashout (u)<input type="number" step="0.01" min="0" name="cobrado" value="${a.cobrado ?? ''}"></label>
        <label data-campo="nba" class="span-2">Notas<input name="notas" value="${escapar(a.notas)}"></label>
        <p id="vista-modelo" class="hint span-all">Prop: elige jugador, estadística, línea y momio para ver la proyección y el EV. Equipo: elige mercado, periodo, equipo y línea. Otro deporte: elígelo en Mercado y no pide equipo. Para varias o un parlay: manda cada una con «＋ Al boleto» y ahí eliges.</p>
        <div class="span-all nav">
          <button class="btn btn-main" data-campo="nba">${editando ? 'Guardar cambios' : 'Registrar apuesta'}</button>
          ${editando ? '' : '<button type="button" class="btn" data-accion="al-boleto">＋ Al boleto</button>'}
          ${editando || state.prellenado ? '<button type="button" class="btn" data-accion="cancelar-edicion">Cancelar</button>' : ''}
        </div>
        <datalist id="lista-jugadores" data-usados="${escapar(JSON.stringify(jugadoresUsados))}"></datalist>
      </form>
    </section>
    ${renderUltimas()}</div>`;
}

function renderUltimas() {
  const mias = almacen.apuestas.filter((a) => a.usuarioId === almacen.usuario.uid)
    .sort((x, y) => (y.fecha || '').localeCompare(x.fecha || '') || String(y.creadoEn || '').localeCompare(String(x.creadoEn || '')))
    .slice(0, 8);
  if (!mias.length) return '';
  return `<section><h2>Mis últimas apuestas</h2>${renderLista(mias)}</section>`;
}

function renderSelectorUsuario(campo = 'filtroUsuario') {
  const otros = listaUsuarios().filter(([uid]) => uid !== almacen.usuario.uid);
  return `
    <label class="inline"><select data-accion="${campo === 'filtroGrupo' ? 'filtro-grupo' : 'filtro-usuario'}" aria-label="De quién">
      <option value="yo" ${state[campo] === 'yo' ? 'selected' : ''}>Mis apuestas</option>
      <option value="todos" ${state[campo] === 'todos' ? 'selected' : ''}>Todo el grupo</option>
      ${otros.map(([uid, n]) => `<option value="${escapar(uid)}" ${state[campo] === uid ? 'selected' : ''}>${escapar(n)}</option>`).join('')}
    </select></label>`;
}

// Datos de un renglón: [[etiqueta, valor, clase]]
function renderDatos(datos) {
  return `<dl class="ap-datos">${datos.map(([etiqueta, valor, clase = '']) => `<div><dt>${etiqueta}</dt><dd class="${clase}">${valor}</dd></div>`).join('')}</dl>`;
}

const slug = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Retrato del jugador, siglas del equipo o cuántas selecciones trae el parlay
function imagenApuesta(a) {
  if (a.jugador) return imagenJugador({ id: slug(a.jugador), name: a.jugador, team: a.equipo });
  const color = a.equipo ? ` style="background:${coloresEquipo(a.equipo)[0]}"` : '';
  return `<span class="ap-ficha"${color}>${esParlay(a) ? `×${a.selecciones.length}` : escapar(a.equipo || '·')}</span>`;
}

const tituloApuesta = (a) => (esParlay(a) ? `Parlay de ${a.selecciones.length}` : escapar(a.seleccion));

/** Apuestas de un mes por día: { 'aaaa-mm-dd': resumen } */
function resumenPorDia(lista) {
  const porDia = {};
  lista.forEach((a) => { if (a.fecha) (porDia[a.fecha] ??= []).push(a); });
  return Object.fromEntries(Object.entries(porDia).map(([d, aps]) => [d, resumir(aps)]));
}

const delMesVisible = () => {
  const prefijo = aISO(state.mesVisible).slice(0, 7);
  return apuestasFiltradas().filter((a) => a.fecha?.startsWith(prefijo));
};

const diasDelMes = (mes) => new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();

// ---------- Mi mes ----------
function renderMes() {
  const mes = state.mesVisible;
  const delMes = delMesVisible();
  const resDia = resumenPorDia(delMes);
  const r = resumir(delMes);
  const ganancia = redondearU(r.ganancia);
  const dias = Object.entries(resDia).filter(([, x]) => x.apuestas);
  const verdes = dias.filter(([, x]) => x.ganancia > 0).length;
  const rojos = dias.filter(([, x]) => x.ganancia < 0).length;
  const nombreMes = `${mes.toLocaleDateString('es-MX', { month: 'long' })} ${mes.getFullYear()}`;

  return `
    <section class="ap-heroe ${ganancia > 0 ? 'gana' : ganancia < 0 ? 'pierde' : ''}">
      ${renderPestanas()}
      <div class="ap-in ap-heroe-in">
        <div>
          <div class="ap-mes">
            <button data-accion="mes-anterior" aria-label="Mes anterior">‹</button>
            <h1>${nombreMes}</h1>
            <button data-accion="mes-siguiente" aria-label="Mes siguiente">›</button>
            ${aISO(mes) === aISO(inicioDeMes(new Date())) ? '' : '<button class="ap-hoy" data-accion="mes-actual">Este mes</button>'}
          </div>
          <p class="ap-profit">${r.apuestas ? dinero(ganancia) : r.pendientes ? 'En juego' : 'Sin apuestas'}</p>
          <p class="ap-frase">${fraseDelMes(r, dias)}</p>
          <div class="ap-acciones">
            <button class="ap-boton" data-vista="registrar">Registrar apuesta</button>
            ${listaUsuarios().some(([uid]) => uid !== almacen.usuario.uid) ? renderSelectorUsuario() : ''}
          </div>
        </div>
        ${dias.length > 1 ? '<figure class="ap-curva"><figcaption>Profit acumulado, día por día</figcaption><div id="curva"></div></figure>' : ''}
      </div>
      ${r.apuestas ? `<div class="ap-franja">${renderDatos([
        ['Ganadas y perdidas', `${r.ganadas}-${r.perdidas}${r.acierto === null ? '' : ` <small>${Math.round(r.acierto * 100)}%</small>`}`],
        ['ROI', r.roi === null ? '—' : porcentaje(r.roi)],
        ['Apostado', formatoUnidades(r.apostado)],
        ['Días verdes y rojos', `${verdes} y ${rojos}`],
      ])}</div>` : ''}
    </section>
    ${renderPendientes()}
    ${renderCalendario(delMes, resDia)}
    ${renderJugadoresDelMes(delMes)}`;
}

const redondearU = (n) => Math.round(n * 100) / 100;

function fraseDelMes(r, dias) {
  if (!r.apuestas) {
    return r.pendientes
      ? `${r.pendientes === 1 ? 'Hay 1 apuesta' : `Hay ${r.pendientes} apuestas`} por liquidar. En cuanto marques el resultado, aquí sale el profit.`
      : state.mesVisible < inicioDeMes(new Date()) ? 'Ese mes no tiene nada registrado.' : 'Registra una y aquí verás el profit del mes y cómo se mueve día por día.';
  }
  const orden = [...dias].sort(([, x], [, y]) => y.ganancia - x.ganancia);
  const [mejor, peor] = [orden[0], orden[orden.length - 1]];
  const texto = ([iso, x]) => `el ${Number(iso.slice(8))} (${dinero(x.ganancia)})`;
  const partes = [];
  if (mejor[1].ganancia > 0) partes.push(`el mejor día fue ${texto(mejor)}`);
  if (peor[1].ganancia < 0) partes.push(`el peor ${partes.length ? '' : 'día '}fue ${texto(peor)}`);
  const t = partes.join(' y ');
  return `${t ? `${t[0].toUpperCase()}${t.slice(1)}.` : ''}${r.pendientes ? ` Faltan ${r.pendientes} por liquidar.` : ''}`;
}

function dibujarCurva() {
  const caja = document.getElementById('curva');
  if (!caja) return;
  let acumulado = 0;
  const puntos = Object.entries(resumenPorDia(delMesVisible())).filter(([, x]) => x.apuestas)
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([iso, x]) => {
      acumulado += x.ganancia;
      return { iso, dia: Number(iso.slice(8)), ganancia: x.ganancia, acumulado: redondearU(acumulado), record: `${x.ganadas}-${x.perdidas}` };
    });
  pintarCurva(caja, puntos, diasDelMes(state.mesVisible), (iso) => {
    state.diaSeleccionado = iso;
    render();
    document.getElementById('del-dia')?.scrollIntoView({ block: 'center' });
  });
}

// Solo las mías: las de los demás las liquida cada quien
function renderPendientes() {
  const mias = almacen.apuestas.filter((a) => a.usuarioId === almacen.usuario.uid && a.estado === 'pendiente')
    .sort((x, y) => (x.fecha || '').localeCompare(y.fecha || ''));
  if (!mias.length) return '';
  const visibles = state.verPendientes ? mias : mias.slice(0, PENDIENTES_A_LA_VISTA);
  return `
    <section class="ap-in ap-seccion">
      <h2>Por liquidar <small>${mias.length}</small></h2>
      <div class="ap-pendientes">
        ${visibles.map((a) => `
          <article class="ap-pend">
            ${imagenApuesta(a)}
            <h3>${tituloApuesta(a)}</h3>
            <p>${fechaCorta(a.fecha)} · ${escapar(a.casa)}${a.rival && a.equipo ? ` · ${escapar(a.equipo)} vs ${escapar(a.rival)}` : ''}</p>
            ${esParlay(a) ? pintarSelecciones(a, true) : ''}
            <p class="ap-paga">${formatoUnidades(unidadesDe(a))} a <b>${aAmericano(a.momioDecimal)}</b>, paga <b>${dinero(unidadesDe(a) * (a.momioDecimal - 1))}</b></p>
            <div class="ap-liq">
              <button class="btn si" data-liquidar="ganada" data-id="${escapar(a.id)}">Ganada</button>
              <button class="btn no" data-liquidar="perdida" data-id="${escapar(a.id)}">Perdida</button>
              <button class="link" data-editar="${escapar(a.id)}" aria-label="Editar ${tituloApuesta(a)}">Editar</button>
            </div>
          </article>`).join('')}
      </div>
      ${mias.length > visibles.length ? `<button class="btn ap-mas" data-accion="ver-pendientes">Ver las ${mias.length}</button>` : ''}
    </section>`;
}

function renderCalendario(delMes, resDia) {
  const mes = state.mesVisible;
  const celdas = Array.from({ length: mes.getDay() }, () => '<div></div>');
  for (let d = 1; d <= diasDelMes(mes); d++) {
    const iso = aISO(new Date(mes.getFullYear(), mes.getMonth(), d));
    const x = resDia[iso];
    const clase = !x?.apuestas ? '' : x.ganancia > 0 ? 'win' : x.ganancia < 0 ? 'loss' : 'flat';
    celdas.push(`
      <button class="cal-day ${clase} ${iso === hoyISO() ? 'today' : ''} ${state.diaSeleccionado === iso ? 'sel' : ''}" data-dia="${iso}" aria-pressed="${state.diaSeleccionado === iso}" aria-label="${fechaCorta(iso)}${x?.apuestas ? `, ${dinero(x.ganancia)}` : ''}${x?.pendientes ? `, ${x.pendientes} por liquidar` : ''}">
        <span class="n">${d}</span>
        ${x?.apuestas ? `<span class="amt">${x.ganancia > 0 ? '+' : x.ganancia < 0 ? '−' : ''}${montoCompacto(x.ganancia)}</span><span class="rec">${x.ganadas}-${x.perdidas}</span>` : ''}
        ${x?.pendientes ? `<span class="pend">${x.pendientes} pend.</span>` : ''}
      </button>`);
  }
  const dia = state.diaSeleccionado;
  const lista = (dia ? delMes.filter((a) => a.fecha === dia) : delMes.filter((a) => a.estado !== 'pendiente'))
    .sort((x, y) => (y.fecha || '').localeCompare(x.fecha || ''));
  const g = resDia[dia]?.ganancia || 0;
  return `
    <section class="ap-in ap-seccion ap-dias">
      <div>
        <h2>Día por día</h2>
        <div class="card pad">
          <div class="cal-grid">${['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}</div>
          <div class="cal-grid">${celdas.join('')}</div>
        </div>
        <p class="hint">Toca un día para ver sus apuestas; tócalo otra vez para volver a las últimas.</p>
      </div>
      <div id="del-dia" aria-live="polite">
        <h2>${dia ? `${fechaCorta(dia)} <small class="${claseSigno(g)}">${dinero(g)}</small>` : 'Las últimas del mes'}</h2>
        ${lista.length ? renderLista(dia ? lista : lista.slice(0, 6)) : `<p class="ap-nada">${dia ? 'Ese día no hay apuestas.' : 'Aquí van a salir las que ya tengan resultado.'}</p>`}
      </div>
    </section>`;
}

// Los que más dieron y los que más quitaron, solo con apuestas simples a jugadores
function renderJugadoresDelMes(delMes) {
  const grupos = {};
  delMes.filter((a) => a.jugador && estaLiquidada(a)).forEach((a) => { (grupos[a.jugador] ??= []).push(a); });
  const todos = Object.entries(grupos).map(([nombre, aps]) => ({ nombre, aps, r: resumir(aps) })).sort((x, y) => y.r.ganancia - x.r.ganancia);
  const buenos = todos.filter((j) => j.r.ganancia > 0);
  const malos = todos.filter((j) => j.r.ganancia < 0).reverse();
  if (buenos.length + malos.length < 2) return '';
  const columna = (titulo, lista) => (lista.length ? `
    <div>
      <h3>${titulo}</h3>
      <div class="ap-jugs">${lista.slice(0, 2).map((j) => `
        <button class="ap-jug" data-jugador="${escapar(j.nombre)}">
          ${imagenApuesta(j.aps[0])}
          <b class="${claseSigno(j.r.ganancia)}">${dinero(j.r.ganancia)}</b>
          <span>${escapar(j.nombre)}</span>
          <small>${j.r.ganadas}-${j.r.perdidas} en ${[...new Set(j.aps.map((a) => a.stat && statInfo(a.stat).nombre.toLowerCase()).filter(Boolean))].slice(0, 3).join(', ')}</small>
        </button>`).join('')}</div>
    </div>` : '');
  return `
    <section class="ap-blanco"><div class="ap-in ap-seccion">
      <h2>Tus jugadores del mes</h2>
      <div class="ap-dos">${columna('Los que más te han dado', buenos)}${columna('Los que más te han quitado', malos)}</div>
    </div></section>`;
}

// ---------- Grupo ----------
function renderGrupo() {
  const mes = hoyISO().slice(0, 7);
  const delMes = almacen.apuestas.filter((a) => a.fecha?.startsWith(mes));
  const personas = listaUsuarios().map(([uid, nombre]) => ({ uid, nombre, r: resumir(delMes.filter((a) => a.usuarioId === uid)) }))
    .filter((p) => p.r.apuestas).sort((x, y) => y.r.ganancia - x.r.ganancia);
  const maximo = Math.max(0.01, ...personas.map((p) => Math.abs(p.r.ganancia)));
  const lista = [...apuestasFiltradas(state.filtroGrupo)].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const visibles = state.verTodas ? lista : lista.slice(0, LISTA_CORTA);
  return `${renderPestanas()}
    <div class="ap-in ap-seccion">
      <h1>Cómo va el grupo este mes</h1>
      ${personas.length ? `<ol class="ap-tabla">${personas.map((p) => `
        <li><button data-persona="${escapar(p.uid)}" class="${state.filtroGrupo === p.uid ? 'on' : ''}">
          <span class="nombre">${escapar(p.nombre)}</span>
          <span class="raya"><i class="${p.r.ganancia < 0 ? 'neg' : ''}" style="width:${Math.max(1, Math.abs(p.r.ganancia) / maximo * 100)}%"></i></span>
          <b class="${claseSigno(p.r.ganancia)}">${dinero(p.r.ganancia)}</b>
          <small>${p.r.ganadas}-${p.r.perdidas} · ROI ${p.r.roi === null ? '—' : porcentaje(p.r.roi)}</small>
        </button></li>`).join('')}</ol>` : '<p class="ap-nada">Nadie tiene apuestas liquidadas este mes.</p>'}
    </div>
    <div class="ap-in ap-seccion">
      <div class="cal-head"><h2>Apuestas <small>${lista.length}</small></h2>${renderSelectorUsuario('filtroGrupo')}</div>
      ${renderLista(visibles)}
      ${lista.length > visibles.length ? `<button class="btn ap-mas" data-accion="ver-todas">Ver las ${lista.length}</button>` : ''}
    </div>`;
}

// ---------- Lista de apuestas ----------
function renderLista(lista) {
  if (!lista.length) return '<p class="ap-nada">No hay apuestas.</p>';
  const conNombre = lista.some((a) => a.usuarioId !== almacen.usuario.uid);
  return `<div class="ap-lista">${lista.map((a) => renderApuesta(a, conNombre)).join('')}</div>`;
}

function renderApuesta(a, conNombre) {
  const ev = clasificarEV(a.ev);
  const mia = a.usuarioId === almacen.usuario.uid;
  const g = gananciaEnUnidades(a);
  const hayModelo = a.proyeccion !== null && a.proyeccion !== undefined;
  const modelo = hayModelo
    ? `Modelo ${esSiNo(a.stat) ? '' : a.proyeccion}${a.probModelo && !esSiNo(a.stat) ? ', ' : ''}${a.probModelo ? `${Math.round(a.probModelo * 100)}%` : ''}`
    : '';
  const dato = [fechaCorta(a.fecha), escapar(a.casa), a.mercado === 'Prop de jugador' ? '' : escapar(a.mercado), a.equipo && a.rival ? `${escapar(a.equipo)} vs ${escapar(a.rival)}` : escapar(a.equipo)].filter(Boolean).join(' · ');
  return `
    <article class="ap-una">
      ${imagenApuesta(a)}
      <div class="ap-que">
        <h3>${tituloApuesta(a)}</h3>
        <p>${conNombre ? `<b>${escapar(a.usuarioNombre)}</b> · ` : ''}${dato}</p>
        ${esParlay(a) ? pintarSelecciones(a, mia) : ''}
        ${modelo || a.ev != null ? `<p>${modelo ? `<span class="${a.segunModelo === 'no' ? 'neg-txt' : a.segunModelo === 'si' ? 'pos-txt' : ''}">${modelo}</span> ` : ''}${a.ev != null ? `<span class="ev-pill ${ev.clase}">${ev.texto}</span>` : ''}</p>` : ''}
        ${a.notas ? `<p>${escapar(a.notas)}</p>` : ''}
      </div>
      <div class="ap-cuanto">
        <b class="${claseSigno(g)}">${a.estado === 'pendiente' ? 'Pendiente' : dinero(g)}</b>
        <small>${formatoUnidades(unidadesDe(a))} a ${aAmericano(a.momioDecimal)}</small>
      </div>
      ${mia ? `<div class="ap-editar">
        <select data-estado="${escapar(a.id)}" aria-label="Resultado de ${tituloApuesta(a)}">${ESTADOS.map((e) => `<option ${e === a.estado ? 'selected' : ''}>${e}</option>`).join('')}</select>
        <button class="link" data-editar="${escapar(a.id)}">Editar</button>
        <button class="link danger" data-quitar="${escapar(a.id)}">Quitar</button>
      </div>` : a.estado === 'pendiente' ? '' : `<small class="ap-editar">${escapar(a.estado)}</small>`}
    </article>`;
}

function renderAnalisis() {
  let lista = apuestasDelPeriodo(apuestasFiltradas()).filter(estaLiquidada);
  if (state.filtroMercado !== 'todos') lista = lista.filter((a) => a.mercado === state.filtroMercado);
  const total = resumir(lista);
  const { grupos, sinDato } = agrupar(lista, state.agruparPor);
  grupos.sort((x, y) => y.r.ganancia - x.r.ganancia);
  const conMuestra = grupos.filter((g) => g.r.apuestas >= MUESTRA_MIN).sort((x, y) => y.r.roi - x.r.roi);
  const mejores = conMuestra.filter((g) => g.r.roi > 0).slice(0, 3);
  const peores = conMuestra.filter((g) => g.r.roi < 0).slice(-3).reverse();
  const etiqueta = AGRUPACIONES.find(([k]) => k === state.agruparPor)[1];
  const maxAbs = Math.max(1, ...grupos.map((g) => Math.abs(g.r.ganancia)));
  const periodos = [['todo', 'Todo'], ['mes', 'Este mes'], ['30d', 'Últimos 30 días'], ['7d', 'Últimos 7 días']];
  const corta = (titulo, gs, nada) => `
    <div><h3>${titulo}</h3>${gs.length ? `<ul class="ap-mejor">${gs.map((g) => `
      <li><b class="${claseSigno(g.r.ganancia)}">${porcentaje(g.r.roi)}</b><span>${escapar(g.clave)}</span><small>${g.r.ganadas}-${g.r.perdidas}, ${dinero(g.r.ganancia)}</small></li>`).join('')}</ul>` : `<p class="dim">${nada}</p>`}</div>`;

  return `${renderPestanas()}
    <div class="ap-in ap-seccion">
    <h1>${mejores.length ? `${state.filtroUsuario === 'yo' ? 'Te va' : 'Va'} mejor con ${escapar(state.agruparPor === 'stat' ? mejores[0].clave.toLowerCase() : mejores[0].clave)}` : '¿Dónde me va bien?'}</h1>
    <section class="filters">
      <label class="inline"><span class="dim">Agrupar</span><select data-accion="agrupar">${AGRUPACIONES.map(([k, t]) => `<option value="${k}" ${state.agruparPor === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="inline"><span class="dim">Mercado</span><select data-accion="filtro-mercado"><option value="todos">Todos</option>${opciones(MERCADOS, state.filtroMercado)}</select></label>
      <label class="inline"><span class="dim">Periodo</span><select data-accion="periodo">${periodos.map(([v, t]) => `<option value="${v}" ${state.periodo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${renderSelectorUsuario()}
    </section>
    ${total.apuestas ? renderDatos([
      ['Profit', dinero(total.ganancia), claseSigno(total.ganancia)],
      ['ROI', total.roi === null ? '—' : porcentaje(total.roi), claseSigno(total.roi || 0)],
      ['Ganadas y perdidas', `${total.ganadas}-${total.perdidas}${total.acierto === null ? '' : ` <small>${Math.round(total.acierto * 100)}%</small>`}`],
      ['Apostado', formatoUnidades(total.apostado)],
      ['EV promedio', total.conEV ? porcentaje(total.sumaEV / total.conEV) : '—'],
    ]) : ''}
    ${conMuestra.length ? `
      <section class="card pad">
        <div class="ap-dos">${corta('Donde mejor te va', mejores, 'Nada en positivo todavía.')}${corta('Donde peor te va', peores, 'Nada en negativo.')}</div>
        <p class="hint">Por ROI, solo con ${MUESTRA_MIN} apuestas o más.</p>
      </section>` : ''}
    <section class="card">
      ${grupos.length ? `
        <div class="scroll-x"><table>
          <thead><tr><th class="plain">${etiqueta}</th><th class="plain">Apuestas</th><th class="plain">Récord</th><th class="plain">Apostado</th><th class="plain">P&amp;L</th><th class="plain">ROI</th><th class="plain">EV prom.</th></tr></thead>
          <tbody>
            ${grupos.map((g) => `
              <tr class="group-row ${g.r.apuestas < MUESTRA_MIN ? 'small-sample' : ''} ${state.grupoAbierto === g.clave ? 'open' : ''}" data-grupo="${escapar(g.clave)}">
                <td class="name">${escapar(g.clave)}</td>
                <td>${g.r.apuestas}</td>
                <td>${g.r.ganadas}-${g.r.perdidas}${g.r.acierto === null ? '' : ` (${Math.round(g.r.acierto * 100)}%)`}</td>
                <td>${formatoUnidades(g.r.apostado)}</td>
                <td><div class="${claseSigno(g.r.ganancia)}" style="font-weight:700">${dinero(g.r.ganancia)}</div><div class="bar ${g.r.ganancia >= 0 ? 'pos' : 'neg'}" style="width:${Math.round(Math.abs(g.r.ganancia) / maxAbs * 100)}%"></div></td>
                <td class="${claseSigno(g.r.roi || 0)}">${g.r.roi === null ? '—' : porcentaje(g.r.roi)}</td>
                <td>${g.r.conEV ? porcentaje(g.r.sumaEV / g.r.conEV) : '—'}</td>
              </tr>
              ${state.grupoAbierto === g.clave ? `<tr><td colspan="7" class="detail">${renderLista(g.aps)}</td></tr>` : ''}`).join('')}
          </tbody>
        </table></div>
        <p class="note bordered">Toca una fila para ver sus apuestas. Atenuado: menos de ${MUESTRA_MIN} apuestas, muestra muy chica para sacar conclusiones.${sinDato ? ` ${sinDato} apuestas no tienen ${etiqueta.toLowerCase()} y no aparecen aquí.` : ''}</p>`
      : '<p class="note">Aún no hay apuestas liquidadas con estos filtros.</p>'}
    </section>
    ${renderEnParlay(apuestasDelPeriodo(apuestasFiltradas()), etiqueta)}</div>`;
}

// Muestra u oculta campos según el mercado y el resultado, sin re-renderizar
function actualizarCamposForm(form) {
  if (!form) return;
  const m = form.mercado.value;
  const ajeno = m === OTRO_DEPORTE;
  const visibles = {
    nba: !ajeno,
    ajeno,
    stat: m === 'Prop de jugador',
    jugador: m === 'Prop de jugador' || m === 'Otro' || m === 'Parlay',
    lado: m === 'Prop de jugador' || m === 'Total (O/U)' || m === 'Total de equipo',
    linea: (m === 'Prop de jugador' && !esSiNo(form.stat.value)) || m === 'Total (O/U)' || m === 'Total de equipo' || m === 'Hándicap',
    periodo: esMercadoEquipo(m),
    cobrado: !ajeno && form.estado.value === 'cashout',
  };
  const siNo = m === 'Prop de jugador' && esSiNo(form.stat.value);
  [...form.lado.options].forEach((o) => { o.textContent = siNo ? nombreLado(form.stat.value, o.value) : o.value; });
  form.seleccion.placeholder = ajeno ? 'Kansas City Chiefs -3.5' : 'Luka Dončić OVER 34.5 PTS';
  form.querySelectorAll('[data-campo]').forEach((el) => el.classList.toggle('hidden', !visibles[el.dataset.campo]));
}

// Llena la lista de jugadores con los de la jornada de esa fecha (o la más reciente)
// Partidos de la fecha elegida y jugadores del partido (salen de la jornada de Luis)
async function actualizarListaJugadores(form) {
  const datos = await proyeccionesDe(form.fecha.value);
  const sel = form.partido;
  const partidos = partidosDe(datos);
  const elegido = sel.value || sel.dataset.equipos;
  sel.innerHTML = partidos.length
    ? `<option value="">Elige el partido (${partidos.length} ese día)</option>${partidos.map((m) => `<option value="${m.id}" ${m.id === elegido ? 'selected' : ''}>${m.equipos[0]} vs ${m.equipos[1]} · ${nombreEquipo(m.equipos[0])} vs ${nombreEquipo(m.equipos[1])}</option>`).join('')}`
    : '<option value="">Sin proyecciones ese día: elige equipos abajo</option>';
  actualizarJugadoresDelPartido(form, datos);
}

function actualizarJugadoresDelPartido(form, datos) {
  const lista = form.querySelector('#lista-jugadores');
  const usados = JSON.parse(lista.dataset.usados || '[]');
  const partido = partidosDe(datos).find((m) => m.id === form.partido.value);
  const jugadores = partido
    ? (datos.players || []).filter((p) => partido.equipos.includes(p.team)).map((p) => `${p.name}`)
    : [...(datos?.players || []).map((p) => p.name), ...usados];
  lista.innerHTML = [...new Set(jugadores)].sort().map((n) => `<option value="${escapar(n)}">`).join('');
}

// Al elegir partido se llenan equipo y rival; al elegir equipo dentro del partido, el rival es el otro
async function alCambiarPartido(form, campo) {
  const datos = await proyeccionesDe(form.fecha.value);
  const partido = partidosDe(datos).find((m) => m.id === form.partido.value);
  if (campo === 'partido') {
    if (partido) {
      if (!partido.equipos.includes(form.equipo.value)) form.equipo.value = partido.equipos[0];
      form.rival.value = partido.equipos.find((e) => e !== form.equipo.value);
    }
    actualizarJugadoresDelPartido(form, datos);
  }
  if (campo === 'equipo' && partido && partido.equipos.includes(form.equipo.value)) {
    form.rival.value = partido.equipos.find((e) => e !== form.equipo.value);
  }
}

async function jugadorDeLaJornada(form) {
  const datos = await proyeccionesDe(form.fecha.value);
  if (!datos) return { datos: null, jugador: null };
  const nombre = form.jugador.value.trim().toLowerCase();
  return { datos, jugador: datos.players.find((p) => p.name.toLowerCase() === nombre) || null };
}

/** La línea del formulario, o null si está vacía. Los mercados de sí o no llevan siempre la misma. */
function lineaEscrita(form) {
  if (form.mercado.value === 'Prop de jugador' && esSiNo(form.stat.value)) return LINEA_SI_NO;
  return form.linea.value === '' ? null : Number(form.linea.value);
}

// Calcula proyección, probabilidad y EV contra el modelo mientras se escribe
async function actualizarModelo(form, autollenar = false) {
  const salida = document.getElementById('vista-modelo');
  if (!form || !salida) return null;
  const { datos, jugador } = await jugadorDeLaJornada(form);
  if (autollenar && jugador) {
    form.equipo.value = jugador.team;
    form.rival.value = jugador.opponent;
    form.partido.value = idPartido(jugador.team, jugador.opponent);
    if (!esSiNo(form.stat.value) && form.linea.value === '' && jugador.proj[form.stat.value] !== undefined) {
      if (jugador.lines?.[form.stat.value] !== undefined) form.linea.value = jugador.lines[form.stat.value];
    }
  }
  const decimal = aDecimal(form.momio.value);
  const linea = lineaEscrita(form) ?? NaN;
  const probManual = Number(form.probManual.value) || null;
  const esProp = form.mercado.value === 'Prop de jugador';
  const modelo = esProp && datos
    ? evaluarContraModelo({ jugadorProy: jugador, stat: form.stat.value, linea, decimal, lado: form.lado.value, margen: datos.thresholds?.[form.stat.value] ?? 1 })
    : null;
  const prob = probManual ? probManual / 100 : modelo?.prob ?? null;
  const ev = calcularEV(prob, decimal);

  const partes = [];
  if (form.momio.value && !decimal) partes.push('<b>Momio no válido</b>: usa -110, +120 o 1.91.');
  if (esMercadoEquipo(form.mercado.value) && !probManual) partes.push('Aún no hay proyección de equipos: se guarda sin probabilidad del modelo (puedes poner la tuya).');
  if (esProp && !datos) partes.push(`No hay proyecciones para el ${fechaCorta(form.fecha.value)}.`);
  else if (esProp && form.jugador.value && !jugador) partes.push('Ese jugador no está en las proyecciones de esa fecha.');
  else if (jugador && jugador.proj[form.stat.value] === undefined) partes.push(`Sin proyección de ${statInfo(form.stat.value).label} para ${escapar(jugador.name)}.`);
  if (modelo && !modelo.regla) partes.push(`Según el modelo, <b>${enPorciento(modelo.prob)}</b> de que salga ${nombreLado(form.stat.value, form.lado.value)}`);
  else if (modelo) {
    const tono = modelo.segunModelo === 'si' ? 'pos-txt' : modelo.segunModelo === 'no' ? 'neg-txt' : 'dim';
    partes.push(`Proyección <b>${modelo.proyeccion}</b> · el modelo dice <b class="${tono}">${modelo.regla}</b> · prob. de tu lado <b>${(modelo.prob * 100).toFixed(0)}%</b>`);
  }
  if (decimal) partes.push(`Prob. implícita del momio ${(100 / decimal).toFixed(1)}%`);
  if (ev !== null) { const c = clasificarEV(ev); partes.push(`<span class="ev-pill ${c.clase}">${c.texto}</span>${probManual ? ' (con tu probabilidad)' : ''}`); }
  if (partes.length) salida.innerHTML = partes.join(' · ');
  return { modelo, prob, ev, decimal };
}

/** La jugada escrita en el formulario, sin casa, unidades ni resultado.
    Para el boleto el momio puede faltar: se escribe allá. */
async function leerJugada(form, paraBoleto) {
  const mercado = form.mercado.value;
  const esProp = mercado === 'Prop de jugador';
  const deEquipo = esMercadoEquipo(mercado);
  const usaLado = esProp || mercado === 'Total (O/U)' || mercado === 'Total de equipo';
  const usaLinea = usaLado || mercado === 'Hándicap';
  const falla = (texto) => { mostrarMensaje('error', texto); if (paraBoleto) window.scrollTo(0, 0); return null; };
  if (esProp && !form.jugador.value.trim()) return falla('Para un prop escribe el jugador.');
  if (deEquipo && (!form.equipo.value || !form.rival.value)) return falla('Elige el partido o el equipo y el rival.');
  if (usaLinea && (!esProp || paraBoleto) && lineaEscrita(form) === null) return falla('Escribe la línea de tu casa.');
  const calc = await actualizarModelo(form);
  if (!calc) return null;
  if (!calc.decimal && !(paraBoleto && !form.momio.value.trim())) return falla('Momio no válido: usa -110, +120 o 1.91.');
  const { datos: jornada, jugador } = await jugadorDeLaJornada(form);
  const linea = usaLinea ? lineaEscrita(form) : null;
  // La probabilidad no depende del momio; sin él se evalúa con uno parejo
  const modelo = calc.modelo ?? (esProp && jugador && linea !== null
    ? evaluarContraModelo({ jugadorProy: jugador, stat: form.stat.value, linea, decimal: 2, lado: form.lado.value, margen: jornada.thresholds?.[form.stat.value] ?? 1 })
    : null);
  const d = {
    fecha: form.fecha.value,
    mercado,
    stat: esProp ? form.stat.value : null,
    jugador: deEquipo ? '' : form.jugador.value.trim(),
    jugadorId: deEquipo ? null : jugador?.id || null,
    periodo: deEquipo ? form.periodo.value : null,
    equipo: form.equipo.value.trim().toUpperCase(),
    rival: form.rival.value.trim().toUpperCase(),
    lado: usaLado ? form.lado.value : null,
    linea,
    momioDecimal: calc.decimal ? Math.round(calc.decimal * 1000) / 1000 : null,
    proyeccion: modelo?.proyeccion ?? null,
    probModelo: modelo ? Math.round(modelo.prob * 1000) / 1000 : null,
    segunModelo: modelo?.segunModelo ?? null,
    probManual: Number(form.probManual.value) || null,
    ev: calc.ev === null ? null : Math.round(calc.ev * 10000) / 10000,
  };
  return { ...d, seleccion: form.seleccion.value.trim() || construirSeleccion(d) };
}

// Manda la selección al boleto y deja el formulario listo para la siguiente
async function alBoleto(form) {
  if (form.mercado.value === OTRO_DEPORTE) {
    const texto = form.seleccion.value.trim();
    if (!texto) { mostrarMensaje('error', 'Escribe qué apostaste.'); form.seleccion.focus(); return; }
    if (!form.fecha.value) { mostrarMensaje('error', 'Pon la fecha del partido.'); return; }
    if (!agregarAlBoleto({ fecha: form.fecha.value, mercado: 'Otro', texto, momio: form.momio.value.trim(), deporte: 'Otro' })) return;
    state.prellenado = null;
    state.formularioSucio = false;
    render();
    return;
  }
  const jugada = await leerJugada(form, true);
  if (!jugada) return;
  const { datos, jugador } = await jugadorDeLaJornada(form);
  const pudo = agregarAlBoleto({
    ...jugada,
    momio: form.momio.value.trim(),
    prob: jugada.probManual ?? '',
    texto: form.seleccion.value.trim() || (jugada.mercado === 'Otro' ? jugada.seleccion : null),
    modelo: jugada.proyeccion === null ? null : {
      proyeccion: jugada.proyeccion, margen: datos.thresholds?.[jugada.stat] ?? 1, riesgo: jugador.blowout_risk ?? null, b2b: !!jugador.b2b,
    },
  });
  if (!pudo) return;
  state.prellenado = { fecha: jugada.fecha, casa: form.casa.value, mercado: jugada.mercado, equipo: jugada.equipo, rival: jugada.rival };
  state.formularioSucio = false;
  render();
}

// =========================================================
// 5. EVENTOS
// =========================================================
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-accion],[data-vista],[data-dia],[data-editar],[data-quitar],[data-grupo],[data-liquidar],[data-deshacer],[data-jugador],[data-persona]');
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
  if (el.dataset.vista) { state.vista = el.dataset.vista; state.editandoId = null; state.prellenado = null; state.formularioSucio = false; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.liquidar) { liquidar(el.dataset.id, el.dataset.liquidar); return; }
  if (el.dataset.deshacer) { deshacerLiquidar(el.dataset.deshacer); return; }
  if (el.dataset.persona) { state.filtroGrupo = state.filtroGrupo === el.dataset.persona ? 'todos' : el.dataset.persona; state.verTodas = false; render(); return; }
  if (el.dataset.jugador) {
    Object.assign(state, { vista: 'analisis', agruparPor: 'jugador', filtroMercado: 'todos', periodo: 'todo', grupoAbierto: el.dataset.jugador });
    render();
    $app.querySelector('tr.open')?.scrollIntoView({ block: 'center' });
    return;
  }
  if (el.dataset.dia) { state.diaSeleccionado = state.diaSeleccionado === el.dataset.dia ? null : el.dataset.dia; render(); return; }
  const parlay = el.dataset.editar && almacen.apuestas.find((x) => x.id === el.dataset.editar && esParlay(x));
  if (parlay) { editarParlay(parlay); return; }
  if (el.dataset.editar) { state.editandoId = el.dataset.editar; state.prellenado = null; state.vista = 'registrar'; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.quitar) { desactivarApuesta(el.dataset.quitar); return; }
  if (el.dataset.grupo !== undefined) { state.grupoAbierto = state.grupoAbierto === el.dataset.grupo ? null : el.dataset.grupo; render(); return; }

  const acciones = {
    'entrar-google': entrar,
    'modo-entrar': () => { state.modoAcceso = 'entrar'; state.mensaje = null; render(); },
    'modo-crear': () => { state.modoAcceso = 'crear'; state.mensaje = null; render(); },
    'recuperar': async () => {
      const correo = $app.querySelector('form[data-form="acceso"] [name="correo"]')?.value || '';
      try { await recuperarContrasena(correo); mostrarMensaje('ok', `Te mandamos un correo a ${correo.trim()} para cambiar tu contraseña.`); } catch (err) { mostrarMensaje('error', err.message); }
    },
    'salir': cerrarSesion,
    'ver-pendientes': () => { state.verPendientes = true; render(); },
    'ver-todas': () => { state.verTodas = true; render(); },
    'al-boleto': () => alBoleto(el.closest('form')),
    'cancelar-edicion': () => { state.editandoId = null; state.prellenado = null; state.formularioSucio = false; render(); },
    'mes-anterior': () => { state.mesVisible = new Date(state.mesVisible.getFullYear(), state.mesVisible.getMonth() - 1, 1); state.diaSeleccionado = null; render(); },
    'mes-siguiente': () => { state.mesVisible = new Date(state.mesVisible.getFullYear(), state.mesVisible.getMonth() + 1, 1); state.diaSeleccionado = null; render(); },
    'mes-actual': () => { state.mesVisible = inicioDeMes(new Date()); state.diaSeleccionado = null; render(); },
  };
  acciones[el.dataset.accion]?.();
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.estado) { cambiarEstado(el.dataset.estado, el.value); return; }
  const filtros = { 'filtro-usuario': 'filtroUsuario', 'filtro-grupo': 'filtroGrupo', agrupar: 'agruparPor', 'filtro-mercado': 'filtroMercado', periodo: 'periodo' };
  if (filtros[el.dataset.accion]) { state[filtros[el.dataset.accion]] = el.value; state.grupoAbierto = null; render(); return; }
  const form = el.closest('form[data-form="apuesta"]');
  if (!form) return;
  actualizarCamposForm(form);
  if (el.name === 'fecha') { form.partido.value = ''; form.partido.dataset.equipos = ''; actualizarListaJugadores(form); }
  if (el.name === 'partido' || el.name === 'equipo') alCambiarPartido(form, el.name);
  actualizarModelo(form, el.name === 'jugador' || el.name === 'stat');
});

document.addEventListener('input', (e) => {
  const form = e.target.closest('form[data-form="apuesta"]');
  if (!form) return;
  state.formularioSucio = true;
  actualizarModelo(form);
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.dataset.form === 'acceso') {
    if (state.enviando) return;
    state.enviando = true;
    form.querySelector('button').disabled = true;
    try {
      if (state.modoAcceso === 'crear') await crearCuenta(form.nombre.value, form.correo.value, form.contrasena.value);
      else await entrarConCorreo(form.correo.value, form.contrasena.value);
      state.mensaje = null;
    } catch (err) {
      mostrarMensaje('error', err.message);
    } finally {
      state.enviando = false;
      const b = form.querySelector('button');
      if (b) b.disabled = false;
    }
    return;
  }
  if (form.dataset.form === 'login-local') {
    entrarLocal(form.nombre.value);
    return;
  }
  if (form.dataset.form !== 'apuesta') return;

  if (form.mercado.value === OTRO_DEPORTE) { alBoleto(form); return; }
  const jugada = await leerJugada(form, false);
  if (!jugada) return;
  const unidades = Number(form.unidades.value);
  if (!(unidades > 0)) { mostrarMensaje('error', 'Escribe cuántas unidades apostaste.'); return; }
  const estado = form.estado.value;
  const cobrado = estado === 'cashout' ? Number(form.cobrado.value) || 0 : null;
  const datos = {
    ...jugada,
    casa: form.casa.value,
    unidades,
    monto: unidades, // todo va en unidades
    estado,
    cobrado,
    ganancia: calcularGanancia(unidades, aDecimal(form.momio.value), estado, cobrado),
    notas: form.notas.value.trim(),
  };
  if (await guardarApuesta(datos, state.editandoId)) {
    state.editandoId = null;
    state.prellenado = null;
    state.formularioSucio = false;
    render();
    mostrarMensaje('ok', `Apuesta guardada: ${datos.seleccion}`);
  }
});

// =========================================================
// 6. INIT
// =========================================================
// La página de proyecciones manda la apuesta por la URL:
// apuestas.html?fecha=2026-11-11&jugador=Luka%20Dončić&stat=pts&linea=34.5&momio=-110&lado=OVER
function leerPrellenado() {
  const q = new URLSearchParams(location.search);
  if (!q.get('jugador')) return null;
  history.replaceState(null, '', location.pathname);
  return {
    desdeProyeccion: true,
    mercado: 'Prop de jugador',
    fecha: q.get('fecha') || hoyISO(),
    jugador: q.get('jugador'),
    stat: q.get('stat') || 'pts',
    equipo: q.get('equipo') || '',
    rival: q.get('rival') || '',
    linea: q.get('linea') !== null ? Number(q.get('linea')) : null,
    momioTexto: q.get('momio') || '',
    lado: q.get('lado') === 'UNDER' ? 'UNDER' : 'OVER',
  };
}

(async function iniciar() {
  state.prellenado = leerPrellenado();
  if (state.prellenado) state.vista = 'registrar';
  let ancho = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== ancho) { ancho = window.innerWidth; dibujarCurva(); } });
  await cargarJornadas();
  alCambiar(() => { state.cargando = !almacen.listo; renderSiNoSeEscribe(); });
  render();
  try {
    await iniciarAlmacen();
  } catch (err) {
    state.cargando = false;
    render();
    mostrarMensaje('error', `Firebase no cargó: ${err.message}`);
    return;
  }
  if (almacen.modo === 'local' && almacen.usuario) mostrarMensaje('info', 'Modo local: tus apuestas se guardan solo en este navegador hasta que configuremos Firebase.');
})();
