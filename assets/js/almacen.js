/* Almacén de apuestas compartido por las dos páginas. Dueño: Edgardo.
   - index.html lo usa desde boleto.js (el boleto donde se juntan las selecciones).
   - apuestas.html lo usa desde registro.js (registro, calendario y análisis).

   Guarda en Firebase cuando FIREBASE_CONFIG trae datos
   (assets/js/firebase-config.js). Se entra con Google o con correo y contraseña,
   y cada cuenta tiene su perfil en usuarios/{uid}. Si vale null, guarda en este
   navegador. */

// ---------- Constantes ----------
export const CASAS = ['Caliente', 'Playdoit', 'Winpot', 'Draftea', 'Stake', 'Otra'];
export const MERCADOS = ['Prop de jugador', 'Moneyline', 'Hándicap', 'Total (O/U)', 'Total de equipo', 'Parlay', 'Otro'];
/** Mercados de equipo: se apuestan al partido, no a un jugador, y llevan periodo. */
export const MERCADOS_EQUIPO = ['Moneyline', 'Hándicap', 'Total (O/U)', 'Total de equipo'];
export const PERIODOS = ['Partido', '1ª mitad', '2ª mitad', '1er cuarto', '2º cuarto', '3er cuarto', '4º cuarto'];
export const esMercadoEquipo = (m) => MERCADOS_EQUIPO.includes(m);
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
  fb.onAuthStateChanged(fb.auth, async (u) => {
    dejarDeEscuchar?.();
    dejarDeEscuchar = null;
    if (!u) { almacen.usuario = null; almacen.apuestas = []; almacen.listo = true; avisar(); return; }
    almacen.usuario = { uid: u.uid, nombre: await asegurarPerfil(u), ultimos5: perfilActual?.ultimos5 ?? null };
    almacen.listo = true;
    const consulta = fb.query(fb.collection(fb.db, 'apuestas'), fb.where('activo', '==', true));
    dejarDeEscuchar = fb.onSnapshot(consulta, (snap) => {
      almacen.apuestas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      avisar();
    }, (err) => console.error('No se pudieron leer las apuestas:', err));
    avisar();
  });
}

// ---------- Perfil (usuarios/{uid}) ----------
/* Crea el perfil la primera vez que alguien entra y devuelve su nombre.
   El perfil solo guarda el nombre que ven los demás: el correo no se publica. */
async function asegurarPerfil(u) {
  const ref = fb.doc(fb.db, 'usuarios', u.uid);
  try {
    const snap = await fb.getDoc(ref);
    if (snap.exists()) {
      perfilActual = snap.data();
      await fb.updateDoc(ref, { ultimoAcceso: fb.serverTimestamp() });
      return snap.data().nombre;
    }
    const nombre = nombreAlCrear || nombreValido(u.displayName) || nombreValido((u.email || '').split('@')[0]) || 'Sin nombre';
    await fb.setDoc(ref, { nombre, creadoEn: fb.serverTimestamp(), ultimoAcceso: fb.serverTimestamp() });
    return nombre;
  } catch (err) {
    console.error('No se pudo leer el perfil:', err);
    return u.displayName || (u.email || '').split('@')[0];
  }
}

let perfilActual = null; // datos de usuarios/{uid} al entrar

// ---------- Mis jugadores de "Últimos 5" ----------
/* Hasta 5 ids de jugador por cuenta. Se guardan en usuarios/{uid}.ultimos5;
   si Firebase lo rechaza (por ejemplo, reglas sin publicar) o no hay sesión,
   quedan en este navegador. Devuelve dónde se guardó: 'cuenta' o 'navegador'. */
export const MAX_ULTIMOS5 = 5;
const claveUltimos5 = () => `nba_ultimos5_${almacen.usuario?.uid || 'sin-sesion'}`;

export function leerUltimos5() {
  if (Array.isArray(almacen.usuario?.ultimos5)) return almacen.usuario.ultimos5.slice(0, MAX_ULTIMOS5);
  try { return (JSON.parse(localStorage.getItem(claveUltimos5()) || '[]') || []).slice(0, MAX_ULTIMOS5); } catch { return []; }
}

