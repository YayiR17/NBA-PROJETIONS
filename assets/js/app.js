/* Página de partidos. Dueño: Edgardo.
   Muestra la cartelera de la jornada y, del partido elegido, los dos equipos
   cara a cara con sus jugadores. Cada estadística de un jugador es un botón:
   al tocarlo se abre el registro de apuesta (apuesta-rapida.js).
   Las estadísticas salen del arreglo "stats" del JSON, así que cuando Luis
   agregue rebotes o robos aparecen solas. */

const $ = (id) => document.getElementById(id);
const fmt = (x) => (typeof x === 'number' ? x.toFixed(1) : '–');
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  datos: null,        // JSON de la jornada
  partido: null,      // id del partido elegido ('BOS-TOR')
  q: '',
  lineas: {},         // líneas capturadas en este navegador { idJugador: { pts: 34.5 } }
  misApuestas: {},    // { idJugador: [apuestas mías de esta jornada] }
  boleto: [],         // selecciones del parlay que se está armando (parlay.js)
  misPartido: {},     // { 'BOS-TOR': [apuestas de equipo mías de esta jornada] }
};

/* ---------- Estados de carga y error ---------- */

function aviso(titulo, cuerpo) {
  $('app').classList.add('hidden');
  const a = $('aviso');
  a.classList.remove('hidden');
  a.innerHTML = `<h2>${titulo}</h2><div class="dim">${cuerpo}</div>`;
}

const AYUDA_SERVIDOR = `
  <p>El navegador bloquea la lectura de archivos locales cuando la página se abre con doble clic.
  Levanta un servidor dentro de la carpeta del proyecto y entra por <code>http://localhost:8000</code>:</p>
  <pre>python3 -m http.server 8000</pre>
  <p>En GitHub Pages esto no pasa: ahí funciona directo.</p>`;

/* ---------- Datos derivados ---------- */

const linea = (p, clave) => S.lineas[p.id]?.[clave] ?? p.lines?.[clave];

const coincide = (p) => {
  const q = S.q.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.team, nombreEquipo(p.team)].some((v) => (v || '').toLowerCase().includes(q));
};

const jugadoresDe = (equipo) => S.datos.players
  .filter((p) => p.team === equipo && coincide(p))
  .sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0));

const apuestasEnPartido = (m) => m.equipos
  .flatMap((eq) => S.datos.players.filter((p) => p.team === eq))
  .reduce((n, p) => n + (S.misApuestas[p.id]?.length || 0), 0) + (S.misPartido[m.id]?.length || 0);

/* ---------- Cartelera ---------- */

function pintaCartelera() {
  const partidos = partidosDe(S.datos).filter((m) => !S.q.trim() || m.equipos.some((eq) => jugadoresDe(eq).length));
  if (!partidos.some((m) => m.id === S.partido)) S.partido = partidos[0]?.id || null;

  const fila = (eq) => {
    const [c1] = coloresEquipo(eq);
    return `<span class="tk-eq"><i style="background:${c1}"></i><b>${eq}</b><span>${esc(apodoEquipo(eq))}</span></span>`;
  };
  $('cartelera').innerHTML = partidos.length
    ? partidos.map((m) => {
        const n = apuestasEnPartido(m);
        return `
          <button class="ticket ${m.id === S.partido ? 'on' : ''}" data-partido="${m.id}" role="tab" aria-selected="${m.id === S.partido}">
            ${fila(m.equipos[0])}${fila(m.equipos[1])}
            <span class="tk-pie">${m.jugadores} jugadores${n ? ` · <em>✓ ${n}</em>` : ''}</span>
          </button>`;
      }).join('')
    : '<p class="dim">Ningún jugador o equipo coincide con la búsqueda.</p>';
}

/* ---------- Cara a cara ---------- */

