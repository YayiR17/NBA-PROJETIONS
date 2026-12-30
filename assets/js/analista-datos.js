/* Consultas del Analista. Dueño: Edgardo.
   La IA pide una por su nombre (worker/instrucciones.js) y aquí se contesta con los
   datos de la página: las jornadas de data/, las líneas de Playdoit y el almacén de
   apuestas. Las cuentas son las mismas de betting.js y almacen.js.
   Devuelven texto corto: todo lo que se manda a la IA se paga. */

import {
  almacen, misApuestas, guardarApuesta, evaluarContraModelo, construirSeleccion, calcularEV, aDecimal, aAmericano,
  unidadesDe, gananciaEnUnidades, redondear, esMercadoEquipo, hoyISO, aISO, CASAS, PERIODOS,
} from './almacen.js';
import { esParlay } from './parlay.js';
import { leerPreferencias } from './ventana.js';

const MAX_JORNADAS = 25;     // hasta cuántas jornadas atrás se juntan los partidos recientes
const MIN_MINUTOS = 15;      // en matchups no cuentan los partidos de pocos minutos
const MIN_JUEGOS = 4;        // ni quien tiene muy pocos partidos para sacarle un promedio
const JUGADORES_POR_EQUIPO = 9;
const STATS_PARTIDO = ['pts', 'reb', 'ast', 'fg3m'];

const plano = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const conSigno = (n) => (n > 0 ? `+${n}` : String(n));
const pct = (x) => `${Math.round(x * 100)}%`;
const promedio = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const num = (x) => (x === null || x === undefined ? 's/d' : (Math.round(x * 10) / 10).toString());
class NoSePudo extends Error {} // lo que la IA tiene que saber para corregir o preguntar

// =========================================================
// Equipos y jornadas
// =========================================================
const ALIAS = {
  sixers: 'PHI', wolves: 'MIN', cavs: 'CLE', mavs: 'DAL', blazers: 'POR', clips: 'LAC', pels: 'NOP', grizz: 'MEM', thunder: 'OKC',
  no: 'NOP', sa: 'SAS', ny: 'NYK', gs: 'GSW', pho: 'PHX', wsh: 'WAS', utah: 'UTA', brk: 'BKN', cho: 'CHA', 'la clippers': 'LAC', 'la lakers': 'LAL',
};

function equipoDe(texto) {
  const t = plano(texto).replace(/^(los|las|el) /, '');
  if (!t) return null;
  if (EQUIPOS_NBA[t.toUpperCase()]) return t.toUpperCase();
  if (ALIAS[t]) return ALIAS[t];
  const hay = Object.keys(EQUIPOS_NBA).filter((k) => {
    const n = plano(EQUIPOS_NBA[k]);
    return n === t || plano(apodoEquipo(k)) === t || n.startsWith(`${t} `);
  });
  return hay.length === 1 ? hay[0] : null; // "Los Angeles" son dos: mejor preguntar
}

function exigeEquipo(texto) {
  const e = equipoDe(texto);
  if (!e) throw new NoSePudo(`No reconozco el equipo "${texto}". Usa su abreviatura de 3 letras.`);
  return e;
}

const cargadas = new Map();
let listaJornadas = null;

export async function jornadas() {
  listaJornadas ??= await Datos.jornadas();
  return listaJornadas;
}

function jornada(fecha) {
  if (!cargadas.has(fecha)) {
    const p = Datos.jornada(fecha);
    p.catch(() => cargadas.delete(fecha)); // que un tropiezo de red no se quede guardado
    cargadas.set(fecha, p);
  }
  return cargadas.get(fecha);
}

const juega = (d, eq) => d.players.some((p) => p.team === eq || p.opponent === eq);

