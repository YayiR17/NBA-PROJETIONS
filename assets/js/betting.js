/* Lógica de apuesta. Sin DOM: recibe números y devuelve un veredicto.
   Es la parte que conviene discutir entre los dos antes de cambiarla,
   porque de aquí sale la recomendación. */

const Apuesta = (() => {
  /** Normal acumulada, aproximación de Zelen & Severo. */
  const cdf = (z) => {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const d = 0.3989423 * Math.exp((-z * z) / 2);
    const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    return z > 0 ? 1 - p : p;
  };

  /** Ganancia por cada 100 apostados, a partir de un momio americano. */
  const ganancia = (momio) => (momio < 0 ? (100 * 100) / Math.abs(momio) : momio);

  /** Dispersión supuesta de cada mercado. Más riesgo de blowout, más varianza. */
  const desviacion = (clave, media, riesgoAlto) => {
    const factor = { pts: 0.28, reb: 0.34, ast: 0.40, stl: 0.60, blk: 0.65, tov: 0.55, fg3m: 0.55 }[clave] ?? 0.35;
    const piso = { pts: 2, reb: 1.4, ast: 1.2, stl: 0.7, blk: 0.7, tov: 0.7, fg3m: 0.8 }[clave] ?? 1;
    return Math.max(piso, media * factor) * (riesgoAlto ? 1.15 : 1);
  };

  /** La regla del Excel: diferencia contra la línea, con margen por mercado. */
  const regla = (proyeccion, linea, margen) => {
    const d = proyeccion - linea;
    return { dif: d, lado: d > margen ? 'OVER' : d < -margen ? 'UNDER' : 'NO BET' };
  };

  /**
   * Evalúa una apuesta.
   * @returns {{dif:number, lado:string, prob:number, ev:number, veredicto:string, color:string, texto:string}}
   */
  const evalua = ({ proyeccion, linea, momio, margen, clave, riesgoAlto = false, b2b = false }) => {
    const { dif, lado } = regla(proyeccion, linea, margen);
    const sd = desviacion(clave, proyeccion, riesgoAlto);
    const pOver = 1 - cdf((linea - proyeccion) / sd);
    const elegido = lado === 'NO BET' ? (pOver >= 0.5 ? 'OVER' : 'UNDER') : lado;
    const prob = elegido === 'OVER' ? pOver : 1 - pOver;
    const pf = ganancia(momio);
    const ev = prob * pf - (1 - prob) * 100;
    const etiqueta = statInfo(clave).label;

    let veredicto, color, texto;
    if (lado === 'NO BET') {
      veredicto = 'No apostar';
      color = 'var(--red)';
      texto = `La diferencia (${dif >= 0 ? '+' : ''}${dif.toFixed(1)}) cabe dentro del margen de ±${margen} que usamos para ${etiqueta}.`;
    } else if (ev > 0 && prob >= 0.55) {
      if (lado === 'OVER' && riesgoAlto) {
        veredicto = 'Con cautela';
        color = 'var(--orange)';
        texto = 'La regla marca OVER, pero el partido tiene riesgo alto de blowout y los minutos pueden recortarse.';
      } else if (lado === 'OVER' && b2b) {
        veredicto = 'Con cautela';
        color = 'var(--orange)';
        texto = 'La regla marca OVER, pero es el segundo partido en días seguidos.';
      } else {
        veredicto = 'Sí es recomendable';
        color = 'var(--green)';
        texto = `La regla marca ${lado} y el momio deja valor esperado positivo.`;
      }
    } else if (ev > 0) {
      veredicto = 'Marginal';
      color = 'var(--orange)';
      texto = `La regla marca ${lado}, pero la ventaja es chica. Considera apostar poco o dejarlo pasar.`;
    } else {
      veredicto = 'No apostar';
      color = 'var(--red)';
      texto = `La regla marca ${lado}, pero el momio no compensa la probabilidad estimada.`;
    }
    return { dif, lado: elegido, prob, ev, veredicto, color, texto };
  };

  /**
   * Probabilidad de doble doble y triple doble, a partir de las proyecciones de
   * puntos, rebotes y asistencias. Cada una se toma por separado y con 30% más de
   * dispersión que en su mercado: contra 841 resultados reales (nov y dic 2026) así
   * salió la probabilidad más pegada a lo que pasó. No cuenta robos ni bloqueos.
   */
  const dobles = (proj, riesgoAlto = false) => {
    const [a, b, c] = ['pts', 'reb', 'ast'].map((k) => 1 - cdf((10 - proj[k]) / (1.3 * desviacion(k, proj[k], riesgoAlto))));
    const td = a * b * c;
    return { dd: a * b + a * c + b * c - 2 * td, td };
  };

  return { evalua, regla, ganancia, dobles };
})();
