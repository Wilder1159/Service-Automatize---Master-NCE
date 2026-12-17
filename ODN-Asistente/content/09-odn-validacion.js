// ODN Asistente · 09-odn-validacion.js
// Flujo de búsqueda del FAT en ODN y validación completa (searchAndValidate).
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['09-odn-validacion']) return;
  const { CHANNEL, SEARCH_AND_VALIDATE, buildComparison, cintilloName, clickCategory, clickElement, clickSearchButton, collectPortRows, describeBadCintillos, describeFills, describeOpenPorts, describeSkipped, elementLabel, ensurePageSize, findCategoryTab, findDeviceElement, findNextPage, findPlanoNode, findPortSection, findPortTable, findSearchInput, inputSitsByTree, partesDelPlano, returnToPassiveDevice, revisarNombreFat, setInputValue, sleep, waitFor } = ODN;

  // v3.13.0: tiempo de cada parte de la búsqueda (Diagnóstico → TIEMPOS POR PASO).
  function medir(paso, fn) {
    return typeof ODN.medirPaso === 'function' ? ODN.medirPaso(paso, fn) : fn();
  }

  function waitForDeviceOnPage(root, plano, nroFat, timeoutMs, intervalMs) {
    return waitFor(() => findDeviceElement(root, plano, nroFat), timeoutMs, intervalMs);
  }

  // v3.13.0: «firma» de la lista visible (los Device Name que muestra). Sirve para saber cuándo la lista
  // terminó de cargar sin esperar un tiempo fijo. Si no se puede leer, devuelve '' y se espera como antes.
  function firmaListaOdn(root) {
    try {
      const filas = [...(root.querySelectorAll?.('tr, [role="row"]') || [])]
        .filter((f) => !f.closest('#odn-floating-assistant-host, #odn-limpieza-host, .ev_Dialog') && ODN.isVisible?.(f) !== false);
      const datos = filas.map((f) => String(f.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (!datos.length) return '';
      return `${datos.length}:${datos[0].slice(0, 120)}|${datos[datos.length - 1].slice(0, 120)}`;
    } catch (e) {
      return '';
    }
  }

  // Espera el FAT en la página visible. Antes se esperaba SIEMPRE el tiempo completo (1,1 s en la primera página,
  // 0,75 s en las demás) aunque la lista ya estuviera cargada. Ahora sigue apenas la lista cargó y se quedó quieta
  // ESTABLE_MS sin el FAT (la lista debe ser distinta a la de antes del clic, para no leer la vieja).
  const ESTABLE_MS = 300;
  async function esperarEnPagina(root, plano, nroFat, maxMs, intervalMs, firmaAntes) {
    let ultima = null;
    let desde = Date.now();
    const r = await waitFor(() => {
      const device = findDeviceElement(root, plano, nroFat);
      if (device) return { device };
      const firma = firmaListaOdn(root);
      if (firma !== ultima) { ultima = firma; desde = Date.now(); return null; }
      if (firma && firma !== firmaAntes && Date.now() - desde >= ESTABLE_MS) return { device: null };
      return null;
    }, maxMs, intervalMs);
    return r?.device || null;
  }

  // Única implementación de búsqueda en SUB BOX y END BOX (evita duplicación y revisa ambas cajas con paginación)
  // v3.13.0: cancelar() = el sistema ya confirmó que el FAT no existe: no se recorren más páginas ni END BOX
  // (la primera página de SUB BOX se revisa siempre).
  async function findDeviceInBoxes(root, plano, nroFat, timeoutMs, intervalMs, cancelar = () => false) {
    const directNow = findDeviceElement(root, plano, nroFat);
    if (directNow) return { device: directNow, box: 'ACTUAL' };

    await ensurePageSize(root, 100, Math.min(timeoutMs, 900), intervalMs);

    const afterSize = findDeviceElement(root, plano, nroFat);
    if (afterSize) return { device: afterSize, box: 'ACTUAL' };

    const boxes = ['SUB BOX', 'END BOX'];
    let sawBox = false;
    const cancelado = () => ({
      stage: 'device',
      cancelado: true,
      error: `No encontré el FAT ${nroFat} del plano ${plano} en SUB BOX (el sistema confirma que no existe).`
    });

    for (const box of boxes) {
      if (sawBox && cancelar()) return cancelado();
      const tab = await waitFor(() => findCategoryTab(root, box), Math.min(timeoutMs, 1800), intervalMs);
      if (!tab) continue;
      sawBox = true;
      const firmaCaja = firmaListaOdn(root);
      clickCategory(tab);

      for (let page = 0; page < 8; page += 1) {
        const device = await esperarEnPagina(
          root,
          plano,
          nroFat,
          page === 0 ? Math.min(timeoutMs, 1100) : 750,
          intervalMs,
          page === 0 ? firmaCaja : null
        );
        if (device) return { device, box };
        if (cancelar()) return cancelado();

        const next = findNextPage(root);
        if (!next) break;
        const beforePage = firmaListaOdn(root);
        clickElement(next);
        next.click?.();
        await waitFor(() => {
          if (findDeviceElement(root, plano, nroFat)) return true;
          const afterPage = firmaListaOdn(root);
          return beforePage && afterPage && beforePage !== afterPage ? true : null;
        }, 700, intervalMs);
      }
    }

    if (!sawBox) {
      return {
        stage: 'category',
        error: `Seleccioné el nodo de ${plano}, pero no aparecieron las pestañas SUB BOX ni END BOX.`
      };
    }

    return {
      stage: 'device',
      error: `No encontré el FAT ${nroFat} del plano ${plano} en SUB BOX ni en END BOX.`
    };
  }


  function askChildFrames(payload, timeoutMs) {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const frames = [...document.querySelectorAll('iframe, frame')];
    if (frames.length === 0) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMessage);
        resolve(null);
      }, timeoutMs);
      function onMessage(event) {
        const data = event.data;
        if (!data || data.channel !== CHANNEL || data.type !== 'SEARCH_RESULT' || data.requestId !== requestId) return;
        if (!data.result || data.result.stage === 'search') return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(data.result);
      }
      window.addEventListener('message', onMessage);
      for (const frame of frames) {
        try {
          frame.contentWindow?.postMessage({
            channel: CHANNEL,
            type: SEARCH_AND_VALIDATE,
            requestId,
            payload
          }, '*');
        } catch {
          // Frame aún no disponible.
        }
      }
    });
  }

  // v3.11.0: nombre «comparable» (sin espacios, «_» = «-», sin «…» final).
  function nombreComparable(t) {
    return String(t ?? '').toUpperCase().replace(/\s+/g, '').replace(/_/g, '-').replace(/[.…]+$/, '');
  }

  // v3.11.0: «No records found» en la tabla de puertos = 0 puertos ocupados.
  function sinRegistros(section) {
    const w = section?.widget;
    return Boolean(w && /no records found|no data/i.test(w.textContent || '') && !(section.rows || []).length);
  }

  function firmaPuertos(section) {
    return (section?.rows || []).map((r) => `${r.port}:${String(r.ont || '').trim()}`).join('|');
  }

  // Lee los puertos SOLO cuando:
  //  1) el FAT abierto es el esperado (su nombre en «Basic Information»), si se sabe cuál es;
  //  2) la tabla dejó de cambiar (dos lecturas iguales): así no se cuentan los puertos del FAT anterior.
  async function readSettledPortRows(root, timeoutMs, intervalMs, esperado = null) {
    if (esperado && typeof ODN.leerNombreBasicInfo === 'function') {
      const quiero = nombreComparable(esperado);
      const inicio = Date.now();
      await waitFor(() => {
        const visto = nombreComparable(ODN.leerNombreBasicInfo(root) || '');
        if (!visto) return Date.now() - inicio > 1500 ? true : null; // esta vista no muestra «Basic Information»
        return visto.startsWith(quiero) || quiero.startsWith(visto) ? true : null;
      }, Math.min(timeoutMs, 8000), intervalMs);
    }
    let anterior = null;
    for (let i = 0; i < 6; i += 1) {
      const actual = findPortSection(root);
      if (actual && anterior && firmaPuertos(actual) === firmaPuertos(anterior)) break;
      anterior = actual || anterior;
      await sleep(Math.max(intervalMs, 250)); // v3.12.1: dos lecturas iguales a 250 ms (antes 500 ms)
    }
    const leido = await readSettledPortRowsBase(root, timeoutMs, intervalMs);
    if (leido && sinRegistros(findPortSection(root))) return { rows: [], total: 0, sinRegistros: true };
    return leido;
  }

  async function readSettledPortRowsBase(root, timeoutMs, intervalMs) {
    let seen = null;
    let seenAt = 0;
    const section = await waitFor(() => {
      const found = findPortSection(root);
      if (!found) return null;
      if (!seen) seenAt = Date.now();
      seen = found;
      if (found.rows.length > 0 || found.total != null) return found;
      if (Date.now() - seenAt >= Math.min(200, timeoutMs)) return found;
      return null;
    }, timeoutMs, intervalMs);
    const settled = section || seen;
    if (!settled) return null;
    let rows = settled.rows;
    if (rows.length || (settled.total || 0) > 0) {
      const collected = await collectPortRows(root, timeoutMs, intervalMs);
      if (collected.length) rows = collected;
    }
    return { rows, total: settled.total };
  }

  async function searchAndValidate(payload, options = {}) {
    const plano = String(payload?.plano ?? '').trim();
    const nroFat = String(payload?.nroFat ?? payload?.numeroFat ?? payload?.fat ?? '').trim();
    const cintillos = Array.isArray(payload?.cintillos) ? payload.cintillos : [];
    const root = options.root || document;
    const timeoutMs = options.timeoutMs ?? 12000;
    const intervalMs = options.intervalMs ?? 120;

    if (!plano || !nroFat) {
      return { ok: false, stage: 'input', error: 'Faltan el plano o el número FAT leídos en Oracle.' };
    }
    // v3.11.0: el filtro de «Expansión» llega también a los marcos internos (iframe).
    if (typeof payload?.expansion === 'boolean') ODN.expansionBuscada = payload.expansion;
    else if (payload && 'expansion' in payload) ODN.expansionBuscada = null;
    const noCintillos = Boolean(payload?.noCintillos);
    const fillFromOdn = Boolean(payload?.fillFromOdn);
    if (cintillos.length === 0 && !noCintillos) {
      return { ok: false, stage: 'input', plano, nroFat, error: 'Oracle no tiene cintillos Z_Num_Cintillo_ para comparar.' };
    }

    const returned = await medir('ODN · volver a Passive Device', () => returnToPassiveDevice(root, timeoutMs, intervalMs));

    // v3.13.0: ORDEN DE SIEMPRE (como se hacía a mano):
    //   1) «Enter a region name» en Passive Device (árbol) → nodo del plano → SUB BOX / END BOX.
    //   2) Si no aparece: Filter (Device Name) en SUB BOX / END BOX → sistema + Filter Device SN.
    //   3) Si nada: Resource Map (lo pide el panel).
    // El SISTEMA (fuzzy-search-device, solo lectura, < 1 s) se consulta A LA VEZ que el árbol, solo como apoyo:
    // si dice con seguridad que el FAT NO existe (lista completa y ningún nombre sirve), no se recorren más páginas
    // ni se usa el Filter: se va directo al Resource Map. Nunca abre nada por su cuenta ni cambia el orden.
    // (En v3.12.1 el sistema iba PRIMERO y abría por Filter Device SN: el «region name» casi no se usaba y era más lento.)
    let located = null;
    let fallo = null;
    let sistema = null; // { elegido | candidatos | ninguno, noExiste, total } o { error }
    let pSistema = Promise.resolve(null);
    if (!options.sinSistema && typeof ODN.consultarSistema === 'function' && typeof ODN.elegirEnSistema === 'function') {
      pSistema = Promise.resolve()
        .then(() => ODN.consultarSistema(plano))
        .then((r) => {
          if (!r || r.error) return { error: r?.error || 'sin respuesta' };
          const e = ODN.elegirEnSistema(r.lista, plano, nroFat);
          return { ...e, total: r.lista.length, noExiste: Boolean(e.ninguno && r.lista.length < 20) };
        })
        .catch((e) => ({ error: String(e?.message || e) }))
        .then((x) => { sistema = x; return x; });
    }
    const sistemaDiceNoExiste = () => Boolean(sistema?.noExiste);

    const search = await waitFor(() => {
      const found = findSearchInput(root);
      if (!found) return null;
      if (!returned) return found;
      if (inputSitsByTree(found) || findCategoryTab(root, 'SUB BOX') || findCategoryTab(root, 'END BOX')) return found;
      return null;
    }, Math.min(timeoutMs, 5000), intervalMs) || findSearchInput(root);

    if (!search) {
      if (options.broadcast) {
        const framed = await askChildFrames(payload, Math.min(timeoutMs, 3000));
        if (framed) return framed;
      }
      return {
        ok: false,
        stage: 'search',
        plano,
        nroFat,
        error: 'No encontré el buscador de ODN. Si el visualizador acaba de abrir, espera a que aparezca el árbol y valida otra vez.'
      };
    }

    const wrote = setInputValue(search, plano);
    clickSearchButton(search);
    if (!wrote) {
      return {
        ok: false,
        stage: 'search',
        plano,
        nroFat,
        error: `Encontré el buscador, pero no aceptó el plano ${plano}.`
      };
    }

    // Se espera el nodo del plano hasta 6 s como siempre; solo si el sistema ya confirmó que el FAT no existe,
    // se deja de esperar a los 2 s (el árbol tuvo su oportunidad).
    const inicioArbol = Date.now();
    // Se espera el nodo del plano hasta 6 s como siempre.
    const hallado = await medir('ODN · árbol (region name)', () => waitFor(
      () => findPlanoNode(root, plano) || findDeviceElement(root, plano, nroFat),
      Math.min(timeoutMs, 6000),
      intervalMs
    ));
    const entry = hallado || null;
    if (!entry) {
      fallo = { stage: 'tree', error: `Escribí ${plano} en el buscador, pero no apareció un nodo del plano ni un Device Name.` };
    } else {
      clickElement(entry.element);
      entry.element.click?.();
      // Siempre recorre SUB BOX y END BOX completos (sin cancelar por respuesta del sistema).
      located = await medir('ODN · SUB BOX / END BOX', () => findDeviceInBoxes(root, plano, nroFat, timeoutMs, intervalMs, () => false));
      if (!located?.device) {
        fallo = { stage: located?.stage || 'device', error: located?.error || `No encontré ${nroFat} en SUB BOX ni en END BOX.` };
      }
    }

    // Etapa 4: si el árbol / SUB BOX / END BOX fallan → Filter (Device Name) → Sistema + Filter Device SN.
    if (fallo) {
      if (!sistema) await Promise.race([pSistema, sleep(1500)]);
      if (!options.sinAlternativa && typeof ODN.buscarAlternativa === 'function') {
        const sinSistema = Boolean(options.sinSistema || (sistema && !sistema.error && !sistema.elegido && !sistema.candidatos));
        const alternativa = await medir('ODN · Filter / sistema', () => ODN.buscarAlternativa(root, plano, nroFat, { timeoutMs, intervalMs, sinSistema }));
        if (alternativa?.device) {
          located = alternativa;
          fallo = null;
        } else if (alternativa?.intentos?.length) {
          fallo.error = `${fallo.error} | Búsqueda alternativa: ${alternativa.intentos.join(' · ')}`;
        }
      }
      if (fallo && sistema?.noExiste) {
        fallo.error = `${fallo.error} | Sistema: ${plano} no tiene el FAT ${nroFat} (${sistema.total} nombre(s) con ese plano).`;
      }
    }


    const device = located.device;
    // Etapa 1: revisa el nombre del FAT contra la nomenclatura y contra TOA (solo avisa, no bloquea).
    const nomenclatura = revisarNombreFat(nombreCompletoDelFat(device, plano), plano, nroFat);
    const via = located.via || 'árbol';
    if (!located.yaAbierto && device.element) {
      const fatLink = device.element.querySelector('a') || device.element.closest('a') || device.element;
      clickElement(fatLink);
      fatLink.click?.();
    }

    const settledPorts = noCintillos || fillFromOdn ? await readSettledPortRows(root, timeoutMs, intervalMs, located.yaAbierto ? null : device.text) : null;
    if ((noCintillos || fillFromOdn) && !settledPorts) {
      return {
        ok: false,
        stage: 'table',
        plano,
        nroFat,
        deviceName: device.text,
        nomenclatura,
        via,
        error: 'Encontré el FAT, pero no la tabla con las columnas Port No y ONT Name.'
      };
    }

    if (fillFromOdn) {
      // Etapa 1: regla de cantidad (bornes con foto en TOA = puertos ocupados en ODN).
      const conteo = revisarConteo(cintillos, settledPorts.rows || [], settledPorts.total);
      const ontByPort = new Map((settledPorts.rows || []).map((row) => [row.port, String(row.ont || '').trim()]));
      const fills = [];
      const rows = cintillos.map((item) => {
        const ont = ontByPort.get(Number(item.port)) || '';
        if (ont) fills.push({ port: item.port, label: item.label, value: sinCeroInicial(ont) });
        return {
          port: item.port,
          label: item.label || cintilloName(item.port),
          oracle: ont,
          ont,
          status: ont ? 'filled' : 'missing'
        };
      });
      const missing = rows.filter((row) => row.status === 'missing').map((row) => `el puerto ${row.port}`);
      const missingNote = missing.length ? `Sin ODN en ${missing.join(', ')}.` : '';
      if (!fills.length) {
        return {
          ok: false,
          stage: 'done',
          verdict: 'filled',
          plano,
          nroFat,
          deviceName: device.text,
          nomenclatura,
        via,
          rows,
          fills,
          conteo,
          error: missingNote || 'El FAT no tiene ODN en los puertos para completar los cintillos.'
        };
      }
      return {
        ok: true,
        stage: 'done',
        verdict: 'filled',
        plano,
        nroFat,
        deviceName: device.text,
        nomenclatura,
        via,
        rows,
        fills,
        conteo,
        fillNote: [describeFills(fills), missingNote, conteo.texto].filter(Boolean).join('\n'),
        error: null
      };
    }

    if (noCintillos) {
      const portRows = settledPorts.rows;
      const settled = settledPorts;
      if (!portRows.length && !(settled.total > 0)) {
        return {
          ok: true,
          stage: 'done',
          verdict: 'clear',
          plano,
          nroFat,
          deviceName: device.text,
          nomenclatura,
        via,
          rows: [],
          error: null
        };
      }
      const lead = 'En el TOA no hay cintillos y ODN sí tiene puertos.';
      const listed = describeOpenPorts(portRows);
      return {
        ok: false,
        stage: 'done',
        verdict: 'unregistered',
        plano,
        nroFat,
        deviceName: device.text,
        nomenclatura,
        via,
        rows: portRows.map((row) => ({
          port: row.port,
          label: 'Sin cintillo en el TOA',
          oracle: '',
          ont: row.ont,
          status: 'unexpected'
        })),
        mismatchCount: portRows.length || settled.total || 0,
        error: listed ? `${lead}\n${listed}` : `${lead} ODN reporta ${settled.total} puertos.`
      };
    }

    const table = await waitFor(() => findPortTable(root), Math.min(timeoutMs, 5000), intervalMs);
    if (!table) {
      return {
        ok: false,
        stage: 'table',
        plano,
        nroFat,
        deviceName: device.text,
        nomenclatura,
        via,
        error: 'Encontré el FAT, pero no la tabla con las columnas Port No y ONT Name.'
      };
    }

    const portRows = await collectPortRows(root, timeoutMs, intervalMs);
    const rows = buildComparison(cintillos, portRows.length ? portRows : table.rows);
    const bad = rows.filter((row) => row.status !== 'ok');
    const conteo = revisarConteo(cintillos, portRows.length ? portRows : table.rows);
    const ok = rows.length > 0 && bad.length === 0 && conteo.coincide;
    const skippedPorts = Array.isArray(payload?.skippedPorts) ? payload.skippedPorts : [];
    const skippedNote = describeSkipped(skippedPorts);
    const mismatch = describeBadCintillos(rows);
    return {
      ok,
      stage: 'done',
      plano,
      nroFat,
      deviceName: device.text,
      nomenclatura,
      rows,
      skippedPorts,
      skippedNote,
      conteo,
      mismatchCount: bad.length,
      error: ok ? null : [conteo.texto, mismatch, skippedNote].filter(Boolean).join('\n')
    };
  }

  // Etapa 1 · Regla de cantidad: bornes con foto en TOA = puertos con ONT Name en ODN (ODN manda).
  function revisarConteo(cintillos, filasOdn, totalOdn) {
    const fotosToa = (cintillos || []).length;
    // Se cuentan solo los puertos con ONT Name: son los "registrados" en ODN y los únicos
    // de los que se puede copiar un cintillo. Si no se pudo leer ninguna fila, se usa el total.
    const filas = filasOdn || [];
    const puertosOdn = filas.length
      ? filas.filter((fila) => String(fila?.ont || '').trim()).length
      : Number(totalOdn) || 0;
    const coincide = fotosToa === puertosOdn;
    return {
      fotosToa,
      puertosOdn,
      coincide,
      texto: coincide
        ? ''
        : `Cantidad distinta: TOA tiene ${fotosToa} borne(s) con foto y ODN tiene ${puertosOdn} puerto(s) ocupado(s). ODN es la referencia.`
    };
  }

  // Regla de RF - ODN: si el cintillo empieza en 0, se digitan solo los dígitos que siguen.
  function sinCeroInicial(valor) {
    const texto = String(valor ?? '').trim();
    return /^\d+$/.test(texto) ? texto.replace(/^0+(?=\d)/, '') : texto;
  }

  // Nombre completo del FAT tal como se ve en ODN (el atributo title guarda el texto que se corta con "…").
  function nombreCompletoDelFat(device, plano) {
    const base = partesDelPlano(plano).base;
    const el = device?.element;
    const candidatos = [el?.getAttribute?.('title'), el ? elementLabel(el) : '', device?.text]
      .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
      .filter((t) => t && t.length <= 90 && (!base || t.toUpperCase().includes(base)));
    candidatos.sort((a, b) => b.length - a.length);
    return candidatos[0] || device?.text || '';
  }

  Object.assign(ODN, { revisarConteo, sinCeroInicial, nombreCompletoDelFat, waitForDeviceOnPage, findDeviceInBoxes, askChildFrames, readSettledPortRows, searchAndValidate });
  ODN.cargados['09-odn-validacion'] = true;
})();