function chip(p, clave) {
  const info = statInfo(clave);
  const proy = p.proj[clave];
  if (proy === undefined) return '';
  const l = linea(p, clave);
  const apostado = (S.misApuestas[p.id] || []).find((a) => a.stat === clave);
  const enParlay = S.boleto.find((s) => s.fecha === S.datos.gameday && s.jugadorId === p.id && s.stat === clave);
  let extra = '';
  if (enParlay) {
    extra = `<span class="chip-sub">＋ ${esc(enParlay.lado)} ${esc(enParlay.linea)}</span>`;
  } else if (apostado) {
    extra = `<span class="chip-sub ok">✓ ${esc(apostado.lado)} ${esc(apostado.linea)}</span>`;
  } else if (l !== undefined) {
    const { lado } = Apuesta.regla(proy, l, S.datos.thresholds[clave] ?? 1);
    extra = `<span class="chip-sub ${lado === 'NO BET' ? '' : lado === 'OVER' ? 'up' : 'down'}">${l} · ${lado}</span>`;
  }
  return `
    <button class="chip ${enParlay ? 'en-parlay' : apostado ? 'hecho' : ''}" data-apostar="${p.id}" data-stat="${clave}" style="--stat:${info.color}"
      aria-label="Apostar ${esc(info.nombre)} de ${esc(p.name)}, proyección ${fmt(proy)}">
      <span class="chip-lbl">${info.label}</span>
      <span class="chip-val">${fmt(proy)}</span>
      ${extra}
    </button>`;
}

function tarjetaJugador(p) {
  const etiquetas = [
    p.blowout_risk === 'high' ? '<span class="tag tag-blow" title="Riesgo alto de blowout: los minutos pueden recortarse">Blowout</span>' : '',
    p.b2b ? '<span class="tag tag-b2b" title="Segundo partido en días seguidos">B2B</span>' : '',
  ].join('');
  const min = Math.min(100, Math.round(((p.minutes ?? 0) / 40) * 100));
  return `
    <article class="jug">
      <div class="jug-cab">
        <h3>${esc(p.name)}</h3>
        <span class="jug-pos">${esc(p.pos || '')}</span>
        ${etiquetas}
      </div>
      <div class="jug-min" title="Minutos proyectados"><span style="width:${min}%"></span><em>${fmt(p.minutes)} min</em></div>
      <div class="chips">${S.datos.stats.map((k) => chip(p, k)).join('')}</div>
    </article>`;
}

function panelEquipo(eq, rival) {
  const [c1, c2] = coloresEquipo(eq);
  const jugadores = jugadoresDe(eq);
  return `
    <section class="equipo" style="--c1:${c1};--c2:${c2}">
      <header class="eq-cab">
        <span class="eq-abrev">${eq}</span>
        <span class="eq-nombre">${esc(nombreEquipo(eq))}<small>${jugadores.length} jugadores · vs ${rival}</small></span>
      </header>
      <div class="eq-lista">
        ${jugadores.length ? jugadores.map(tarjetaJugador).join('') : '<p class="dim pad">Ningún jugador coincide.</p>'}
      </div>
    </section>`;
}

function pintaDuelo() {
  const m = partidosDe(S.datos).find((x) => x.id === S.partido);
  if (!m) { $('duelo').innerHTML = ''; return; }
  const [a, b] = m.equipos;
  const hechas = S.misPartido[m.id] || [];
  $('duelo').innerHTML = `
    <div class="partido-barra">
      <div class="pb-txt">
        <b>Apuestas al partido</b>
        <span>${hechas.length ? hechas.map((x) => `<em>✓ ${esc(x.seleccion)}</em>`).join(' ') : 'Ganador, hándicap, totales · partido, mitades o cuartos'}</span>
      </div>
      <button type="button" class="btn btn-main" data-partido-apostar="${m.id}">Apostar ${a} vs ${b}</button>
    </div>
    ${panelEquipo(a, b)}
    <div class="vs" aria-hidden="true">VS</div>
    ${panelEquipo(b, a)}
    <p class="ayuda">Toca una estadística para apostar a un jugador, o «Apostar» arriba para ganador, hándicap o totales. Con «＋ Al parlay» juntas varias en una sola apuesta. La regla del modelo usa márgenes de ${S.datos.stats.map((k) => `${statInfo(k).label} ±${S.datos.thresholds[k] ?? 1}`).join(', ')}.</p>`;
}

