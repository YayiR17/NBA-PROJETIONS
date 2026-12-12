/* Interfaz del dashboard. Dueño: Edgardo.
   Toma lo que entrega Datos (data.js) y lo dibuja. Las columnas y pestañas
   salen del arreglo "stats" del JSON, así que cuando Luis agregue rebotes o
   robos aparecen solos: aquí no hay que tocar nada. */

const $ = (id) => document.getElementById(id);
const fmt = (x) => (typeof x === 'number' ? x.toFixed(1) : '–');
const MUTE = 'var(--mute)';

const S = {
  datos: null,        // JSON de la jornada
  stats: [],          // claves disponibles
  vista: null,        // clave activa, o 'todas'
  partido: 'todos',   // id del partido ('BOS-TOR') o 'todos'
  misApuestas: {},    // { idJugador: [apuestas mías de esta jornada] }
  q: '',
  orden: null,        // clave por la que se ordena
  dir: -1,
  sinBlowout: false,
  soloConLinea: false,
  lineas: {},         // { idJugador: { pts: 34.5 } }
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

const linea = (p, clave) => {
  const propia = S.lineas[p.id]?.[clave];
  return propia !== undefined ? propia : p.lines?.[clave];
};

const valorOrden = (p, clave) => {
  if (['name', 'team', 'opponent', 'pos'].includes(clave)) return p[clave] || '';
  if (clave === 'minutes') return p.minutes ?? 0;
  if (clave?.startsWith('dif:')) {
    const k = clave.slice(4);
    const l = linea(p, k);
    return l === undefined || p.proj[k] === undefined ? -Infinity : p.proj[k] - l;
  }
  return p.proj[clave] ?? -Infinity;
};

function filtrados() {
  const q = S.q.trim().toLowerCase();
  const claves = S.vista === 'todas' ? S.stats : [S.vista];
  return S.datos.players.filter((p) => {
    if (S.partido !== 'todos' && idPartido(p.team, p.opponent) !== S.partido) return false;
    if (S.sinBlowout && p.blowout_risk === 'high') return false;
    if (S.soloConLinea && !claves.some((k) => linea(p, k) !== undefined)) return false;
    if (S.vista !== 'todas' && p.proj[S.vista] === undefined) return false;
    if (!q) return true;
    return [p.name, p.team, p.opponent].some((v) => (v || '').toLowerCase().includes(q));
  });
}

/* ---------- Pestañas y filtros ---------- */

function pintaPestanas() {
  const botones = S.stats.map((k) => {
    const i = statInfo(k);
    return `<button class="tab ${S.vista === k ? 'on' : ''}" data-v="${k}" style="--tab-color:${i.color}" role="tab" aria-selected="${S.vista === k}">${i.nombre} (${i.label})</button>`;
  });
  if (S.stats.length > 1) {
    botones.push(`<button class="tab ${S.vista === 'todas' ? 'on' : ''}" data-v="todas" style="--tab-color:var(--ink)" role="tab" aria-selected="${S.vista === 'todas'}">Vista combinada</button>`);
  }
  $('views').innerHTML = botones.join('');
}

/* Partidos de la jornada: se elige uno y la tabla muestra las dos plantillas. */
function pintaPartidos() {
  const partidos = partidosDe(S.datos);
  const chip = (id, arriba, abajo) => `
    <button class="partido ${S.partido === id ? 'on' : ''}" data-partido="${id}" role="tab" aria-selected="${S.partido === id}">
      <span class="partido-eq">${arriba}</span><span class="partido-sub">${abajo}</span>
    </button>`;
  $('partidos').innerHTML =
    partidos.map((m) => chip(m.id, `${m.equipos[0]} <span class="dim">vs</span> ${m.equipos[1]}`, `${m.jugadores} jugadores`)).join('') +
    chip('todos', 'Todos', `${partidos.length} partidos`);
}

/* ---------- Tarjetas resumen ---------- */

function pintaKPIs(filas) {
  if (!filas.length) { $('kpis').innerHTML = ''; return; }
  const clave = S.vista === 'todas' ? S.stats[0] : S.vista;
  const info = statInfo(clave);
  const conDato = filas.filter((p) => p.proj[clave] !== undefined);

  const lider = [...conDato].sort((a, b) => b.proj[clave] - a.proj[clave])[0];
  const prom = conDato.reduce((s, p) => s + p.proj[clave], 0) / (conDato.length || 1);

  const conLinea = filas
    .map((p) => ({ p, l: linea(p, clave) }))
    .filter((x) => x.l !== undefined && x.p.proj[clave] !== undefined)
    .map((x) => ({ ...x, d: x.p.proj[clave] - x.l }))
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const mejor = conLinea[0];

  const tarjeta = (etiqueta, grande, sub, color) => `
    <div class="card kpi">
      <div class="kpi-label">${etiqueta}</div>
      <div class="kpi-value" style="color:${color}">${grande}</div>
      <div class="kpi-sub">${sub}</div>
    </div>`;

  $('kpis').innerHTML =
    tarjeta(`Líder en ${info.nombre.toLowerCase()}`, fmt(lider?.proj[clave]),
      lider ? `${lider.name} · ${lider.team} vs ${lider.opponent}` : '–', info.color) +
    tarjeta(`Promedio de ${info.label}`, fmt(prom),
      `${conDato.length} jugador${conDato.length === 1 ? '' : 'es'} en el filtro`, 'var(--green)') +
    tarjeta('Mayor diferencia vs línea',
      mejor ? `${mejor.d >= 0 ? '+' : ''}${mejor.d.toFixed(1)}` : '–',
      mejor ? `${mejor.p.name} · ${info.label} ${mejor.l} → ${mejor.d > 0 ? 'OVER' : 'UNDER'}` : 'Captura líneas en la tabla',
      mejor ? (mejor.d >= 0 ? 'var(--green)' : 'var(--orange)') : MUTE);
}

/* ---------- Gráfico ---------- */

let chart;
function pintaGrafico(filas) {
  const combinada = S.vista === 'todas';
  const claves = combinada ? S.stats.slice(0, 4) : [S.vista];
  const base = claves[0];
  const top = [...filas]
    .filter((p) => p.proj[base] !== undefined)
    .sort((a, b) => b.proj[base] - a.proj[base])
    .slice(0, combinada ? 12 : 15);

  // En la vista combinada el gráfico se limita a cuatro series: con más, las
  // barras quedan tan delgadas que no se leen. La tabla sí las muestra todas.
  $('chartTitle').textContent = combinada
    ? `Proyecciones por jugador · top ${top.length}${S.stats.length > claves.length ? ` · ${claves.map((k) => statInfo(k).label).join(', ')}` : ''}`
    : `Proyección de ${statInfo(S.vista).nombre.toLowerCase()} · top ${top.length}`;

  // Si la librería del gráfico no cargó, el resto del tablero sigue sirviendo.
  if (typeof Chart === 'undefined') {
    $('chart').classList.add('hidden');
    const n = $('chartAviso');
    n.classList.remove('hidden');
    n.textContent = 'No se pudo cargar la librería del gráfico. Revisa tu conexión: la tabla y los cálculos siguen funcionando.';
    return;
  }

  const datasets = claves.map((k) => ({
    label: statInfo(k).label,
    data: top.map((p) => p.proj[k] ?? null),
    backgroundColor: statInfo(k).color,
    borderRadius: 8,
    maxBarThickness: 46,
  }));

  if (chart) chart.destroy();
  chart = new Chart($('chart'), {
    type: 'bar',
    data: { labels: top.map((p) => p.name.split(' ').slice(-1)[0]), datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 400 },
      plugins: {
        legend: { display: claves.length > 1, labels: { color: '#e8ecf7' } },
        tooltip: {
          callbacks: {
            title: (i) => { const p = top[i[0].dataIndex]; return `${p.name} (${p.team} vs ${p.opponent})`; },
          },
        },
      },
      scales: {
        x: { ticks: { color: '#8d97b5' }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: '#8d97b5' }, grid: { color: 'rgba(255,255,255,.07)' } },
      },
    },
  });
}

