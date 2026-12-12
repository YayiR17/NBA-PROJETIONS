/* Mis apuestas: registro por persona, calendario de P&L y análisis.
   Dueño: Edgardo. Página: apuestas.html.

   Guarda en Firebase (login de Google) cuando FIREBASE_CONFIG trae datos
   (assets/js/firebase-config.js). Si vale null, guarda en este navegador.
   Lee las proyecciones de data/ con Datos (data.js) y calcula la probabilidad
   del modelo con Apuesta (betting.js), sin modificarlos. */

// =========================================================
// 1. CONFIG
// =========================================================
const CONFIG_FB = typeof FIREBASE_CONFIG === 'undefined' ? null : FIREBASE_CONFIG;
const VERSION_FB = '11.0.0';

const CASAS = ['Caliente', 'Playdoit', 'Winpot', 'Draftea', 'Stake', 'Otra'];
const MERCADOS = ['Prop de jugador', 'Moneyline', 'Hándicap', 'Total (O/U)', 'Parlay', 'Otro'];
const LADOS = ['OVER', 'UNDER'];
const ESTADOS = ['pendiente', 'ganada', 'perdida', 'anulada', 'cashout'];
const EQUIPOS = ['ATL', 'BKN', 'BOS', 'CHA', 'CHI', 'CLE', 'DAL', 'DEN', 'DET', 'GSW', 'HOU', 'IND', 'LAC', 'LAL', 'MEM', 'MIA', 'MIL', 'MIN', 'NOP', 'NYK', 'OKC', 'ORL', 'PHI', 'PHX', 'POR', 'SAC', 'SAS', 'TOR', 'UTA', 'WAS'];
const UMBRAL_EV = 0.02;   // EV ≥ +2% se marca verde, ≤ −2% rojo
const MUESTRA_MIN = 5;    // apuestas mínimas para entrar en "mejor / peor"
const CLAVE_LOCAL = 'nba_apuestas_v1';
const CLAVE_USUARIO = 'nba_apuestas_usuario_v1';

const moneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const monedaCorta = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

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
  ['lado', 'Over / Under', (a) => a.lado],
  ['modelo', 'Contra el modelo', (a) => ({ si: 'A favor del modelo', no: 'En contra del modelo', nobet: 'El modelo decía NO BET' }[a.segunModelo] || null)],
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
  modo: CONFIG_FB ? 'firebase' : 'local',
  usuario: null,             // { uid, nombre }
  apuestas: [],
  jornadas: [],              // fechas con proyecciones en data/
  proyecciones: {},          // { 'aaaa-mm-dd': datos de la jornada }
  vista: 'registrar',        // registrar | calendario | analisis | grupo
  mesVisible: inicioDeMes(new Date()),
  diaSeleccionado: null,
  filtroUsuario: 'yo',       // yo | todos | uid
  agruparPor: 'jugador',
  periodo: 'todo',           // todo | mes | 30d | 7d
  filtroMercado: 'todos',
  grupoAbierto: null,
  editandoId: null,
  prellenado: null,          // datos que llegan desde la página de proyecciones
  formularioSucio: false,
  mensaje: null,
  cargando: true,
};

let fb = null;

// =========================================================
// 3. ACCESO A DATOS
// =========================================================
async function iniciarFirebase() {
  const base = `https://www.gstatic.com/firebasejs/${VERSION_FB}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(CONFIG_FB);
  fb = { auth: authMod.getAuth(app), db: fsMod.getFirestore(app), ...authMod, ...fsMod };
  fb.onAuthStateChanged(fb.auth, (u) => {
    state.usuario = u ? { uid: u.uid, nombre: u.displayName || u.email } : null;
    state.cargando = false;
    if (u) escucharApuestas();
    render();
  });
}

function escucharApuestas() {
  const consulta = fb.query(fb.collection(fb.db, 'apuestas'), fb.where('activo', '==', true));
  fb.onSnapshot(consulta, (snap) => {
    state.apuestas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderSiNoSeEscribe();
  }, (err) => mostrarMensaje('error', `No se pudieron leer las apuestas: ${err.message}`));
}

async function entrarConGoogle() {
  try {
    await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
  } catch (err) {
    mostrarMensaje('error', `No se pudo iniciar sesión: ${err.message}`);
  }
}

async function salir() {
  if (state.modo === 'firebase') {
    try { await fb.signOut(fb.auth); } catch (err) { mostrarMensaje('error', err.message); }
    return;
  }
  localStorage.removeItem(CLAVE_USUARIO);
  state.usuario = null;
  render();
}

function leerLocalTodo() {
  try { return JSON.parse(localStorage.getItem(CLAVE_LOCAL) || '[]'); } catch { return []; }
}

function guardarLocalTodo(lista) {
  localStorage.setItem(CLAVE_LOCAL, JSON.stringify(lista));
}

function cargarLocal() {
  state.apuestas = leerLocalTodo().filter((a) => a.activo !== false);
  try { state.usuario = JSON.parse(localStorage.getItem(CLAVE_USUARIO) || 'null'); } catch { state.usuario = null; }
  state.cargando = false;
}

async function guardarApuesta(datos, id) {
  try {
    if (state.modo === 'firebase') {
      if (id) {
        await fb.updateDoc(fb.doc(fb.db, 'apuestas', id), { ...datos, actualizadoEn: fb.serverTimestamp() });
      } else {
        await fb.addDoc(fb.collection(fb.db, 'apuestas'), {
          ...datos, activo: true, creadoEn: fb.serverTimestamp(), actualizadoEn: fb.serverTimestamp(),
        });
      }
    } else {
      const todas = leerLocalTodo();
      const ahora = new Date().toISOString();
      if (id) {
        const i = todas.findIndex((a) => a.id === id);
        if (i >= 0) todas[i] = { ...todas[i], ...datos, actualizadoEn: ahora };
      } else {
        todas.push({ ...datos, id: crypto.randomUUID(), activo: true, creadoEn: ahora, actualizadoEn: ahora });
      }
      guardarLocalTodo(todas);
      state.apuestas = todas.filter((a) => a.activo !== false);
    }
    return true;
  } catch (err) {
    mostrarMensaje('error', `No se pudo guardar: ${err.message}`);
    return false;
  }
}

async function cambiarEstado(id, estado) {
  const a = state.apuestas.find((x) => x.id === id);
  if (!a) return;
  if (estado === 'cashout') { // necesita el monto cobrado: se abre la edición
    state.editandoId = id;
    state.prellenado = { estado: 'cashout' };
    state.vista = 'registrar';
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (await guardarApuesta({ estado, ganancia: calcularGanancia(a.monto, a.momioDecimal, estado, a.cobrado) }, id)) render();
}

async function desactivarApuesta(id) {
  if (!confirm('¿Quitar esta apuesta del registro?')) return;
  if (await guardarApuesta({ activo: false }, id)) render();
}

function exportarCSV() {
  const cols = ['fecha', 'usuarioNombre', 'casa', 'mercado', 'jugador', 'equipo', 'rival', 'stat', 'lado', 'linea', 'seleccion', 'momioDecimal', 'monto', 'proyeccion', 'probModelo', 'probManual', 'ev', 'segunModelo', 'estado', 'cobrado', 'ganancia', 'notas'];
  const filas = apuestasFiltradas().map((a) => cols.map((c) => `"${String(a[c] ?? '').replaceAll('"', '""')}"`).join(','));
  descargar(`apuestas-${hoyISO()}.csv`, '﻿' + [cols.join(','), ...filas].join('\n'), 'text/csv');
}

