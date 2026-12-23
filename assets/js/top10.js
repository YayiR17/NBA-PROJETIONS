/* Página "Top 10". Dueño: Edgardo.
   Las jugadas con más EV según el modelo y el historial de cómo han salido.
   Todo viene ya calculado en data/top10.json (scripts/top10.js). Aquí solo se pinta
   y se manda al boleto. */

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conSigno = (n) => (n > 0 ? `+${n}` : String(n));
const pct = (x) => `${Math.round(x * 100)}%`;
const unidades = (u) => `${u > 0 ? '+' : u < 0 ? '−' : ''}${Math.abs(u).toFixed(1)} u`;
const tono = (u) => (u > 0 ? 'pos-txt' : u < 0 ? 'neg-txt' : '');
const fechaLarga = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
const fechaCorta = (f) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const MUESTRA = 100; // con menos jugadas, el resultado es más suerte que otra cosa

const S = { dias: [], dia: null, boleto: [], ultimaJornada: null };

const paga = (j) => 1 + Apuesta.ganancia(j.momio) / 100;

/** Cuentas de una lista de jugadas, a 1 unidad cada una. */
function resumen(jugadas) {
  const hechas = jugadas.filter((j) => j.estado === 'ganada' || j.estado === 'perdida');
  const n = hechas.length;
  const suma = (f) => hechas.reduce((t, j) => t + f(j), 0);
  const ganadas = hechas.filter((j) => j.estado === 'ganada').length;
  return {
    n, ganadas, perdidas: n - ganadas,
    pendientes: jugadas.filter((j) => !j.estado).length,
    unidades: suma((j) => (j.estado === 'ganada' ? paga(j) - 1 : -1)),
    acierto: n ? ganadas / n : null,
    esperado: n ? suma((j) => j.prob) / n : null,
    necesario: n ? n / suma(paga) : null, // acierto con el que se sale a mano con esos momios
  };
}

const enBoleto = (j) => S.boleto.some((s) => s.fecha === S.dia.fecha && s.jugadorId === j.id && s.stat === j.stat);

function resultadoDe(j) {
  if (!j.estado) return S.dia.fecha < hoy() ? '<span class="tt-res">Pendiente</span>' : '';
  if (j.estado === 'anulada') return `<span class="tt-res">${j.real === null ? 'No jugó' : `Empate, hizo ${j.real}`}</span>`;
  const gano = j.estado === 'ganada';
  return `<span class="tt-res ${gano ? 'pos-txt' : 'neg-txt'}">${gano ? 'Ganada' : 'Perdida'}<small>hizo ${j.real}</small></span>`;
}

function fila(j, i) {
  const abierta = !j.estado && S.dia.fecha >= hoy();
  const dentro = enBoleto(j);
  return `
    <li class="tt-fila">
      <span class="tt-num">${i + 1}</span>
      ${imagenJugador({ id: j.id, name: j.nombre, team: j.equipo })}
      <div class="tt-quien">
        <h2><a href="index.html#${esc(S.dia.fecha)}/${esc(j.id)}">${esc(j.nombre)}</a></h2>
        <small>${esc(j.equipo)} vs ${esc(j.rival)}${j.riesgo === 'high' ? ' · riesgo de paliza' : ''}</small>
      </div>
      <p class="tt-jugada"><b>${j.lado} ${j.linea}</b> ${esc(statInfo(j.stat).nombre.toLowerCase())}<small>${conSigno(j.momio)} en ${esc(S.dia.casa)} · proyecta ${j.proyeccion.toFixed(1)}</small></p>
      <dl class="tt-prob">
        <div><dt>Modelo</dt><dd>${pct(j.prob)}</dd></div>
        <div><dt>Casa</dt><dd>${pct(j.probCasa)}</dd></div>
        <div><dt>EV</dt><dd>${conSigno(Math.round(j.ev * 100))}%</dd></div>
      </dl>
      <div class="tt-fin">${abierta
    ? `<button type="button" class="btn ${dentro ? 'btn-main' : ''}" data-boleto="${i}" aria-pressed="${dentro}" aria-label="${dentro ? 'Quitar del' : 'Agregar al'} boleto: ${esc(j.nombre)}">${dentro ? 'En tu boleto' : 'Al boleto'}</button>`
    : resultadoDe(j)}</div>
    </li>`;
}

function pintaDia() {
  const { dia } = S;
  const leido = new Date(dia.leido).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const f = fechaLarga(dia.fecha);
  $('intro').textContent = `${f[0].toUpperCase()}${f.slice(1)}. Momios de ${dia.casa} leídos el ${leido}: confírmalos antes de apostar. El EV del modelo sale más alto de lo real, así que sirve para ordenar las jugadas, no para saber cuánto vas a ganar.`;
  $('jugadas').innerHTML = dia.jugadas.length ? dia.jugadas.map(fila).join('')
    : '<li class="tt-vacio">Ese día el modelo no recomendó ninguna jugada.</li>';
}