/* ---------- Tabla ---------- */

function columnas() {
  const fijas = [
    ['name', 'Jugador'],
    ['team', 'Equipo'],
    ['opponent', 'Rival'],
    ['minutes', 'Min'],
  ];
  if (S.vista === 'todas') {
    return [...fijas, ...S.stats.map((k) => [k, statInfo(k).label]), [null, 'Riesgo'], [null, '']];
  }
  const k = S.vista;
  return [...fijas, [k, statInfo(k).label], [null, 'Línea'], [`dif:${k}`, 'Regla'], [null, 'Riesgo'], [null, '']];
}

function pintaEncabezado() {
  $('thead').innerHTML = columnas()
    .map(([k, etiqueta]) =>
      k
        ? `<th><button data-k="${k}" class="${S.orden === k ? 'on' : ''}">${etiqueta}<span>${S.orden === k ? (S.dir < 0 ? '▼' : '▲') : ''}</span></button></th>`
        : `<th class="plain">${etiqueta}</th>`
    )
    .join('');
}

function pintaVeredicto(p, clave) {
  const celda = $(`v-${p.id}-${clave}`);
  if (!celda) return;
  const l = linea(p, clave);
  const proy = p.proj[clave];
  if (l === undefined || proy === undefined) {
    celda.textContent = '–';
    celda.style.color = MUTE;
    return;
  }
  const { dif, lado } = Apuesta.regla(proy, l, S.datos.thresholds[clave] ?? 1);
  celda.textContent = `${lado} (${dif > 0 ? '+' : ''}${dif.toFixed(1)})`;
  celda.style.color = lado === 'OVER' ? 'var(--green)' : lado === 'UNDER' ? 'var(--orange)' : MUTE;
}

