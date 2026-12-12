/* Almacén de apuestas compartido por las dos páginas. Dueño: Edgardo.
   - index.html lo usa desde apuesta-rapida.js (botón Apostar en cada jugador).
   - apuestas.html lo usa desde registro.js (registro, calendario y análisis).

   Guarda en Firebase con login de Google cuando FIREBASE_CONFIG trae datos
   (assets/js/firebase-config.js). Si vale null, guarda en este navegador. */

// ---------- Constantes ----------
export const CASAS = ['Caliente', 'Playdoit', 'Winpot', 'Draftea', 'Stake', 'Otra'];
export const MERCADOS = ['Prop de jugador', 'Moneyline', 'Hándicap', 'Total (O/U)', 'Parlay', 'Otro'];
export const LADOS = ['OVER', 'UNDER'];
export const ESTADOS = ['pendiente', 'ganada', 'perdida', 'anulada', 'cashout'];
export const UMBRAL_EV = 0.02; // EV ≥ +2% se marca verde, ≤ −2% rojo

const CONFIG_FB = typeof FIREBASE_CONFIG === 'undefined' ? null : FIREBASE_CONFIG;
const VERSION_FB = '11.0.0';
const CLAVE_LOCAL = 'nba_apuestas_v1';
const CLAVE_USUARIO = 'nba_apuestas_usuario_v1';

// ---------- Estado del almacén ----------
export const almacen = {
  modo: CONFIG_FB ? 'firebase' : 'local',
  usuario: null,      // { uid, nombre }
  apuestas: [],
  listo: false,
};

const suscriptores = new Set();
let fb = null;

/** Llama a fn cada vez que cambian el usuario o las apuestas. */
export function alCambiar(fn) {
  suscriptores.add(fn);
  return () => suscriptores.delete(fn);
}

function avisar() {
  suscriptores.forEach((fn) => { try { fn(almacen); } catch (e) { console.error(e); } });
  window.dispatchEvent(new CustomEvent('apuestas-cambiaron', { detail: almacen }));
}