/** La jornada pedida, o la más cercana desde hoy donde se cumpla `sirve`. Con `aunquePase`, a falta de otra, la última. */
async function jornadaPara(fecha, sirve, aunquePase) {
  const lista = await jornadas();
  if (fecha) {
    if (!lista.includes(fecha)) throw new NoSePudo(`La jornada ${fecha} no está cargada. Hay: ${lista.slice(0, 6).join(', ')}.`);
    const d = await jornada(fecha);
    if (!sirve(d)) throw new NoSePudo(`No aparece en la jornada del ${fecha}.`);
    return d;
  }
  const hoy = hoyISO();
  const proximas = lista.filter((f) => f >= hoy).sort();
  for (const f of proximas) { const d = await jornada(f); if (sirve(d)) return d; }
  if (aunquePase) for (const f of lista.filter((x) => x < hoy).slice(0, 7)) { const d = await jornada(f); if (sirve(d)) return d; }
  throw new NoSePudo(`No aparece en las jornadas cargadas desde hoy (${hoy}). La más reciente es ${lista[0]}; la de cada día se publica alrededor de la 1:40 PM de Mazatlán.`);
}

const avisoFecha = (d) => (d.gameday < hoyISO() ? ` OJO: es una jornada pasada (${d.gameday}), no un partido por jugarse.` : '');

const partidoCasa = (d, a, b) => d.casa?.partidos.find((x) => [x.visitante, x.local].includes(a) && [x.visitante, x.local].includes(b));

function textoLineas(d, a, b) {
  const c = partidoCasa(d, a, b);
  if (!c) return 'sin líneas de Playdoit';
  const partes = [];
  if (c.ganador) partes.push(`ganador ${c.visitante} ${conSigno(c.ganador[c.visitante])} / ${c.local} ${conSigno(c.ganador[c.local])}`);
  if (c.handicap) partes.push(`hándicap ${[c.visitante, c.local].map((e) => `${e} ${conSigno(c.handicap[e][0])} (${conSigno(c.handicap[e][1])})`).join(' / ')}`);
  if (c.total) partes.push(`total ${c.total.linea} (over ${conSigno(c.total.over)}, under ${conSigno(c.total.under)})`);
  return `${c.visitante} en ${c.local}${c.hora ? `, ${c.hora}` : ''}: ${partes.join('; ')}`;
}

const leidas = (d) => (d.casa ? `Líneas de ${d.casa.nombre} leídas el ${new Date(d.casa.leido).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}; pueden haber cambiado.` : 'Ese día no se leyeron líneas de Playdoit.');

// =========================================================
// Partidos recientes y matchups
// =========================================================
/* Cada jornada trae los últimos 5 partidos de sus jugadores. Juntándolas salen más. */
let historia = null;

async function cargarHistoria() {
  if (historia) return historia;
  const h = new Map();
  const fechas = (await jornadas()).slice(0, MAX_JORNADAS);
  const todas = await Promise.all(fechas.map((f) => jornada(f).catch(() => null)));
  todas.forEach((d) => d?.players.forEach((p) => {
    if (!h.has(p.id)) h.set(p.id, { id: p.id, name: p.name, team: p.team, pos: p.pos, juegos: new Map() }); // la más reciente manda
    (p.recent || []).forEach((g) => { if (!h.get(p.id).juegos.has(g.date)) h.get(p.id).juegos.set(g.date, g); });
  }));
  h.forEach((p) => { p.juegos = [...p.juegos.values()].sort((a, b) => b.date.localeCompare(a.date)); });
  historia = h;
  return h;
}

const juegosCon = (p, stat) => (p?.juegos || []).filter((g) => typeof g[stat] === 'number');
const rivalDe = (g) => String(g.opp || '').replace('@', '');
const GRUPOS = { PG: 'bases y escoltas', SG: 'bases y escoltas', SF: 'aleros', PF: 'aleros', C: 'pívots' };

