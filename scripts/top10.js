/* Arma data/top10.json: las 10 mejores jugadas del modelo por día y cómo salieron.

     node scripts/top10.js                      escribe data/top10.json
     node scripts/top10.js _sitio/data/top10.json   lo escribe en otro lado (Netlify)

   - Un día entra cuando hay jornada (data/AAAA-MM-DD.json) y líneas de Playdoit
     (data/playdoit/AAAA-MM-DD.json). Las reglas son las de assets/js/betting.js.
   - Las jugadas de un día que ya está en data/top10.json NO se recalculan: así el
     historial es lo que se dijo antes del partido, aunque después cambien las
     reglas, la proyección o las líneas.
   - El resultado sale del campo "recent" de las jornadas siguientes, o sea que
     llega cuando el jugador vuelve a aparecer en una jornada. */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = path.resolve(__dirname, '..');
const GUARDADO = path.join(RAIZ, 'data', 'top10.json');
const MAX = 10;
const PROB_MINIMA = 0.55; // la misma que pide betting.js para recomendar

const lee = (...ruta) => JSON.parse(fs.readFileSync(path.join(RAIZ, ...ruta), 'utf8'));
const redondeo = (n, d) => Math.round(n * 10 ** d) / 10 ** d;

/* betting.js y stats.js son scripts de navegador: se cargan aquí tal cual para no
   tener dos copias de la regla. */
const pagina = vm.createContext({});
['stats.js', 'betting.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(RAIZ, 'assets', 'js', f), 'utf8'), pagina));
const Apuesta = vm.runInContext('Apuesta', pagina);

const aDecimal = (momio) => 1 + Apuesta.ganancia(momio) / 100;

/** Las jugadas que el modelo recomienda, de mayor a menor EV y una por jugador. */
function jugadasDelDia(jornada, casa) {
  const todas = jornada.players.flatMap((p) => {
    const suyas = casa.jugadores?.[p.id];
    if (suyas?.team !== p.team) return [];
    return Object.entries(suyas.lines).flatMap(([stat, l]) => {
      const proyeccion = p.proj?.[stat];
      if (typeof proyeccion !== 'number' || !l.over || !l.under) return [];
      const margen = jornada.thresholds[stat] ?? 1;
      const { lado } = Apuesta.regla(proyeccion, l.linea, margen);
      if (lado === 'NO BET') return [];
      const momio = lado === 'OVER' ? l.over : l.under;
      const r = Apuesta.evalua({
        proyeccion, linea: l.linea, momio, margen, clave: stat, riesgoAlto: p.blowout_risk === 'high', b2b: !!p.b2b,
      });
      if (r.ev <= 0 || r.prob < PROB_MINIMA) return [];
      // Probabilidad que da la casa a ese lado, ya sin su comisión
      const [deEste, deOtro] = [momio, lado === 'OVER' ? l.under : l.over].map((m) => 1 / aDecimal(m));
      return [{
        id: p.id, nombre: p.name, equipo: p.team, rival: p.opponent, stat, lado, linea: l.linea, momio,
        momios: { OVER: l.over, UNDER: l.under }, proyeccion, margen, riesgo: p.blowout_risk ?? null, b2b: !!p.b2b,
        prob: redondeo(r.prob, 3), probCasa: redondeo(deEste / (deEste + deOtro), 3), ev: redondeo(r.ev / 100, 3),
      }];
    });
  }).sort((a, b) => b.ev - a.ev);
  const vistos = new Set();
  return todas.filter((j) => !vistos.has(j.id) && vistos.add(j.id)).slice(0, MAX);
}

/** Resultado de una jugada, o {} si todavía no se sabe. */
function resultado(j, fecha, posteriores) {
  for (const d of posteriores) {
    const juego = d.players.find((p) => p.id === j.id)?.recent?.find((g) => g.date === fecha);
    if (typeof juego?.[j.stat] !== 'number') continue;
    const real = juego[j.stat];
    if (real === j.linea) return { real, estado: 'anulada' };
    return { real, estado: (real > j.linea) === (j.lado === 'OVER') ? 'ganada' : 'perdida' };
  }
  // No jugó: ya hay partidos suyos de antes, no el de ese día, y sí el de un compañero
  const reaparece = posteriores.some((d) => {
    const suyos = d.players.find((p) => p.id === j.id)?.recent;
    return suyos?.some((g) => g.date < fecha)
      && d.players.some((p) => p.team === j.equipo && p.recent?.some((g) => g.date === fecha));
  });
  return reaparece ? { real: null, estado: 'anulada' } : {};
}

function arma() {
  const guardado = fs.existsSync(GUARDADO) ? lee('data', 'top10.json').dias : [];
  const jornadas = [...lee('data', 'index.json').gamedays].sort();
  const datos = Object.fromEntries(jornadas.map((f) => [f, lee('data', `${f}.json`)]));
  const dias = [];
  for (const fecha of jornadas) {
    const previo = guardado.find((d) => d.fecha === fecha);
    const conLineas = fs.existsSync(path.join(RAIZ, 'data', 'playdoit', `${fecha}.json`));
    if (!previo && !conLineas) continue;
    const casa = previo ? null : lee('data', 'playdoit', `${fecha}.json`);
    const dia = previo ?? { fecha, casa: casa.casa, leido: casa.leido, jugadas: jugadasDelDia(datos[fecha], casa) };
    const posteriores = jornadas.filter((f) => f > fecha).map((f) => datos[f]);
    dias.push({
      ...dia,
      jugadas: dia.jugadas.map(({ real, estado, ...j }) => ({ ...j, ...(estado ? { real, estado } : resultado(j, fecha, posteriores)) })),
    });
  }
  return { schema_version: 1, dias: dias.reverse() };
}

if (require.main === module) {
  const destino = process.argv[2] ? path.resolve(process.argv[2]) : GUARDADO;
  const salida = arma();
  fs.writeFileSync(destino, `${JSON.stringify(salida, null, 1)}\n`);
  salida.dias.forEach((d) => console.log(d.fecha, `${d.jugadas.length} jugadas,`, `${d.jugadas.filter((j) => j.estado).length} con resultado`));
}

module.exports = { jugadasDelDia, resultado };
