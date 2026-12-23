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
      return sumaCasa(valida(await cargaJSON(ruta), ruta));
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
