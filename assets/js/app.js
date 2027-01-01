/* Página de partidos. Dueño: Edgardo.
   Muestra todos los partidos de la jornada, uno tras otro: los dos equipos cara a
   cara con sus jugadores. La cartelera lleva a cada partido y marca en cuál vas. Cada estadística de un jugador es un botón:
   al tocarlo se guarda en el boleto (boleto.js), igual que los mercados del partido.
   Las estadísticas salen del arreglo "stats" del JSON, así que cuando Luis
   agregue rebotes o robos aparecen solas. */

const $ = (id) => document.getElementById(id);
const fmt = (x) => (typeof x === 'number' ? x.toFixed(1) : '–');
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  datos: null,        // JSON de la jornada
  partido: null,      // id del partido que se está viendo ('BOS-TOR')
  q: '',
  lineas: {},         // líneas capturadas en este navegador { idJugador: { pts: 34.5 } }
  misApuestas: {},    // { idJugador: [apuestas mías de esta jornada] }
  boleto: [],         // selecciones guardadas en el boleto (boleto.js)
  periodos: {},       // periodo de los mercados de cada partido { 'BOS-TOR': '1ª mitad' }
  barras: 'pts',      // estadística de las barras de últimos partidos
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
function mercadoCasa(mercado, periodo, equipo, rival, lado) {
  const c = periodo === 'Partido' && S.datos.casa?.partidos.find((x) => [x.visitante, x.local].includes(equipo) && [x.visitante, x.local].includes(rival));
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

const partidosVisibles = () => partidosDe(S.datos)
  .filter((m) => !S.q.trim() || m.equipos.some((eq) => jugadoresDe(eq).length));

function pintaCartelera() {
  const partidos = partidosVisibles();
  if (!partidos.some((m) => m.id === S.partido)) S.partido = partidos[0]?.id || null;

  const fila = (eq) => {
    const [c1] = coloresEquipo(eq);
    return `<span class="tk-eq"><i style="background:${c1}"></i><b>${eq}</b><span>${esc(apodoEquipo(eq))}</span></span>`;
  };
  $('cartelera').innerHTML = partidos.length
    ? partidos.map((m) => {
        const n = apuestasEnPartido(m);
        return `
          <button type="button" class="ticket" data-partido="${m.id}">
            ${fila(m.equipos[0])}${fila(m.equipos[1])}
            <span class="tk-pie">${m.jugadores} jugadores${n ? ` · <em>✓ ${n}</em>` : ''}</span>
          </button>`;
      }).join('')
    : '<p class="dim">Ningún jugador o equipo coincide con la búsqueda.</p>';
  marcaPartido();
}

/** Señala en la cartelera el partido que se está viendo y lo deja a la vista. */
function marcaPartido() {
  const caja = $('cartelera');
  caja.querySelectorAll('[data-partido]').forEach((b) => {
    const on = b.dataset.partido === S.partido;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    if (!on) return;
    // Solo se mueve la cartelera, nunca la página
    if (b.offsetLeft < caja.scrollLeft || b.offsetLeft + b.offsetWidth > caja.scrollLeft + caja.clientWidth) caja.scrollLeft = b.offsetLeft - 16;
    if (b.offsetTop < caja.scrollTop || b.offsetTop + b.offsetHeight > caja.scrollTop + caja.clientHeight) caja.scrollTop = b.offsetTop - 16;
  });
}

/* ---------- Cara a cara ---------- */

/** Doble doble y triple doble: la probabilidad del modelo y lo que paga la casa por el SÍ. */
function chipSiNo(p, clave) {
  const info = statInfo(clave);
  const prob = p.proj[clave];
  if (prob === undefined) return '';
  const apostado = (S.misApuestas[p.id] || []).find((a) => a.stat === clave);
  const enBoleto = S.boleto.find((s) => s.fecha === S.datos.gameday && s.jugadorId === p.id && s.stat === clave);
  const momio = momiosDe(p, clave)?.OVER;
  const extra = enBoleto ? nombreLado(clave, enBoleto.lado)
    : apostado ? `✓ ${nombreLado(clave, apostado.lado)}`
      : momio ? `SÍ ${conSigno(momio)}` : '';
  return `
    <button class="chip ${enBoleto ? 'en-boleto' : apostado ? 'hecho' : ''}" data-apostar="${p.id}" data-stat="${clave}" style="--stat:${info.color}"
      aria-pressed="${!!enBoleto}" aria-label="Boleto: ${esc(info.nombre)} de ${esc(p.name)}, probabilidad ${enPorciento(prob)}">
      <span class="chip-lbl">${info.label}</span>
      <span class="chip-val">${enPorciento(prob)}</span>
      ${extra ? `<span class="chip-sub">${esc(extra)}</span>` : ''}
    </button>`;
}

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
      ${barrasMini(p, statBarras())}
      <div class="chips">${S.datos.stats.map((k) => chip(p, k)).join('')}${S.datos.siNo.map((k) => chipSiNo(p, k)).join('')}</div>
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

/** La estadística elegida, o la primera si la jornada no la trae. */
const statBarras = () => (S.datos.stats.includes(S.barras) ? S.barras : S.datos.stats[0]);

/** Elige qué estadística muestran las barras de los jugadores. Vale para toda la jornada. */
function selectorBarras(m) {
  const jugadores = m.equipos.flatMap((eq) => plantillaDe(S.datos, eq));
  if (!jugadores.some((p) => p.recent?.length)) return '';
  const k = statBarras();
  const raya = jugadores.some((p) => linea(p, k) !== undefined)
    ? `La raya es la línea${S.datos.casa ? ` de ${esc(S.datos.casa.nombre)}` : ''}; sin línea, es la proyección.`
    : 'Este partido no tiene líneas de esto: la raya es la proyección.';
  return `
    <div class="sel-barras">
      <div class="pb-txt"><b>Últimos partidos</b><span>${raya}</span></div>
      <div class="sb-botones" role="group" aria-label="Estadística de las barras">
        ${S.datos.stats.map((x) => `<button type="button" class="${x === k ? 'on' : ''}" aria-pressed="${x === k}" data-barras="${x}">${esc(statInfo(x).nombre)}</button>`).join('')}
      </div>
    </div>`;
}

const PERIODOS_PARTIDO = ['Partido', '1ª mitad', '2ª mitad', '1er cuarto', '2º cuarto', '3er cuarto', '4º cuarto'];

const periodoDe = (id) => S.periodos[id] || 'Partido';

/* Mercados del partido como en las casas: una fila por equipo, un toque al boleto. */
function mercadosPartido({ id, equipos: [a, b] }) {
  const periodo = periodoDe(id);
  const boton = (texto, mercado, equipo, lado = '') => {
    const rival = equipo === a ? b : a;
    const on = S.boleto.some((s) => s.fecha === S.datos.gameday && s.mercado === mercado && (s.periodo || 'Partido') === periodo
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

/** Mitad del cartel: el equipo y su jugador con más puntos proyectados. */
function mitadCartel(eq) {
  const [estrella] = plantillaDe(S.datos, eq).filter((p) => typeof p.proj.pts === 'number').sort((x, y) => y.proj.pts - x.proj.pts);
  return `
    <div class="ct-lado" style="--c1:${coloresEquipo(eq)[0]}">
      ${estrella ? imagenJugador(estrella) : ''}
      <div class="ct-txt">
        <h2>${esc(apodoEquipo(eq))}</h2>
        ${estrella ? `<p>${esc(estrella.name)}<b>${fmt(estrella.proj.pts)} pts</b></p>` : ''}
      </div>
    </div>`;
}

/** Marcador proyectado del partido y cuánto se aleja de la línea de la casa. Vacío si ese día no se proyectó. */
function marcadorProyectado({ equipos: [a, b] }) {
  const m = S.datos.marcadores?.partidos.find((x) => [a, b].includes(x.local) && [a, b].includes(x.visitante));
  if (!m) return '';
  const { puntos } = m;
  const arriba = puntos[a] >= puntos[b] ? a : b;
  const abajo = arriba === a ? b : a;
  const ventaja = puntos[arriba] - puntos[abajo];
  const total = puntos[a] + puntos[b];
  const casa = S.datos.casa?.partidos.find((x) => [a, b].includes(x.local) && [a, b].includes(x.visitante));
  const dif = (n) => `${fmt(n)} ${fmt(n) === '1' || fmt(n) === '1.0' ? 'punto' : 'puntos'}`;
  const fila = (nombre, nuestro, suyo, lado) => `
    <tr><th scope="row">${nombre}</th><td>${nuestro}</td><td>${suyo}</td><td>${lado}</td></tr>`;
  let hand = '–';
  let ladoHand = '–';
  if (casa?.handicap) {
    const [linea] = casa.handicap[arriba];
    const favorito = linea <= 0 ? arriba : abajo;
    hand = linea === 0 ? 'Parejo' : `${favorito} ${conSigno(casa.handicap[favorito][0])}`;
    const sobra = ventaja + linea; // positivo: la proyección le da al de arriba más que la casa
    const eq = sobra > 0 ? arriba : abajo;
    ladoHand = Math.abs(sobra) < 0.5 ? 'Igual que la casa' : `<b>${eq} ${casa.handicap[eq][0] === 0 ? 'PK' : conSigno(casa.handicap[eq][0])}</b> por ${dif(Math.abs(sobra))}`;
  }
  let ladoTotal = '–';
  if (casa?.total) {
    const sobra = total - casa.total.linea;
    ladoTotal = Math.abs(sobra) < 0.5 ? 'Igual que la casa' : `<b>${sobra > 0 ? 'Over' : 'Under'} ${casa.total.linea}</b> por ${dif(Math.abs(sobra))}`;
  }
  const lado = (eq) => `
    <div class="mp-eq${eq === arriba ? ' gana' : ''}" style="--c1:${coloresEquipo(eq)[0]}">
      <span>${esc(apodoEquipo(eq))}<small>${m.neutral ? 'cancha neutral' : eq === m.local ? 'en casa' : 'de visita'}</small></span>
      <b class="num">${Math.round(puntos[eq])}</b>
    </div>`;
  const notas = [
    ...m.seguidos.map((eq) => `${esc(apodoEquipo(eq))} jugaron ayer`),
    ...Object.entries(m.bajas).map(([eq, l]) => `${esc(apodoEquipo(eq))} sin ${l.map(esc).join(', ')}`),
    ...(S.datos.marcadores.con_bajas ? [] : ['Sin contar bajas']),
  ];
  return `
    <section class="marcador" aria-label="Marcador proyectado">
      <b class="mp-tit">Marcador proyectado</b>
      <div class="mp-puntos">${lado(a)}${lado(b)}</div>
      <table>
        <thead><tr><td></td><th scope="col">Proyección</th><th scope="col">${casa ? esc(S.datos.casa.nombre) : 'Casa'}</th><th scope="col">La proyección se inclina por</th></tr></thead>
        <tbody>
          ${fila('Hándicap', ventaja < 0.05 ? 'Parejo' : `${arriba} -${fmt(ventaja)}`, hand, ladoHand)}
          ${fila('Total', fmt(total), casa?.total ? casa.total.linea : '–', ladoTotal)}
        </tbody>
      </table>
      ${notas.length ? `<p>${notas.join('. ')}.</p>` : ''}
    </section>`;
}

function seccionPartido(m) {
  const [a, b] = m.equipos;
  const hechas = S.misPartido[m.id] || [];
  const periodo = periodoDe(m.id);
  return `
    <header class="cartel">${mitadCartel(a)}${mitadCartel(b)}</header>
    ${marcadorProyectado(m)}
    <div class="partido-barra">
      <div class="pb-txt">
        <b>Apuestas al partido</b>
        <span>${hechas.length ? hechas.map((x) => `<em>✓ ${esc(x.seleccion)}</em>`).join(' ') : 'Toca un mercado para guardarlo en tu boleto'}</span>
      </div>
      <select data-periodo aria-label="Periodo">${PERIODOS_PARTIDO.map((x) => `<option ${x === periodo ? 'selected' : ''}>${x}</option>`).join('')}</select>
      ${mercadosPartido(m)}
    </div>
    ${selectorBarras(m)}
    <div class="duelo">${panelEquipo(a, b)}${panelEquipo(b, a)}</div>`;
}

const pintado = new Map(); // { 'BOS-TOR': último HTML }

/* Con toda la jornada en pantalla solo se cambia el partido que de verdad cambió:
   así no parpadean los dibujos ni se pierde el foco al tocar una estadística. */
function pintaPartidos() {
  const partidos = partidosVisibles();
  const caja = $('partidos');
  const ids = partidos.map((m) => m.id).join();
  if (caja.dataset.ids !== ids) {
    caja.dataset.ids = ids;
    pintado.clear();
    caja.innerHTML = partidos.map((m) => `
      <section class="encuentro" id="partido-${m.id}" data-partido="${m.id}" aria-label="${esc(m.equipos.map(apodoEquipo).join(' vs '))}"></section>`).join('');
    caja.querySelectorAll('.encuentro').forEach((s) => vigia.observe(s));
  }
  partidos.forEach((m) => {
    const html = seccionPartido(m);
    if (pintado.get(m.id) === html) return;
    pintado.set(m.id, html);
    const seccion = $(`partido-${m.id}`);
    const controles = () => [...seccion.querySelectorAll('button, select')];
    const foco = controles().indexOf(document.activeElement);
    const dibujos = new Map([...seccion.querySelectorAll('.eq-lista .retrato')].map((i) => [i.src, i]));
    seccion.innerHTML = html;
    seccion.querySelectorAll('.eq-lista .retrato').forEach((i) => { if (dibujos.has(i.src)) i.replaceWith(dibujos.get(i.src)); });
    if (foco >= 0) controles()[foco]?.focus({ preventScroll: true });
  });
  $('ayuda').textContent = `Toca una estadística o un mercado para guardarlo en tu boleto; tócalo otra vez para quitarlo. Ahí eliges cuáles van simples y cuáles en parlay. En las barras, el color fuerte son los partidos donde pasó la raya. Cinco partidos son pocos: úsalo como apoyo, no como única razón para apostar. La regla del modelo usa márgenes de ${S.datos.stats.map((k) => `${statInfo(k).label} ±${S.datos.thresholds[k] ?? 1}`).join(', ')}. DD y TD son doble doble y triple doble: el porcentaje es la probabilidad que sale de las proyecciones de puntos, rebotes y asistencias.${S.datos.marcadores ? ' El marcador proyectado falla unos 11 puntos por partido en la diferencia, casi lo mismo que la casa. En los partidos ya jugados, irse siempre del lado de la proyección acertó la mitad de las veces: si se aleja mucho de la línea, revisa primero las bajas.' : ''}`;
}

/* El partido que cruza el tercio de arriba de la pantalla es el que se está viendo. */
const vigia = new IntersectionObserver((entradas) => {
  const e = entradas.find((x) => x.isIntersecting);
  if (!e || !e.target.isConnected) return;
  S.partido = e.target.dataset.partido;
  marcaPartido();
}, { rootMargin: '-35% 0px -64% 0px' });

/* La cartelera se queda pegada debajo de la barra, que cambia de alto en celular. */
new ResizeObserver(([e]) => {
  document.documentElement.style.setProperty('--barra', `${Math.round(e.target.offsetHeight)}px`);
}).observe(document.querySelector('.barra'));

function render() {
  $('portada').hidden = !!S.q.trim(); // al buscar, los resultados quedan arriba
  pintaCartelera();
  pintaPartidos();
}

/* ---------- Eventos ---------- */

$('q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
$('gameday').addEventListener('change', (e) => cargaJornada(e.target.value));

$('cartelera').addEventListener('click', (e) => {
  const b = e.target.closest('[data-partido]');
  if (!b) return;
  irA(b.dataset.partido); // portada.js
});

/* Un toque guarda la selección en el boleto, o la quita si ya estaba. */
$('partidos').addEventListener('click', (e) => {
  const bs = e.target.closest('[data-barras]');
  if (bs) { S.barras = bs.dataset.barras; pintaPartidos(); return; }
  if (!window.Boleto) return;
  const mp = e.target.closest('[data-mercado-partido]');
  if (mp) {
    const { mercadoPartido: mercado, equipo, lado } = mp.dataset;
    const id = mp.closest('.encuentro').dataset.partido;
    const { equipos } = partidosDe(S.datos).find((x) => x.id === id);
    const rival = equipos.find((x) => x !== equipo);
    const periodo = periodoDe(id);
    window.Boleto.alternar({
      fecha: S.datos.gameday, mercado, periodo, equipo, rival, lado: lado || null, ...mercadoCasa(mercado, periodo, equipo, rival, lado),
    });
    return;
  }
  const b = e.target.closest('[data-apostar]');
  const p = b && S.datos.players.find((x) => x.id === b.dataset.apostar);
  if (!p) return;
  const stat = b.dataset.stat;
  const l = esSiNo(stat) ? LINEA_SI_NO : linea(p, stat);
  const margen = S.datos.thresholds[stat] ?? 1;
  const lado = !esSiNo(stat) && l !== undefined && Apuesta.regla(p.proj[stat], l, margen).lado === 'UNDER' ? 'UNDER' : 'OVER';
  const momios = momiosDe(p, stat);
  window.Boleto.alternar({
    fecha: S.datos.gameday, mercado: 'Prop de jugador', stat, jugador: p.name, jugadorId: p.id, equipo: p.team, rival: p.opponent,
    linea: l, lado, momio: momios?.[lado] ? conSigno(momios[lado]) : '', momios,
    modelo: { proyeccion: p.proj[stat], margen, riesgo: p.blowout_risk ?? null, b2b: !!p.b2b },
  });
});
$('partidos').addEventListener('change', (e) => {
  if (!e.target.matches('[data-periodo]')) return;
  S.periodos[e.target.closest('.encuentro').dataset.partido] = e.target.value;
  pintaPartidos();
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
  S.periodos = {};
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
