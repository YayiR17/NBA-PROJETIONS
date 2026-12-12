/* Catálogo de estadísticas: etiqueta, nombre largo y color de cada clave.
   Agregar una estadística nueva es agregar una entrada aquí.
   Una clave que no esté en este catálogo igual funciona: se muestra en
   mayúsculas con el color de reserva. */

const CATALOGO_STATS = {
  pts:  { label: 'PTS',  nombre: 'Puntos',             color: '#ff7a1a' },
  reb:  { label: 'REB',  nombre: 'Rebotes',            color: '#19e3a0' },
  ast:  { label: 'AST',  nombre: 'Asistencias',        color: '#2f7bff' },
  stl:  { label: 'STL',  nombre: 'Robos',              color: '#a855f7' },
  blk:  { label: 'BLK',  nombre: 'Bloqueos',           color: '#22d3ee' },
  tov:  { label: 'TOV',  nombre: 'Pérdidas',           color: '#ff4d6d' },
  fg3m: { label: '3PM',  nombre: 'Triples',            color: '#fbbf24' },
  pra:  { label: 'PRA',  nombre: 'Puntos + rebotes + asistencias', color: '#f472b6' },
  pr:   { label: 'PR',   nombre: 'Puntos + rebotes',   color: '#34d399' },
  pa:   { label: 'PA',   nombre: 'Puntos + asistencias', color: '#60a5fa' },
};

const COLOR_RESERVA = '#8d97b5';

const statInfo = (clave) =>
  CATALOGO_STATS[clave] || { label: clave.toUpperCase(), nombre: clave.toUpperCase(), color: COLOR_RESERVA };
