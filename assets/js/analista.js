/* Página "Analista". Dueño: Edgardo.
   Chat con la IA. El servidor (worker/index.js) solo guarda la llave y pasa los
   mensajes; las consultas y las apuestas se resuelven aquí (analista-datos.js).

   La conversación se le manda completa cada vez y la API exige que lo ya dicho no
   cambie: a `mensajes` solo se le agrega al final, y cada respuesta se guarda tal
   como llegó. Vive en esta pestaña y se borra al cerrarla. */

import { almacen, alCambiar, iniciarAlmacen, entrarConGoogle, comprobanteSesion, hoyISO, escapar, fechaCorta, formatoUnidades } from './almacen.js';
import { consultar, avisoDe, deshacerApuesta, jornadas } from './analista-datos.js';
import { avisar } from './ventana.js';

const $ = (id) => document.getElementById(id);
const MAX_PASOS = 10;      // llamadas por pregunta
const MAX_PREGUNTAS = 40;  // por conversación: cada una vuelve a mandar todo lo anterior

/* vista: lo que se pinta. { tipo: 'yo' | 'ia' | 'apuesta' | 'error', ... }
   notas: lo que pasó en la página y la IA debe saber en el siguiente mensaje. */
const vacio = () => ({ mensajes: [], vista: [], notas: [] });
const S = { ...vacio(), uid: null, ocupado: null };

// =========================================================
// Guardado en la pestaña
// =========================================================
const clave = () => `nba_analista_v1_${S.uid}`;

function guardar() {
  try { sessionStorage.setItem(clave(), JSON.stringify({ mensajes: S.mensajes, vista: S.vista, notas: S.notas })); } catch { /* sin espacio: vive en memoria */ }
}

function cargar() {
  let previo = null;
  try { previo = JSON.parse(sessionStorage.getItem(clave()) || 'null'); } catch { /* dañado: se empieza otra */ }
  Object.assign(S, vacio(), previo);
  // Si la página se cerró a media consulta, la IA se quedó esperando: se le contesta que no se supo
  const pendientes = S.mensajes.at(-1)?.role === 'assistant' ? S.mensajes.at(-1).content.filter((b) => b.type === 'tool_use') : [];
  if (pendientes.length) {
    S.mensajes.push({ role: 'user', content: pendientes.map((b) => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: 'La página se cerró antes de terminar. Si era una apuesta, revisa mis_apuestas antes de repetirla.' })) });
  }
}

// =========================================================
// Texto de la IA a HTML
// =========================================================
/* Solo lo que la IA usa: negritas, enlaces, listas y tablas. Todo se escapa antes. */
const enLinea = (t) => escapar(t)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