function riesgo(p) {
  const etiquetas = [
    p.blowout_risk === 'high'
      ? '<span class="pill pill-high">Blowout</span>'
      : '<span class="pill pill-normal">Normal</span>',
  ];
  if (p.b2b) etiquetas.push('<span class="pill pill-b2b">B2B</span>');
  return `<div class="pills">${etiquetas.join('')}</div>`;
}

/* Celda con el botón Apostar y la marca de las apuestas que ya registré. */
function celdaApostar(p) {
  const mias = S.misApuestas[p.id] || [];
  const marca = mias.length
    ? `<span class="pill pill-bet" title="${mias.map((a) => a.seleccion).join(' · ').replace(/"/g, '&quot;')}">✓ ${mias.length === 1 ? `${mias[0].lado || ''} ${mias[0].linea ?? ''} ${mias[0].stat ? statInfo(mias[0].stat).label : ''}`.trim() : `${mias.length} apuestas`}</span>`
    : '';
  return `<td class="bet-cell"><button class="btn btn-sm btn-bet" data-apostar="${p.id}">Apostar</button>${marca}</td>`;
}

function pintaTabla(filas) {
  const ordena = (lista) => [...lista].sort((a, b) => {
    const x = valorOrden(a, S.orden);
    const y = valorOrden(b, S.orden);
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * S.dir;
  });
  $('empty').classList.toggle('hidden', filas.length > 0);

  // Con un partido elegido, la tabla se parte en las dos plantillas
  const partido = partidosDe(S.datos).find((m) => m.id === S.partido);
  const bloques = partido
    ? partido.equipos.map((eq) => ({ eq, filas: ordena(filas.filter((p) => p.team === eq)) }))
    : [{ eq: null, filas: ordena(filas) }];
  const orden = bloques.flatMap((b) => b.filas);
  const nCols = columnas().length;

  $('tbody').innerHTML = bloques.map((b) => (b.eq
    ? `<tr class="team-row"><td colspan="${nCols}">${b.eq} · ${nombreEquipo(b.eq)} <span class="dim">vs ${partido.equipos.find((e) => e !== b.eq)} · ${b.filas.length} jugadores</span></td></tr>`
    : '') + b.filas
    .map((p) => {
      const base = `
        <td class="name">${p.name} <span class="pos">${p.pos || ''}</span></td>
        <td>${p.team}</td>
        <td class="dim">${p.opponent}</td>
        <td>${fmt(p.minutes)}</td>`;
      if (S.vista === 'todas') {
        return `<tr>${base}${S.stats.map((k) => `<td class="num">${fmt(p.proj[k])}</td>`).join('')}<td>${riesgo(p)}</td>${celdaApostar(p)}</tr>`;
      }
      const k = S.vista;
      const l = linea(p, k);
      return `<tr>${base}
        <td class="num hi">${fmt(p.proj[k])}</td>
        <td><input class="ln" type="number" step="0.5" min="0" data-id="${p.id}" data-k="${k}" value="${l ?? ''}" aria-label="Línea de ${statInfo(k).label} para ${p.name}"></td>
        <td class="verdict" id="v-${p.id}-${k}"></td>
        <td>${riesgo(p)}</td>${celdaApostar(p)}</tr>`;
    })
    .join('')).join('');

  if (S.vista !== 'todas') orden.forEach((p) => pintaVeredicto(p, S.vista));
}