/** Lo que cada grupo de posición hace contra cada equipo, comparado con su propio promedio en los demás partidos. */
const tablas = new Map();
async function tablaMatchups(stat) {
  if (tablas.has(stat)) return tablas.get(stat);
  const acumulado = {};
  (await cargarHistoria()).forEach((p) => {
    const grupo = GRUPOS[p.pos];
    const juegos = juegosCon(p, stat).filter((g) => (g.min ?? 0) >= MIN_MINUTOS);
    if (!grupo || juegos.length < MIN_JUEGOS) return;
    const suma = juegos.reduce((t, g) => t + g[stat], 0);
    juegos.forEach((g) => {
      const a = ((acumulado[grupo] ??= {})[rivalDe(g)] ??= { n: 0, hizo: 0, normal: 0 });
      a.n += 1;
      a.hizo += g[stat];
      a.normal += (suma - g[stat]) / (juegos.length - 1);
    });
  });
  const tabla = {};
  Object.entries(acumulado).forEach(([grupo, equipos]) => {
    const filas = Object.entries(equipos).filter(([, a]) => a.normal > 0).map(([eq, a]) => ({ eq, n: a.n, dif: a.hizo / a.normal - 1 })).sort((x, y) => y.dif - x.dif);
    filas.forEach((f, i) => { f.lugar = i + 1; f.de = filas.length; });
    tabla[grupo] = Object.fromEntries(filas.map((f) => [f.eq, f]));
  });
  tablas.set(stat, tabla);
  return tabla;
}

const textoMatchup = (m) => (m ? `${conSigno(Math.round(m.dif * 100))}% (${m.lugar}º más fácil de ${m.de}, ${m.n} partidos-jugador)` : 'sin datos');

// =========================================================
// Jugadores
// =========================================================
function buscarJugador(lista, texto) {
  const t = plano(texto);
  if (!t) throw new NoSePudo('Falta el nombre del jugador.');
  const exacto = lista.filter((p) => plano(p.name) === t);
  if (exacto.length === 1) return exacto[0];
  const hay = lista.filter((p) => { const n = plano(p.name); return t.split(' ').every((x) => n.split(' ').some((y) => y.startsWith(x))); });
  if (hay.length === 1) return hay[0];
  if (hay.length > 1) throw new NoSePudo(`"${texto}" puede ser: ${hay.slice(0, 6).map((p) => `${p.name} (${p.team})`).join(', ')}. Usa el nombre completo.`);
  return null;
}

const evalua = (d, p, stat, linea, lado, momio) => evaluarContraModelo({
  jugadorProy: p, stat, linea, decimal: aDecimal(momio) ?? 2, lado, margen: d.thresholds[stat] ?? 1,
});

/** Probabilidad de la casa para un lado, ya sin su comisión. */
function probCasa(m, lado) {
  if (!m?.OVER || !m?.UNDER) return null;
  const [o, u] = [m.OVER, m.UNDER].map((x) => 1 / aDecimal(x));
  return (lado === 'UNDER' ? u : o) / (o + u);
}

const paso = (juegos, stat, linea, lado) => {
  const empates = juegos.filter((g) => g[stat] === linea).length;
  const si = juegos.filter((g) => (lado === 'UNDER' ? g[stat] < linea : g[stat] > linea)).length;
  return `${si} de ${juegos.length}${empates ? ` (${empates} empate${empates > 1 ? 's' : ''})` : ''}`;
};

