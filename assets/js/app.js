/* Página de partidos. Dueño: Edgardo.
   Muestra la cartelera de la jornada y, del partido elegido, los dos equipos
   cara a cara con sus jugadores. Cada estadística de un jugador es un botón:
   al tocarlo se guarda en el boleto (boleto.js), igual que los mercados del partido.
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
  boleto: [],         // selecciones guardadas en el boleto (boleto.js)
  periodo: 'Partido', // periodo de los mercados del partido
  misPartido: {},     // { 'BOS-TOR': [apuestas de equipo mías de esta jornada] }
};

/* ---------- Estados de carga y error ---------- */

function aviso(titulo, cuerpo) {
  $('app').classList.add('hidden');
  $('portada').hidden = true;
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

/** Momios de la casa para la línea vigente: { OVER: -115, UNDER: -125 }. Si el usuario puso otra línea, no aplican. */
const momiosDe = (p, clave) => {
  const m = p.momios?.[clave];
  return m && m.linea === linea(p, clave) ? { OVER: m.OVER, UNDER: m.UNDER } : null;
};
const conSigno = (n) => (n > 0 ? `+${n}` : String(n));

/** Línea y momio que la casa tenía para un mercado del partido completo; {} si no se leyó. */
function mercadoCasa(mercado, equipo, rival, lado) {
  const c = S.periodo === 'Partido' && S.datos.casa?.partidos.find((x) => [x.visitante, x.local].includes(equipo) && [x.visitante, x.local].includes(rival));
  if (!c) return {};
  if (mercado === 'Moneyline' && c.ganador) return { momio: conSigno(c.ganador[equipo]) };
  if (mercado === 'Hándicap' && c.handicap) return { linea: c.handicap[equipo][0], momio: conSigno(c.handicap[equipo][1]) };
  if (mercado === 'Total (O/U)' && c.total) {
    return { linea: c.total.linea, momio: conSigno(c.total[lado.toLowerCase()]), momios: { OVER: c.total.over, UNDER: c.total.under } };
  }
  return {};
}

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
  const enBoleto = S.boleto.find((s) => s.fecha === S.datos.gameday && s.jugadorId === p.id && s.stat === clave);
  let extra = '';
  if (enBoleto) {
    extra = `<span class="chip-sub">${esc(enBoleto.lado)} ${esc(enBoleto.linea)}</span>`;
  } else if (apostado) {
    extra = `<span class="chip-sub ok">✓ ${esc(apostado.lado)} ${esc(apostado.linea)}</span>`;
  } else if (l !== undefined) {
    const { lado } = Apuesta.regla(proy, l, S.datos.thresholds[clave] ?? 1);
    const momio = momiosDe(p, clave)?.[lado];
    extra = `<span class="chip-sub ${lado === 'NO BET' ? '' : lado === 'OVER' ? 'up' : 'down'}">${l}<i> · </i><span>${lado.replace(' ', '&nbsp;')}${momio ? ` ${conSigno(momio)}` : ''}</span></span>`;
  }
  return `
    <button class="chip ${enBoleto ? 'en-boleto' : apostado ? 'hecho' : ''}" data-apostar="${p.id}" data-stat="${clave}" style="--stat:${info.color}"
      aria-pressed="${!!enBoleto}" aria-label="Boleto: ${esc(info.nombre)} de ${esc(p.name)}, proyección ${fmt(proy)}">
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
  return `
    <article class="jug" id="jug-${esc(p.id)}" tabindex="-1">
      ${imagenJugador(p)}
      <div class="jug-cab">
        <h3>${esc(p.name)}</h3>
        <span class="jug-pos">${esc(p.pos || '')}</span>
        <span class="jug-min" title="Minutos proyectados"><em>${fmt(p.minutes)} min</em></span>
        ${etiquetas}
      </div>
      ${barrasMini(p)}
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

const PERIODOS_PARTIDO = ['Partido', '1ª mitad', '2ª mitad', '1er cuarto', '2º cuarto', '3er cuarto', '4º cuarto'];

/* Mercados del partido como en las casas: una fila por equipo, un toque al boleto. */
function mercadosPartido([a, b]) {
  const boton = (texto, mercado, equipo, lado = '') => {
    const rival = equipo === a ? b : a;
    const on = S.boleto.some((s) => s.fecha === S.datos.gameday && s.mercado === mercado && (s.periodo || 'Partido') === S.periodo
      && (mercado === 'Total (O/U)' ? [a, b].includes(s.equipo) && [a, b].includes(s.rival) && s.lado === lado : s.equipo === equipo && s.rival === rival));
    return `<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on}" data-mercado-partido="${mercado}" data-equipo="${equipo}" data-lado="${lado}" aria-label="${mercado} ${mercado === 'Total (O/U)' ? lado : equipo}">${texto}</button>`;
  };
  const fila = (eq, lado) => `
    <b style="--c1:${coloresEquipo(eq)[0]}">${eq}</b>
    ${boton('ML', 'Moneyline', eq)}${boton('Hánd.', 'Hándicap', eq)}${boton(lado === 'OVER' ? 'Over' : 'Under', 'Total (O/U)', a, lado)}${boton('Puntos', 'Total de equipo', eq, 'OVER')}`;
  return `
    <div class="pm">
      <span></span><small>Ganador</small><small>Hándicap</small><small>Total</small><small>De equipo</small>
      ${fila(a, 'OVER')}${fila(b, 'UNDER')}
    </div>`;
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
        <span>${hechas.length ? hechas.map((x) => `<em>✓ ${esc(x.seleccion)}</em>`).join(' ') : 'Toca un mercado para guardarlo en tu boleto'}</span>
      </div>
      <select id="periodo-partido" aria-label="Periodo">${PERIODOS_PARTIDO.map((x) => `<option ${x === S.periodo ? 'selected' : ''}>${x}</option>`).join('')}</select>
      ${mercadosPartido(m.equipos)}
    </div>
    ${panelEquipo(a, b)}
    <div class="vs" aria-hidden="true">VS</div>
    ${panelEquipo(b, a)}
    <p class="ayuda">Toca una estadística o un mercado para guardarlo en tu boleto; tócalo otra vez para quitarlo. Ahí eliges cuáles van simples y cuáles en parlay. Las barras son los puntos de sus últimos partidos: en color fuerte los que pasaron la proyección de hoy, marcada con la raya. La regla del modelo usa márgenes de ${S.datos.stats.map((k) => `${statInfo(k).label} ±${S.datos.thresholds[k] ?? 1}`).join(', ')}.</p>`;
}

function render() {
  $('portada').hidden = !!S.q.trim(); // al buscar, los resultados quedan arriba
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

/* Un toque guarda la selección en el boleto, o la quita si ya estaba. */
$('duelo').addEventListener('click', (e) => {
  if (!window.Boleto) return;
  const mp = e.target.closest('[data-mercado-partido]');
  if (mp) {
    const { mercadoPartido: mercado, equipo, lado } = mp.dataset;
    const { equipos } = partidosDe(S.datos).find((x) => x.id === S.partido);
    const rival = equipos.find((x) => x !== equipo);
    window.Boleto.alternar({
      fecha: S.datos.gameday, mercado, periodo: S.periodo, equipo, rival, lado: lado || null, ...mercadoCasa(mercado, equipo, rival, lado),
    });
    return;
  }
  const b = e.target.closest('[data-apostar]');
  const p = b && S.datos.players.find((x) => x.id === b.dataset.apostar);
  if (!p) return;
  const stat = b.dataset.stat;
  const l = linea(p, stat);
  const margen = S.datos.thresholds[stat] ?? 1;
  const lado = l !== undefined && Apuesta.regla(p.proj[stat], l, margen).lado === 'UNDER' ? 'UNDER' : 'OVER';
  const momios = momiosDe(p, stat);
  window.Boleto.alternar({
    fecha: S.datos.gameday, mercado: 'Prop de jugador', stat, jugador: p.name, jugadorId: p.id, equipo: p.team, rival: p.opponent,
    linea: l, lado, momio: momios ? conSigno(momios[lado]) : '', momios,
    modelo: { proyeccion: p.proj[stat], margen, riesgo: p.blowout_risk ?? null, b2b: !!p.b2b },
  });
});
$('duelo').addEventListener('change', (e) => {
  if (e.target.id === 'periodo-partido') { S.periodo = e.target.value; pintaDuelo(); $('periodo-partido').focus(); }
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

/* Marca lo que está en el boleto. */
window.addEventListener('boleto-cambio', (e) => {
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

  const n = partidosDe(S.datos).length;
  $('meta').textContent = `${n} ${n === 1 ? 'partido' : 'partidos'}, ${S.datos.players.length} jugadores`;
  $('pie').textContent = `Generado desde ${S.datos.source || 'el Excel de proyecciones'}. ${S.datos.casa ? `Líneas y momios de ${S.datos.casa.nombre} leídos el ${new Date(S.datos.casa.leido).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}; pueden haber cambiado. ` : ''}Verifica lesiones y alineaciones antes de apostar.`;

  $('aviso').classList.add('hidden');
  $('app').classList.remove('hidden');
  render();
  window.dispatchEvent(new CustomEvent('jornada-lista'));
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
  const pedida = location.hash.slice(1).split('/')[0]; // #2026-12-22/rj-barrett, desde Tendencias
  const primera = jornadas.includes(pedida) ? pedida : jornadas[0];
  $('gameday').value = primera;
  cargaJornada(primera);
})();