function pintaHistorial() {
  const r = resumen(S.dias.flatMap((d) => d.jugadas));
  const caja = (titulo, valor, detalle, clase = '') => `<div><dt>${titulo}</dt><dd class="${clase}">${valor}</dd><small>${detalle}</small></div>`;
  $('historial').innerHTML = `
    <h2>Historial del top 10</h2>
    ${r.n ? `
      <dl class="tt-kpis">
        ${caja('Récord', `${r.ganadas}-${r.perdidas}`, `${r.pendientes} por conocer`)}
        ${caja('Ganancia', unidades(r.unidades), `${conSigno(Math.round((r.unidades / r.n) * 1000) / 10)}% por unidad apostada`, tono(r.unidades))}
        ${caja('Acierto real', pct(r.acierto), `el modelo esperaba ${pct(r.esperado)}`)}
        ${caja('Para no perder', pct(r.necesario), 'acierto que piden esos momios')}
      </dl>
      ${r.n < MUESTRA ? `<p class="tt-nota">Van ${r.n} ${r.n === 1 ? 'jugada' : 'jugadas'}. Con menos de ${MUESTRA} todavía pesa mucho la suerte.</p>` : ''}`
    : '<p class="tt-nota">Todavía no hay resultados. Cada jugada se califica sola cuando el jugador vuelve a tener partido y llega su box score, normalmente de uno a tres días después.</p>'}
    <table class="tt-dias">
      <thead><tr><th>Día</th><th>Récord</th><th>Por conocer</th><th>Ganancia</th></tr></thead>
      <tbody>${S.dias.map((d) => {
    const x = resumen(d.jugadas);
    return `<tr class="${d === S.dia ? 'on' : ''}"><td><button type="button" class="link" data-dia="${esc(d.fecha)}">${fechaCorta(d.fecha)}</button></td><td>${x.n ? `${x.ganadas}-${x.perdidas}` : '–'}</td><td>${x.pendientes || '–'}</td><td class="${tono(x.unidades)}">${x.n ? unidades(x.unidades) : '–'}</td></tr>`;
  }).join('')}</tbody>
    </table>`;
}

function elige(fecha) {
  S.dia = S.dias.find((d) => d.fecha === fecha) || S.dias[0];
  $('dia').value = S.dia.fecha;
  const falta = S.dia === S.dias[0] && S.ultimaJornada > S.dia.fecha;
  avisa(falta ? `Todavía no se leen las líneas de Playdoit del ${fechaLarga(S.ultimaJornada)}. Este es el top 10 más reciente.` : '');
  pintaDia();
  pintaHistorial();
}

function avisa(texto) {
  $('aviso').classList.toggle('hidden', !texto);
  $('aviso').textContent = texto;
}

/* ---------- Eventos y arranque ---------- */

$('dia').addEventListener('change', (e) => elige(e.target.value));
$('historial').addEventListener('click', (e) => {
  const b = e.target.closest('[data-dia]');
  if (!b) return;
  elige(b.dataset.dia);
  window.scrollTo({ top: 0 });
  $('dia').focus({ preventScroll: true });
});
$('jugadas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-boleto]');
  if (!b || !window.Boleto) return;
  const j = S.dia.jugadas[b.dataset.boleto];
  window.Boleto.alternar({
    fecha: S.dia.fecha, mercado: 'Prop de jugador', stat: j.stat, jugador: j.nombre, jugadorId: j.id, equipo: j.equipo, rival: j.rival,
    linea: j.linea, lado: j.lado, momio: conSigno(j.momio), momios: j.momios,
    modelo: { proyeccion: j.proyeccion, margen: j.margen, riesgo: j.riesgo, b2b: j.b2b },
  });
  $('jugadas').querySelector(`[data-boleto="${b.dataset.boleto}"]`)?.focus({ preventScroll: true });
});
window.addEventListener('boleto-cambio', (e) => {
  S.boleto = e.detail;
  if (S.dia) pintaDia();
});

(async function inicia() {
  const [top, jornadas] = await Promise.all([
    fetch(`data/top10.json?v=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    Datos.jornadas(),
  ]);
  S.dias = top?.dias || [];
  S.ultimaJornada = jornadas[0] ?? null;
  if (!S.dias.length) { avisa('Todavía no hay jugadas: hacen falta la jornada y las líneas de Playdoit de un mismo día.'); return; }
  $('dia').innerHTML = S.dias.map((d) => `<option value="${esc(d.fecha)}">${esc(d.fecha)}</option>`).join('');
  elige(S.dias[0].fecha);
})();
