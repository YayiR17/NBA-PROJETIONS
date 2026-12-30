/* Curva del profit acumulado de un mes, en SVG. Dueño: Edgardo.
   La usa registro.js en la portada de Mis apuestas. El color sale de currentColor. */

import { formatoUnidades, fechaCorta, escapar } from './almacen.js';

const ARRIBA = 26, ABAJO = 28, LADO = 8;

/** puntos: [{ dia, iso, ganancia, acumulado, record }] en orden; dias: los que tiene el mes.
    alElegir(iso) se llama al tocar un día. Los mismos datos están en el calendario. */
export function pintarCurva(caja, puntos, dias, alElegir) {
  const ancho = caja.clientWidth, alto = caja.clientHeight;
  const valores = [0, ...puntos.map((p) => p.acumulado)];
  const max = Math.max(...valores), min = Math.min(...valores);
  const x = (d) => LADO + (d / dias) * (ancho - 2 * LADO);
  const y = (v) => ARRIBA + ((max - v) / (max - min || 1)) * (alto - ARRIBA - ABAJO);
  const linea = [`${x(0)},${y(0)}`, ...puntos.map((p) => `${x(p.dia)},${y(p.acumulado)}`)];
  const ultimo = puntos[puntos.length - 1];

  // Solo se rotulan el punto más alto y el más bajo; el final ya es el número grande
  const rotulo = (p, dy) => {
    const ancla = x(p.dia) < 45 ? 'start' : x(p.dia) > ancho - 45 ? 'end' : 'middle';
    return `<text x="${x(p.dia)}" y="${y(p.acumulado) + dy}" text-anchor="${ancla}">${formatoUnidades(p.acumulado, true)}</text>`;
  };
  const alta = puntos.find((p) => p.acumulado === max);
  const baja = puntos.find((p) => p.acumulado === min);

  caja.innerHTML = `
    <svg width="${ancho}" height="${alto}" role="img" aria-label="Profit acumulado día por día: termina en ${formatoUnidades(ultimo.acumulado, true)}. El detalle está en el calendario.">
      <polygon class="cu-area" points="${linea.join(' ')} ${x(ultimo.dia)},${y(0)}"/>
      <line class="cu-cero" x1="${LADO}" x2="${ancho - LADO}" y1="${y(0)}" y2="${y(0)}"/>
      <polyline class="cu-linea" points="${linea.join(' ')}"/>
      <line class="cu-guia" y1="${ARRIBA - 6}" y2="${alto - ABAJO}" hidden/>
      <circle class="cu-punto" cx="${x(ultimo.dia)}" cy="${y(ultimo.acumulado)}" r="5"/>
      ${alta && alta !== ultimo ? rotulo(alta, -10) : ''}
      ${baja && baja !== ultimo ? rotulo(baja, 18) : ''}
      ${[1, 10, 20, dias].map((d) => `<text class="cu-dia" x="${x(d)}" y="${alto - 6}" text-anchor="${d === 1 ? 'start' : d === dias ? 'end' : 'middle'}">${d}</text>`).join('')}
    </svg>
    <div class="cu-dato" hidden></div>`;

  const guia = caja.querySelector('.cu-guia');
  const punto = caja.querySelector('.cu-punto');
  const dato = caja.querySelector('.cu-dato');
  const cercano = (e) => {
    const px = e.clientX - caja.getBoundingClientRect().left;
    return puntos.reduce((m, p) => (Math.abs(x(p.dia) - px) < Math.abs(x(m.dia) - px) ? p : m));
  };
  const mover = (p) => {
    punto.setAttribute('cx', x(p.dia));
    punto.setAttribute('cy', y(p.acumulado));
  };
  caja.onpointermove = (e) => {
    const p = cercano(e);
    mover(p);
    guia.setAttribute('x1', x(p.dia));
    guia.setAttribute('x2', x(p.dia));
    guia.removeAttribute('hidden');
    dato.hidden = false;
    dato.innerHTML = `<b>${formatoUnidades(p.acumulado, true)}</b><span>${fechaCorta(p.iso)}</span><span>ese día ${formatoUnidades(p.ganancia, true)} (${escapar(p.record)})</span>`;
    const w = dato.offsetWidth;
    dato.style.left = `${x(p.dia) + 12 + w > ancho ? Math.max(0, x(p.dia) - 12 - w) : x(p.dia) + 12}px`;
  };
  caja.onpointerleave = () => { mover(ultimo); guia.setAttribute('hidden', ''); dato.hidden = true; };
  caja.onclick = (e) => alElegir(cercano(e).iso);
}
