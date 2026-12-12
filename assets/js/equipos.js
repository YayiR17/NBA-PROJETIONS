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

const nombreEquipo = (abrev) => EQUIPOS_NBA[abrev] || abrev || '';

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
