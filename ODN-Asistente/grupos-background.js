// ODN Asistente · grupos-background.js (v3.13.0)
// GRUPOS de trabajo: varios TOA y varios ODN a la vez. Cada GRUPO = una pestaña de TOA (Oracle) + una
// pestaña de ODN. Cada grupo trabaja por su cuenta; si uno se detiene o falla, los demás siguen.
//
//  · VÍNCULO: al pulsar «Iniciar» en un TOA, el panel pide GRUPO_VINCULAR. Si el TOA ya tiene su ODN, sigue.
//    Si hay un solo ODN libre, se vincula solo. Si hay varios, el panel pregunta cuál (cada ODN libre muestra
//    un aviso «Opción A / B / C…» para reconocerlo). Un ODN pertenece a UN solo TOA.
//  · RESERVA: antes de abrir una actividad, el TOA la reserva (GRUPO_RESERVAR). Si otro grupo ya la tiene,
//    se salta y se toma la siguiente. La reserva se libera al terminar, saltar, detener o cerrar la pestaña.
//    La reserva NUNCA detiene la revisión: solo evita que dos grupos tomen la misma actividad.
//  · ENRUTAR: los pedidos a ODN (ODN_ACCION, START_VALIDATION, ABRIR_LIMPIEZA) van al ODN del grupo de quien
//    pide (odnDelGrupo). Sin grupos registrados se usa la búsqueda de siempre (una sola pestaña de ODN).
//  · Todo se guarda en chrome.storage.session (se borra al cerrar el navegador; sobrevive si el service
//    worker se duerme). Los cambios se hacen de a uno (candado) para que dos TOA no se pisen.
//
// Mensajes: GRUPO_CONTEXTO, GRUPO_VINCULAR, GRUPO_DESVINCULAR, GRUPO_RESERVAR, GRUPO_LIBERAR, GRUPO_RESERVAS,
// GRUPO_ESTADO. Se usa desde background.js (importScripts) y se prueba en test/v3130.test.mjs.
(() => {
  const CLAVE = 'odnGrupos';
  const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  // Dependencias que entrega background.js (configurar). Así este archivo se prueba solo.
  const dep = {
    odnScore: () => 0,
    sendToTab: async () => null,
    registrar: () => {}
  };

  let memoria = null; // respaldo si storage.session no existe
  function almacen() {
    try { return chrome.storage && chrome.storage.session ? chrome.storage.session : null; } catch (e) { return null; }
  }
  function vacio() {
    return { sesion: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, grupos: {}, reservas: {} };
  }
  async function leer() {
    const s = almacen();
    if (!s) return memoria || (memoria = vacio());
    try {
      const r = await s.get(CLAVE);
      const v = r && r[CLAVE];
      if (v && v.grupos && v.reservas && v.sesion) return v;
    } catch (e) { /* sin acción */ }
    const nuevo = vacio();
    await escribir(nuevo);
    return nuevo;
  }
  async function escribir(v) {
    const s = almacen();
    if (!s) { memoria = v; return; }
    try { await s.set({ [CLAVE]: v }); } catch (e) { memoria = v; }
  }

  // Candado: los cambios del registro se hacen uno por uno.
  let cadena = Promise.resolve();
  function conCandado(fn) {
    const p = cadena.then(fn, fn);
    cadena = p.catch(() => {});
    return p;
  }

  async function pestanaViva(id) {
    if (!id) return null;
    try { return await chrome.tabs.get(id); } catch (e) { return null; }
  }

  // Quita grupos y reservas de pestañas que ya no existen.
  async function limpiar(v) {
    let cambio = false;
    for (const [toa, g] of Object.entries(v.grupos)) {
      if (!(await pestanaViva(Number(toa))) || !(await pestanaViva(g.odn))) { delete v.grupos[toa]; cambio = true; }
    }
    for (const [id, r] of Object.entries(v.reservas)) {
      if (!(await pestanaViva(r.toa))) { delete v.reservas[id]; cambio = true; }
    }
    return cambio;
  }

  function esOracle(tab) {
    return /oraclecloud|fs\.ocs\./i.test(String((tab && tab.url) || ''));
  }
  function esOdn(tab) {
    return Boolean(tab && tab.id && !esOracle(tab) && dep.odnScore(tab) >= 3);
  }
  function numeroLibre(v) {
    const usados = new Set(Object.values(v.grupos).map((g) => g.numero));
    let n = 1;
    while (usados.has(n)) n += 1;
    return n;
  }
  function dueñoDeOdn(v, odnId) {
    const par = Object.entries(v.grupos).find(([, g]) => g.odn === odnId);
    return par ? Number(par[0]) : null;
  }

  async function odnLibres(v, toaId) {
    const tabs = await chrome.tabs.query({});
    return tabs.filter((t) => esOdn(t) && t.id !== toaId && (dueñoDeOdn(v, t.id) == null || dueñoDeOdn(v, t.id) === toaId))
      .sort((a, b) => (a.windowId - b.windowId) || (a.index - b.index));
  }

  function titulo(t) {
    return String(t.title || t.url || 'ODN').replace(/\s+/g, ' ').slice(0, 40);
  }

  // ── Acciones ──
  async function contexto(toaId) {
    const v = await leer();
    const g = v.grupos[toaId] || null;
    return { ok: true, tabId: toaId, sesion: v.sesion, grupo: g ? g.numero : null, odnTabId: g ? g.odn : null, total: Object.keys(v.grupos).length };
  }

  function vincular(toaId, destino = null) {
    return conCandado(async () => {
      if (!toaId) return { ok: false, error: 'No pude identificar la pestaña de TOA.' };
      const v = await leer();
      if (await limpiar(v)) await escribir(v);
      const actual = v.grupos[toaId];
      if (actual && (destino == null || destino === actual.odn)) {
        return { ok: true, grupo: actual.numero, odnTabId: actual.odn, total: Object.keys(v.grupos).length };
      }
      const libres = await odnLibres(v, toaId);
      if (destino != null) {
        const elegido = libres.find((t) => t.id === destino);
        if (!elegido) return { ok: false, ocupado: true, error: 'Ese ODN ya lo tomó otro grupo o se cerró. Elige otro.' };
        return guardarVinculo(v, toaId, elegido);
      }
      if (!libres.length) {
        const hayOdn = (await chrome.tabs.query({})).some(esOdn);
        return { ok: false, sinOdn: true, error: hayOdn
          ? 'Todas las pestañas de ODN ya pertenecen a otro grupo. Abre otro ODN (en su propia ventana) y vuelve a pulsar Iniciar.'
          : 'No hay una pestaña de ODN Visualizer abierta. Ábrela y vuelve a pulsar Iniciar.' };
      }
      if (libres.length === 1) return guardarVinculo(v, toaId, libres[0]);
      // Varios ODN libres: el panel pregunta. Cada uno muestra «Opción X» para reconocerlo.
      const opciones = libres.slice(0, LETRAS.length).map((t, i) => ({ id: t.id, letra: LETRAS[i], titulo: titulo(t), ventana: t.windowId }));
      for (const o of opciones) {
        dep.sendToTab(o.id, { type: 'SHOW_PAGE_NOTICE', notice: { tone: 'warn', title: `ODN · Opción ${o.letra}`, body: 'Un TOA está eligiendo con qué ODN trabajar. Si es este, elige en el panel del TOA la opción de esta ventana.' } }, 0, 2500).catch?.(() => {});
      }
      return { ok: false, elegir: true, opciones };
    });
  }

  async function guardarVinculo(v, toaId, tab) {
    const previo = v.grupos[toaId];
    const numero = previo ? previo.numero : numeroLibre(v);
    v.grupos[toaId] = { odn: tab.id, numero, desde: new Date().toISOString() };
    await escribir(v);
    return { ok: true, grupo: numero, odnTabId: tab.id, nuevo: true, total: Object.keys(v.grupos).length };
  }

  function desvincular(toaId) {
    return conCandado(async () => {
      const v = await leer();
      delete v.grupos[toaId];
      for (const [id, r] of Object.entries(v.reservas)) if (r.toa === toaId) delete v.reservas[id];
      await escribir(v);
      return { ok: true };
    });
  }

  function reservar(toaId, id) {
    return conCandado(async () => {
      const clave = String(id || '');
      if (!clave) return { ok: true };
      const v = await leer();
      const r = v.reservas[clave];
      if (r && r.toa !== toaId && (await pestanaViva(r.toa))) {
        const g = v.grupos[r.toa];
        return { ok: false, ocupada: true, grupo: g ? g.numero : null };
      }
      v.reservas[clave] = { toa: toaId, desde: new Date().toISOString() };
      await escribir(v);
      return { ok: true };
    });
  }

  // id null = libera todas las reservas de ese TOA (al detener o terminar).
  function liberar(toaId, id = null) {
    return conCandado(async () => {
      const v = await leer();
      for (const [clave, r] of Object.entries(v.reservas)) {
        if (r.toa === toaId && (id == null || clave === String(id))) delete v.reservas[clave];
      }
      await escribir(v);
      return { ok: true };
    });
  }

  // IDs reservados por OTROS grupos (el TOA los salta al elegir la siguiente actividad).
  async function reservasAjenas(toaId) {
    const v = await leer();
    return { ok: true, ids: Object.entries(v.reservas).filter(([, r]) => r.toa !== toaId).map(([id]) => id) };
  }

  // ¿Las ventanas del grupo están a la vista? El navegador frena las pestañas ocultas o minimizadas.
  async function visible(tab) {
    if (!tab) return false;
    if (!tab.active) return false;
    try {
      const w = await chrome.windows.get(tab.windowId);
      return !w || w.state !== 'minimized';
    } catch (e) { return true; }
  }
  async function estadoGrupo(toaId) {
    const v = await leer();
    const g = v.grupos[toaId] || null;
    const ocultos = [];
    const toa = await pestanaViva(toaId);
    if (toa && !(await visible(toa))) ocultos.push('TOA');
    if (g) {
      const odn = await pestanaViva(g.odn);
      if (!odn) ocultos.push('ODN (cerrado)');
      else if (!(await visible(odn))) ocultos.push('ODN');
    }
    return { ok: true, grupo: g ? g.numero : null, odnTabId: g ? g.odn : null, total: Object.keys(v.grupos).length, ocultos };
  }

  // ODN que debe atender a una pestaña. desdeOdn: el pedido sale de la propia pestaña de ODN (Limpieza).
  async function odnDelGrupo(senderTabId, { desdeOdn = false, legado = null } = {}) {
    if (desdeOdn && senderTabId) {
      const t = await pestanaViva(senderTabId);
      if (t) return { tab: t };
    }
    const v = await leer();
    const g = senderTabId ? v.grupos[senderTabId] : null;
    if (g) {
      const t = await pestanaViva(g.odn);
      if (t) return { tab: t, grupo: g.numero };
      await desvincular(senderTabId);
      return { error: `El ODN del grupo ${g.numero} se cerró. Ábrelo de nuevo y pulsa Iniciar para elegirlo.` };
    }
    if (!Object.keys(v.grupos).length) return { tab: legado ? await legado() : null }; // modo de siempre (un TOA, un ODN)
    const libres = await odnLibres(v, senderTabId);
    if (libres.length === 1) return { tab: libres[0] };
    return { error: libres.length
      ? 'Este TOA aún no tiene ODN asignado (hay varios libres). Pulsa «Iniciar» para elegir con cuál trabaja.'
      : 'Todas las pestañas de ODN pertenecen a otros grupos. Abre otro ODN y pulsa «Iniciar».' };
  }

  // Al cerrar una pestaña: se deshace su grupo y se liberan sus reservas.
  function alCerrarPestana(tabId) {
    return conCandado(async () => {
      const v = await leer();
      let cambio = false;
      for (const [toa, g] of Object.entries(v.grupos)) {
        if (Number(toa) === tabId || g.odn === tabId) {
          delete v.grupos[toa];
          cambio = true;
          dep.registrar({ codigo: 'E-GRP-02', mensaje: `Se cerró una pestaña del grupo ${g.numero}: el grupo se deshizo y sus actividades reservadas quedaron libres.` });
        }
      }
      for (const [id, r] of Object.entries(v.reservas)) if (r.toa === tabId) { delete v.reservas[id]; cambio = true; }
      if (cambio) await escribir(v);
    });
  }

  // Atiende los mensajes GRUPO_*. Devuelve true si responderá (asíncrono) o undefined si no es suyo.
  function atender(message, sender, sendResponse) {
    const tipo = message && message.type;
    if (typeof tipo !== 'string' || !tipo.startsWith('GRUPO_')) return undefined;
    const toaId = sender && sender.tab ? sender.tab.id : null;
    const tareas = {
      GRUPO_CONTEXTO: () => contexto(toaId),
      GRUPO_VINCULAR: () => vincular(toaId, message.destino == null ? null : Number(message.destino)),
      GRUPO_DESVINCULAR: () => desvincular(toaId),
      GRUPO_RESERVAR: () => reservar(toaId, message.id),
      GRUPO_LIBERAR: () => liberar(toaId, message.id == null ? null : message.id),
      GRUPO_RESERVAS: () => reservasAjenas(toaId),
      GRUPO_ESTADO: () => estadoGrupo(toaId)
    };
    const tarea = tareas[tipo];
    if (!tarea) { sendResponse({ ok: false, error: `Mensaje de grupo desconocido: ${tipo}` }); return false; }
    Promise.resolve().then(tarea).then(sendResponse).catch((e) => {
      dep.registrar({ codigo: 'E-GRP-01', mensaje: `${tipo}: ${(e && e.message) || e}`, error: e instanceof Error ? e : null });
      sendResponse({ ok: false, error: (e && e.message) || 'Error en los grupos.' });
    });
    return true;
  }

  function configurar(d) { Object.assign(dep, d || {}); }

  try { chrome.tabs.onRemoved.addListener((tabId) => { alCerrarPestana(tabId); }); } catch (e) { /* pruebas */ }

  globalThis.__ODN_GRUPOS__ = { configurar, atender, odnDelGrupo, vincular, desvincular, reservar, liberar, reservasAjenas, estadoGrupo, contexto, alCerrarPestana, leer };
})();
