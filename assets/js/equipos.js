/* Catálogo de equipos NBA y partidos de cada jornada. Dueño: Edgardo.
   Los partidos y las plantillas salen del JSON de la jornada: cada jugador
   trae "team" y "opponent", así que no hace falta otra fuente de datos. */

const EQUIPOS_NBA = {
  ATL: 'Atlanta Hawks',          BKN: 'Brooklyn Nets',          BOS: 'Boston Celtics',
  CHA: 'Charlotte Hornets',      CHI: 'Chicago Bulls',          CLE: 'Cleveland Cavaliers',
  DAL: 'Dallas Mavericks',       DEN: 'Denver Nuggets',         DET: 'Detroit Pistons',
  GSW: 'Golden State Warriors',  HOU: 'Houston Rockets',        IND: 'Indiana Pacers',
  LAC: 'LA Clippers',            LAL: 'Los Angeles Lakers',     MEM: 'Memphis Grizzlies',
  MIA: 'Miami Heat',             MIL: 'Milwaukee Bucks',        MIN: 'Minnesota Timberwolves',
  NOP: 'New Orleans Pelicans',   NYK: 'New York Knicks',        OKC: 'Oklahoma City Thunder',
  ORL: 'Orlando Magic',          PHI: 'Philadelphia 76ers',     PHX: 'Phoenix Suns',
  POR: 'Portland Trail Blazers', SAC: 'Sacramento Kings',       SAS: 'San Antonio Spurs',
  TOR: 'Toronto Raptors',        UTA: 'Utah Jazz',              WAS: 'Washington Wizards',
};

/* Colores de cada equipo: [principal, secundario]. Se usan para pintar los paneles. */
const COLORES_NBA = {
  ATL: ['#E03A3E', '#FDB927'], BKN: ['#111111', '#A1A1A4'], BOS: ['#007A33', '#BA9653'],
  CHA: ['#1D1160', '#00788C'], CHI: ['#CE1141', '#111111'], CLE: ['#860038', '#FDBB30'],
  DAL: ['#00538C', '#B8C4CA'], DEN: ['#0E2240', '#FEC524'], DET: ['#C8102E', '#1D42BA'],
  GSW: ['#1D428A', '#FFC72C'], HOU: ['#CE1141', '#111111'], IND: ['#002D62', '#FDBB30'],
  LAC: ['#C8102E', '#1D428A'], LAL: ['#552583', '#FDB927'], MEM: ['#5D76A9', '#12173F'],
  MIA: ['#98002E', '#F9A01B'], MIL: ['#00471B', '#EEE1C6'], MIN: ['#0C2340', '#78BE20'],
  NOP: ['#0C2340', '#C8102E'], NYK: ['#006BB6', '#F58426'], OKC: ['#007AC1', '#EF3B24'],
  ORL: ['#0077C0', '#C4CED4'], PHI: ['#006BB6', '#ED174C'], PHX: ['#1D1160', '#E56020'],
  POR: ['#E03A3E', '#111111'], SAC: ['#5A2D81', '#63727A'], SAS: ['#1A1A1A', '#C4CED4'],
  TOR: ['#CE1141', '#111111'], UTA: ['#002B5C', '#F9A01B'], WAS: ['#002B5C', '#E31837'],
};
const coloresEquipo = (abrev) => COLORES_NBA[abrev] || ['#334155', '#94a3b8'];

/** Camiseta con los colores del equipo: iniciales en chico, apellido y equipo en grande.
    Es un dibujo propio; no intenta retratar al jugador. */
function camiseta(p, grande = false) {
  const limpio = (t) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const [c1, c2] = coloresEquipo(p.team);
  const [nombre = '', ...resto] = String(p.name || '').replace(/ (Jr\.?|Sr\.?|I{2,3}|IV)$/, '').split(' ');
  const apellido = resto.join(' ') || nombre;
  const iniciales = /^[A-Z]{2}$/.test(nombre) ? nombre : (nombre[0] || '') + (resto.length ? resto[resto.length - 1][0] : '');
  const largo = Math.min(9, 78 / Math.max(apellido.length, 1));
  const letras = grande
    ? `<text x="50" y="50" font-size="${largo.toFixed(1)}" letter-spacing=".3">${limpio(apellido.toUpperCase())}</text><text x="50" y="82" font-size="28">${limpio(p.team || '')}</text>`
    : `<text x="50" y="77" font-size="35">${limpio(iniciales.toUpperCase())}</text>`;
  return `<svg class="camiseta" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M27 4H39C40 25 60 25 61 4H73C73 26 78 35 91 40V97H9V40C22 35 27 26 27 4Z" fill="${c1}"/>
    <g fill="none" stroke-width="3.5"><g stroke="#fff"><path d="M36 4C37 30 63 30 64 4"/><path d="M30 4C30 29 24 38 9 43.500"/><path d="M70 4C70 29 76 38 91 43.500"/></g>
    <g stroke="${c2}"><path d="M39.500 4C41 25 59 25 60.500 4"/><path d="M27 4C27 26 22 35 9 40"/><path d="M73 4C73 26 78 35 91 40"/></g></g>
    <g fill="#fff" text-anchor="middle" font-weight="700">${letras}</g></svg>`;
}

/** Retrato del jugador si ya hay archivo (retratos.js); si no, su camiseta. */
const imagenJugador = (p, grande = false) => (RETRATOS.has(p.id)
  ? `<img class="camiseta retrato" src="assets/img/jugadores/${p.id}.webp" alt="" loading="lazy">`
  : camiseta(p, grande));

const nombreEquipo = (abrev) => EQUIPOS_NBA[abrev] || abrev || '';
/** Nombre corto: "Lakers", "Trail Blazers". */
const apodoEquipo = (abrev) => {
  const n = nombreEquipo(abrev);
  return ['Trail Blazers'].find((x) => n.endsWith(x)) || n.split(' ').slice(-1)[0];
};

/** Partidos de una jornada: [{ id: 'BOS-TOR', equipos: ['BOS', 'TOR'], jugadores: n }],
    en orden alfabético. El id no supone quién es local (el JSON no lo dice). */
function partidosDe(datos) {
  const mapa = new Map();
  (datos?.players || []).forEach((p) => {
    if (!p.team || !p.opponent) return;
    const equipos = [p.team, p.opponent].sort();
    const id = equipos.join('-');
    if (!mapa.has(id)) mapa.set(id, { id, equipos, jugadores: 0 });
    mapa.get(id).jugadores += 1;
  });
  return [...mapa.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Id del partido de un jugador o de una pareja de equipos. */
const idPartido = (a, b) => [a, b].sort().join('-');

/** Plantilla de un equipo en la jornada (solo jugadores con proyección). */
const plantillaDe = (datos, equipo) => (datos?.players || []).filter((p) => p.team === equipo);