/* ---------- Apartado de apuesta ---------- */

function pintaSelectoresApuesta() {
  const previo = $('bStat').value;
  $('bStat').innerHTML = S.stats
    .map((k) => `<option value="${k}">${statInfo(k).nombre}</option>`)
    .join('');
  const deseada = S.stats.includes(S.vista) ? S.vista : (S.stats.includes(previo) ? previo : S.stats[0]);
  $('bStat').value = deseada;

  const jugadorPrevio = $('bPlayer').value;
  $('bPlayer').innerHTML = S.datos.players
    .filter((p) => p.proj[deseada] !== undefined)
    .map((p) => `<option value="${p.id}">${p.name} (${p.team})</option>`)
    .join('');
  if ([...$('bPlayer').options].some((o) => o.value === jugadorPrevio)) $('bPlayer').value = jugadorPrevio;

  const margenes = S.stats.map((k) => `${statInfo(k).label} ±${S.datos.thresholds[k] ?? 1}`).join(', ');
  $('reglaTxt').textContent = `Usa las líneas de la tabla o escribe una aquí. Los márgenes de la regla son ${margenes}.`;
}

function sugiereLinea() {
  const clave = $('bStat').value;
  const p = S.datos.players.find((x) => x.id === $('bPlayer').value);
  if (!p) { evalua(); return; }
  const l = linea(p, clave);
  $('bLine').value = l !== undefined ? l : Math.floor(p.proj[clave] ?? 0) + 0.5;
  evalua();
}

function evalua() {
  const clave = $('bStat').value;
  const p = S.datos.players.find((x) => x.id === $('bPlayer').value);
  const l = parseFloat($('bLine').value);
  const momio = parseFloat($('bOdds').value);
  const salida = $('bResult');

  if (!p || p.proj[clave] === undefined) {
    salida.innerHTML = `<p class="msg">Ese jugador no tiene proyección de ${statInfo(clave).label} en esta jornada. Elige otro mercado o otro jugador.</p>`;
    return;
  }
  if (isNaN(l) || isNaN(momio) || Math.abs(momio) < 100) {
    salida.innerHTML = '<p class="msg">Escribe una línea y un momio válido, por ejemplo -110 o +120.</p>';
    return;
  }

  const r = Apuesta.evalua({
    proyeccion: p.proj[clave],
    linea: l,
    momio,
    margen: S.datos.thresholds[clave] ?? 1,
    clave,
    riesgoAlto: p.blowout_risk === 'high',
    b2b: !!p.b2b,
  });

  const caja = (etiqueta, valor, color) => `
    <div class="card box">
      <div class="box-label">${etiqueta}</div>
      <div class="box-value" style="color:${color || 'inherit'}">${valor}</div>
    </div>`;


  salida.innerHTML =
    caja('Proyección', fmt(p.proj[clave]), 'var(--blue)') +
    caja('Diferencia vs línea', `${r.dif >= 0 ? '+' : ''}${r.dif.toFixed(1)}`, r.dif >= 0 ? 'var(--green)' : 'var(--orange)') +
    caja('Lado · probabilidad', `${r.lado} · ${(r.prob * 100).toFixed(0)}%`) +
    caja('Valor esperado por 100', `${r.ev >= 0 ? '+' : ''}${r.ev.toFixed(1)}`, r.ev >= 0 ? 'var(--green)' : 'var(--red)') +
    `<div class="card full" style="border-color:${r.color}">
       <div class="verdict" style="color:${r.color}">${r.veredicto}</div>
       <p>${r.texto}</p>
       <button class="btn btn-sm btn-bet" style="margin-top:.75rem" data-apostar="${p.id}" data-linea="${l}" data-momio="${momio}" data-stat="${clave}" data-lado="${r.lado}">Registrar esta apuesta (${r.lado})</button>
     </div>`;
}

/* ---------- Dibujado completo ---------- */

function render() {
  const filas = filtrados();
  pintaPestanas();
  pintaKPIs(filas);
  pintaGrafico(filas);
  pintaEncabezado();
  pintaTabla(filas);
}

/* ---------- Eventos ---------- */

$('q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
$('partidos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-partido]');
  if (!b) return;
  S.partido = b.dataset.partido;
  pintaPartidos();
  render();
});