function aHTML(texto) {
  const salida = [];
  let lista = null; // { tipo, items }
  let tabla = null;
  let parrafo = [];
  const cierra = () => {
    if (parrafo.length) salida.push(`<p>${parrafo.map(enLinea).join('<br>')}</p>`);
    if (lista) salida.push(`<${lista.tipo}>${lista.items.map((i) => `<li>${enLinea(i)}</li>`).join('')}</${lista.tipo}>`);
    if (tabla) {
      const [cab, ...filas] = tabla;
      salida.push(`<div class="an-tabla"><table><thead><tr>${cab.map((c) => `<th>${enLinea(c)}</th>`).join('')}</tr></thead><tbody>${filas.map((f) => `<tr>${f.map((c) => `<td>${enLinea(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    }
    parrafo = []; lista = null; tabla = null;
  };
  texto.split('\n').forEach((cruda) => {
    const l = cruda.trim();
    const punto = l.match(/^[-*•] +(.*)/);
    const numero = l.match(/^\d+[.)] +(.*)/);
    if (!l || /^-{3,}$/.test(l)) { cierra(); return; }
    if (l.startsWith('|')) {
      const celdas = l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (!tabla) { cierra(); tabla = []; }
      if (!celdas.every((c) => /^:?-+:?$/.test(c))) tabla.push(celdas);
      return;
    }
    if (punto || numero) {
      const tipo = punto ? 'ul' : 'ol';
      if (lista?.tipo !== tipo) { cierra(); lista = { tipo, items: [] }; }
      lista.items.push((punto || numero)[1]);
      return;
    }
    if (lista || tabla) cierra();
    const titulo = l.match(/^#{1,6} +(.*)/);
    if (titulo) { cierra(); salida.push(`<p><b>${enLinea(titulo[1].replace(/\*\*/g, ''))}</b></p>`); return; }
    parrafo.push(l);
  });
  cierra();
  return salida.join('');
}

// =========================================================
// Pintar
// =========================================================
const sitio = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

const PIEZAS = {
  yo: (v) => `<div class="an-yo">${escapar(v.texto)}</div>`,
  ia: (v) => `<div class="an-ia">${aHTML(v.texto)}${v.fuentes?.length ? `<p class="an-fuentes">Fuentes: ${v.fuentes.map((f) => `<a href="${escapar(f.url)}" title="${escapar(f.title)}" target="_blank" rel="noopener noreferrer">${escapar(sitio(f.url))}</a>`).join(', ')}</p>` : ''}</div>`,
  apuesta: (v, i) => `
    <div class="an-apuesta ${v.deshecha ? 'deshecha' : ''}">
      <div><small>${v.deshecha ? 'Se quitó de Mis apuestas' : 'Anotada en Mis apuestas'}</small>
        <b>${escapar(v.seleccion)} <span>${escapar(v.momio)}</span></b>
        <small>${escapar(v.equipo)} vs ${escapar(v.rival)} · ${fechaCorta(v.fecha)} · ${formatoUnidades(v.unidades)} · ${escapar(v.casa)}</small></div>
      ${v.deshecha ? '' : `<button type="button" class="btn btn-sm" data-deshacer="${i}">Deshacer</button>`}
    </div>`,
  error: (v, i) => `<div class="an-error" role="alert"><p>${escapar(v.texto)}</p>${i === S.vista.length - 1 && !S.ocupado && v.reintentar ? '<button type="button" class="btn btn-sm" data-reintentar>Intentar otra vez</button>' : ''}</div>`,
};

const cercaDelFinal = () => window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 160;
const alFinal = () => window.scrollTo({ top: document.documentElement.scrollHeight });

function pintarCharla() {
  $('charla').innerHTML = S.vista.map((v, i) => PIEZAS[v.tipo](v, i)).join('');
}

/** Repinta solo el último globo: es el que va creciendo mientras llega la respuesta. */
let porPintar = false;
function pintarUltimo() {
  if (porPintar) return;
  porPintar = true;
  requestAnimationFrame(() => {
    porPintar = false;
    const v = S.vista.at(-1);
    if (v?.tipo !== 'ia') return;
    const seguir = cercaDelFinal();
    if ($('charla').children.length < S.vista.length) pintarCharla();
    else $('charla').lastElementChild.outerHTML = PIEZAS.ia(v);
    if (seguir) alFinal();
  });
}

async function pintarInicio() {
  const hay = S.vista.length > 0;
  $('inicio').classList.toggle('hidden', hay);
  if (hay) return;
  if (!almacen.listo) { $('inicio').innerHTML = '<p class="dim">Cargando…</p>'; return; }
  if (!almacen.usuario) {
    $('inicio').innerHTML = `<p>Pregúntale por un partido, un prop o tus rachas, y pídele que anote tus apuestas. Para usarlo entra con tu cuenta.</p>
      <div class="an-acceso">${almacen.modo === 'firebase' ? '<button type="button" class="btn btn-main" data-entrar>Entrar con Google</button>' : ''}<a class="btn" href="apuestas.html">Entrar con correo</a></div>`;
    return;
  }
  const [fecha] = await jornadas();
  const d = fecha ? await Datos.jornada(fecha).catch(() => null) : null;
  const partidos = d ? partidosDe(d).sort((a, b) => b.jugadores - a.jugadores) : [];
  const [uno, dos] = partidos.map((m) => m.equipos.map(apodoEquipo).join(' vs '));
  const preguntas = [uno && `Analiza ${uno}`, '¿Qué props de hoy valen la pena y cuáles no?', dos && `¿Qué matchups son buenos y malos en ${dos}?`, '¿En qué mercados me va mejor y peor?'].filter(Boolean);
  if (S.vista.length || !almacen.usuario) return; // cambió mientras cargaba
  $('inicio').innerHTML = `
    <p>Analiza partidos, props y matchups con los datos de la página, y busca en internet bajas y récords. También anota tus apuestas.</p>
    <ul>${preguntas.map((p) => `<li><button type="button" data-pregunta="${escapar(p)}">${escapar(p)}</button></li>`).join('')}
      <li><button type="button" data-ejemplo="Anótame 1 unidad a ${escapar(partidos[0] ? apodoEquipo(partidos[0].equipos[0]) : 'Rockets')} ML en -120">Anótame 1 unidad a… en -120</button></li></ul>`;
}

function pintarEstado(texto) {
  $('estado').textContent = texto ? `${texto}…` : '';
  $('charla').setAttribute('aria-busy', String(!!S.ocupado));
  $('enviar').textContent = S.ocupado ? 'Detener' : 'Enviar';
  $('nueva').classList.toggle('hidden', !S.vista.length || !!S.ocupado);
}

function pintarTodo() {
  $('caja').classList.toggle('hidden', !almacen.usuario);
  pintarInicio();
  pintarCharla();
  pintarEstado('');
}

// =========================================================
// Hablar con el servidor
// =========================================================
class Falla extends Error { constructor(texto, reintentar = true) { super(texto); this.reintentar = reintentar; } }

/** Arma la respuesta con los pedazos que llegan. Si se corta antes del final, lanza error. */
async function leerRespuesta(cuerpo, alLlegar) {
  const lector = cuerpo.pipeThrough(new TextDecoderStream()).getReader();
  const content = [];
  const json = {};
  let stop = null;
  let completa = false;
  let resto = '';
  const recibe = (e) => {
    if (e.type === 'content_block_start') { content[e.index] = { ...e.content_block }; if (e.content_block.type === 'server_tool_use') alLlegar({ busca: true }); }
    else if (e.type === 'content_block_delta') {
      const b = content[e.index];
      const d = e.delta;
      if (d.type === 'text_delta') { b.text += d.text; alLlegar({ texto: d.text }); }
      else if (d.type === 'input_json_delta') json[e.index] = (json[e.index] ?? '') + d.partial_json;
      else if (d.type === 'thinking_delta') b.thinking += d.thinking;
      else if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature;
      else if (d.type === 'citations_delta') { b.citations = [...(b.citations ?? []), d.citation]; alLlegar({ cita: d.citation }); }
    } else if (e.type === 'content_block_stop') {
      if (json[e.index]) content[e.index].input = JSON.parse(json[e.index]);
    } else if (e.type === 'message_delta') stop = e.delta.stop_reason ?? stop;
    else if (e.type === 'message_stop') completa = true;
    else if (e.type === 'error') throw new Falla(e.error?.type === 'overloaded_error' ? 'La IA está saturada. Intenta en un momento.' : 'La IA falló a media respuesta.');
  };
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    resto += value;
    const lineas = resto.split(/\r?\n/);
    resto = lineas.pop();
    lineas.forEach((l) => { if (l.startsWith('data:')) recibe(JSON.parse(l.slice(5))); });
  }
  if (!completa) throw new Falla('Se cortó la respuesta.');
  return { content, stop };
}

async function pedir(signal, alLlegar) {
  const comprobante = await comprobanteSesion();
  const r = await fetch('/api/chat', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${comprobante ?? ''}` },
    body: JSON.stringify({ messages: S.mensajes }),
  });
  if (!r.ok) {
    const { error } = await r.json().catch(() => ({}));
    throw new Falla(error || 'El Analista no está disponible en esta dirección. Ábrelo en el sitio principal.', ![400, 403, 413, 503].includes(r.status));
  }
  return leerRespuesta(r.body, alLlegar);
}

/** Una pregunta completa: respuestas y consultas hasta que la IA termina. */
async function conversar() {
  if (S.ocupado) return;
  const control = new AbortController();
  const { uid } = S;
  S.ocupado = control;
  if (S.vista.at(-1)?.tipo === 'error') S.vista.pop();
  pintarCharla();
  pintarEstado('Pensando');
  alFinal();
  let globo = null; // la respuesta que se está escribiendo; se quita si se corta
  try {
    for (let paso = 0; ; paso += 1) {
      if (paso === MAX_PASOS) throw new Falla('Fueron demasiadas consultas para una sola pregunta. Pídele que siga o pregunta algo más concreto.');
      globo = null;
      const { content, stop } = await pedir(control.signal, ({ texto, cita, busca }) => {
        if (busca) { pintarEstado('Buscando en internet'); return; }
        if (!globo) { globo = { tipo: 'ia', texto: '', fuentes: [] }; S.vista.push(globo); pintarEstado('Escribiendo'); }
        if (texto) globo.texto += texto;
        if (cita?.url?.startsWith('https://') && !globo.fuentes.some((f) => f.url === cita.url)) globo.fuentes.push({ url: cita.url, title: cita.title ?? '' });
        pintarUltimo();
      });
      const usos = content.filter((b) => b.type === 'tool_use');
      if (stop === 'refusal') throw new Falla('La IA no quiso contestar eso. Pregúntalo de otra forma.', false);
      if (!content.length || (usos.length && stop !== 'tool_use')) throw new Falla('La respuesta llegó incompleta.');
      S.mensajes.push({ role: 'assistant', content });
      globo = null;
      guardar();
      if (stop === 'pause_turn') continue;
      if (stop === 'max_tokens') S.vista.push({ tipo: 'error', texto: 'La respuesta era muy larga y quedó cortada. Pídele que siga.' });
      if (!usos.length) break;
      if (S.uid !== uid) return;
      const resultados = [];
      for (const u of usos) { // una por una: dos apuestas a la vez no se revisarían entre sí
        pintarEstado(avisoDe(u.name));
        const r = await consultar(u.name, u.input);
        if (r.apuesta) { S.vista.push({ tipo: 'apuesta', ...r.apuesta }); pintarCharla(); alFinal(); }
        resultados.push({ type: 'tool_result', tool_use_id: u.id, content: r.texto, ...(r.error ? { is_error: true } : {}) });
      }
      S.mensajes.push({ role: 'user', content: resultados });
      guardar();
      pintarEstado('Pensando');
    }
  } catch (err) {
    if (S.uid !== uid) return; // cambió de cuenta: esta conversación ya no está
    if (globo) S.vista = S.vista.filter((v) => v !== globo);
    const detenido = err.name === 'AbortError';
    if (!detenido && !(err instanceof Falla)) console.error(err);
    S.vista.push({ tipo: 'error', texto: detenido ? 'Detenido.' : err instanceof Falla ? err.message : 'No se pudo conectar. Revisa tu internet.', reintentar: detenido || err.reintentar !== false });
  } finally {
    S.ocupado = null;
    if (S.uid === uid) guardar();
    pintarCharla();
    pintarEstado('');
  }
}

async function enviar(texto) {
  texto = texto.trim();
  if (!texto || S.ocupado || !almacen.usuario) return;
  if (S.vista.filter((v) => v.tipo === 'yo').length >= MAX_PREGUNTAS) { avisar('Esta conversación ya es muy larga. Empieza una nueva.'); return; }
  $('texto').value = '';
  ajustarCaja();
  const cargadas = await jornadas();
  if (S.ocupado) return;
  const ahora = new Date().toLocaleString('es-MX', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const nota = [`Nota de la página: hoy es ${hoyISO()} (${ahora}, hora de la persona). Jornadas cargadas: ${cargadas.slice(0, 3).join(', ') || 'ninguna'}.`, ...S.notas].join(' ');
  const content = [{ type: 'text', text: nota }, { type: 'text', text: texto }];
  // Si lo anterior se quedó sin respuesta, se junta: no puede haber dos mensajes seguidos de la persona
  if (S.mensajes.at(-1)?.role === 'user') S.mensajes.at(-1).content.push(...content);
  else S.mensajes.push({ role: 'user', content });
  S.notas = [];
  if (S.vista.at(-1)?.tipo === 'error') S.vista.pop();
  S.vista.push({ tipo: 'yo', texto });
  $('inicio').classList.add('hidden');
  guardar();
  conversar();
}

// =========================================================
// Eventos
// =========================================================
function ajustarCaja() {
  const t = $('texto');
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight + 2, 160)}px`;
}

$('caja').addEventListener('submit', (e) => {
  e.preventDefault();
  if (S.ocupado) S.ocupado.abort();
  else enviar($('texto').value);
});
$('texto').addEventListener('input', ajustarCaja);
$('texto').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  if (!S.ocupado) enviar($('texto').value);
});
$('nueva').addEventListener('click', () => {
  Object.assign(S, vacio());
  guardar();
  pintarTodo();
  $('texto').focus();
});
$('inicio').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.pregunta) enviar(b.dataset.pregunta);
  else if (b.dataset.ejemplo) { $('texto').value = b.dataset.ejemplo; ajustarCaja(); $('texto').focus(); }
  else if (b.hasAttribute('data-entrar')) {
    try { await entrarConGoogle(); } catch (err) { avisar(`No se pudo iniciar sesión: ${err.message}`); }
  }
});
$('charla').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-reintentar')) { conversar(); return; }
  const v = S.vista[b.dataset.deshacer];
  if (!v || v.deshecha) return;
  b.disabled = true;
  try {
    await deshacerApuesta(v.id);
    v.deshecha = true;
    S.notas.push(`La persona deshizo la apuesta ${v.seleccion} ${v.momio}: ya no está anotada.`);
    guardar();
    pintarCharla();
  } catch (err) {
    b.disabled = false;
    avisar(`No se pudo quitar: ${err.message}`);
  }
});

// Solo se repinta al entrar o salir de la cuenta, no con cada apuesta
let pintado;
alCambiar(() => {
  const uid = almacen.usuario?.uid ?? null;
  if (pintado === uid) return;
  pintado = uid;
  S.ocupado?.abort();
  S.uid = uid;
  if (uid) cargar(); else Object.assign(S, vacio());
  pintarTodo();
  if (S.vista.length) alFinal();
});

pintarTodo();
iniciarAlmacen().catch((err) => {
  console.error(err);
  $('inicio').innerHTML = '<p>No se pudo abrir tu cuenta. Revisa tu internet y recarga la página.</p>';
});