export async function guardarUltimos5(ids) {
  const lista = [...new Set(ids.map(String))].slice(0, MAX_ULTIMOS5);
  try { localStorage.setItem(claveUltimos5(), JSON.stringify(lista)); } catch { /* sin espacio */ }
  if (almacen.modo === 'firebase' && almacen.usuario && fb) {
    try {
      await fb.updateDoc(fb.doc(fb.db, 'usuarios', almacen.usuario.uid), { ultimos5: lista });
      almacen.usuario.ultimos5 = lista;
      return 'cuenta';
    } catch (err) {
      console.warn('No se pudo guardar la selección en la cuenta; queda en este navegador.', err);
      almacen.usuario.ultimos5 = null;
    }
  }
  return 'navegador';
}

const nombreValido = (t) => String(t ?? '').trim().slice(0, 40);
let nombreAlCrear = null; // nombre escrito al crear cuenta con correo

// ---------- Sesión ----------
export async function entrarConGoogle() {
  try { await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider()); } catch (err) { throw traducirError(err); }
}

/** Crea una cuenta con correo y contraseña. */
export async function crearCuenta(nombre, correo, contrasena) {
  nombre = nombreValido(nombre);
  if (!nombre) throw new Error('Escribe tu nombre.');
  nombreAlCrear = nombre; // asegurarPerfil lo usa al crear usuarios/{uid}
  try {
    const { user } = await fb.createUserWithEmailAndPassword(fb.auth, correo.trim(), contrasena);
    await fb.updateProfile(user, { displayName: nombre });
  } catch (err) {
    nombreAlCrear = null;
    throw traducirError(err);
  }
}

export async function entrarConCorreo(correo, contrasena) {
  try { await fb.signInWithEmailAndPassword(fb.auth, correo.trim(), contrasena); } catch (err) { throw traducirError(err); }
}

export async function recuperarContrasena(correo) {
  if (!correo.trim()) throw new Error('Escribe tu correo arriba y vuelve a darle.');
  try { await fb.sendPasswordResetEmail(fb.auth, correo.trim()); } catch (err) { throw traducirError(err); }
}

const ERRORES_AUTH = {
  'auth/email-already-in-use': 'Ese correo ya tiene cuenta. Entra con él o recupera tu contraseña.',
  'auth/invalid-email': 'Ese correo no es válido.',
  'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/wrong-password': 'Correo o contraseña incorrectos.',
  'auth/user-not-found': 'No hay cuenta con ese correo. Crea una.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
  'auth/popup-closed-by-user': 'Cerraste la ventana de Google antes de terminar.',
  'auth/operation-not-allowed': 'Ese método de acceso no está activado en Firebase.',
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication → Settings).',
  'auth/network-request-failed': 'Sin conexión. Revisa tu internet.',
};
function traducirError(err) { return new Error(ERRORES_AUTH[err?.code] || err?.message || String(err)); }

/** Modo local: la "sesión" es solo un nombre guardado en el navegador. */
export function entrarLocal(nombre) {
  almacen.usuario = { uid: `local-${nombre.trim().toLowerCase()}`, nombre: nombre.trim() };
  localStorage.setItem(CLAVE_USUARIO, JSON.stringify(almacen.usuario));
  avisar();
}

/** Comprobante de la sesión para el servidor del Analista; null si no hay. */
export const comprobanteSesion = async () => (await fb?.auth.currentUser?.getIdToken()) ?? null;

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