/* Botón Apostar (en cada fila y en "Tu línea de casino"): abre el registro
   rápido de apuesta-rapida.js sin salir de la página. */
function abreApuesta(b) {
  const p = S.datos.players.find((x) => x.id === b.dataset.apostar);
  if (!p) return;
  const clave = b.dataset.stat || (S.vista === 'todas' ? S.stats[0] : S.vista);
  if (!window.ApuestaRapida) return; // el módulo de apuestas aún no termina de cargar
  window.ApuestaRapida.abrir({
    datos: S.datos,
    jugador: p,
    clave,
    linea: b.dataset.linea !== undefined ? Number(b.dataset.linea) : linea(p, clave),
    momio: b.dataset.momio,
    lado: b.dataset.lado,
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-apostar]');
  if (b) abreApuesta(b);
});

/* Marca en la tabla las apuestas que ya registré en esta jornada. */
window.addEventListener('apuestas-cambiaron', (e) => {
  const { usuario, apuestas } = e.detail;
  S.misApuestas = {};
  if (usuario && S.datos) {
    apuestas
      .filter((a) => a.usuarioId === usuario.uid && a.fecha === S.datos.gameday && a.jugadorId)
      .forEach((a) => { (S.misApuestas[a.jugadorId] ??= []).push(a); });
  }
  if (S.datos) pintaTabla(filtrados());
});
$('safe').addEventListener('change', (e) => { S.sinBlowout = e.target.checked; render(); });
$('onlyEdge').addEventListener('change', (e) => { S.soloConLinea = e.target.checked; render(); });

$('views').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  S.vista = b.dataset.v;
  S.orden = S.vista === 'todas' ? S.stats[0] : S.vista;
  S.dir = -1;
  render();
  pintaSelectoresApuesta();
  sugiereLinea();
});

$('thead').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  S.dir = S.orden === b.dataset.k ? -S.dir : -1;
  S.orden = b.dataset.k;
  pintaEncabezado();
  pintaTabla(filtrados());
});

$('tbody').addEventListener('input', (e) => {
  const el = e.target;
  if (!el.classList.contains('ln')) return;
  const { id, k } = el.dataset;
  const v = parseFloat(el.value);
  S.lineas[id] = S.lineas[id] || {};
  if (isNaN(v)) delete S.lineas[id][k];
  else S.lineas[id][k] = v;
  Datos.lineas.guardar(S.datos.gameday, S.lineas);
  // Solo se repinta el veredicto de la fila y las tarjetas: así no se pierde
  // el foco de la celda que el usuario está escribiendo.
  pintaVeredicto(S.datos.players.find((x) => x.id === id), k);
  pintaKPIs(filtrados());
  if ($('bPlayer').value === id && $('bStat').value === k) sugiereLinea();
});

$('bStat').addEventListener('change', () => { pintaSelectoresApuesta(); sugiereLinea(); });
$('bPlayer').addEventListener('change', sugiereLinea);
$('bLine').addEventListener('input', evalua);
$('bOdds').addEventListener('input', evalua);
$('gameday').addEventListener('change', (e) => cargaJornada(e.target.value));

/* ---------- Arranque ---------- */

async function cargaJornada(fecha) {
  try {
    S.datos = await Datos.jornada(fecha);
  } catch (err) {
    aviso('No pude leer esa jornada', `<p>${err.message}</p>${AYUDA_SERVIDOR}`);
    return;
  }
  S.stats = S.datos.stats;
  S.vista = S.stats[0];
  S.orden = S.stats[0];
  S.dir = -1;
  S.partido = partidosDe(S.datos)[0]?.id || 'todos';
  window.dispatchEvent(new CustomEvent('jornada-cargada', { detail: S.datos }));
  S.lineas = Datos.lineas.leer(S.datos.gameday);

  const dia = new Date(`${S.datos.gameday}T12:00:00`).toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  $('meta').textContent = `Jornada del ${dia} · ${S.datos.players.length} jugadores con partido`;
  $('pie').textContent = `Generado desde ${S.datos.source || 'el Excel de proyecciones'}. Los jugadores sin partido no aparecen. Verifica lesiones y alineaciones antes de apostar.`;

  $('aviso').classList.add('hidden');
  $('app').classList.remove('hidden');
  pintaPartidos();
  render();
  pintaSelectoresApuesta();
  sugiereLinea();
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
