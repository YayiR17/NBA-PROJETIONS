/* Mi registro del mes, dentro de la página de proyecciones. Dueño: Edgardo.
   Calendario con la ganancia o pérdida de cada día (en unidades), el profit
   del mes y las apuestas del día, que se pueden liquidar aquí mismo.
   El análisis completo sigue en apuestas.html. */

import {
  almacen, alCambiar, misApuestas, guardarApuesta, aAmericano,
  unidadesDe, gananciaEnUnidades, formatoUnidades, porcentaje, aISO, hoyISO, fechaCorta, escapar,
} from './almacen.js';
import { esParlay, pintarSelecciones, cambiosPorEstado } from './parlay.js';

const ESTADOS_RAPIDOS = ['pendiente', 'ganada', 'perdida', 'anulada'];
const caja = document.getElementById('mi-mes');
const vista = { mes: new Date(new Date().getFullYear(), new Date().getMonth(), 1), dia: null };

const signo = (n) => (n > 0 ? 'pos-txt' : n < 0 ? 'neg-txt' : 'dim');
const compacto = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n * 10) / 10)}u`;

function resumir(lista) {
  const r = { liquidadas: 0, ganadas: 0, perdidas: 0, pendientes: 0, apostado: 0, ganancia: 0 };
  lista.forEach((a) => {
    if (a.estado === 'pendiente') { r.pendientes += 1; return; }
    if (a.estado === 'anulada') return;
    r.liquidadas += 1;
    r.apostado += unidadesDe(a);
    r.ganancia += gananciaEnUnidades(a);
    if (a.estado === 'ganada') r.ganadas += 1;
    if (a.estado === 'perdida') r.perdidas += 1;
  });
  return r;
}

function pintar() {
  if (!caja) return;
  if (!almacen.listo) { caja.innerHTML = '<h2>Mi registro</h2><p class="dim">Cargando…</p>'; return; }
  if (!almacen.usuario) {
    caja.innerHTML = '<h2>Mi registro</h2><p class="dim">Registra tu primera apuesta con el botón Apostar de cualquier jugador y aquí verás tu mes.</p>';
    return;
  }
  const m = vista.mes;
  const prefijo = aISO(m).slice(0, 7);
  const delMes = misApuestas().filter((a) => a.fecha?.startsWith(prefijo));
  const porDia = {};
  delMes.forEach((a) => { (porDia[a.fecha] ??= []).push(a); });
  const r = resumir(delMes);
  const diasEnMes = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const nombreMes = `${m.toLocaleDateString('es-MX', { month: 'long' })} ${m.getFullYear()}`;

  const celdas = [];
  for (let i = 0; i < m.getDay(); i++) celdas.push('<div></div>');
  for (let d = 1; d <= diasEnMes; d++) {
    const iso = aISO(new Date(m.getFullYear(), m.getMonth(), d));
    const x = porDia[iso] ? resumir(porDia[iso]) : null;
    const clase = x?.liquidadas ? (x.ganancia > 0 ? 'win' : x.ganancia < 0 ? 'loss' : 'flat') : '';
    celdas.push(`
      <button class="cal-day ${clase} ${iso === hoyISO() ? 'today' : ''} ${vista.dia === iso ? 'sel' : ''}" data-mdia="${iso}" aria-label="${fechaCorta(iso)}">
        <span class="n">${d}</span>
        ${x?.liquidadas ? `<span class="amt ${signo(x.ganancia)}">${compacto(x.ganancia)}</span><span class="rec">${x.ganadas}-${x.perdidas}</span>` : ''}
        ${x?.pendientes ? `<span class="pend">${x.pendientes}⏳</span>` : ''}
      </button>`);
  }

  const delDia = vista.dia ? (porDia[vista.dia] || []) : [];
  caja.innerHTML = `
    <div class="cal-head">
      <div class="cal-nav">
        <button class="btn btn-sm" data-mmes="-1" aria-label="Mes anterior">‹</button>
        <h2>${nombreMes}</h2>
        <button class="btn btn-sm" data-mmes="1" aria-label="Mes siguiente">›</button>
      </div>
      <a class="btn btn-sm" href="apuestas.html">Análisis completo</a>
    </div>
    <div class="mes-resumen">
      <div><span class="dim small">Profit del mes</span><b class="${signo(r.ganancia)}">${formatoUnidades(r.ganancia, true)}</b></div>
      <div><span class="dim small">Récord</span><b>${r.ganadas}-${r.perdidas}</b></div>
      <div><span class="dim small">ROI</span><b class="${signo(r.ganancia)}">${r.apostado ? porcentaje(r.ganancia / r.apostado) : '—'}</b></div>
      <div><span class="dim small">Por liquidar</span><b style="color:${r.pendientes ? 'var(--yellow)' : 'inherit'}">${r.pendientes}</b></div>
    </div>
    <div class="cal-grid">${['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}</div>
    <div class="cal-grid">${celdas.join('')}</div>
    ${vista.dia ? pintarDia(delDia) : '<p class="hint">Toca un día para ver sus apuestas y marcar si ganaron o perdieron.</p>'}`;
}

function pintarDia(lista) {
  const g = resumir(lista).ganancia;
  if (!lista.length) return `<p class="hint">${fechaCorta(vista.dia)}: sin apuestas.</p>`;
  return `
    <h3 class="mes-dia">${fechaCorta(vista.dia)} · <span class="${signo(g)}">${formatoUnidades(g, true)}</span></h3>
    <div class="scroll-x"><table>
      <thead><tr><th class="plain">Apuesta</th><th class="plain">Momio</th><th class="plain">Unidades</th><th class="plain">Resultado</th><th class="plain">P&amp;L</th></tr></thead>
      <tbody>${lista.map((a) => {
        const ga = gananciaEnUnidades(a);
        const editable = ESTADOS_RAPIDOS.includes(a.estado);
        return `<tr>
          <td>${esParlay(a) ? `<div class="name">Parlay de ${a.selecciones.length}</div>${pintarSelecciones(a, true)}` : `<div class="name">${escapar(a.seleccion)}</div>`}<div class="sub-line">${escapar(a.casa)}${a.equipo ? ` · ${escapar(a.equipo)}${a.rival ? ` vs ${escapar(a.rival)}` : ''}` : ''}</div></td>
          <td>${aAmericano(a.momioDecimal)}</td>
          <td>${formatoUnidades(unidadesDe(a))}</td>
          <td>${editable
            ? `<select data-mestado="${escapar(a.id)}" aria-label="Resultado">${ESTADOS_RAPIDOS.map((e) => `<option ${e === a.estado ? 'selected' : ''}>${e}</option>`).join('')}</select>`
            : escapar(a.estado)}</td>
          <td class="${signo(ga)}" style="font-weight:700">${formatoUnidades(ga, true)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
}

caja?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mdia],[data-mmes]');
  if (!b) return;
  if (b.dataset.mmes) {
    vista.mes = new Date(vista.mes.getFullYear(), vista.mes.getMonth() + Number(b.dataset.mmes), 1);
    vista.dia = null;
  } else {
    vista.dia = vista.dia === b.dataset.mdia ? null : b.dataset.mdia;
  }
  pintar();
});

caja?.addEventListener('change', async (e) => {
  const id = e.target.dataset.mestado;
  if (!id) return;
  const a = almacen.apuestas.find((x) => x.id === id);
  if (!a) return;
  const estado = e.target.value;
  try {
    await guardarApuesta(cambiosPorEstado(a, estado), id);
  } catch (err) {
    console.error('No se pudo guardar el resultado:', err);
    pintar();
  }
});

alCambiar(pintar);
pintar();
