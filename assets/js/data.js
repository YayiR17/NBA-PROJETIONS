/* Carga de datos y líneas guardadas.
   Esta capa valida lo que viene de data/ y no toca el DOM.
   El formato que espera está en data/SCHEMA.md. */

const Datos = (() => {
  const cargaJSON = async (ruta) => {
    const r = await fetch(`${ruta}?v=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`${ruta} respondió ${r.status}`);
    return r.json();
  };

  /** Revisa lo mínimo para que la página no falle a media pantalla. */
  const valida = (d, ruta) => {
    const falta = ['gameday', 'stats', 'players', 'thresholds'].filter((k) => !d[k]);
    if (falta.length) throw new Error(`${ruta} no trae: ${falta.join(', ')}`);
    if (!Array.isArray(d.stats) || !d.stats.length) throw new Error(`${ruta} trae "stats" vacío`);
    if (!Array.isArray(d.players) || !d.players.length) throw new Error(`${ruta} no trae jugadores`);
    if (d.schema_version !== 1) {
      console.warn(`${ruta} usa schema_version ${d.schema_version}; la página espera 1.`);
    }
    d.players.forEach((p, i) => {
      if (!p.id) p.id = (p.name || `jugador-${i}`).toLowerCase().replace(/[^a-z0-9]+/g, '-');
      p.proj = p.proj || {};
      p.lines = p.lines || {};
      p.blowout_risk = p.blowout_risk === 'high' ? 'high' : 'normal';
    });
    return d;
  };

  /** Mercados que se calculan aquí con lo que ya trae la jornada: rebotes + asistencias,
      doble doble y triple doble. No cambian las proyecciones ni los archivos de data/. */
  const MARGEN_RA = 1.5;
  const sumaCombinados = (d) => {
    const hay = (o, ks) => ks.every((k) => typeof o[k] === 'number');
    const redondeo = (n, dec) => Math.round(n * 10 ** dec) / 10 ** dec;
    d.players.forEach((p) => {
      const riesgo = p.blowout_risk === 'high';
      if (hay(p.proj, ['reb', 'ast'])) p.proj.ra ??= redondeo(p.proj.reb + p.proj.ast, 1);
      if (hay(p.proj, ['pts', 'reb', 'ast']) && typeof Apuesta !== 'undefined') {
        const { dd, td } = Apuesta.dobles(p.proj, riesgo);
        p.proj.dd ??= redondeo(dd, 4);
        p.proj.td ??= redondeo(td, 4);
      }
      (p.recent || []).forEach((g) => {
        if (hay(g, ['reb', 'ast'])) g.ra ??= g.reb + g.ast;
        if (!hay(g, ['pts', 'reb', 'ast'])) return;
        const dobles = ['pts', 'reb', 'ast'].filter((k) => g[k] >= 10).length;
        g.dd ??= dobles >= 2 ? 1 : 0;
        g.td ??= dobles >= 3 ? 1 : 0;
      });
    });
    if (!d.stats.includes('ra') && d.players.some((p) => p.proj.ra !== undefined)) d.stats.push('ra');
    d.thresholds.ra ??= MARGEN_RA;
    // Aparte de "stats": no llevan línea ni margen, solo sí o no
    d.siNo = ['dd', 'td'].filter((k) => d.players.some((p) => p.proj[k] !== undefined));
    return d;
  };

  /** Suma lo que leyó scripts/lineas_playdoit.js. Si ese día no hay lectura, la jornada queda igual.
      Una línea que ya venga en la jornada gana, y entonces no se le pone el momio de otra línea. */
  const sumaCasa = async (d) => {
    let c;
    try { c = await cargaJSON(`data/playdoit/${d.gameday}.json`); } catch { return d; }
    if (c?.schema_version !== 1) return d;
    d.casa = { nombre: c.casa, leido: c.leido, partidos: c.partidos || [] };
    d.players.forEach((p) => {
      const suyas = c.jugadores?.[p.id];
      if (suyas?.team !== p.team) return;
      p.momios = {};
      Object.entries(suyas.lines).forEach(([k, l]) => {
        p.lines[k] ??= l.linea;
        if (p.lines[k] === l.linea) p.momios[k] = { linea: l.linea, OVER: l.over, UNDER: l.under };
      });
    });
    return d;
  };

  /** Suma los puntos proyectados por equipo (scripts/equipos.py). Si ese día no hay archivo, la jornada queda igual. */
  const sumaEquipos = async (d) => {
    try {
      const e = await cargaJSON(`data/equipos/${d.gameday}.json`);
      if (e?.schema_version === 1) d.marcadores = e;
    } catch { /* ese día no se proyectó */ }
    return d;
  };

  return {
    /** Lista de jornadas disponibles. Si no hay index.json, devuelve vacío. */
    async jornadas() {
      try {
        const i = await cargaJSON('data/index.json');
        return Array.isArray(i.gamedays) ? i.gamedays : [];
      } catch {
        return [];
      }
    },

    async jornada(fecha) {
      const ruta = `data/${fecha}.json`;
      return sumaEquipos(await sumaCasa(sumaCombinados(valida(await cargaJSON(ruta), ruta))));
    },

    /** Líneas que el usuario escribió, por jornada y en este navegador. */
    lineas: {
      llave: (fecha) => `nba_lines_${fecha}`,
      leer(fecha) {
        try {
          return JSON.parse(localStorage.getItem(this.llave(fecha)) || '{}');
        } catch {
          return {};
        }
      },
      guardar(fecha, valores) {
        try {
          localStorage.setItem(this.llave(fecha), JSON.stringify(valores));
        } catch {
          /* modo privado o sin espacio: las líneas solo viven en memoria */
        }
      },
    },
  };
})();