function exportarJSON() {
  const datos = state.modo === 'local' ? leerLocalTodo() : state.apuestas.filter((a) => a.usuarioId === state.usuario.uid);
  descargar(`apuestas-${hoyISO()}.json`, JSON.stringify(datos, null, 2), 'application/json');
}

async function importarJSON(archivo) {
  try {
    const lista = JSON.parse(await archivo.text());
    if (!Array.isArray(lista)) throw new Error('El archivo no es una lista de apuestas.');
    if (state.modo === 'local') {
      const todas = leerLocalTodo();
      const ids = new Set(todas.map((a) => a.id));
      lista.forEach((a) => { if (!ids.has(a.id)) todas.push(a); });
      guardarLocalTodo(todas);
      state.apuestas = todas.filter((a) => a.activo !== false);
    } else {
      // Al pasar del modo local a Firebase, lo importado queda a nombre de quien importa
      for (const a of lista.filter((x) => x.activo !== false)) {
        const { id, creadoEn, actualizadoEn, activo, ...datos } = a;
        await guardarApuesta({ ...datos, usuarioId: state.usuario.uid, usuarioNombre: state.usuario.nombre });
      }
    }
    mostrarMensaje('ok', `Importadas ${lista.length} apuestas.`);
    render();
  } catch (err) {
    mostrarMensaje('error', `No se pudo importar: ${err.message}`);
  }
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
// Acepta momio americano (+150, -120) o decimal (2.5)
function aDecimal(texto) {
  const n = Number(String(texto ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n === 0) return null;
  if (Math.abs(n) >= 100) return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
  return n > 1 ? n : null;
}

function aAmericano(d) {
  if (!d) return '';
  return d >= 2 ? `+${Math.round((d - 1) * 100)}` : `${Math.round(-100 / (d - 1))}`;
}

function calcularEV(prob, d) {
  if (!prob || !d) return null;
  return prob * (d - 1) - (1 - prob);
}

function calcularGanancia(monto, d, estado, cobrado) {
  if (estado === 'ganada') return redondear(monto * (d - 1));
  if (estado === 'perdida') return -monto;
  if (estado === 'cashout') return redondear((Number(cobrado) || 0) - monto);
  return 0;
}

const estaLiquidada = (a) => ['ganada', 'perdida', 'cashout'].includes(a.estado);

function clasificarEV(ev) {
  if (ev === null || ev === undefined) return { texto: 'Sin prob.', grupo: 'Sin probabilidad', clase: '' };
  if (ev >= UMBRAL_EV) return { texto: `EV+ ${porcentaje(ev)}`, grupo: 'EV+', clase: 'pos' };
  if (ev <= -UMBRAL_EV) return { texto: `EV− ${porcentaje(ev)}`, grupo: 'EV−', clase: 'neg' };
  return { texto: `Neutral ${porcentaje(ev)}`, grupo: 'Neutral', clase: '' };
}

function rangoMomio(d) {
  if (!d) return null;
  if (d < 1.5) return '1 · Favorito fuerte (−200 o menos)';
  if (d < 1.87) return '2 · Favorito (−199 a −116)';
  if (d <= 2.15) return '3 · Parejo (−115 a +115)';
  if (d < 3) return '4 · Underdog (+116 a +199)';
  return '5 · Underdog grande (+200 o más)';
}

/* Probabilidad del modelo para el lado elegido, con la misma regla de la
   página de proyecciones (Apuesta.evalua de betting.js). */
function evaluarContraModelo({ jugadorProy, stat, linea, decimal, lado, margen }) {
  if (!jugadorProy || jugadorProy.proj?.[stat] === undefined || !Number.isFinite(linea) || !decimal) return null;
  const r = Apuesta.evalua({
    proyeccion: jugadorProy.proj[stat],
    linea,
    momio: Number(aAmericano(decimal)),
    margen,
    clave: stat,
    riesgoAlto: jugadorProy.blowout_risk === 'high',
    b2b: !!jugadorProy.b2b,
  });
  const regla = Apuesta.regla(jugadorProy.proj[stat], linea, margen).lado;
  const prob = r.lado === lado ? r.prob : 1 - r.prob;
  return {
    proyeccion: jugadorProy.proj[stat],
    prob,
    regla,
    segunModelo: regla === 'NO BET' ? 'nobet' : regla === lado ? 'si' : 'no',
  };
}

function construirSeleccion(d) {
  const linea = d.linea ?? '';
  if (d.mercado === 'Prop de jugador') return `${d.jugador} ${d.lado} ${linea} ${statInfo(d.stat).label}`.replace(/\s+/g, ' ').trim();
  if (d.mercado === 'Total (O/U)') return `${d.equipo} vs ${d.rival} ${d.lado} ${linea}`.replace(/\s+/g, ' ').trim();
  if (d.mercado === 'Hándicap') return `${d.equipo} ${linea > 0 ? '+' : ''}${linea}`.trim();
  if (d.mercado === 'Moneyline') return `${d.equipo} ML`;
  return d.jugador || d.equipo || 'Apuesta';
}

function redondear(n) { return Math.round(n * 100) / 100; }
function porcentaje(n) { return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`; }
function hoyISO() { return aISO(new Date()); }
function aISO(f) { return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; }
function sumarDias(f, n) { const x = new Date(f); x.setDate(x.getDate() + n); return x; }
function inicioDeMes(f) { return new Date(f.getFullYear(), f.getMonth(), 1); }
function fechaCorta(iso) { const [a, m, d] = (iso || '').split('-'); return `${d}/${m}/${a}`; }
function dinero(n) { return `${n < 0 ? '−' : ''}${moneda.format(Math.abs(n))}`; }
function montoCompacto(n) { const a = Math.abs(n); return a >= 1000 ? `${(a / 1000).toFixed(1)}k` : `${Math.round(a)}`; }
function claseSigno(n) { return n > 0 ? 'pos-txt' : n < 0 ? 'neg-txt' : 'dim'; }

function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  Object.assign(document.createElement('a'), { href: url, download: nombre }).click();
  URL.revokeObjectURL(url);
}

// El mensaje va en su propio contenedor para no borrar lo que se escribe
function mostrarMensaje(tipo, texto) {
  state.mensaje = { tipo, texto };
  renderMensaje();
  clearTimeout(mostrarMensaje.t);
  mostrarMensaje.t = setTimeout(() => { state.mensaje = null; renderMensaje(); }, 4500);
}

function apuestasFiltradas() {
  if (state.filtroUsuario === 'todos') return state.apuestas;
  const uid = state.filtroUsuario === 'yo' ? state.usuario?.uid : state.filtroUsuario;
  return state.apuestas.filter((a) => a.usuarioId === uid);
}

function apuestasDelPeriodo(lista) {
  if (state.periodo === 'todo') return lista;
  if (state.periodo === 'mes') { const p = hoyISO().slice(0, 7); return lista.filter((a) => a.fecha?.startsWith(p)); }
  const desde = aISO(sumarDias(new Date(), state.periodo === '7d' ? -6 : -29));
  return lista.filter((a) => (a.fecha || '') >= desde);
}

function listaUsuarios() {
  const m = new Map();
  state.apuestas.forEach((a) => m.set(a.usuarioId, a.usuarioNombre));
  return [...m.entries()];
}

function resumir(lista) {
  const r = { apuestas: 0, ganadas: 0, perdidas: 0, pendientes: 0, apostado: 0, ganancia: 0, sumaEV: 0, conEV: 0 };
  lista.forEach((a) => {
    if (a.estado === 'pendiente') { r.pendientes += 1; return; }
    if (a.estado === 'anulada') return;
    r.apuestas += 1;
    r.apostado += Number(a.monto) || 0;
    r.ganancia += a.ganancia || 0;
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

// =========================================================
// 4. RENDER
// =========================================================
const $app = document.getElementById('app');

function render() {
  const quien = document.getElementById('quien');
  if (state.cargando) { $app.innerHTML = '<p class="dim">Cargando…</p>'; return; }
  if (!state.usuario) {
    quien.textContent = 'Registro de apuestas por persona';
    $app.innerHTML = renderLogin();
    renderMensaje();
    return;
  }
  const pendientes = state.apuestas.filter((a) => a.usuarioId === state.usuario.uid && a.estado === 'pendiente').length;
  quien.innerHTML = `${escapar(state.usuario.nombre)} · ${state.modo === 'local' ? 'modo local (solo este navegador)' : 'en línea'}${pendientes ? ` · <span style="color:var(--yellow)">${pendientes} por liquidar</span>` : ''}`;

  const vistas = { registrar: renderRegistrar, calendario: renderCalendario, analisis: renderAnalisis, grupo: renderGrupo };
  $app.innerHTML = `${renderPestanas()}${vistas[state.vista]()}`;
  renderMensaje();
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
  caja.innerHTML = state.mensaje ? `<div class="flash ${state.mensaje.tipo}">${escapar(state.mensaje.texto)}</div>` : '';
}

function renderLogin() {
  if (state.modo === 'firebase') {
    return `
      <section class="card pad login">
        <h2>Entra para registrar tus apuestas</h2>
        <p class="dim">Cada quien ve su calendario y su análisis. Las apuestas de todos se ven en "Grupo".</p>
        <button class="btn btn-main" data-accion="entrar-google">Entrar con Google</button>
      </section>`;
  }
  return `
    <section class="card pad login">
      <h2>Modo local</h2>
      <p class="dim">Firebase todavía no está configurado, así que las apuestas se guardan solo en este navegador. Escribe tu nombre para empezar.</p>
      <form data-form="login-local">
        <input name="nombre" required placeholder="Tu nombre" aria-label="Tu nombre">
        <button class="btn btn-main">Entrar</button>
      </form>
    </section>`;
}

function renderPestanas() {
  const pestanas = [['registrar', 'Registrar'], ['calendario', 'Calendario'], ['analisis', '¿Dónde me va bien?'], ['grupo', 'Grupo']];
  return `
    <section class="card pad stack-sm">
      <div class="cal-head">
        <div class="tabs" role="tablist">
          ${pestanas.map(([id, t]) => `<button class="tab ${state.vista === id ? 'on' : ''}" data-vista="${id}" role="tab" aria-selected="${state.vista === id}">${t}</button>`).join('')}
        </div>
        <div class="nav">
          <button class="btn btn-sm" data-accion="exportar-csv">CSV</button>
          <button class="btn btn-sm" data-accion="exportar-json">Respaldo</button>
          <label class="btn btn-sm">Importar<input type="file" accept=".json" data-accion="importar" class="hidden"></label>
          <button class="btn btn-sm" data-accion="salir">Salir</button>
        </div>
      </div>
    </section>`;
}

function opciones(lista, valor, etiqueta = (x) => x) {
  return lista.map((o) => `<option value="${escapar(o)}" ${o === valor ? 'selected' : ''}>${escapar(etiqueta(o))}</option>`).join('');
}

function renderRegistrar() {
  const editando = state.editandoId ? state.apuestas.find((x) => x.id === state.editandoId) : null;
  const a = { ...(editando || {}), ...(state.prellenado || {}) };
  const jugadoresUsados = [...new Set(state.apuestas.map((x) => x.jugador).filter(Boolean))];
  return `
    <section class="card pad">
      <h2>${editando ? 'Editar apuesta' : state.prellenado?.desdeProyeccion ? 'Registrar apuesta desde la proyección' : 'Nueva apuesta'}</h2>
      <form data-form="apuesta" class="form-grid" autocomplete="off">
        <label>Fecha del partido<input type="date" name="fecha" required value="${a.fecha || hoyISO()}"></label>
        <label>Casa<select name="casa">${opciones(CASAS, a.casa)}</select></label>
        <label>Mercado<select name="mercado">${opciones(MERCADOS, a.mercado || 'Prop de jugador')}</select></label>
        <label data-campo="stat">Estadística<select name="stat">${opciones(STATS_PROPS, a.stat || 'pts', (k) => `${statInfo(k).nombre} (${statInfo(k).label})`)}</select></label>
        <label data-campo="jugador" class="span-2">Jugador<input name="jugador" list="lista-jugadores" placeholder="Escribe y elige de la lista" value="${escapar(a.jugador)}"></label>
        <label>Equipo<input name="equipo" list="lista-equipos" placeholder="LAL" value="${escapar(a.equipo)}" maxlength="3" style="text-transform:uppercase"></label>
        <label>Rival<input name="rival" list="lista-equipos" placeholder="MIL" value="${escapar(a.rival)}" maxlength="3" style="text-transform:uppercase"></label>
        <label data-campo="lado">Lado<select name="lado">${opciones(LADOS, a.lado)}</select></label>
        <label data-campo="linea">Línea<input type="number" step="0.5" name="linea" placeholder="25.5" value="${a.linea ?? ''}"></label>
        <label>Momio<input name="momio" required placeholder="-110, +120 o 1.91" value="${a.momioDecimal ? aAmericano(a.momioDecimal) : escapar(a.momioTexto)}"></label>
        <label>Stake (MXN)<input type="number" step="0.01" min="0" name="monto" required value="${a.monto ?? ''}"></label>
        <label class="span-2">Selección <span class="small">(se arma sola si la dejas vacía)</span><input name="seleccion" placeholder="Luka Dončić OVER 34.5 PTS" value="${escapar(a.seleccion)}"></label>
        <label>Tu probabilidad % <span class="small">(opcional)</span><input type="number" step="0.1" min="0" max="100" name="probManual" placeholder="Usa la del modelo" value="${a.probManual ?? ''}"></label>
        <label>Resultado<select name="estado">${opciones(ESTADOS, a.estado || 'pendiente')}</select></label>
        <label data-campo="cobrado">Cobrado en el cashout<input type="number" step="0.01" min="0" name="cobrado" value="${a.cobrado ?? ''}"></label>
        <label class="span-2">Notas<input name="notas" value="${escapar(a.notas)}"></label>
        <p id="vista-modelo" class="hint span-all">Elige jugador, estadística, línea y momio para ver la proyección y el EV.</p>
        <div class="span-all nav">
          <button class="btn btn-main">${editando ? 'Guardar cambios' : 'Registrar apuesta'}</button>
          ${editando || state.prellenado ? '<button type="button" class="btn" data-accion="cancelar-edicion">Cancelar</button>' : ''}
        </div>
        <datalist id="lista-equipos">${EQUIPOS.map((e) => `<option value="${e}">`).join('')}</datalist>
        <datalist id="lista-jugadores" data-usados="${escapar(JSON.stringify(jugadoresUsados))}"></datalist>
      </form>
    </section>
    ${renderUltimas()}`;
}

function renderUltimas() {
  const mias = state.apuestas.filter((a) => a.usuarioId === state.usuario.uid)
    .sort((x, y) => (y.fecha || '').localeCompare(x.fecha || '') || String(y.creadoEn || '').localeCompare(String(x.creadoEn || '')))
    .slice(0, 8);
  if (!mias.length) return '';
  return `<section class="card"><h2 class="pad" style="margin:0;padding-bottom:0">Mis últimas apuestas</h2>${renderTabla(mias)}</section>`;
}

function renderSelectorUsuario() {
  const otros = listaUsuarios().filter(([uid]) => uid !== state.usuario.uid);
  return `
    <label class="inline"><select data-accion="filtro-usuario" aria-label="De quién">
      <option value="yo" ${state.filtroUsuario === 'yo' ? 'selected' : ''}>Mis apuestas</option>
      <option value="todos" ${state.filtroUsuario === 'todos' ? 'selected' : ''}>Todo el grupo</option>
      ${otros.map(([uid, n]) => `<option value="${escapar(uid)}" ${state.filtroUsuario === uid ? 'selected' : ''}>${escapar(n)}</option>`).join('')}
    </select></label>`;
}

function tarjeta(etiqueta, valor, clase = '', sub = '') {
  return `<div class="card kpi"><div class="kpi-label">${etiqueta}</div><div class="kpi-value ${clase}">${valor}</div><div class="kpi-sub dim">${sub}</div></div>`;
}

function renderCalendario() {
  const mes = state.mesVisible;
  const prefijo = aISO(mes).slice(0, 7);
  const lista = apuestasFiltradas();
  const delMes = lista.filter((a) => a.fecha?.startsWith(prefijo));
  const porDia = {};
  delMes.forEach((a) => { (porDia[a.fecha] ??= []).push(a); });
  const resDia = Object.fromEntries(Object.entries(porDia).map(([d, aps]) => [d, resumir(aps)]));
  const r = resumir(delMes);
  const dias = Object.entries(resDia).filter(([, x]) => x.apuestas);
  const verdes = dias.filter(([, x]) => x.ganancia > 0).length;
  const rojos = dias.filter(([, x]) => x.ganancia < 0).length;
  const mejor = dias.reduce((m, d) => (!m || d[1].ganancia > m[1].ganancia ? d : m), null);
  const peor = dias.reduce((m, d) => (!m || d[1].ganancia < m[1].ganancia ? d : m), null);
  const diasEnMes = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
  const nombreMes = `${mes.toLocaleDateString('es-MX', { month: 'long' })} ${mes.getFullYear()}`;

  const celdas = [];
  for (let i = 0; i < mes.getDay(); i++) celdas.push('<div></div>');
  for (let d = 1; d <= diasEnMes; d++) {
    const iso = aISO(new Date(mes.getFullYear(), mes.getMonth(), d));
    const x = resDia[iso];
    let clase = '';
    if (x?.apuestas && x.ganancia > 0) clase = 'win';
    else if (x?.apuestas && x.ganancia < 0) clase = 'loss';
    else if (x?.apuestas) clase = 'flat';
    celdas.push(`
      <button class="cal-day ${clase} ${iso === hoyISO() ? 'today' : ''} ${state.diaSeleccionado === iso ? 'sel' : ''}" data-dia="${iso}" aria-label="${fechaCorta(iso)}">
        <span class="n">${d}</span>
        ${x?.apuestas ? `<span class="amt ${claseSigno(x.ganancia)}">${x.ganancia > 0 ? '+' : x.ganancia < 0 ? '−' : ''}${montoCompacto(x.ganancia)}</span><span class="rec">${x.ganadas}-${x.perdidas}</span>` : ''}
        ${x?.pendientes ? `<span class="pend">${x.pendientes}⏳</span>` : ''}
      </button>`);
  }
  const delDia = state.diaSeleccionado ? lista.filter((a) => a.fecha === state.diaSeleccionado) : [];
  const gDia = resDia[state.diaSeleccionado]?.ganancia || 0;

  return `
    <section class="cal-head">
      <div class="cal-nav">
        <button class="btn btn-sm" data-accion="mes-anterior" aria-label="Mes anterior">‹</button>
        <h2>${nombreMes}</h2>
        <button class="btn btn-sm" data-accion="mes-siguiente" aria-label="Mes siguiente">›</button>
        <button class="btn btn-sm" data-accion="mes-actual">Hoy</button>
      </div>
      ${renderSelectorUsuario()}
    </section>
    <section class="kpis four">
      ${tarjeta('Profit del mes', dinero(r.ganancia), claseSigno(r.ganancia), `ROI ${r.roi === null ? '—' : porcentaje(r.roi)}`)}
      ${tarjeta('Récord (G-P)', `${r.ganadas}-${r.perdidas}`, '', `${r.acierto === null ? '—' : Math.round(r.acierto * 100) + '% de acierto'}${r.pendientes ? ` · ${r.pendientes} pendientes` : ''}`)}
      ${tarjeta('Apostado', monedaCorta.format(r.apostado), '', `${r.apuestas} liquidadas`)}
      ${tarjeta('Días verdes / rojos', `<span class="pos-txt">${verdes}</span> / <span class="neg-txt">${rojos}</span>`, '', mejor ? `Mejor ${fechaCorta(mejor[0]).slice(0, 5)} ${dinero(mejor[1].ganancia)} · peor ${fechaCorta(peor[0]).slice(0, 5)} ${dinero(peor[1].ganancia)}` : '')}
    </section>
    <section class="card pad stack-sm">
      <div class="cal-grid">${['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}</div>
      <div class="cal-grid">${celdas.join('')}</div>
      <p class="hint">Toca un día para ver sus apuestas. Verde: día ganador. Rojo: día perdedor. ⏳: por liquidar.</p>
    </section>
    ${state.diaSeleccionado ? `
      <section class="card">
        <h2 class="pad" style="margin:0;padding-bottom:0">${fechaCorta(state.diaSeleccionado)} · <span class="${claseSigno(gDia)}">${dinero(gDia)}</span></h2>
        ${renderTabla(delDia)}
      </section>` : ''}`;
}

function renderGrupo() {
  const lista = [...apuestasFiltradas()].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  return `
    <section class="cal-head"><h2 style="margin:0">Apuestas (${lista.length})</h2>${renderSelectorUsuario()}</section>
    <section class="card">${renderTabla(lista)}</section>`;
}

function renderTabla(lista) {
  if (!lista.length) return '<p class="note">No hay apuestas.</p>';
  return `
    <div class="scroll-x"><table>
      <thead><tr><th class="plain">Fecha</th><th class="plain">Quién</th><th class="plain">Selección</th><th class="plain">Momio</th><th class="plain">Stake</th><th class="plain">Modelo</th><th class="plain">EV</th><th class="plain">Resultado</th><th class="plain">P&amp;L</th><th class="plain"></th></tr></thead>
      <tbody>
        ${lista.map((a) => {
          const ev = clasificarEV(a.ev);
          const mia = a.usuarioId === state.usuario.uid;
          const g = a.ganancia || 0;
          const modelo = a.proyeccion !== null && a.proyeccion !== undefined
            ? `${a.proyeccion}${a.probModelo ? ` · ${Math.round(a.probModelo * 100)}%` : ''}`
            : '–';
          return `
            <tr>
              <td>${fechaCorta(a.fecha)}</td>
              <td>${escapar(a.usuarioNombre)}</td>
              <td><div class="name">${escapar(a.seleccion)}</div><div class="sub-line">${escapar(a.casa)} · ${escapar(a.mercado)}${a.equipo ? ` · ${escapar(a.equipo)}${a.rival ? ` vs ${escapar(a.rival)}` : ''}` : ''}</div></td>
              <td>${aAmericano(a.momioDecimal)}</td>
              <td>${moneda.format(a.monto)}</td>
              <td class="${a.segunModelo === 'no' ? 'neg-txt' : a.segunModelo === 'si' ? 'pos-txt' : 'dim'}">${modelo}</td>
              <td><span class="ev-pill ${ev.clase}">${ev.texto}</span></td>
              <td>${mia
                ? `<select data-estado="${escapar(a.id)}" aria-label="Resultado">${ESTADOS.map((e) => `<option ${e === a.estado ? 'selected' : ''}>${e}</option>`).join('')}</select>`
                : escapar(a.estado)}</td>
              <td class="${claseSigno(g)}" style="font-weight:700">${dinero(g)}</td>
              <td>${mia ? `<button class="link" data-editar="${escapar(a.id)}">Editar</button> · <button class="link danger" data-quitar="${escapar(a.id)}">Quitar</button>` : ''}</td>
            </tr>`;
        }).join('')}
      </tbody>
    </table></div>`;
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
  const corta = (gs) => gs.map((g) => `<li><span>${escapar(g.clave)}</span><span class="${claseSigno(g.r.ganancia)}">${porcentaje(g.r.roi)} · ${g.r.apuestas}</span></li>`).join('');

  return `
    <section class="card pad filters">
      <label class="inline"><span class="dim">Agrupar</span><select data-accion="agrupar">${AGRUPACIONES.map(([k, t]) => `<option value="${k}" ${state.agruparPor === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="inline"><span class="dim">Mercado</span><select data-accion="filtro-mercado"><option value="todos">Todos</option>${opciones(MERCADOS, state.filtroMercado)}</select></label>
      <label class="inline"><span class="dim">Periodo</span><select data-accion="periodo">${periodos.map(([v, t]) => `<option value="${v}" ${state.periodo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${renderSelectorUsuario()}
    </section>
    <section class="kpis four">
      ${tarjeta('P&amp;L', dinero(total.ganancia), claseSigno(total.ganancia), `${total.apuestas} liquidadas`)}
      ${tarjeta('ROI', total.roi === null ? '—' : porcentaje(total.roi), claseSigno(total.roi || 0), `apostado ${monedaCorta.format(total.apostado)}`)}
      ${tarjeta('Récord', `${total.ganadas}-${total.perdidas}`, '', total.acierto === null ? '' : `${Math.round(total.acierto * 100)}% de acierto`)}
      ${tarjeta('EV promedio', total.conEV ? porcentaje(total.sumaEV / total.conEV) : '—', '', `${total.conEV} con probabilidad`)}
    </section>
    ${conMuestra.length ? `
      <section class="best-worst">
        <div class="card pad best"><strong class="pos-txt">Donde mejor te va</strong> <span class="dim small">(${etiqueta.toLowerCase()} · ROI · apuestas)</span><ul>${mejores.length ? corta(mejores) : '<li class="dim">Nada en positivo todavía.</li>'}</ul></div>
        <div class="card pad worst"><strong class="neg-txt">Donde peor te va</strong><ul>${peores.length ? corta(peores) : '<li class="dim">Nada en negativo.</li>'}</ul></div>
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
                <td>${monedaCorta.format(g.r.apostado)}</td>
                <td><div class="${claseSigno(g.r.ganancia)}" style="font-weight:700">${dinero(g.r.ganancia)}</div><div class="bar ${g.r.ganancia >= 0 ? 'pos' : 'neg'}" style="width:${Math.round(Math.abs(g.r.ganancia) / maxAbs * 100)}%"></div></td>
                <td class="${claseSigno(g.r.roi || 0)}">${g.r.roi === null ? '—' : porcentaje(g.r.roi)}</td>
                <td>${g.r.conEV ? porcentaje(g.r.sumaEV / g.r.conEV) : '—'}</td>
              </tr>
              ${state.grupoAbierto === g.clave ? `<tr><td colspan="7" class="detail">${renderTabla(g.aps)}</td></tr>` : ''}`).join('')}
          </tbody>
        </table></div>
        <p class="note bordered">Toca una fila para ver sus apuestas. Atenuado: menos de ${MUESTRA_MIN} apuestas, muestra muy chica para sacar conclusiones.${sinDato ? ` ${sinDato} apuestas no tienen ${etiqueta.toLowerCase()} y no aparecen aquí.` : ''}</p>`
      : '<p class="note">Aún no hay apuestas liquidadas con estos filtros.</p>'}
    </section>`;
}

// Muestra u oculta campos según el mercado y el resultado, sin re-renderizar
function actualizarCamposForm(form) {
  if (!form) return;
  const m = form.mercado.value;
  const visibles = {
    stat: m === 'Prop de jugador',
    jugador: m === 'Prop de jugador' || m === 'Otro' || m === 'Parlay',
    lado: m === 'Prop de jugador' || m === 'Total (O/U)',
    linea: m === 'Prop de jugador' || m === 'Total (O/U)' || m === 'Hándicap',
    cobrado: form.estado.value === 'cashout',
  };
  form.querySelectorAll('[data-campo]').forEach((el) => el.classList.toggle('hidden', !visibles[el.dataset.campo]));
}

// Llena la lista de jugadores con los de la jornada de esa fecha (o la más reciente)
async function actualizarListaJugadores(form) {
  const lista = form.querySelector('#lista-jugadores');
  const datos = (await proyeccionesDe(form.fecha.value)) || (await proyeccionesDe(state.jornadas[0]));
  const usados = JSON.parse(lista.dataset.usados || '[]');
  const nombres = new Set([...(datos?.players || []).map((p) => p.name), ...usados]);
  lista.innerHTML = [...nombres].sort().map((n) => `<option value="${escapar(n)}">`).join('');
}

async function jugadorDeLaJornada(form) {
  const datos = await proyeccionesDe(form.fecha.value);
  if (!datos) return { datos: null, jugador: null };
  const nombre = form.jugador.value.trim().toLowerCase();
  return { datos, jugador: datos.players.find((p) => p.name.toLowerCase() === nombre) || null };
}

// Calcula proyección, probabilidad y EV contra el modelo mientras se escribe
async function actualizarModelo(form, autollenar = false) {
  const salida = document.getElementById('vista-modelo');
  if (!form || !salida) return null;
  const { datos, jugador } = await jugadorDeLaJornada(form);
  if (autollenar && jugador) {
    if (!form.equipo.value) form.equipo.value = jugador.team;
    if (!form.rival.value) form.rival.value = jugador.opponent;
    if (form.linea.value === '' && jugador.proj[form.stat.value] !== undefined) {
      form.linea.value = jugador.lines?.[form.stat.value] ?? Math.floor(jugador.proj[form.stat.value]) + 0.5;
    }
  }
  const decimal = aDecimal(form.momio.value);
  const linea = form.linea.value === '' ? NaN : Number(form.linea.value);
  const probManual = Number(form.probManual.value) || null;
  const esProp = form.mercado.value === 'Prop de jugador';
  const modelo = esProp && datos
    ? evaluarContraModelo({ jugadorProy: jugador, stat: form.stat.value, linea, decimal, lado: form.lado.value, margen: datos.thresholds?.[form.stat.value] ?? 1 })
    : null;
  const prob = probManual ? probManual / 100 : modelo?.prob ?? null;
  const ev = calcularEV(prob, decimal);

  const partes = [];
  if (form.momio.value && !decimal) partes.push('<b>Momio no válido</b>: usa -110, +120 o 1.91.');
  if (esProp && !datos) partes.push(`No hay proyecciones para el ${fechaCorta(form.fecha.value)}.`);
  else if (esProp && form.jugador.value && !jugador) partes.push('Ese jugador no está en las proyecciones de esa fecha.');
  else if (jugador && jugador.proj[form.stat.value] === undefined) partes.push(`Sin proyección de ${statInfo(form.stat.value).label} para ${escapar(jugador.name)}.`);
  if (modelo) {
    const tono = modelo.segunModelo === 'si' ? 'pos-txt' : modelo.segunModelo === 'no' ? 'neg-txt' : 'dim';
    partes.push(`Proyección <b>${modelo.proyeccion}</b> · el modelo dice <b class="${tono}">${modelo.regla}</b> · prob. de tu lado <b>${(modelo.prob * 100).toFixed(0)}%</b>`);
  }
  if (decimal) partes.push(`Prob. implícita del momio ${(100 / decimal).toFixed(1)}%`);
  if (ev !== null) { const c = clasificarEV(ev); partes.push(`<span class="ev-pill ${c.clase}">${c.texto}</span>${probManual ? ' (con tu probabilidad)' : ''}`); }
  if (partes.length) salida.innerHTML = partes.join(' · ');
  return { modelo, prob, ev, decimal };
}

// =========================================================
// 5. EVENTOS
// =========================================================
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-accion],[data-vista],[data-dia],[data-editar],[data-quitar],[data-grupo]');
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
  if (el.dataset.vista) { state.vista = el.dataset.vista; state.editandoId = null; state.prellenado = null; state.formularioSucio = false; render(); return; }
  if (el.dataset.dia) { state.diaSeleccionado = state.diaSeleccionado === el.dataset.dia ? null : el.dataset.dia; render(); return; }
  if (el.dataset.editar) { state.editandoId = el.dataset.editar; state.prellenado = null; state.vista = 'registrar'; render(); window.scrollTo(0, 0); return; }
  if (el.dataset.quitar) { desactivarApuesta(el.dataset.quitar); return; }
  if (el.dataset.grupo !== undefined) { state.grupoAbierto = state.grupoAbierto === el.dataset.grupo ? null : el.dataset.grupo; render(); return; }

  const acciones = {
    'entrar-google': entrarConGoogle,
    'salir': salir,
    'exportar-csv': exportarCSV,
    'exportar-json': exportarJSON,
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
  const filtros = { 'filtro-usuario': 'filtroUsuario', agrupar: 'agruparPor', 'filtro-mercado': 'filtroMercado', periodo: 'periodo' };
  if (filtros[el.dataset.accion]) { state[filtros[el.dataset.accion]] = el.value; state.grupoAbierto = null; render(); return; }
  if (el.dataset.accion === 'importar' && el.files[0]) { importarJSON(el.files[0]); return; }
  const form = el.closest('form[data-form="apuesta"]');
  if (!form) return;
  actualizarCamposForm(form);
  if (el.name === 'fecha') actualizarListaJugadores(form);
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

  if (form.dataset.form === 'login-local') {
    const nombre = form.nombre.value.trim();
    state.usuario = { uid: `local-${nombre.toLowerCase()}`, nombre };
    localStorage.setItem(CLAVE_USUARIO, JSON.stringify(state.usuario));
    render();
    return;
  }
  if (form.dataset.form !== 'apuesta') return;

  const mercado = form.mercado.value;
  const esProp = mercado === 'Prop de jugador';
  const usaLado = esProp || mercado === 'Total (O/U)';
  const usaLinea = usaLado || mercado === 'Hándicap';
  if (esProp && !form.jugador.value.trim()) { mostrarMensaje('error', 'Para un prop escribe el jugador.'); return; }
  const calc = await actualizarModelo(form);
  if (!calc?.decimal) { mostrarMensaje('error', 'Momio no válido: usa -110, +120 o 1.91.'); return; }
  const { jugador } = await jugadorDeLaJornada(form);
  const monto = Number(form.monto.value);
  const estado = form.estado.value;
  const cobrado = estado === 'cashout' ? Number(form.cobrado.value) || 0 : null;
  const datos = {
    fecha: form.fecha.value,
    casa: form.casa.value,
    mercado,
    stat: esProp ? form.stat.value : null,
    jugador: form.jugador.value.trim(),
    jugadorId: jugador?.id || null,
    equipo: form.equipo.value.trim().toUpperCase(),
    rival: form.rival.value.trim().toUpperCase(),
    lado: usaLado ? form.lado.value : null,
    linea: usaLinea && form.linea.value !== '' ? Number(form.linea.value) : null,
    momioDecimal: Math.round(calc.decimal * 1000) / 1000,
    monto,
    proyeccion: calc.modelo?.proyeccion ?? null,
    probModelo: calc.modelo ? Math.round(calc.modelo.prob * 1000) / 1000 : null,
    segunModelo: calc.modelo?.segunModelo ?? null,
    probManual: Number(form.probManual.value) || null,
    ev: calc.ev === null ? null : Math.round(calc.ev * 10000) / 10000,
    estado,
    cobrado,
    ganancia: calcularGanancia(monto, calc.decimal, estado, cobrado),
    notas: form.notas.value.trim(),
  };
  datos.seleccion = form.seleccion.value.trim() || construirSeleccion(datos);
  if (!state.editandoId) Object.assign(datos, { usuarioId: state.usuario.uid, usuarioNombre: state.usuario.nombre });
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
  await cargarJornadas();
  if (state.modo === 'firebase') {
    render();
    try { await iniciarFirebase(); } catch (err) { state.cargando = false; render(); mostrarMensaje('error', `Firebase no cargó: ${err.message}`); }
  } else {
    cargarLocal();
    render();
    if (state.usuario) mostrarMensaje('info', 'Modo local: tus apuestas se guardan solo en este navegador hasta que configuremos Firebase.');
  }
})();
