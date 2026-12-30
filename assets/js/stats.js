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
  ra:   { label: 'R+A',  nombre: 'Rebotes + asistencias', color: '#14b8a6' },
  dd:   { label: 'DD',   nombre: 'Doble doble',        color: '#e879f9', siNo: true },
  td:   { label: 'TD',   nombre: 'Triple doble',       color: '#c084fc', siNo: true },
};

const COLOR_RESERVA = '#8d97b5';

/* Mercados de sí o no (doble doble, triple doble). Por dentro se guardan como
   OVER / UNDER de 0.5, igual que los demás: OVER = SÍ, UNDER = NO. Su "proyección"
   es la probabilidad de que pase, de 0 a 1. */
const LINEA_SI_NO = 0.5;
const esSiNo = (clave) => !!CATALOGO_STATS[clave]?.siNo;
const nombreLado = (clave, lado) => (esSiNo(clave) ? { OVER: 'SÍ', UNDER: 'NO' }[lado] ?? lado : lado);
/** 0.423 -> "42%". Lo que no llega a 1% o pasa de 99% no se redondea a 0 ni a 100. */
const enPorciento = (p) => (p < 0.01 ? '<1%' : p > 0.99 ? '>99%' : `${Math.round(p * 100)}%`);

const statInfo = (clave) =>
  CATALOGO_STATS[clave] || { label: clave.toUpperCase(), nombre: clave.toUpperCase(), color: COLOR_RESERVA };