// =========================================================
// Consultas
// =========================================================
async function top10() {
  const r = await fetch(`data/top10.json?v=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new NoSePudo('No se pudo leer el Top 10.');
  return (await r.json()).dias || [];
}

async function verJornada({ fecha }) {
  const d = await jornadaPara(fecha, () => true, true);
  const dia = (await top10().catch(() => [])).find((x) => x.fecha === d.gameday);
  return [
    `Jornada ${d.gameday}.${avisoFecha(d)} ${leidas(d)}`,
    ...partidosDe(d).map((m) => `- ${m.id}: ${textoLineas(d, ...m.equipos)}`),
    dia?.jugadas.length ? `Top 10 del modelo (EV inflado, sirve para ordenar):\n${dia.jugadas.map((j) => `- ${j.nombre} (${j.equipo} vs ${j.rival}) ${j.lado} ${j.linea} ${statInfo(j.stat).label} ${conSigno(j.momio)}: proy ${num(j.proyeccion)}, modelo ${pct(j.prob)}, casa ${pct(j.probCasa)}${j.estado ? `, ${j.estado}` : ''}`).join('\n')}` : 'Sin Top 10 ese día.',
  ].join('\n');
}

async function analizarPartido({ equipo, fecha }) {
  const eq = exigeEquipo(equipo);
  const d = await jornadaPara(fecha, (x) => juega(x, eq), true);
  const uno = d.players.find((p) => p.team === eq || p.opponent === eq);
  const equipos = [uno.team, uno.opponent];
  const h = await cargarHistoria();
  const tablasStat = Object.fromEntries(await Promise.all(STATS_PARTIDO.map(async (k) => [k, await tablaMatchups(k)])));
  const bloque = (t) => {
    const rival = equipos.find((x) => x !== t);
    const jugadores = plantillaDe(d, t).sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0)).slice(0, JUGADORES_POR_EQUIPO);
    const matchups = [...new Set(Object.values(GRUPOS))].map((g) => `  ${g}: ${STATS_PARTIDO.map((k) => `${statInfo(k).label} ${textoMatchup(tablasStat[k][g]?.[rival])}`).join('; ')}`);
    return [
      `${nombreEquipo(t)} (${t}). Cómo rinden las posiciones contra ${rival}, frente a su propio promedio:`, ...matchups,
      ...jugadores.map((p) => {
        const stats = STATS_PARTIDO.filter((k) => p.proj[k] !== undefined).map((k) => {
          const l = p.lines[k];
          const m = p.momios?.[k];
          const ult = juegosCon(h.get(p.id), k).slice(0, 10);
          const partes = [`proy ${num(p.proj[k])}`, `prom ${num(promedio(ult.map((g) => g[k])))} en ${ult.length}`];
          if (l !== undefined) {
            const { lado } = Apuesta.regla(p.proj[k], l, d.thresholds[k] ?? 1);
            const de = lado === 'NO BET' ? (p.proj[k] >= l ? 'OVER' : 'UNDER') : lado;
            const casa = probCasa(m, de);
            partes.push(`línea ${l}${m ? ` (over ${conSigno(m.OVER ?? 's/d')}, under ${conSigno(m.UNDER ?? 's/d')})` : ''}`, `${de}: modelo ${pct(evalua(d, p, k, l, de, null).prob)}${casa ? `, casa ${pct(casa)}` : ''}, salió en ${paso(ult, k, l, de)}${lado === 'NO BET' ? ', dentro del margen' : ''}`);
          }
          return `${statInfo(k).label} ${partes.join(', ')}`;
        });
        return `- ${p.name} (${p.pos || '?'}, ${num(p.minutes)} min${p.blowout_risk === 'high' ? ', riesgo de paliza' : ''}): ${stats.join(' | ')}`;
      }),
    ].join('\n');
  };
  return [`Jornada ${d.gameday}.${avisoFecha(d)} ${textoLineas(d, ...equipos)}. ${leidas(d)}`, 'Quien no aparece no tiene proyección: puede ser baja o de rotación corta. La página no trae el récord de los equipos ni los motivos de las bajas.', ...equipos.map(bloque)].join('\n\n');
}

async function analizarJugador({ jugador, fecha, stat, linea, lado, momio, ultimos }) {
  const h = await cargarHistoria();
  const conocido = buscarJugador([...h.values()], jugador);
  if (!conocido) throw new NoSePudo(`No hay datos de "${jugador}" en la página. Puede estar mal escrito, lesionado o no tener proyección.`);
  const n = Math.min(Math.max(Math.trunc(ultimos) || 10, 1), 30);
  const d = await jornadaPara(fecha, (x) => x.players.some((p) => p.id === conocido.id), true).catch(() => null);
  const p = d?.players.find((x) => x.id === conocido.id);
  const juegos = conocido.juegos.slice(0, n);
  const salida = [`${conocido.name} (${conocido.team}, ${conocido.pos || '?'}). ${p ? `Partido: ${p.team} vs ${p.opponent}, ${d.gameday}.${avisoFecha(d)} ${num(p.minutes)} min proyectados${p.blowout_risk === 'high' ? ', riesgo de paliza' : ''}.` : 'No tiene partido en las jornadas cargadas.'}`];
  if (p) {
    const claves = [...new Set([...d.stats, ...(d.siNo || []), ...(stat ? [stat] : [])])].filter((k) => p.proj[k] !== undefined || p.lines[k] !== undefined);
    salida.push(`Proyección y línea: ${claves.map((k) => {
      if (esSiNo(k)) return `${statInfo(k).nombre} ${pct(p.proj[k])}`;
      const m = p.momios?.[k];
      return `${statInfo(k).label} ${num(p.proj[k])}${p.lines[k] !== undefined ? ` vs ${p.lines[k]}${m ? ` (over ${conSigno(m.OVER ?? 's/d')}, under ${conSigno(m.UNDER ?? 's/d')})` : ''}` : ''}`;
    }).join('; ')}. ${leidas(d)}`);
    const matchups = await Promise.all((stat && STATS_PARTIDO.includes(stat) ? [stat] : STATS_PARTIDO).map(async (k) => `${statInfo(k).label} ${textoMatchup((await tablaMatchups(k))[GRUPOS[p.pos]]?.[p.opponent])}`));
    salida.push(`Matchup: ${GRUPOS[p.pos] || 'su posición'} contra ${p.opponent}, frente a su propio promedio: ${matchups.join('; ')}.`);
    const contra = conocido.juegos.filter((g) => rivalDe(g) === p.opponent);
    salida.push(contra.length ? `Contra ${p.opponent}: ${contra.length} de los partidos de abajo o anteriores: ${contra.map((g) => `${g.date} ${num(g.pts)} pts, ${num(g.reb)} reb, ${num(g.ast)} ast, ${num(g.fg3m)} 3pm`).join('; ')}.` : `Sin partidos registrados contra ${p.opponent}.`);
  }
  if (stat) {
    const l = esSiNo(stat) ? LINEA_SI_NO : linea ?? p?.lines[stat];
    const con = juegosCon({ juegos }, stat);
    if (!con.length) salida.push(`La página no tiene partidos con ${statInfo(stat).nombre.toLowerCase()} de este jugador.`);
    if (typeof l === 'number') {
      const lados = lado ? [lado] : ['OVER', 'UNDER'];
      lados.forEach((x) => {
        const nombre = esSiNo(stat) ? `${statInfo(stat).nombre} ${nombreLado(stat, x)}` : `${x} ${l} ${statInfo(stat).label}`;
        const partes = [];
        if (con.length) partes.push(`salió en ${paso(con, stat, l, x)}; en los últimos 5, ${paso(con.slice(0, 5), stat, l, x)}`);
        const e = p && evalua(d, p, stat, l, x, momio);
        if (e) partes.push(`modelo ${pct(e.prob)} (inflado)`);
        const m = p?.momios?.[stat];
        const casa = m && m.linea === l ? probCasa(m, x) : null;
        if (casa) partes.push(`casa ${pct(casa)} sin comisión`);
        const dec = momio && lado ? aDecimal(momio) : null;
        if (dec) partes.push(`${aAmericano(dec)} pide ${(100 / dec).toFixed(1)}%${e ? `; EV del modelo ${conSigno(Math.round(calcularEV(e.prob, dec) * 100))}%` : ''}`);
        salida.push(`${nombre}: ${partes.join('; ') || 'sin datos para evaluarlo'}.`);
      });
    } else salida.push(`No hay línea de ${statInfo(stat).nombre.toLowerCase()}: hace falta para evaluarlo.`);
  }
  const prom = STATS_PARTIDO.map((k) => `${statInfo(k).label} ${num(promedio(juegosCon({ juegos }, k).map((g) => g[k])))}`).join(', ');
  salida.push(`Últimos ${juegos.length} partidos que tiene la página (promedio ${prom}):`, ...juegos.map((g) => `${g.date} ${g.opp}: ${num(g.min)} min, ${num(g.pts)} pts, ${num(g.reb)} reb, ${num(g.ast)} ast, ${num(g.fg3m)} 3pm`));
  return salida.join('\n');
}

async function verMatchups({ stat, equipo, fecha }) {
  if (!STATS_PARTIDO.includes(stat)) throw new NoSePudo('Los matchups son de pts, reb, ast o fg3m.');
  const tabla = await tablaMatchups(stat);
  const equipos = equipo ? [exigeEquipo(equipo)] : partidosDe(await jornadaPara(fecha, () => true, true)).flatMap((m) => m.equipos);
  return [`${statInfo(stat).nombre} contra cada equipo, frente al promedio propio de cada jugador (positivo = matchup favorable). Partidos con ${MIN_MINUTOS}+ minutos desde diciembre:`,
    ...Object.entries(tabla).map(([g, t]) => `${g}: ${equipos.map((e) => t[e]).filter(Boolean).sort((a, b) => b.dif - a.dif).map((m) => `${m.eq} ${textoMatchup(m)}`).join('; ') || 'sin datos'}`),
  ].join('\n');
}

function resumen(lista) {
  const cerradas = lista.filter((a) => a.estado !== 'pendiente' && a.estado !== 'anulada');
  const cuenta = (e) => cerradas.filter((a) => a.estado === e).length;
  const apostado = cerradas.reduce((t, a) => t + unidadesDe(a), 0);
  const ganado = cerradas.reduce((t, a) => t + gananciaEnUnidades(a), 0);
  return `${cuenta('ganada')}-${cuenta('perdida')}${cuenta('cashout') ? ` y ${cuenta('cashout')} cashout` : ''}, ${conSigno(redondear(ganado))} u${apostado ? ` sobre ${redondear(apostado)} u apostadas (${conSigno(Math.round((ganado / apostado) * 100))}%)` : ''}, ${lista.filter((a) => a.estado === 'pendiente').length} pendientes`;
}

const textoApuesta = (a) => `${a.fecha} ${a.seleccion || construirSeleccion(a)}${a.equipo && a.rival ? ` [${a.equipo} vs ${a.rival}]` : ''} ${aAmericano(a.momioDecimal)}, ${redondear(unidadesDe(a))} u, ${a.casa || 'sin casa'}, ${a.estado}`;

function misApuestasTexto({ equipo, jugador, mercado, dias }) {
  exigeUsuario();
  let lista = misApuestas();
  if (equipo) { const e = exigeEquipo(equipo); lista = lista.filter((a) => a.equipo === e || (a.mercado === 'Total (O/U)' && a.rival === e)); }
  if (jugador) { const t = plano(jugador); lista = lista.filter((a) => plano(a.jugador).includes(t)); }
  if (mercado) lista = lista.filter((a) => a.mercado === mercado);
  if (dias > 0) { const desde = new Date(); desde.setDate(desde.getDate() - dias); lista = lista.filter((a) => a.fecha >= aISO(desde)); }
  if (!lista.length) return 'No hay apuestas registradas con ese filtro. Los parlays no se cuentan por equipo ni por jugador.';
  lista.sort((a, b) => b.fecha.localeCompare(a.fecha));
  const mercados = [...new Set(lista.map((a) => a.mercado))];
  return [`${lista.length} apuestas: ${resumen(lista)}.`,
    ...(mercados.length > 1 ? mercados.map((m) => `${m}: ${resumen(lista.filter((a) => a.mercado === m))}.`) : []),
    `Las ${Math.min(lista.length, 25)} más recientes:`, ...lista.slice(0, 25).map((a) => `- ${textoApuesta(a)}${esParlay(a) ? `: ${a.selecciones.map((s) => s.seleccion).join(' + ')}` : ''}`)].join('\n');
}

async function historialModelo() {
  const jugadas = (await top10()).flatMap((d) => d.jugadas);
  const cuenta = (l) => {
    const hechas = l.filter((j) => j.estado === 'ganada' || j.estado === 'perdida');
    if (!hechas.length) return 'sin resultados todavía';
    const g = hechas.filter((j) => j.estado === 'ganada');
    const u = g.reduce((t, j) => t + aDecimal(j.momio) - 1, 0) - (hechas.length - g.length);
    return `${g.length}-${hechas.length - g.length}, acertó ${pct(g.length / hechas.length)} y esperaba ${pct(promedio(hechas.map((j) => j.prob)))}, ${conSigno(redondear(u))} u a 1 u por jugada`;
  };
  const stats = [...new Set(jugadas.map((j) => j.stat))];
  return [`Top 10 del modelo: ${cuenta(jugadas)}. ${jugadas.filter((j) => !j.estado).length} por conocer.`,
    ...stats.map((s) => `${statInfo(s).nombre}: ${cuenta(jugadas.filter((j) => j.stat === s))}.`),
    ...['OVER', 'UNDER'].map((l) => `${l}: ${cuenta(jugadas.filter((j) => j.lado === l))}.`)].join('\n');
}

// =========================================================
// Anotar
// =========================================================
function exigeUsuario() {
  if (!almacen.usuario) throw new NoSePudo('La persona no ha entrado a su cuenta.');
}

/** Encuentra fecha y rival. Con rival y fecha a mano se acepta un partido que la página no tiene. */
async function partidoPara({ eq, rival, fecha }) {
  const r = rival ? exigeEquipo(rival) : null;
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new NoSePudo('La fecha va como AAAA-MM-DD.');
  try {
    const d = await jornadaPara(fecha, (x) => juega(x, eq), false);
    const p = d.players.find((x) => x.team === eq || x.opponent === eq);
    const suRival = p.team === eq ? p.opponent : p.team;
    if (!r || r === suRival) return { d, fecha: d.gameday, rival: suRival };
    if (!fecha) throw new NoSePudo(`En la página ${eq} juega contra ${suRival} el ${d.gameday}, no contra ${r}. Confirma el partido o da la fecha.`);
    throw new NoSePudo(`El ${fecha} ${eq} juega contra ${suRival}, no contra ${r}.`);
  } catch (err) {
    const cargada = fecha && (await jornadas()).includes(fecha);
    if (r && r !== eq && fecha && !cargada) return { d: null, fecha, rival: r };
    if (!(err instanceof NoSePudo)) throw err;
    throw new NoSePudo(`${err.message} Para anotarla hace falta rival y fecha.`);
  }
}

async function anotarApuesta(e) {
  exigeUsuario();
  const esProp = e.mercado === 'Prop de jugador';
  if (!esProp && !esMercadoEquipo(e.mercado)) throw new NoSePudo('Ese mercado no se anota desde aquí.');
  const decimal = aDecimal(e.momio);
  if (!decimal || decimal >= 1000) throw new NoSePudo(`El momio "${e.momio}" no es válido.`);
  const unidades = Number(e.unidades);
  if (!(unidades > 0)) throw new NoSePudo('Faltan las unidades.');
  if (esProp && !e.stat) throw new NoSePudo('Falta la estadística del prop.');
  const llevaLado = esProp || e.mercado.startsWith('Total');
  if (llevaLado && !['OVER', 'UNDER'].includes(e.lado)) throw new NoSePudo('Falta si es OVER o UNDER.');
  const linea = esProp && esSiNo(e.stat) ? LINEA_SI_NO : e.mercado === 'Moneyline' ? null : e.linea;
  if (e.mercado !== 'Moneyline' && !Number.isFinite(linea)) throw new NoSePudo('Falta la línea.');

  let eq;
  let jugador = null;
  if (esProp) {
    jugador = buscarJugador([...(await cargarHistoria()).values()], e.jugador);
    if (!jugador && !e.equipo) throw new NoSePudo(`"${e.jugador}" no está en los datos de la página. Verifica el nombre y da equipo, rival y fecha.`);
    eq = jugador?.team ?? exigeEquipo(e.equipo);
  } else eq = exigeEquipo(e.equipo);
  const { d, fecha, rival } = await partidoPara({ eq, rival: e.rival, fecha: e.fecha });
  const p = jugador && d?.players.find((x) => x.id === jugador.id);
  const m = p ? evaluarContraModelo({ jugadorProy: p, stat: e.stat, linea, decimal, lado: e.lado, margen: d.thresholds[e.stat] ?? 1 }) : null;
  const ev = calcularEV(m?.prob ?? null, decimal);
  const datos = {
    deporte: 'NBA', fecha, mercado: e.mercado, periodo: esProp ? null : PERIODOS.includes(e.periodo) ? e.periodo : 'Partido',
    stat: esProp ? e.stat : null, jugador: esProp ? jugador?.name ?? String(e.jugador).trim() : '', jugadorId: jugador?.id ?? null,
    equipo: eq, rival, lado: llevaLado ? e.lado : null, linea,
    momioDecimal: Math.round(decimal * 1000) / 1000,
    proyeccion: m?.proyeccion ?? null, probModelo: m ? Math.round(m.prob * 1000) / 1000 : null, segunModelo: m?.segunModelo ?? null,
    probManual: null, ev: ev === null ? null : Math.round(ev * 10000) / 10000,
    casa: CASAS.includes(e.casa) ? e.casa : leerPreferencias().casa ?? 'Otra',
    estado: 'pendiente', cobrado: null, ganancia: 0, notas: '', unidades, monto: unidades,
  };
  datos.seleccion = construirSeleccion(datos);
  const igual = misApuestas().find((a) => a.estado === 'pendiente' && a.fecha === fecha && a.seleccion === datos.seleccion);
  if (igual && !e.repetir) throw new NoSePudo(`Ya hay una igual pendiente: ${textoApuesta(igual)}. NO se anotó otra. Pregunta si quiere repetirla.`);
  const id = await guardarApuesta(datos);

  const c = d && partidoCasa(d, eq, rival);
  const enCasa = p?.momios?.[e.stat] ? `Playdoit tiene línea ${p.momios[e.stat].linea} (over ${conSigno(p.momios[e.stat].OVER ?? 's/d')}, under ${conSigno(p.momios[e.stat].UNDER ?? 's/d')}).` : c ? `Playdoit: ${textoLineas(d, eq, rival)}.` : '';
  return {
    texto: `Quedó anotada: ${textoApuesta(datos)}.${e.casa ? '' : ` La casa no la dijo; se puso ${datos.casa}.`}${m ? ` Modelo ${pct(m.prob)} (inflado).` : ''} ${enCasa}`,
    apuesta: { id, seleccion: datos.seleccion, fecha, equipo: eq, rival, momio: aAmericano(decimal), unidades, casa: datos.casa },
  };
}

export const deshacerApuesta = (id) => guardarApuesta({ activo: false }, id);

// =========================================================
// Entrada
// =========================================================
const CONSULTAS = {
  ver_jornada: { hacer: verJornada, aviso: 'Viendo los partidos' },
  analizar_partido: { hacer: analizarPartido, aviso: 'Revisando el partido' },
  analizar_jugador: { hacer: analizarJugador, aviso: 'Revisando al jugador' },
  ver_matchups: { hacer: verMatchups, aviso: 'Comparando matchups' },
  mis_apuestas: { hacer: misApuestasTexto, aviso: 'Revisando tus apuestas' },
  historial_modelo: { hacer: historialModelo, aviso: 'Revisando cómo le ha ido al modelo' },
  anotar_apuesta: { hacer: anotarApuesta, aviso: 'Anotando la apuesta' },
};
export const avisoDe = (nombre) => CONSULTAS[nombre]?.aviso ?? 'Pensando';

/** Corre una consulta. Nunca lanza: un error también es una respuesta para la IA. */
export async function consultar(nombre, entrada) {
  try {
    if (!CONSULTAS[nombre]) throw new NoSePudo(`No existe la consulta ${nombre}.`);
    const r = await CONSULTAS[nombre].hacer(entrada ?? {});
    return typeof r === 'string' ? { texto: r } : r;
  } catch (err) {
    if (!(err instanceof NoSePudo)) console.error(`Falló ${nombre}:`, err);
    return { texto: err instanceof NoSePudo ? err.message : `Falló la consulta: ${err.message}`, error: true };
  }
}