// ---------- Arranque ----------
export async function iniciarAlmacen() {
  if (almacen.modo === 'local') {
    almacen.apuestas = leerLocalTodo().filter((a) => a.activo !== false);
    try { almacen.usuario = JSON.parse(localStorage.getItem(CLAVE_USUARIO) || 'null'); } catch { almacen.usuario = null; }
    almacen.listo = true;
    avisar();
    return;
  }
  const base = `https://www.gstatic.com/firebasejs/${VERSION_FB}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(CONFIG_FB);
  fb = { auth: authMod.getAuth(app), db: fsMod.getFirestore(app), ...authMod, ...fsMod };
  let dejarDeEscuchar = null;
  fb.onAuthStateChanged(fb.auth, (u) => {
    almacen.usuario = u ? { uid: u.uid, nombre: u.displayName || u.email } : null;
    almacen.listo = true;
    dejarDeEscuchar?.();
    dejarDeEscuchar = null;
    if (!u) { almacen.apuestas = []; avisar(); return; }
    const consulta = fb.query(fb.collection(fb.db, 'apuestas'), fb.where('activo', '==', true));
    dejarDeEscuchar = fb.onSnapshot(consulta, (snap) => {
      almacen.apuestas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      avisar();
    }, (err) => console.error('No se pudieron leer las apuestas:', err));
    avisar();
  });
}

// ---------- Sesión ----------
export async function entrarConGoogle() {
  await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
}

/** Modo local: la "sesión" es solo un nombre guardado en el navegador. */
export function entrarLocal(nombre) {
  almacen.usuario = { uid: `local-${nombre.trim().toLowerCase()}`, nombre: nombre.trim() };
  localStorage.setItem(CLAVE_USUARIO, JSON.stringify(almacen.usuario));
  avisar();
}

export async function salir() {
  if (almacen.modo === 'firebase') { await fb.signOut(fb.auth); return; }
  localStorage.removeItem(CLAVE_USUARIO);
  almacen.usuario = null;
  avisar();
}

// ---------- Lectura y escritura ----------
export function leerLocalTodo() {
  try { return JSON.parse(localStorage.getItem(CLAVE_LOCAL) || '[]'); } catch { return []; }
}

function guardarLocalTodo(lista) {
  localStorage.setItem(CLAVE_LOCAL, JSON.stringify(lista));
}

/** Crea (sin id) o actualiza (con id) una apuesta. Lanza error si falla. */
export async function guardarApuesta(datos, id) {
  if (!id && almacen.usuario) {
    datos = { deporte: 'NBA', usuarioId: almacen.usuario.uid, usuarioNombre: almacen.usuario.nombre, ...datos };
  }
  if (almacen.modo === 'firebase') {
    if (id) {
      await fb.updateDoc(fb.doc(fb.db, 'apuestas', id), { ...datos, actualizadoEn: fb.serverTimestamp() });
    } else {
      await fb.addDoc(fb.collection(fb.db, 'apuestas'), {
        ...datos, activo: true, creadoEn: fb.serverTimestamp(), actualizadoEn: fb.serverTimestamp(),
      });
    }
    return; // onSnapshot avisa del cambio
  }
  const todas = leerLocalTodo();
  const ahora = new Date().toISOString();
  if (id) {
    const i = todas.findIndex((a) => a.id === id);
    if (i >= 0) todas[i] = { ...todas[i], ...datos, actualizadoEn: ahora };
  } else {
    todas.push({ ...datos, id: crypto.randomUUID(), activo: true, creadoEn: ahora, actualizadoEn: ahora });
  }
  guardarLocalTodo(todas);
  almacen.apuestas = todas.filter((a) => a.activo !== false);
  avisar();
}

/** Importa un respaldo: en local se mezcla; en Firebase queda a nombre de quien importa. */
export async function importarApuestas(lista) {
  if (almacen.modo === 'local') {
    const todas = leerLocalTodo();
    const ids = new Set(todas.map((a) => a.id));
    lista.forEach((a) => { if (!ids.has(a.id)) todas.push(a); });
    guardarLocalTodo(todas);
    almacen.apuestas = todas.filter((a) => a.activo !== false);
    avisar();
    return;
  }
  for (const a of lista.filter((x) => x.activo !== false)) {
    const { id, creadoEn, actualizadoEn, activo, usuarioId, usuarioNombre, ...datos } = a;
    await guardarApuesta(datos);
  }
}

// ---------- Unidades ----------
const CLAVE_UNIDAD = 'nba_valor_unidad_v1';

/** Valor en pesos de 1 unidad, guardado en este navegador (100 si no se ha definido). */
export function valorUnidad() {
  try { return Number(localStorage.getItem(CLAVE_UNIDAD)) || 100; } catch { return 100; }
}

export function guardarValorUnidad(v) {
  if (Number(v) > 0) try { localStorage.setItem(CLAVE_UNIDAD, String(Number(v))); } catch { /* sin almacenamiento */ }
}

/** Unidades de una apuesta: las guardadas o, en apuestas viejas, monto / valor de la unidad. */
export const unidadesDe = (a) => a.unidades ?? (Number(a.monto) || 0) / (a.valorUnidad || valorUnidad());
/** Ganancia de una apuesta expresada en unidades. */
export const gananciaEnUnidades = (a) => (a.ganancia || 0) / (a.valorUnidad || valorUnidad());
export const formatoUnidades = (u, signo = false) => `${signo && u > 0 ? '+' : u < 0 ? '−' : ''}${Math.abs(Math.round(u * 100) / 100)} u`;

export const misApuestas = () => almacen.apuestas.filter((a) => a.usuarioId === almacen.usuario?.uid);

// ---------- Cálculos ----------
/** Acepta momio americano (+150, -120) o decimal (2.5). */
export function aDecimal(texto) {
  const n = Number(String(texto ?? '').replace(',', '.').trim());
  if (!Number.isFinite(n) || n === 0) return null;
  if (Math.abs(n) >= 100) return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
  return n > 1 ? n : null;
}

export function aAmericano(d) {
  if (!d) return '';
  return d >= 2 ? `+${Math.round((d - 1) * 100)}` : `${Math.round(-100 / (d - 1))}`;
}

export function calcularEV(prob, d) {
  if (!prob || !d) return null;
  return prob * (d - 1) - (1 - prob);
}

export function calcularGanancia(monto, d, estado, cobrado) {
  if (estado === 'ganada') return redondear(monto * (d - 1));
  if (estado === 'perdida') return -monto;
  if (estado === 'cashout') return redondear((Number(cobrado) || 0) - monto);
  return 0;
}

export function clasificarEV(ev) {
  if (ev === null || ev === undefined) return { texto: 'Sin prob.', grupo: 'Sin probabilidad', clase: '' };
  if (ev >= UMBRAL_EV) return { texto: `EV+ ${porcentaje(ev)}`, grupo: 'EV+', clase: 'pos' };
  if (ev <= -UMBRAL_EV) return { texto: `EV− ${porcentaje(ev)}`, grupo: 'EV−', clase: 'neg' };
  return { texto: `Neutral ${porcentaje(ev)}`, grupo: 'Neutral', clase: '' };
}

/* Probabilidad del modelo para el lado elegido, con la misma regla de la
   página de proyecciones (Apuesta.evalua de betting.js). */
export function evaluarContraModelo({ jugadorProy, stat, linea, decimal, lado, margen }) {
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
  return {
    proyeccion: jugadorProy.proj[stat],
    prob: r.lado === lado ? r.prob : 1 - r.prob,
    regla,
    segunModelo: regla === 'NO BET' ? 'nobet' : regla === lado ? 'si' : 'no',
    veredicto: r.veredicto,
    color: r.color,
    texto: r.texto,
  };
}

export function construirSeleccion(d) {
  const linea = d.linea ?? '';
  if (d.mercado === 'Prop de jugador') return `${d.jugador} ${d.lado} ${linea} ${statInfo(d.stat).label}`.replace(/\s+/g, ' ').trim();
  if (d.mercado === 'Total (O/U)') return `${d.equipo} vs ${d.rival} ${d.lado} ${linea}`.replace(/\s+/g, ' ').trim();
  if (d.mercado === 'Hándicap') return `${d.equipo} ${linea > 0 ? '+' : ''}${linea}`.trim();
  if (d.mercado === 'Moneyline') return `${d.equipo} ML`;
  return d.jugador || d.equipo || 'Apuesta';
}

export function redondear(n) { return Math.round(n * 100) / 100; }
export function porcentaje(n) { return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`; }
export function aISO(f) { return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; }
export function hoyISO() { return aISO(new Date()); }
export function fechaCorta(iso) { const [a, m, d] = (iso || '').split('-'); return `${d}/${m}/${a}`; }
export function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