function render() {
  pintaCartelera();
  pintaDuelo();
}

/* ---------- Eventos ---------- */

$('q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
$('gameday').addEventListener('change', (e) => cargaJornada(e.target.value));

$('cartelera').addEventListener('click', (e) => {
  const b = e.target.closest('[data-partido]');
  if (!b) return;
  S.partido = b.dataset.partido;
  render();
});

/* Al tocar una estadística se abre el registro rápido sin salir de la página. */
$('duelo').addEventListener('click', (e) => {
  const pb = e.target.closest('[data-partido-apostar]');
  if (pb && window.ApuestaRapida?.abrirPartido) {
    const m = partidosDe(S.datos).find((x) => x.id === pb.dataset.partidoApostar);
    if (m) window.ApuestaRapida.abrirPartido({ datos: S.datos, equipos: m.equipos });
    return;
  }
  const b = e.target.closest('[data-apostar]');
  if (!b || !window.ApuestaRapida) return;
  const p = S.datos.players.find((x) => x.id === b.dataset.apostar);
  if (!p) return;
  window.ApuestaRapida.abrir({ datos: S.datos, jugador: p, clave: b.dataset.stat, linea: linea(p, b.dataset.stat) });
});

/* Marca lo que ya aposté en esta jornada. */
window.addEventListener('apuestas-cambiaron', (e) => {
  const { usuario, apuestas } = e.detail;
  S.misApuestas = {};
  S.misPartido = {};
  if (usuario && S.datos) {
    // Las selecciones de un parlay cuentan como jugadas, cada una con su fecha
    const mias = apuestas.filter((a) => a.usuarioId === usuario.uid)
      .flatMap((a) => a.selecciones ?? [a])
      .filter((a) => a.fecha === S.datos.gameday);
    mias.filter((a) => a.jugadorId).forEach((a) => { (S.misApuestas[a.jugadorId] ??= []).push(a); });
    mias.filter((a) => !a.jugadorId && a.equipo && a.rival)
      .forEach((a) => { (S.misPartido[idPartido(a.equipo, a.rival)] ??= []).push(a); });
  }
  if (S.datos) render();
});

/* Marca lo que va en el parlay que se está armando. */
window.addEventListener('parlay-cambio', (e) => {
  S.boleto = e.detail;
  if (S.datos) render();
});

/* ---------- Arranque ---------- */

async function cargaJornada(fecha) {
  try {
    S.datos = await Datos.jornada(fecha);
  } catch (err) {
    aviso('No pude leer esa jornada', `<p>${esc(err.message)}</p>${AYUDA_SERVIDOR}`);
    return;
  }
  S.lineas = Datos.lineas.leer(S.datos.gameday);
  S.partido = partidosDe(S.datos)[0]?.id || null;
  window.dispatchEvent(new CustomEvent('jornada-cargada', { detail: S.datos }));

  const dia = new Date(`${S.datos.gameday}T12:00:00`).toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
  $('meta').textContent = `Jornada del ${dia} · ${partidosDe(S.datos).length} partidos · ${S.datos.players.length} jugadores`;
  $('pie').textContent = `Generado desde ${S.datos.source || 'el Excel de proyecciones'}. Verifica lesiones y alineaciones antes de apostar.`;

  $('aviso').classList.add('hidden');
  $('app').classList.remove('hidden');
  render();
}

(async function inicia() {
  const jornadas = await Datos.jornadas();
  if (!jornadas.length) {
    aviso(
      'Todavía no hay proyecciones',
      `<p>No encontré <code>data/index.json</code> o viene sin jornadas. Genera una así:</p>
       <pre>python scripts/excel_to_json.py PROYECCIONES_11112026.xlsx</pre>
       ${AYUDA_SERVIDOR}`
    );
    return;
  }
  $('gameday').innerHTML = jornadas.map((f) => `<option value="${f}">${f}</option>`).join('');
  cargaJornada(jornadas[0]);
})();