/** Crea (sin id) o actualiza (con id) una apuesta y devuelve su id. Lanza error si falla. */
export async function guardarApuesta(datos, id) {
  if (!id && almacen.usuario) {
    datos = { deporte: 'NBA', usuarioId: almacen.usuario.uid, usuarioNombre: almacen.usuario.nombre, ...datos };
  }
  if (almacen.modo === 'firebase') {
    if (id) {
      await fb.updateDoc(fb.doc(fb.db, 'apuestas', id), { ...datos, actualizadoEn: fb.serverTimestamp() });
    } else {
      const ref = await fb.addDoc(fb.collection(fb.db, 'apuestas'), {
        ...datos, activo: true, creadoEn: fb.serverTimestamp(), actualizadoEn: fb.serverTimestamp(),
      });
      id = ref.id;
    }
    return id; // onSnapshot avisa del cambio
  }
  const todas = leerLocalTodo();
  const ahora = new Date().toISOString();
  if (id) {
    const i = todas.findIndex((a) => a.id === id);
    if (i >= 0) todas[i] = { ...todas[i], ...datos, actualizadoEn: ahora };
  } else {
    id = crypto.randomUUID();
    todas.push({ ...datos, id, activo: true, creadoEn: ahora, actualizadoEn: ahora });
  }
  guardarLocalTodo(todas);
  almacen.apuestas = todas.filter((a) => a.activo !== false);
  avisar();
  return id;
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
/* Todo se lleva en unidades: una apuesta nueva guarda "unidades", y su "monto"
   y "ganancia" también van en unidades. Las apuestas viejas que se guardaron en
   pesos (sin "unidades") se convierten a razón de $100 por unidad. */
const PESOS_POR_UNIDAD_VIEJA = 100;
const enPesos = (a) => a.unidades === undefined || a.unidades === null || a.valorUnidad;
const divisor = (a) => (a.valorUnidad || (enPesos(a) ? PESOS_POR_UNIDAD_VIEJA : 1));

export const unidadesDe = (a) => (a.unidades ?? (Number(a.monto) || 0) / PESOS_POR_UNIDAD_VIEJA);
export const gananciaEnUnidades = (a) => (a.ganancia || 0) / divisor(a);
export const formatoUnidades = (u, signo = false) => `${signo && u > 0 ? '+' : u < 0 ? '−' : ''}${Math.abs(Math.round(u * 100) / 100).toLocaleString('es-MX')} u`;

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
  if (esSiNo(stat)) {
    // La proyección ya es la probabilidad del SÍ; aquí no hay regla de OVER / UNDER
    const si = jugadorProy.proj[stat];
    return { proyeccion: si, prob: lado === 'UNDER' ? 1 - si : si, regla: null, segunModelo: null };
  }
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
  const periodo = d.periodo && d.periodo !== 'Partido' ? ` · ${d.periodo}` : '';
  const conSigno = (n) => (Number(n) > 0 ? `+${n}` : Number(n) === 0 ? 'PK' : `${n}`);
  let texto;
  if (d.mercado === 'Prop de jugador' && esSiNo(d.stat)) texto = `${d.jugador} ${statInfo(d.stat).nombre.toLowerCase()}: ${nombreLado(d.stat, d.lado)}`;
  else if (d.mercado === 'Prop de jugador') texto = `${d.jugador} ${d.lado} ${linea} ${statInfo(d.stat).label}`;
  else if (d.mercado === 'Total (O/U)') texto = `${d.equipo} vs ${d.rival} ${d.lado} ${linea}`;
  else if (d.mercado === 'Total de equipo') texto = `${d.equipo} ${d.lado} ${linea} pts`;
  else if (d.mercado === 'Hándicap') texto = `${d.equipo} ${linea === '' ? '' : conSigno(linea)}`;
  else if (d.mercado === 'Moneyline') texto = `${d.equipo} ML`;
  else return d.jugador || d.equipo || 'Apuesta';
  return `${texto.replace(/\s+/g, ' ').trim()}${periodo}`;
}

export function redondear(n) { return Math.round(n * 100) / 100; }
export function porcentaje(n) { return `${n >= 0 ? '+' : ''}${(n * 100).toFixed(1)}%`; }
export function aISO(f) { return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`; }
export function hoyISO() { return aISO(new Date()); }
export function fechaCorta(iso) { const [a, m, d] = (iso || '').split('-'); return `${d}/${m}/${a}`; }
export function escapar(t) {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
