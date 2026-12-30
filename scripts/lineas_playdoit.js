/* Lector de líneas de Playdoit. Se pega en la consola de
   https://www.playdoit.mx/#page=championship&championshipIds=2980 (NBA), sin
   iniciar sesión. Solo lee: nunca toca un momio, porque eso lo agrega al boleto.
   Antes, pestaña recién cargada y ventana de 1280x5000: si no, faltan partidos.
   Uso:
     await LectorPlaydoit.partidos('22/12')           empieza una lectura: partidos de ese día sin comenzar
     await LectorPlaydoit.jugadores('DAL Mavericks')  líneas por jugador, un partido por llamada (unos 15 s)
     LectorPlaydoit.texto()                           todo lo leído, con una suma de control al final
   Ese texto se guarda tal cual y se convierte con scripts/lineas_playdoit.py. */

window.LectorPlaydoit = (() => {
  const NBA = '#page=championship&championshipIds=2980';
  const MERCADOS = {
    pts: ['Puntos', /^Puntos de Jugador M[aá]s de/i],
    fg3m: ['Tiros de 3ptos', /^Triples anotados de jugador M[aá]s de/i],
    reb: ['Rebotes', /^Rebotes de jugador M[aá]s de/i],
    ast: ['Asistencias', /^Asistencias de jugador M[aá]s de/i],
  };
  // En la pestaña "Combos" hay varios mercados a la vez, cada uno en su caja
  const REB_AST = /^Rebotes ?- ?Asistencias M[aá]s de/i;
  // En "Logros" no hay línea: un momio por el sí y otro por el no
  const LOGROS = { dd: /^Hacer un doble-doble/i, td: /^Para lograr un triple doble/i };
  let lectura = { leido: '', partidos: [], jugadores: new Map() };
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const raiz = () => [...document.querySelectorAll('*')].find((e) => e.shadowRoot)?.shadowRoot;
  const todos = () => [...(raiz()?.querySelectorAll('*') || [])];
  const hojas = (texto) => todos().filter((e) => !e.children.length && e.textContent.trim() === texto);
  const renglones = (nodo) => nodo.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  const pagina = () => [...raiz().children].filter((e) => e.tagName !== 'STYLE').flatMap(renglones);
  const esMomio = (s) => /^[+-]\d{3,}$/.test(s || '');
  const esLinea = (s) => /^\d+(\.\d+)?$/.test(s || '');

  async function hasta(condicion, que, ms = 12000) {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      const v = condicion();
      if (v) return v;
      await espera(200);
    }
    throw new Error(`No apareció: ${que}`);
  }

  /** Tarjetas de la lista principal de la NBA (no las del carrusel de arriba). */
  const tarjetas = () => todos().filter((e) => /^EventBoxRoot/.test(e.className?.toString() || '')
    && /\d\d\/\d\d • \d\d:\d\d/.test(renglones(e).join(' ')));

  async function lista() {
    if (location.hash !== NBA) location.hash = NBA;
    // La lista llega por partes: se da por completa cuando deja de crecer
    let antes = -1;
    let iguales = 0;
    await hasta(() => {
      const n = tarjetas().length;
      iguales = n && n === antes ? iguales + 1 : 0;
      antes = n;
      return iguales >= 8;
    }, 'la lista de partidos');
    // La página solo dibuja los partidos que están a la vista
    const caja = todos().find((e) => /^EventsListContainer/.test(e.className?.toString() || ''));
    if (caja.getBoundingClientRect().bottom - tarjetas().pop().getBoundingClientRect().bottom > 80) {
      throw new Error('Faltan partidos por dibujar: la ventana debe medir 1280x5000');
    }
  }

  const datosDe = (t) => {
    const r = renglones(t);
    const [fecha, hora] = r.find((s) => /^\d\d\/\d\d • /.test(s)).split(' • ');
    const equipos = [...t.querySelectorAll('*')]
      .filter((e) => /^CompetitorNameBase/.test(e.className?.toString() || '')).map((e) => e.textContent.trim());
    return { fecha, hora, visitante: equipos[0], local: equipos[1], lineas: r.slice(r.lastIndexOf(equipos[1]) + 1) };
  };

  async function partidos(dia) {
    await lista();
    const partidosDelDia = tarjetas().map(datosDe).filter((p) => p.fecha === dia);
    lectura = { leido: new Date().toISOString(), partidos: partidosDelDia, jugadores: new Map() };
    return partidosDelDia;
  }

  /** La caja de un mercado, por su título. */
  const caja = (titulo) => todos().find((e) => /^EventDetailsMarketBoxContainer/.test(e.className?.toString() || '')
    && titulo.test(renglones(e)[0] || ''));

  /** Rebotes + asistencias, doble doble y triple doble. No todos los partidos los traen. */
  async function combinados(filas, falta) {
    const abre = async (nombre, titulo) => {
      const boton = hojas(nombre).pop();
      if (!boton) return null;
      boton.click();
      return hasta(() => caja(titulo), nombre, 5000).catch(() => null);
    };
    if (await abre('Combos', REB_AST)) {
      await espera(500);
      for (const lado of [0, 1]) {
        const b = [...caja(REB_AST).querySelectorAll('button')].filter((e) => /^EventDetailsMarketBoxTab-/.test(e.className))[lado];
        if (!b) { falta.push(`Reb + ast (equipo ${lado + 1})`); continue; }
        const equipo = b.textContent.trim();
        b.click();
        await espera(700);
        [...caja(REB_AST).querySelectorAll('*')].filter((e) => !e.children.length && e.textContent.trim() === 'Más jugadores').forEach((m) => m.click());
        await espera(500);
        const r = renglones(caja(REB_AST));
        let j = r.indexOf('Menos de') + 1;
        const antes = filas.length;
        while (esLinea(r[j + 1]) && esMomio(r[j + 2]) && esMomio(r[j + 3])) {
          filas.push([equipo, 'ra', r[j], Number(r[j + 1]), Number(r[j + 2]), Number(r[j + 3])]);
          j += 4;
        }
        if (filas.length === antes) falta.push(`Reb + ast (${equipo})`);
      }
    } else falta.push('Reb + ast');

    if (!await abre('Logros', LOGROS.dd)) { falta.push('Doble doble'); return; }
    await espera(500);
    for (const [clave, titulo] of Object.entries(LOGROS)) {
      const c = caja(titulo);
      if (!c) continue; // el triple doble no siempre se ofrece
      const momios = new Map(); // "Alperen Sengun (HOU)" -> [sí, no]; 0 = suspendido
      const r = renglones(c);
      r.forEach((s, i) => {
        const [, quien, no] = s.match(/^(.+ \([A-Z0-9]{2,4}\))( no)?$/) || [];
        if (!quien) return;
        const par = momios.get(quien) || [0, 0];
        if (esMomio(r[i + 1])) par[no ? 1 : 0] = Number(r[i + 1]);
        momios.set(quien, par);
      });
      momios.forEach(([si, no], quien) => {
        const [, nombre, equipo] = quien.match(/^(.+) \((.+)\)$/);
        if (si || no) filas.push([equipo, clave, nombre, 0.5, si, no]);
      });
    }
  }

  async function jugadores(visitante) {
    await lista();
    const { fecha } = lectura.partidos.find((p) => p.visitante === visitante) || {};
    const t = tarjetas().find((e) => { const p = datosDe(e); return p.visitante === visitante && p.fecha === fecha; });
    if (!t) throw new Error(`No está el partido de ${visitante}`);
    [...t.querySelectorAll('*')].find((e) => !e.children.length && e.textContent.trim() === visitante).click();
    await hasta(() => /page=event/.test(location.hash), 'el partido');
    const tab = await hasta(() => hojas('Especiales por jugador')[0], 'Especiales por jugador').catch(() => null);
    if (!tab) return { visitante, leidas: 0, falta: ['Especiales por jugador'] };
    tab.click();

    const filas = [];
    const falta = [];
    for (const [clave, [nombre, titulo]] of Object.entries(MERCADOS)) {
      const boton = await hasta(() => hojas(nombre).pop(), nombre, 5000).catch(() => null);
      if (!boton) { falta.push(nombre); continue; }
      boton.click();
      const listo = await hasta(() => pagina().some((s) => titulo.test(s)), titulo, 5000).catch(() => false);
      if (!listo) { falta.push(nombre); continue; }
      await espera(500);
      for (const lado of [0, 1]) {
        const b = todos().filter((e) => e.tagName === 'BUTTON' && /^EventDetailsMarketBoxTab-/.test(e.className))[lado];
        if (!b) { falta.push(`${nombre} (equipo ${lado + 1})`); continue; }
        const equipo = b.textContent.trim();
        b.click();
        await espera(700);
        hojas('Más jugadores').forEach((m) => m.click());
        await espera(500);
        const r = pagina();
        const i = r.findIndex((s) => titulo.test(s));
        let j = r.indexOf('Menos de', i) + 1;
        const antes = filas.length;
        while (esLinea(r[j + 1]) && esMomio(r[j + 2]) && esMomio(r[j + 3])) {
          filas.push([equipo, clave, r[j], Number(r[j + 1]), Number(r[j + 2]), Number(r[j + 3])]);
          j += 4;
        }
        if (filas.length === antes) falta.push(`${nombre} (${equipo})`);
      }
    }
    await combinados(filas, falta);
    lectura.jugadores.set(visitante, filas);
    return { visitante, leidas: filas.length, falta };
  }

  /** Un renglón por partido (P) y por equipo y estadística (J). C es la suma de control. */
  function texto() {
    const grupos = new Map();
    [...lectura.jugadores.values()].flat().forEach(([eq, clave, nombre, ...n]) => {
      const k = `J|${eq}|${clave}`;
      grupos.set(k, [...(grupos.get(k) || []), `${nombre},${n.join(',')}`]);
    });
    const cuerpo = [
      `L|${lectura.leido}`,
      ...lectura.partidos.map((p) => `P|${p.hora}|${p.visitante}|${p.local}|${p.lineas.join(',').replaceAll(' ', '')}`),
      ...[...grupos].map(([k, v]) => `${k}|${v.join(';')}`),
    ].join('\n');
    const suma = [...cuerpo].reduce((h, c) => (h * 31 + c.codePointAt(0)) % 4294967296, 7);
    return `${cuerpo}\nC|${suma}`;
  }

  return { partidos, jugadores, texto };
})();
