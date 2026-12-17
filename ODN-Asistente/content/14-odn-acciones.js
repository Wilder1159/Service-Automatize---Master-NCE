// ODN Asistente · 14-odn-acciones.js
// Acciones sobre iMaster NCE (ODN) pedidas desde Oracle a través de background.js
// con el mensaje { type: 'ODN_ACCION', accion, datos } (Etapas 2 y 4):
//   BUSCAR_FAT        → busca el FAT (árbol → Filter → Resource Map) y devuelve nombre + puertos.
//   LEER_FAT_ABIERTO  → lee el FAT que el usuario abrió a mano (Basic Information + puertos).
//   ABRIR_DIAGRAMA    → clic en "View Installation Diagram" para revisar la imagen IA.
//   CORREGIR_NOMBRE   → ícono azul junto a "Basic Infomation" → Modify → Name → OK.
//   BUSCAR_SN         → (v3.8.0, Limpieza ODN) Filter → Clear → «Device SN» → pegar el SN → OK → abre el FAT.
// También publica buscarAlternativa(), que usa 09-odn-validacion.js cuando el árbol falla.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['14-odn-acciones']) return;
  const {
    queryDeep, isVisible, clickElement, setNativeValue, setInputValue, readControlValue, subtreeSize, sleep, waitFor,
    fieldHint, findDeviceElement, findPortSection, readSettledPortRows, searchAndValidate, protegido,
    norm, textoDe, buscarPorTexto, extractDeviceName, runtime, registrarDiagnostico
  } = ODN;

  const TIPOS_BUSQUEDA = ['Device Name', 'Device SN', 'Longitude and Latitude', 'Address Name', 'ONU SN', 'ONU Alias'];

  // Selectores exactos confirmados con el HTML real de iMaster NCE (v3.3.0).
  const SEL = {
    editarBasic: '.visualdetailtitle .edit, .visualdetailtitle [title="edit"], div.edit[title="edit"]',
    // Ventanas de NCE: .ev_Dialog (Modify) y .ev_MessageDialog (Warning / confirmaciones, v3.4.0).
    dialogo: '.ev_Dialog, .ev_MessageDialog_Panel, .ev_MessageDialog',
    botonDialogo: 'button.ev_button, button, [role="button"]',
    resourceMap: 'span[title="Resource Map"], a[href*="resourceShow"]',
    tipoBusqueda: 'span.ev_select.search-select, span.search-select',
    opcionDeviceName: '.ev_popup_option[title="Device Name"]',
    // Caja de ARRIBA del mapa («Enter a device name.»): v3.11.1 la elige cajaMapa(), que descarta la de regiones.
    cajaBusqueda: '#ev_search_10001_searchInput, .search-input-wrapper input.ev_searchInput',
    resultados: '.ev_popup.search-result, .search-result',
    filtroBoton: 'ul.search-selected > li',
    filtroArea: 'ul.search-area'
  };

  function visibles(root, selector) {
    return queryDeep(root, selector).filter(isVisible);
  }

  // ── Ventanas emergentes de NCE (.ev_Dialog) ──
  function dialogosVisibles(root) {
    return visibles(root, SEL.dialogo).filter((d) => d.querySelector('button, [role="button"]'));
  }

  function botonDe(cont, textos) {
    const buscados = textos.map((t) => t.toLowerCase());
    return [...cont.querySelectorAll(SEL.botonDialogo)].find((b) => isVisible(b) && buscados.includes(textoDe(b).toLowerCase())) || null;
  }

  // Cierra avisos como «Warning – Requesting map resources timed out…» pulsando OK. Devuelve los textos cerrados.
  async function cerrarAvisosOdn(root, esperaMs = 0) {
    const cerrados = [];
    const hay = () => dialogosVisibles(root).find((d) => /warning|timed out|tips|prompt|information|info/i.test(textoDe(d)) && !/modify/i.test(textoDe(d)));
    let d = esperaMs ? await waitFor(hay, esperaMs, 150) : hay();
    for (let i = 0; i < 3 && d; i += 1) {
      const ok = botonDe(d, ['OK', 'Confirm', 'Close']);
      if (!ok) break;
      cerrados.push(textoDe(d).slice(0, 200));
      clickElement(ok);
      // v3.13.0: sin pausa fija de 0,4 s: se sigue apenas el aviso desaparece (máximo 0,6 s).
      const cerrado = d;
      await waitFor(() => (!cerrado.isConnected || !dialogosVisibles(root).includes(cerrado) ? true : null), 600, 60);
      d = hay();
    }
    return cerrados;
  }

  // v3.11.0: VIGILANTE del aviso «Requesting map resources timed out…». Revisa cada segundo, en cada
  // marco de ODN, y pulsa su OK apenas aparece (aunque salga tarde). Solo ese aviso: no toca otros.
  function vigilarAvisoMapa() {
    if (globalThis.__odnVigilanteMapa) return;
    globalThis.__odnVigilanteMapa = true;
    const esOdn = /odnvisualizer|electroniclabel|31943|imaster|resource/i.test(`${location.href} ${document.title}`);
    if (!esOdn) return;
    setInterval(() => {
      try {
        for (const d of document.querySelectorAll('.ev_MessageDialog')) {
          const cs = getComputedStyle(d);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          if (!/timed out|requesting map resources/i.test(d.textContent || '')) continue;
          const ok = d.querySelector('.ev_MessageDialog_ButtonArea button.ev_button.primary, .ev_MessageDialog_ButtonArea button')
            || [...d.querySelectorAll('button')].find((b) => /^ok$/i.test((b.textContent || '').trim()));
          if (ok) ok.click();
        }
      } catch (e) { /* sin acción */ }
    }, 1000);
  }
  vigilarAvisoMapa();

  // Si ODN quedó en el detalle de un FAT (sin árbol), vuelve con la miga «Passive Device».
  function enDetalleDeFat(root) {
    return Boolean(tituloBasicInfo(root) || visibles(root, '.resourcedetailpage').length);
  }

  async function volverAPassiveDevice(root = document) {
    if (!enDetalleDeFat(root)) return { ok: true, cambio: false };
    const miga = visibles(root, 'a, span, div, li').filter((el) => /^passive device$/i.test(textoDe(el)))
      .sort((a, b) => subtreeSize(a) - subtreeSize(b))[0];
    if (!miga) return { ok: false, codigo: 'E-ODN-12', error: 'ODN está en el detalle de un FAT y no encontré «Passive Device» para volver a la búsqueda.' };
    clickElement(miga);
    const listo = await waitFor(() => (!enDetalleDeFat(root) ? true : null), 10000, 150);
    if (!listo) return { ok: false, codigo: 'E-ODN-12', error: 'Pulsé «Passive Device», pero ODN no volvió a la vista de búsqueda.' };
    // v3.13.0: en vez de 0,6 s fijos, se sigue apenas aparece la caja «Enter a region name» o SUB BOX / END BOX.
    await waitFor(() => (ODN.findSearchInput?.(root) || ODN.findCategoryTab?.(root, 'SUB BOX') || ODN.findCategoryTab?.(root, 'END BOX') ? true : null), 1500, 80);
    return { ok: true, cambio: true };
  }

  // ── Basic Information del FAT abierto ──
  function tituloBasicInfo(root) {
    const exacto = visibles(root, '.visualdetailtitle')[0];
    if (exacto) return exacto;
    const lista = visibles(root, 'div, span, h1, h2, h3, h4, label').filter((el) => /^basic\s*inf\w*$/i.test(textoDe(el)));
    lista.sort((a, b) => subtreeSize(a) - subtreeSize(b));
    return lista[0] || null;
  }

  function leerNombreBasicInfo(root) {
    const etiqueta = visibles(root, 'div, span, label, dt, td').filter((el) => /^device name\s*:?$/i.test(textoDe(el)))
      .sort((a, b) => subtreeSize(a) - subtreeSize(b))[0];
    if (!etiqueta) return '';
    const candidatos = [etiqueta.nextElementSibling, etiqueta.parentElement?.nextElementSibling];
    for (const c of candidatos) {
      const valor = (c?.getAttribute?.('title') || textoDe(c)).trim();
      if (valor && !/^device/i.test(valor)) return valor;
    }
    const resto = textoDe(etiqueta.parentElement).replace(/^device name\s*:?/i, '').trim();
    return resto.split(/\s{2,}|device type/i)[0].trim();
  }

  async function leerFatAbierto(root = document) {
    const nombre = leerNombreBasicInfo(root);
    const puertos = await readSettledPortRows(root, 6000, 120);
    if (!puertos && !nombre) {
      return { ok: false, stage: 'abierto', codigo: 'E-ODN-11', error: 'No hay un FAT abierto en ODN (no veo «Basic Information» ni la tabla de puertos).' };
    }
    return {
      ok: Boolean(puertos),
      stage: puertos ? 'done' : 'table',
      codigo: puertos ? null : 'E-ODN-06',
      deviceName: nombre,
      puertos: (puertos?.rows || []).map((r) => ({ port: r.port, ont: String(r.ont || '').trim() })),
      total: puertos?.total ?? null,
      error: puertos ? null : 'Veo el FAT, pero no pude leer la tabla de puertos.'
    };
  }

  // ── View Installation Diagram ──
  function enlaceDiagrama(root) {
    return visibles(root, 'a, span, div, button').filter((el) => /^view installation diagram/i.test(textoDe(el)))
      .sort((a, b) => subtreeSize(a) - subtreeSize(b))[0] || null;
  }

  async function abrirDiagrama(root = document) {
    const enlace = await waitFor(() => enlaceDiagrama(root), 4000, 150);
    if (!enlace) return { ok: false, codigo: 'E-ODN-07', error: 'No encontré «View Installation Diagram» en el FAT abierto.' };
    clickElement(enlace);
    await sleep(800);
    return { ok: true };
  }

  // ── Corregir el nombre (Modify) ──
  function iconoEditar(titulo, root) {
    const exacto = visibles(root, SEL.editarBasic)[0];
    if (exacto) return exacto;
    let cont = titulo.parentElement;
    for (let i = 0; i < 2 && cont; i += 1) {
      const candidatos = [...cont.querySelectorAll('div, svg, i, img, span, a, button')].filter((el) => {
        if (!isVisible(el) || el === titulo || el.contains(titulo) || titulo.contains(el) && el !== titulo.querySelector('.edit')) return false;
        const pista = `${el.className?.baseVal ?? el.className ?? ''} ${el.getAttribute('title') || ''} ${el.getAttribute('aria-label') || ''}`;
        return /\bedit\b|modif|pencil/i.test(pista);
      });
      if (candidatos.length) return candidatos[0];
      cont = cont.parentElement;
    }
    return null;
  }

  // Ventana «Modify»: .ev_Dialog con span[title="Modify"]; primer campo = Name; botones Cancel / OK.
  function dialogoModify(root) {
    for (const d of dialogosVisibles(root)) {
      const titulo = d.querySelector('[title="Modify"]') || [...d.querySelectorAll('span, div')].find((x) => /^modify$/i.test(textoDe(x)));
      if (!titulo) continue;
      const inputs = [...d.querySelectorAll('input')].filter((x) => isVisible(x) && !/checkbox|radio|hidden/.test(x.type));
      const ok = botonDe(d, ['OK']);
      if (inputs.length && ok) return { contenedor: d, inputs, ok };
    }
    // Respaldo genérico (sin .ev_Dialog)
    const titulo = visibles(root, 'div, span, h1, h2, h3, h4').filter((el) => /^modify$/i.test(textoDe(el))).sort((a, b) => subtreeSize(a) - subtreeSize(b))[0];
    let cont = titulo?.parentElement;
    for (let i = 0; i < 6 && cont; i += 1) {
      const inputs = [...cont.querySelectorAll('input')].filter((x) => isVisible(x) && !/checkbox|radio|hidden/.test(x.type));
      const ok = botonDe(cont, ['OK']);
      if (inputs.length && ok) return { contenedor: cont, inputs, ok };
      cont = cont.parentElement;
    }
    return null;
  }

  async function corregirNombre(root = document, nombre) {
    if (!nombre) return { ok: false, codigo: 'E-ODN-08', error: 'No hay un nombre propuesto para corregir.' };
    const titulo = tituloBasicInfo(root);
    if (!titulo) return { ok: false, codigo: 'E-ODN-08', error: 'No veo «Basic Information»: abre el FAT en ODN antes de corregir.' };
    const icono = iconoEditar(titulo, root);
    if (!icono) return { ok: false, codigo: 'E-ODN-08', error: 'No encontré el ícono de editar (div.edit) junto a «Basic Information».' };
    clickElement(icono);
    const dialogo = await waitFor(() => dialogoModify(root), 5000, 150);
    if (!dialogo) return { ok: false, codigo: 'E-ODN-08', error: 'Pulsé el ícono de editar (div.edit), pero no apareció la ventana «Modify».' };
    const campo = dialogo.inputs.find((x) => /fat|\[/i.test(x.value)) || dialogo.inputs[0];
    campo.focus?.();
    setNativeValue(campo, nombre);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    if (readControlValue(campo) !== nombre) {
      return { ok: false, codigo: 'E-ODN-08', error: `El campo Name de «Modify» no aceptó «${nombre}».` };
    }
    clickElement(dialogo.ok);
    const cerrado = await waitFor(() => (dialogoModify(root) ? null : true), 6000, 150);
    if (!cerrado) return { ok: false, codigo: 'E-ODN-08', error: 'Pulsé OK en «Modify», pero la ventana no se cerró (ODN pudo rechazar el nombre).' };
    // Ventana de confirmación en inglés (ej. «Operation succeeded»): pulsar su OK. Si es un error, se informa.
    const confirmacion = await waitFor(() => dialogosVisibles(root).find((d) => botonDe(d, ['OK', 'Confirm', 'Close'])), 3000, 150);
    let textoConfirmacion = '';
    if (confirmacion) {
      textoConfirmacion = textoDe(confirmacion).slice(0, 200);
      clickElement(botonDe(confirmacion, ['OK', 'Confirm', 'Close']));
      await sleep(500);
      if (/fail|error|invalid|exist|cannot|not allowed|fall/i.test(textoConfirmacion) && !/success/i.test(textoConfirmacion)) {
        return { ok: false, codigo: 'E-ODN-08', error: `ODN respondió: «${textoConfirmacion}».` };
      }
    }
    await sleep(800);
    const final = leerNombreBasicInfo(root);
    return { ok: true, nombreFinal: final || nombre, confirmacion: textoConfirmacion };
  }

  // ── Region del FAT en «Modify» (v3.6.0) ──
  // HTML real: en Modify, la fila Region es div#regionName (ev_textField) + button.browse-button («…»).
  // «…» abre la ventana «Choose» (.ev_Dialog): ul.search-selected li «Filter» → ul.search-input
  // (input Region Name + button.input-after-button OK) → chip «Selected» con su OK → tabla con la fila
  // del plano → radio (.ev_radio) → OK de .dialog-button → vuelve a Modify → OK → OK de la confirmación.
  async function abrirModify(root, codigo) {
    const titulo = tituloBasicInfo(root);
    if (!titulo) return { error: 'No veo «Basic Information»: abre el FAT en ODN.', codigo };
    const icono = iconoEditar(titulo, root);
    if (!icono) return { error: 'No encontré el ícono de editar (div.edit) junto a «Basic Information».', codigo };
    clickElement(icono);
    const dialogo = await waitFor(() => dialogoModify(root), 5000, 150);
    return dialogo ? { dialogo } : { error: 'Pulsé el ícono de editar, pero no apareció la ventana «Modify».', codigo };
  }

  function campoRegion(dialogo) {
    const c = dialogo.contenedor;
    const porId = c.querySelector('#regionName input, [id="regionName"] input');
    if (porId) return porId;
    const fila = [...c.querySelectorAll('div, li')].find((el) => /^\*?\s*region\b/i.test(textoDe(el)) && el.querySelector('input'));
    return fila?.querySelector('input') || null;
  }

  async function cancelarDialogo(root, dialogo) {
    const cancelar = botonDe(dialogo, ['Cancel', 'Cancelar']);
    if (cancelar) clickElement(cancelar);
    await waitFor(() => (isVisible(dialogo) && dialogo.isConnected ? null : true), 4000, 150);
  }

  async function confirmarModify(root, dialogo, codigo) {
    clickElement(dialogo.ok);
    const cerrado = await waitFor(() => (dialogoModify(root) ? null : true), 6000, 150);
    if (!cerrado) return { ok: false, codigo, error: 'Pulsé OK en «Modify», pero la ventana no se cerró (ODN pudo rechazar el cambio).' };
    const confirmacion = await waitFor(() => dialogosVisibles(root).find((d) => botonDe(d, ['OK', 'Confirm', 'Close'])), 3000, 150);
    let texto = '';
    if (confirmacion) {
      texto = textoDe(confirmacion).slice(0, 200);
      clickElement(botonDe(confirmacion, ['OK', 'Confirm', 'Close']));
      await sleep(500);
      if (/fail|error|invalid|exist|cannot|not allowed|fall/i.test(texto) && !/success/i.test(texto)) {
        return { ok: false, codigo, error: `ODN respondió: «${texto}».` };
      }
    }
    return { ok: true, confirmacion: texto };
  }

  async function leerRegion(root = document) {
    const a = await abrirModify(root, 'E-ODN-16');
    if (a.error) return { ok: false, codigo: a.codigo, error: a.error };
    const campo = campoRegion(a.dialogo);
    const region = campo ? String(readControlValue(campo) || '').trim() : null;
    // v3.8.0: también devuelve el Name que muestra «Modify» (lo usa Limpieza ODN).
    const campoN = a.dialogo.inputs.find((x) => x !== campo && /fat|\[/i.test(x.value)) || a.dialogo.inputs.find((x) => x !== campo);
    const nombre = String((campoN && readControlValue(campoN)) || '').trim() || leerNombreBasicInfo(root);
    await cancelarDialogo(root, a.dialogo.contenedor);
    if (region == null) return { ok: false, codigo: 'E-ODN-16', error: 'No encontré el campo «Region» en la ventana «Modify».', nombre };
    return { ok: true, region, nombre };
  }

  // Dentro de una ventana «Modify» abierta: «…» de Region → Choose → Filter → plano → OK → chip OK →
  // fila → radio → OK. Deja el campo Region con el plano (sin pulsar el OK de Modify).
  async function elegirRegionEnChoose(root, dialogo, campo, plano) {
    const fallo = (error) => ({ ok: false, codigo: 'E-ODN-16', error });
    const examinar = campo.closest('.custom-text-field')?.querySelector('button.browse-button')
      || dialogo.contenedor.querySelector('button.browse-button');
    if (!examinar) return fallo('No encontré el botón «…» (button.browse-button) de Region.');
    clickElement(examinar);
    const choose = await waitFor(() => dialogosVisibles(root).find((d) => d !== dialogo.contenedor && d.querySelector('ul.search-selected') && /choose/i.test(textoDe(d).slice(0, 60))), 6000, 150);
    if (!choose) return fallo('Pulsé «…» en Region, pero no apareció la ventana «Choose».');
    const salir = async (msg) => { await cancelarDialogo(root, choose); return fallo(msg); };
    const cajaRegion = () => [...choose.querySelectorAll('ul.search-input input')].find((x) => isVisible(x) && !/checkbox|radio|hidden/.test(x.type));
    if (!cajaRegion()) {
      const filtro = [...choose.querySelectorAll('ul.search-selected > li')].find((li) => /filter/i.test(textoDe(li)));
      if (!filtro) return salir('No encontré «Filter» en la ventana «Choose».');
      clickElement(filtro);
    }
    const caja = await waitFor(cajaRegion, 3000, 120);
    if (!caja) return salir('No apareció la caja «Region Name» en «Choose».');
    setInputValue(caja, plano);
    const okBuscar = choose.querySelector('ul.search-input button.input-after-button') || botonDe(choose.querySelector('ul.search-input') || choose, ['OK']);
    if (!okBuscar) return salir('No encontré el OK junto a «Region Name».');
    clickElement(okBuscar);
    await sleep(700);
    const okChip = [...choose.querySelectorAll('ul.search-selected button')].find((b) => isVisible(b) && /^ok$/i.test(textoDe(b)));
    if (okChip) { clickElement(okChip); await sleep(800); }
    const fila = await waitFor(() => [...choose.querySelectorAll('tr')].find((tr) => isVisible(tr)
      && [...tr.querySelectorAll('td')].some((td) => norm(td.getAttribute('title') || textoDe(td)) === norm(plano))), 8000, 150);
    if (!fila) return salir(`No encontré la región «${plano}» en la ventana «Choose».`);
    const radio = fila.querySelector('[role="radio"], .ev_radio');
    clickElement(radio || fila);
    const marcada = () => (radio?.getAttribute('aria-checked') === 'true' || fila.classList.contains('ev_tr_checked') || fila.querySelector('.ev_radio_span.checked') ? true : null);
    if (!(await waitFor(marcada, 1500, 120))) {
      clickElement(fila.querySelector('.ev_radio_span') || fila);
      if (!(await waitFor(marcada, 1500, 120))) return salir(`No pude marcar la región «${plano}».`);
    }
    const okFinal = choose.querySelector('.dialog-button button.ev_button.primary')
      || [...choose.querySelectorAll('button')].filter((b) => isVisible(b) && /^ok$/i.test(textoDe(b)) && !b.closest('ul.search-selected, ul.search-input')).pop();
    if (!okFinal) return salir('No encontré el OK final de «Choose».');
    clickElement(okFinal);
    const cerrada = await waitFor(() => (isVisible(choose) && choose.isConnected ? null : true), 5000, 150);
    if (!cerrada) return salir('Pulsé OK en «Choose», pero la ventana no se cerró.');
    const aplicado = await waitFor(() => (norm(readControlValue(campoRegion(dialogo) || campo)) === norm(plano) ? true : null), 3000, 150);
    return aplicado ? { ok: true } : fallo(`Elegí «${plano}», pero el campo Region de «Modify» no cambió.`);
  }

  // Una sola pasada por «Modify» (v3.7.0): cambia el Name y/o la Region y pulsa un solo OK.
  //   nombre: nuevo Device Name (o null) · region: plano que debe quedar en Region (o null)
  async function modificarFat(root = document, { nombre = null, region = null } = {}) {
    const codigo = nombre ? 'E-ODN-08' : 'E-ODN-16';
    const a = await abrirModify(root, codigo);
    if (a.error) return { ok: false, codigo, error: a.error };
    const { dialogo } = a;
    const abortar = async (r) => { await cancelarDialogo(root, dialogo.contenedor); return r; };
    let cambios = 0;
    if (nombre) {
      const campoN = dialogo.inputs.find((x) => /fat|\[/i.test(x.value)) || dialogo.inputs[0];
      campoN.focus?.();
      setNativeValue(campoN, nombre);
      campoN.dispatchEvent(new Event('input', { bubbles: true }));
      campoN.dispatchEvent(new Event('change', { bubbles: true }));
      if (readControlValue(campoN) !== nombre) return abortar({ ok: false, codigo: 'E-ODN-08', error: `El campo Name de «Modify» no aceptó «${nombre}».` });
      cambios += 1;
    }
    let regionAntes = null;
    let regionCambiada = false;
    if (region) {
      const campoR = campoRegion(dialogo);
      if (!campoR) return abortar({ ok: false, codigo: 'E-ODN-16', error: 'No encontré el campo «Region» en «Modify».' });
      regionAntes = String(readControlValue(campoR) || '').trim();
      if (norm(regionAntes) !== norm(region)) {
        const r = await elegirRegionEnChoose(root, dialogo, campoR, region);
        if (!r.ok) return abortar(r);
        regionCambiada = true;
        cambios += 1;
      }
    }
    if (!cambios) return abortar({ ok: true, sinCambio: true, region: regionAntes });
    const conf = await confirmarModify(root, dialogo, codigo);
    if (!conf.ok) return conf;
    await sleep(800);
    return { ok: true, nombreFinal: nombre ? (leerNombreBasicInfo(root) || nombre) : null, region: regionCambiada ? region : regionAntes, antes: regionAntes, regionCambiada, confirmacion: conf.confirmacion };
  }

  async function cambiarRegion(root = document, plano) {
    if (!plano) return { ok: false, codigo: 'E-ODN-16', error: 'No hay plano para poner en Region.' };
    const r = await modificarFat(root, { region: plano });
    return r.ok && r.sinCambio ? { ...r, sinCambio: true } : r;
  }

  // ── Búsqueda alternativa 1: Filter → Clear → pegar el plano → OK (→ segundo OK si aparece) ──
  function botonFiltro(root, texto) {
    return visibles(root, 'ul.search-selected button, ul.search-selected [role="button"], button.ev_button')
      .find((b) => textoDe(b).toLowerCase() === texto.toLowerCase()) || null;
  }

  function campoDeviceNameFiltro(root) {
    const area = visibles(root, SEL.filtroArea);
    const inputs = area.flatMap((a) => [...a.querySelectorAll('input')])
      .filter((x) => isVisible(x) && !/checkbox|radio|hidden/.test(x.type) && !x.closest('.ev_datepicker'));
    return inputs.find((x) => /device\s*name/i.test(`${fieldHint(x)} ${x.closest('li')?.textContent || ''}`)) || inputs[0] || null;
  }

  // v3.11.1: Filter por plano con la MISMA secuencia que ya funciona con el SN en Limpieza
  // (filtrarPor): Clear → Filter → «Device Name» en azul → pegar el plano → OK de la caja → OK de ARRIBA
  // → comprobar con «Total records» que la búsqueda se aplicó. Se prueba en SUB BOX y luego en END BOX.
  // Antes (≤ v3.11.0) se pulsaba el primer «OK» y el de arriba casi nunca: el filtro no se aplicaba.
   async function buscarPorFiltro(root, plano, nroFat, intervalMs) {
    if (!visibles(root, SEL.filtroBoton).some((li) => /filter/i.test(textoDe(li))) && !opcionTipo(root, 'Device Name')) {
      return { error: 'Filter: no encontré «Filter» (ul.search-selected li).' };
    }
    // Subir siempre a la carpeta raíz «region» del árbol izquierdo antes de filtrar.
    await ODN.selectRootRegion?.(root, 1500, intervalMs);

    const cajas = ['SUB BOX', 'END BOX']
      .map((nombre) => ({ nombre, tab: ODN.findCategoryTab?.(root, nombre) }))
      .filter((c) => c.tab?.element);
    const pasadas = cajas.length ? cajas : [{ nombre: 'vista actual', tab: null }];
    const errores = [];
    for (const pasada of pasadas) {
      if (pasada.tab?.element) {
        const antes = firmaLista(root);
        const tabActual = ODN.findCategoryTab?.(root, pasada.nombre) || pasada.tab;
        if (tabActual?.element) {
          ODN.clickCategory?.(tabActual);
          await waitFor(() => { const f = firmaLista(root); return f && f !== antes ? true : null; }, 300, 60);
        }
      }
      let f = await filtrarPor(root, 'Device Name', plano, intervalMs);
      if (!f.error && !filtroAplicado(root, f, plano)) {
        f = await filtrarPor(root, 'Device Name', plano, intervalMs);
        if (!f.error && !filtroAplicado(root, f, plano)) f = { error: `el filtro no se aplicó (Total records sigue en ${totalRegistros(root) ?? '?'}).` };
      }
      if (f.error) { errores.push(`${pasada.nombre}: ${f.error}`); continue; }
      let device = await waitFor(() => findDeviceElement(root, plano, nroFat), 2500, intervalMs);
      if (!device && ODN.ensurePageSize) {
        await ODN.ensurePageSize(root, 100, 900, intervalMs);
        device = await waitFor(() => findDeviceElement(root, plano, nroFat), 1500, intervalMs);
      }
      if (device) return { device, via: `Filter (${pasada.nombre})` };
      if (ODN.candidatosFat?.length > 1) return { error: `Filter: hay varios FAT parecidos para ${plano} FAT ${nroFat}.` };
      errores.push(`${pasada.nombre}: filtré ${plano}, pero no apareció el FAT ${nroFat}`);
    }
    return { error: `Filter: ${errores.join(' · ')}.` };
  }



  // ¿La lista cambió con el filtro? (Total records distinto, otra lista, o filas con el texto buscado.)
  function filtroAplicado(root, f, texto) {
    const total = totalRegistros(root);
    if (total != null && f.totalAntes != null && total !== f.totalAntes) return true;
    if (firmaLista(root) !== f.firmaAntes) return true;
    return filasCon(root, texto).length > 0 && (f.totalAntes == null || total == null);
  }

  function selectorTipo(root) {
    const exacto = visibles(root, SEL.tipoBusqueda)[0];
    if (exacto) return exacto;
    return visibles(root, 'span, div, input').filter((el) => {
      if (el.closest('.ev_popup_container')) return false;
      const t = el.tagName === 'INPUT' ? el.value : textoDe(el);
      return TIPOS_BUSQUEDA.some((tipo) => norm(t) === norm(tipo));
    }).sort((a, b) => subtreeSize(a) - subtreeSize(b))[0] || null;
  }

  function tipoActual(el) {
    return norm(el.getAttribute?.('title') || (el.tagName === 'INPUT' ? el.value : textoDe(el)));
  }

  function irAlMapa(root) {
    if (enResourceMap(root)) return { ok: true, yaEnMapa: true };
    const pestaña = visibles(root, SEL.resourceMap)[0]
      || buscarPorTexto(root, 'Resource Map', { selector: 'span, a, div' });
    if (!pestaña) return { ok: false, error: 'Resource Map: no encontré «Resource Map».' };
    setTimeout(() => { try { clickElement(pestaña); } catch (e) {} }, 300);
    return { ok: true, navegando: true };
  }

  // ── Resource Map (v3.11.1) ──
  // El mapa es un <canvas> (OpenLayers): los círculos no son elementos. Pero la caja de ARRIBA
  // («Enter a device name.», #ev_search_10001_searchInput) muestra una lista de sugerencias
  // (#ev_popup_10000.ev_popup.search-result) con los nombres que coinciden. El asistente:
  //   1) escribe el plano (o el nombre completo con hilos) SOLO en esa caja (nunca en «Enter a region name»),
  //   2) lee las sugerencias apenas aparecen y hace clic en el FAT que cumple la nomenclatura,
  //   3) sin coincidencia → rmSinResultado (el panel pide los hilos); con hilos y sin coincidencia → manual.
  // Después el usuario ubica el círculo, pulsa «Details» y «Ya lo abrí» (o el flujo sigue solo al detectarlo).
  // Solo el mapa tiene el canvas (#resource-map / .ol-viewport) y el selector de tipo (span.search-select).
  function enResourceMap(root) {
    const doc = root?.ownerDocument || root;
    const hash = doc?.defaultView?.location?.hash || '';
    return /resourceShow/i.test(hash) || visibles(root, '#resource-map, .ol-viewport').length > 0 || visibles(root, SEL.tipoBusqueda).length > 0;
  }

  function esCajaRegiones(el) {
    return /region/i.test(`${el?.getAttribute?.('placeholder') || ''} ${el?.getAttribute?.('title') || ''}`);
  }

  function cajaMapa(root) {
    const todas = visibles(root, 'input.ev_searchInput, input[id^="ev_search_"][id$="_searchInput"], input.search-input')
      .filter((x) => !esCajaRegiones(x) && !x.readOnly && !x.disabled && !x.closest('ul.search-area'));
    return visibles(root, '#ev_search_10001_searchInput').find((x) => !esCajaRegiones(x))
      || todas.find((x) => /device|enter a|sn|alias|address|latitud/i.test(x.getAttribute('placeholder') || ''))
      || null;
  }

  function cajaRegiones(root) {
    return visibles(root, 'input').find(esCajaRegiones) || null;
  }

  // Lista de sugerencias abierta debajo de la caja de arriba.
  function popupSugerencias(root) {
    return visibles(root, '#ev_popup_10000, .ev_popup.search-result, .search-result').find((p) => mostrado(p)) || null;
  }

  function itemsSugerencias(popup) {
    const todos = [...popup.querySelectorAll('li, [role="option"], .ev_popup_option, div, span, a, p')]
      .filter((el) => isVisible(el) && /\/|FAT/i.test(textoDe(el)) && textoDe(el).length < 200);
    return todos.filter((el) => !todos.some((o) => o !== el && el.contains(o)));
  }

  // Volver a «ODN Resource» si ODN quedó en el Resource Map (así el árbol no escribe en la caja de regiones del mapa).
  async function irAOdnResource(root, intervalMs = 100) {
    if (!enResourceMap(root)) return { ok: true, cambio: false };
    const menu = menuOdnResource(root);
    if (!menu) return { ok: false, error: 'ODN quedó en Resource Map y no encontré el menú «ODN Resource».' };
    clickElement(menu);
    const listo = await waitFor(() => (!enResourceMap(root) ? true : null), 8000, intervalMs);
    if (!listo) {
      // No se bloquea la búsqueda: se anota y se sigue (el árbol puede estar igual a la vista).
      registrarDiagnostico?.({ codigo: 'E-ODN-02', mensaje: 'Pulsé «ODN Resource», pero ODN parece seguir en el Resource Map. Sigo con la búsqueda.' });
      return { ok: true, cambio: true, aviso: true };
    }
    await sleep(300);
    return { ok: true, cambio: true };
  }

  // consulta: lo que se escribe en la caja (por defecto el plano; o el nombre completo con hilos).
  async function buscarEnResourceMap(root, plano, nroFat, intervalMs, consulta = null) {
    ODN.resultadoMapa = null;
    if (!enResourceMap(root)) {
      const pestaña = visibles(root, 'span[title="Resource Map"]')[0] || visibles(root, SEL.resourceMap)[0] || buscarPorTexto(root, 'Resource Map', { selector: 'span, a, div' });
      if (!pestaña) return { error: 'Resource Map: no encontré «Resource Map» (span[title="Resource Map"]).' };
      clickElement(pestaña);
      await waitFor(() => (selectorTipo(root) || cajaMapa(root) ? true : null), 6000, intervalMs);
    }
    await cerrarAvisosOdn(root); // el vigilante también lo cierra si sale tarde
    const tipo = await waitFor(() => selectorTipo(root), 6000, intervalMs);
    if (!tipo) return { error: 'Resource Map: no encontré el selector de tipo (span.search-select).' };
    if (tipoActual(tipo) !== 'device name') {
      clickElement(tipo);
      const opcion = await waitFor(() => visibles(root, SEL.opcionDeviceName)[0], 3000, intervalMs);
      if (!opcion) return { error: 'Resource Map: no apareció la opción «Device Name» en el selector.' };
      clickElement(opcion);
      await waitFor(() => (tipoActual(selectorTipo(root) || tipo) === 'device name' ? true : null), 1500, intervalMs);
    }
    // v3.12.0: la caja de regiones de la izquierda NO se toca (ni se escribe ni se borra).
    const cercaDelTipo = () => {
      let cont = tipo.parentElement;
      for (let i = 0; i < 5 && cont; i += 1) {
        const x = [...cont.querySelectorAll('input')].find((y) => isVisible(y) && !/checkbox|radio|hidden/.test(y.type) && !y.readOnly && !esCajaRegiones(y));
        if (x) return x;
        cont = cont.parentElement;
      }
      return null;
    };
    const campo = await waitFor(() => cajaMapa(root) || cercaDelTipo(), 3000, intervalMs);
    if (!campo) return { error: 'Resource Map: no encontré la caja de arriba «Enter a device name.» (#ev_search_10001_searchInput).' };
    const texto = consulta || plano;
    setInputValue(campo, texto);
    campo.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
    // Esperar la lista de sugerencias de ESTE texto (o «No data»), sin esperas fijas:
    // sigue apenas aparece un nombre con el plano, o cuando la lista deja de cambiar 600 ms.
    // Si en 1,5 s no salió ninguna lista, pulsa la lupa una vez.
    const cabeza = ODN.esqueleto ? ODN.esqueleto(plano) : norm(plano);
    const conCabeza = (el) => (ODN.esqueleto ? ODN.esqueleto(textoDe(el)) : norm(textoDe(el))).includes(cabeza);
    let ultimo = null;
    let desde = Date.now();
    let lupaPulsada = false;
    const inicio = Date.now();
    const pulsarLupa = () => {
      if (lupaPulsada || Date.now() - inicio < 1500) return;
      lupaPulsada = true;
      const lupa = campo.parentElement?.querySelector('.ev_searchInput_search');
      if (lupa) clickElement(lupa);
    };
    const leido = await waitFor(() => {
      const popup = popupSugerencias(root);
      if (!popup) { pulsarLupa(); return null; }
      const txt = textoDe(popup);
      if (txt !== ultimo) { ultimo = txt; desde = Date.now(); }
      const items = itemsSugerencias(popup);
      if (!items.length && !/no data/i.test(txt)) pulsarLupa();
      if (items.some(conCabeza)) return { items };
      if (/no data/i.test(txt) && readControlValue(campo) === texto) return { items: [] };
      if (items.length && Date.now() - desde >= 600) return { items };
      return null;
    }, 5000, 100);
    const items = leido?.items || [];
    ODN.candidatosFat = [];
    const elegido = items.length ? elegirEnLista(items, plano, nroFat) : null;
    if (elegido) {
      const nombre = extractDeviceName(textoDe(elegido), plano, nroFat) || textoDe(elegido);
      (ODN.clickElement || clic)(elegido);
      elegido.click?.();
      await sleep(300);
      await cerrarAvisosOdn(root);
      ODN.resultadoMapa = { esperaMapa: true, enMapa: true, elegido: true, nombreMapa: nombre };
      return { error: `Resource Map: elegí «${nombre}» en las sugerencias. Ubícalo en el mapa, ábrelo (Details) y pulsa «Ya lo abrí».`, ...ODN.resultadoMapa };
    }
    if (ODN.candidatosFat?.length > 1) {
      ODN.resultadoMapa = { enMapa: true };
      return { error: `Resource Map: hay varios FAT posibles en las sugerencias para ${plano} FAT ${nroFat}.`, enMapa: true };
    }
    if (!consulta) {
      // Sin coincidencia con el plano: el panel pide los hilos y vuelve a buscar con el nombre completo.
      ODN.resultadoMapa = { rmSinResultado: true, enMapa: true };
      return { error: `Resource Map: escribí «${texto}» y en las sugerencias no está el FAT ${nroFat}.`, ...ODN.resultadoMapa };
    }
    ODN.resultadoMapa = { esperaMapa: true, enMapa: true, elegido: false, nombreMapa: texto };
    return { error: `Resource Map: escribí «${texto}» y no apareció en las sugerencias. Búscalo en el mapa, ábrelo (Details) y pulsa «Ya lo abrí».`, ...ODN.resultadoMapa };
  }

  // Elige el FAT en una lista de resultados con las mismas reglas que findDeviceElement:
  // número exacto entre paréntesis, nombre exacto primero, y si hay varios que sirven, no elige (candidatos).
  function elegirEnLista(items, plano, nroFat) {
    const hallados = items.map((el) => ({ el, nombre: extractDeviceName(textoDe(el), plano, nroFat) })).filter((h) => h.nombre);
    const internos = hallados.filter((h) => !hallados.some((o) => o !== h && h.el.contains(o.el)));
    const porNombre = new Map();
    for (const h of internos) {
      const clave = h.nombre.toUpperCase().replace(/\s+/g, '');
      if (!porNombre.has(clave)) porNombre.set(clave, { ...h, puntaje: ODN.nombreForzado ? 1 : (ODN.puntajeFat?.(h.nombre, plano, nroFat) ?? 1) });
    }
    const lista = [...porNombre.values()].sort((a, b) => b.puntaje - a.puntaje);
    if (!lista.length) return null; // los «parecidos» (otra letra u otro número) quedan en ODN.parecidosFat
    const exactos = lista.filter((x) => x.puntaje >= 0.999);
    const dudosos = exactos.length ? exactos : lista;
    if (dudosos.length > 1 && !ODN.nombreForzado) {
      ODN.candidatosFat = dudosos.map((x) => x.nombre);
      return null;
    }
    return dudosos[0].el;
  }

  // ── v3.12.0: búsqueda por el sistema (la misma consulta que usa la caja de arriba del Resource Map) ──
  // GET /rest/odnvisualizerservice/web/v1/gis/fuzzy-search-device?input=<texto codificado DOS veces>&mapType=OSM&searchType=Name
  // Responde [{ value, sn, lng, lat, netId }] (como máximo ~20). Funciona con la sesión abierta, sin cabeceras
  // especiales (prueba del usuario: estado 200). No devuelve deviceId. Con el SN se abre el FAT por el
  // Filter «Device SN» (buscarPorSn), sin salir de ODN Resource.
  const URL_BUSQUEDA_SISTEMA = '/rest/odnvisualizerservice/web/v1/gis/fuzzy-search-device';

  async function consultarSistema(texto) {
    const url = `${URL_BUSQUEDA_SISTEMA}?input=${encodeURIComponent(encodeURIComponent(texto))}&mapType=OSM&searchType=Name`;
    let res;
    try {
      res = await fetch(url, { credentials: 'include', headers: { accept: 'application/json, text/plain, */*' } });
    } catch (e) {
      return { error: `el sistema no respondió (${e?.message || e}).` };
    }
    if (!res.ok) return { error: `el sistema respondió ${res.status}.`, estado: res.status };
    try {
      const lista = await res.json();
      return Array.isArray(lista) ? { lista } : { error: 'respuesta inesperada del sistema.' };
    } catch (e) {
      return { error: 'la respuesta del sistema no es JSON.' };
    }
  }

  // Elige el FAT en la respuesta con las mismas reglas que en ODN (número, similitud por formato, EXP).
  function elegirEnSistema(lista, plano, nroFat) {
    const porNombre = new Map();
    for (const it of lista) {
      if (!it || !it.value || !it.sn) continue;
      const nombre = extractDeviceName(String(it.value), plano, nroFat);
      if (!nombre) continue;
      const clave = String(it.value).toUpperCase().replace(/\s+/g, '');
      if (!porNombre.has(clave)) porNombre.set(clave, { nombre: String(it.value), sn: String(it.sn), puntaje: ODN.nombreForzado ? 1 : (ODN.puntajeFat?.(nombre, plano, nroFat) ?? 1) });
    }
    const todos = [...porNombre.values()].sort((a, b) => b.puntaje - a.puntaje);
    if (!todos.length) return { ninguno: true };
    const exactos = todos.filter((x) => x.puntaje >= 0.999);
    const posibles = exactos.length ? exactos : todos;
    if (posibles.length > 1 && !ODN.nombreForzado) return { candidatos: posibles.map((x) => x.nombre) };
    return { elegido: posibles[0] };
  }

  async function buscarPorSistema(root, plano, nroFat, intervalMs) {
    const consultas = [plano];
    for (const texto of consultas) {
      const r = await consultarSistema(texto);
      if (r.error) return { error: `Sistema: ${r.error}` };
      const e = elegirEnSistema(r.lista, plano, nroFat);
      if (e.candidatos) {
        ODN.candidatosFat = e.candidatos;
        return { error: `Sistema: hay varios FAT posibles para ${plano} FAT ${nroFat}.` };
      }
      if (e.elegido) {
        const abierto = await buscarPorSn(root, e.elegido.sn, { nombreExacto: e.elegido.nombre, intervalMs, sinMenu: true });
        if (abierto.ok) {
          return { device: { text: abierto.deviceName || e.elegido.nombre, element: null }, yaAbierto: true, via: `Sistema (SN ${e.elegido.sn}, ${abierto.caja || ''})` };
        }
        return { error: `Sistema: encontré «${e.elegido.nombre}» (SN ${e.elegido.sn}), pero no pude abrirlo con el Filter Device SN: ${abierto.error || 'sin detalle'}.` };
      }
      const incompleta = r.lista.length >= 20 ? ' (la lista llega incompleta: el sistema da como máximo unos 20)' : '';
      return { error: `Sistema: «${texto}» dio ${r.lista.length} resultado(s), ninguno es el FAT ${nroFat}${incompleta}.` };
    }
    return { error: 'Sistema: sin resultado.' };
  }

  // v3.12.1: búsqueda rápida, ANTES del árbol (la llama searchAndValidate en 09-odn-validacion.js).
  // TOA solo da el Device Name (plano + número de FAT). El SN no viene de TOA: lo entrega ODN en la misma
  // ficha de cada nombre; se elige por nombre y ese SN se usa solo para abrir el FAT con el Filter Device SN.
  async function buscarRapida(root, plano, nroFat, { intervalMs = 100 } = {}) {
    const r = await consultarSistema(plano);
    if (r.error) return { error: `Sistema: ${r.error}` };
    const e = elegirEnSistema(r.lista, plano, nroFat);
    if (e.candidatos) {
      ODN.candidatosFat = e.candidatos;
      return { intentado: true, candidatos: true };
    }
    if (e.elegido) {
      const abierto = await buscarPorSn(root, e.elegido.sn, { nombreExacto: e.elegido.nombre, intervalMs, sinMenu: true });
      if (abierto.ok) {
        return { device: { text: abierto.deviceName || e.elegido.nombre, element: null }, yaAbierto: true, via: `Sistema (SN ${e.elegido.sn}${abierto.caja ? `, ${abierto.caja}` : ''})` };
      }
      registrarDiagnostico({ codigo: 'E-ODN-15', mensaje: `Sistema: encontré «${e.elegido.nombre}», pero el Filter Device SN no lo abrió: ${abierto.error || 'sin detalle'}. Sigo con el árbol.` });
      return { intentado: true, error: abierto.error };
    }
    if (r.lista.length >= 20) return { intentado: true, incompleta: true }; // puede estar fuera de los ~20: árbol
    return { intentado: true, noExiste: true, total: r.lista.length };
  }

  // La usa 09-odn-validacion.js cuando el árbol / SUB BOX / END BOX no encuentran el FAT.
  // v3.12.0: Filter → Sistema → (si nada) pide ir al Resource Map. NO pulsa «Resource Map» aquí: el mapa es
  // OTRA página y, al cambiar, esta búsqueda se cortaba y se reintentaba desde el inicio (escribía en la caja de
  // regiones, la borraba y pulsaba «ODN Resource»). Ahora el panel llama IR_AL_MAPA y luego BUSCAR_RM.
    async function buscarAlternativa(root, plano, nroFat, opciones = {}) {
    const intervalMs = opciones.intervalMs ?? 120;
    const intentos = [];
    const porFiltro = await protegido('Búsqueda alternativa: Filter', () => buscarPorFiltro(root, plano, nroFat, intervalMs), { error: 'Filter: error inesperado.' });
    if (porFiltro?.device) return porFiltro;
    intentos.push(porFiltro?.error);
    registrarDiagnostico({ codigo: 'E-ODN-09', mensaje: porFiltro?.error || 'Filter sin resultado.', detalle: { plano, nroFat } });
    if (ODN.candidatosFat?.length > 1) return { device: null, intentos: intentos.filter(Boolean) };
    if (opciones.sinSistema) {
      return { device: null, intentos: intentos.filter(Boolean) };
    }
    const porSistema = await protegido('Búsqueda alternativa: Sistema', () => buscarPorSistema(root, plano, nroFat, intervalMs), { error: 'Sistema: error inesperado.' });
    if (porSistema?.device) return porSistema;
    intentos.push(porSistema?.error);
    registrarDiagnostico({ codigo: 'E-ODN-15', mensaje: porSistema?.error || 'Sistema sin resultado.', detalle: { plano, nroFat } });
    if (ODN.candidatosFat?.length > 1) return { device: null, intentos: intentos.filter(Boolean) };
    return { device: null, intentos: intentos.filter(Boolean) };
  }



  // ── Limpieza ODN: búsqueda por Device SN (v3.9.0, con el HTML real) ──
  // Filter abre ul.search-area. Allí, ul.search-input tiene 4 opciones (li > p): Device Name, Device SN,
  // Model, Installation Address; la elegida se pinta de azul (rgb(27,138,219)). Hay UNA sola caja
  // (input.ev_textField_input, ej. #ev_tf_10000_input) con su OK al lado (button.input-after-button).
  // Tras ese OK aparecen arriba, en ul.search-selected, «Clear» (#ev_bt_1001) y «OK» (#ev_bt_1002):
  // ese segundo OK aplica la búsqueda. Clear y OK de arriba solo existen si ya hubo una búsqueda.
  const AZUL_ELEGIDO = /27,\s*138,\s*219/;

  // Visible de verdad: ningún antepasado con display:none o visibility:hidden (el área de Filter
  // se oculta con display:none en un contenedor de arriba).
  function mostrado(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = globalThis.getComputedStyle ? getComputedStyle(n) : n.style;
      if (cs.display === 'none' || cs.visibility === 'hidden' || n.hidden) return false;
    }
    return true;
  }

  function opcionTipo(root, texto) {
    const re = new RegExp(`^${texto.replace(/\s+/g, '\\s*')}$`, 'i');
    return visibles(root, 'ul.search-input > li').find((li) => mostrado(li) && re.test(textoDe(li.querySelector('p') || li))) || null;
  }

  function tipoElegido(li) {
    const p = li?.querySelector('p');
    if (!p) return false;
    const color = `${p.getAttribute('style') || ''} ${globalThis.getComputedStyle ? getComputedStyle(p).color : ''}`;
    return AZUL_ELEGIDO.test(color);
  }

  function cajaBusqueda(root) {
    return visibles(root, 'ul.search-area input.ev_textField_input, ul.search-area input[type="search"], ul.search-area input[id^="ev_tf_"]')
      .find((x) => !x.readOnly && !x.disabled && !x.closest('.ev_datepicker') && mostrado(x)) || null;
  }

  function botonArriba(root, texto) {
    return visibles(root, 'ul.search-selected button').find((b) => mostrado(b) && textoDe(b).toLowerCase() === texto.toLowerCase()) || null;
  }

  // v3.11.1: la secuencia probada del SN, para cualquier tipo («Device SN» o «Device Name»).
  async function filtrarPorSn(root, sn, intervalMs) {
    return filtrarPor(root, 'Device SN', sn, intervalMs);
  }

  async function filtrarPor(root, tipo, valor, intervalMs) {
    const sn = valor; // (nombre histórico de la variable en los mensajes de diagnóstico)
    // 1) Si quedó una búsqueda anterior, aparecen Clear / OK arriba: Clear primero.
    const limpiar = botonArriba(root, 'Clear');
    if (limpiar) { clickElement(limpiar); await waitFor(() => (botonArriba(root, 'Clear') ? null : true), 1500, intervalMs); await sleep(120); }
    // 2) Abrir Filter si el área no está a la vista.
    if (!opcionTipo(root, tipo)) {
      const filtro = visibles(root, SEL.filtroBoton).find((li) => /^filter$/i.test(textoDe(li)))
        || buscarPorTexto(root, 'Filter', { selector: 'li, p, span, div, a, button' });
      if (!filtro) return { error: 'Filter: no encontré «Filter» (ul.search-selected li).' };
      clickElement(filtro);
    }
    const opcion = await waitFor(() => opcionTipo(root, tipo), 3000, intervalMs);
    if (!opcion) return { error: `Filter: no apareció la opción «${tipo}» (ul.search-input li > p).` };
    // 3) Elegir el tipo y comprobar que quede en azul.
    if (!tipoElegido(opcion)) {
      clickElement(opcion.querySelector('p') || opcion);
      const azul = await waitFor(() => (tipoElegido(opcionTipo(root, tipo)) ? true : null), 2000, intervalMs);
      if (!azul) {
        // Algunas versiones abren la flecha (svg) en vez de elegir: se intenta con el ícono.
        const flecha = opcion.querySelector('svg');
        if (flecha) { clickElement(flecha); await waitFor(() => (tipoElegido(opcionTipo(root, tipo)) ? true : null), 600, intervalMs); }
        if (!tipoElegido(opcionTipo(root, tipo))) {
          registrarDiagnostico?.({ codigo: tipo === 'Device SN' ? 'E-LIM-04' : 'E-ODN-09', mensaje: `Pulsé «${tipo}», pero no se pintó de azul. Sigo con la búsqueda.`, detalle: { valor: sn } });
        }
      }
    }
    // 4) Pegar el valor en la caja y pulsar el OK de al lado.
    const caja = await waitFor(() => cajaBusqueda(root), 3000, intervalMs);
    if (!caja) return { error: 'Filter: no encontré la caja de búsqueda (input.ev_textField_input).' };
    const firmaAntes = firmaLista(root);
    const totalAntes = totalRegistros(root);
    setInputValue(caja, sn);
    const okLado = caja.closest('li')?.querySelector('button.input-after-button')
      || visibles(root, 'ul.search-area button.input-after-button')[0];
    if (!okLado) return { error: 'Filter: no encontré el OK junto a la caja (button.input-after-button).' };
    clickElement(okLado);
    // 5) Segundo OK, arriba (aparece recién tras el primero).
    const okArriba = await waitFor(() => botonArriba(root, 'OK'), 3000, intervalMs);
    if (okArriba) clickElement(okArriba); // v3.12.1: sin pausa fija; el paso 6 espera a que la lista cambie
    // 6) Esperar a que la lista cambie o aparezca una fila con el SN.
    await waitFor(() => (filasCon(root, sn).length || firmaLista(root) !== firmaAntes
      || (totalAntes != null && totalRegistros(root) != null && totalRegistros(root) !== totalAntes) ? true : null), 8000, intervalMs);
    await sleep(150);
    return { ok: true, firmaAntes, totalAntes };
  }

  // Elementos visibles que contienen un Device Name de FAT (solo los más internos).
  function elementosConNombreFat(root) {
    const hallados = [];
    for (const el of visibles(root, 'td, [role="gridcell"], a, span, div, li, p')) {
      if (el.closest?.('#odn-floating-assistant-host, #odn-limpieza-host, ul.search-area, ul.search-selected, .ev_Dialog')) continue;
      const t = (el.getAttribute?.('title') || textoDe(el)).trim();
      if (!t || t.length > 300) continue;
      const nombres = ODN.nombresEnTexto ? ODN.nombresEnTexto(t) : [];
      const nombre = nombres.find((n) => /^[A-Z]{4}\d{3}/i.test(n.replace(/^[^A-Z]*/i, ''))) || nombres[0];
      if (nombre) hallados.push({ el, nombre });
    }
    return hallados.filter((h) => !hallados.some((o) => o !== h && h.el.contains(o.el)));
  }

  function firmaLista(root) {
    return elementosConNombreFat(root).map((h) => h.nombre).join('|');
  }

  // Filas (tr / role=row) que muestran el texto buscado (SN o plano): el nombre de esa fila es el FAT.
  function filasCon(root, texto) {
    const buscado = norm(texto);
    return visibles(root, 'tr, [role="row"]').filter((fila) => !fila.closest('#odn-limpieza-host, .ev_Dialog')
      && norm(textoDe(fila)).includes(buscado));
  }
  const filasConSn = filasCon;

  function menuOdnResource(root) {
    return visibles(root, 'span[title="ODN Resource"], a, span, div, li').filter((el) => /^odn resource$/i.test(textoDe(el)))
      .sort((a, b) => subtreeSize(a) - subtreeSize(b))[0] || null;
  }

  // «Total records: 127900» debajo de la tabla de ODN: sirve para saber si el filtro se aplicó.
  function totalRegistros(root) {
    const el = visibles(root, 'span, div, p, label').filter((e) => /^total records\s*:?\s*\d+$/i.test(textoDe(e).trim()))
      .sort((x, y) => subtreeSize(x) - subtreeSize(y))[0];
    return el ? Number(textoDe(el).match(/(\d+)/)[1]) : null;
  }

  // Devuelve { device:{el,nombre} } o { candidatos:[...] } o { error, noAplicado? }.
  // v3.10.0: comprueba que el filtro se aplicó (Total records cambió o hay una fila con el SN).
  function elegirPorSn(root, sn, nombreExacto, f) {
    let lista = [];
    // v3.11.0: UN solo nombre por fila (el más largo: el completo del title, no el cortado con «…»).
    for (const fila of filasConSn(root, sn)) {
      const enFila = elementosConNombreFat(fila).sort((x, y) => y.nombre.length - x.nombre.length);
      if (enFila[0]) lista.push(enFila[0]);
    }
    const total = totalRegistros(root);
    if (!lista.length) {
      if (total === 0) return { error: `Sin resultados con el SN ${sn} (Total records: 0).` };
      const cambioTotal = total != null && f.totalAntes != null && total !== f.totalAntes;
      const ahora = elementosConNombreFat(root);
      const firma = ahora.map((h) => h.nombre).join('|');
      if (total != null && f.totalAntes != null && !cambioTotal && firma === f.firmaAntes) {
        return { error: `El filtro no se aplicó (Total records sigue en ${total}).`, noAplicado: true };
      }
      // Filtro aplicado: la lista quedó con pocos resultados.
      if ((cambioTotal && total <= 10) || (total == null && firma && firma !== f.firmaAntes)) lista = ahora;
    }
    const porNombre = new Map();
    for (const h of lista) {
      // Un nombre cortado («PUJL118-F/FAT…») es el mismo que el completo que empieza igual.
      const clave = h.nombre.toUpperCase().replace(/[.…]+$/, '');
      const ya = [...porNombre.keys()].find((k) => k.startsWith(clave) || clave.startsWith(k));
      if (ya) { if (clave.length > ya.length) { porNombre.delete(ya); porNombre.set(clave, h); } } else porNombre.set(clave, h);
    }
    const unicos = [...porNombre.values()];
    if (nombreExacto) {
      const elegido = unicos.find((h) => h.nombre.toUpperCase() === String(nombreExacto).toUpperCase());
      return elegido ? { device: elegido } : { error: `No encontré «${nombreExacto}» en la lista.` };
    }
    if (!unicos.length) return { error: `No apareció ningún FAT con el SN ${sn}.` };
    if (unicos.length > 1) return { candidatos: unicos.map((h) => h.nombre).slice(0, 6) };
    return { device: unicos[0] };
  }

  // Abre el FAT de la lista igual que la búsqueda de actividades (09-odn-validacion.js), que ya funciona:
  // clic en el enlace del Device Name (clickElement + click). Si no abre, prueba la celda y doble clic.
  async function abrirDeLista(root, el) {
    const enlace = el.querySelector('a') || el.closest('a') || el;
    const objetivos = [enlace, el.closest('td, [role="gridcell"]') || el].filter((x, i, arr) => x && arr.indexOf(x) === i);
    for (const objetivo of objetivos) {
      objetivo.scrollIntoView?.({ block: 'center' });
      (ODN.clickElement || clic)(objetivo);
      objetivo.click?.();
      if (await waitFor(() => tituloBasicInfo(root), 6000, 150)) return true;
      objetivo.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      if (await waitFor(() => tituloBasicInfo(root), 4000, 150)) return true;
    }
    return false;
  }

  async function buscarPorSn(root = document, sn, { nombreExacto = null, intervalMs = 120, sinMenu = false } = {}) {
    const codigo = 'E-LIM-04';
    if (!sn) return { ok: false, codigo, error: 'La fila no tiene Device_SN.' };
    await cerrarAvisosOdn(root);
    const vuelta = await volverAPassiveDevice(root);
    if (!vuelta.ok) return { ok: false, codigo: vuelta.codigo, error: vuelta.error };
    // v3.11.0: si no está a la vista la lista con Filter (por ejemplo, ODN quedó en Resource Map), pulsar «ODN Resource».
    if (!sinMenu && !visibles(root, SEL.filtroBoton).some((li) => /filter/i.test(textoDe(li)))) {
      const menu = menuOdnResource(root);
      if (menu) {
        clickElement(menu);
        // v3.13.0: sin los 0,5 s fijos: el paso siguiente (filtrarPor) ya espera cada elemento que necesita.
        await waitFor(() => (visibles(root, SEL.filtroBoton).some((li) => /filter/i.test(textoDe(li))) ? true : null), 8000, 120);
      }
    }
    const cajas = ['SUB BOX', 'END BOX'].map((nombre) => ({ nombre, tab: ODN.findCategoryTab?.(root, nombre) })).filter((c) => c.tab);
    const pasadas = cajas.length ? cajas : [{ nombre: 'vista actual', tab: null }];
    const errores = [];
    let fallaTecnica = false;
    // v3.10.0: SUB BOX y luego END BOX SIEMPRE, aunque en la primera falle algún paso del filtro.
    for (const pasada of pasadas) {
      if (pasada.tab) {
        const tab = ODN.findCategoryTab?.(root, pasada.nombre) || pasada.tab; // se vuelve a buscar: la página cambia
        const antes = firmaLista(root);
        ODN.clickCategory(tab);
        // v3.13.0: hasta 0,8 s como antes, pero sigue apenas la lista de esa caja aparece (y 0,15 s para que asiente).
        if (await waitFor(() => { const f = firmaLista(root); return f && f !== antes ? true : null; }, 800, 80)) await sleep(150);
      }
      const f = await filtrarPorSn(root, sn, intervalMs);
      if (f.error) {
        fallaTecnica = true;
        errores.push(`${pasada.nombre}: ${f.error}`);
        registrarDiagnostico?.({ codigo, mensaje: `${pasada.nombre}: ${f.error}`, detalle: { sn } });
        continue;
      }
      const r = elegirPorSn(root, sn, nombreExacto, f);
      if (r.candidatos) return { ok: false, stage: 'search', candidatos: r.candidatos, error: `Hay ${r.candidatos.length} FAT con el SN ${sn}. Elige uno.` };
      if (r.device) {
        const abierto = await abrirDeLista(root, r.device.el);
        if (!abierto) return { ok: false, codigo, error: `Encontré «${r.device.nombre}» en ${pasada.nombre}, pero al pulsarlo no se abrió «Basic Information».`, deviceName: r.device.nombre };
        // v3.13.0: sin 0,5 s fijos: se espera solo a que se lea el nombre en «Basic Information».
        await waitFor(() => leerNombreBasicInfo(root), 500, 60);
        return { ok: true, deviceName: leerNombreBasicInfo(root) || r.device.nombre, caja: pasada.nombre };
      }
      if (r.noAplicado) fallaTecnica = true;
      errores.push(`${pasada.nombre}: ${r.error}`);
    }
    const texto = `No encontré el FAT con SN ${sn} (${errores.join(' · ')}).`;
    return fallaTecnica ? { ok: false, codigo, stage: 'search', error: texto } : { ok: false, stage: 'search', noEncontrado: true, error: texto };
  }

  // ── Mensajes desde background ──
  function puedeAtender(accion, root) {
    if (accion === 'ABRIR_DIAGRAMA') return Boolean(enlaceDiagrama(root));
    if (accion === 'CORREGIR_NOMBRE' || accion === 'LEER_REGION' || accion === 'CAMBIAR_REGION' || accion === 'MODIFICAR_FAT') return Boolean(tituloBasicInfo(root));
    if (accion === 'LEER_FAT_ABIERTO') return Boolean(tituloBasicInfo(root) || findPortSection(root));
    if (accion === 'BUSCAR_SN') return Boolean(visibles(root, SEL.filtroBoton).some((li) => /filter/i.test(textoDe(li))) || tituloBasicInfo(root) || menuOdnResource(root));
    return false;
  }

  function formatearBusqueda(r) {
    const ok = Boolean(r && r.stage === 'done');
    return {
      ok,
      stage: r?.stage || 'runtime',
      codigo: ok ? null : (r?.codigo || null),
      error: ok ? null : (r?.error || 'No encontré el FAT en ODN.'),
      deviceName: r?.deviceName || '',
      nomenclatura: r?.nomenclatura || null,
      puertos: ok ? (r.rows || []).map((x) => ({ port: x.port, ont: String(x.ont || '').trim() })) : [],
      via: r?.via || 'árbol',
      candidatos: ok ? [] : (r?.candidatos || []),
      esperaMapa: ok ? false : Boolean(r?.esperaMapa),
      nombreMapa: ok ? '' : (r?.nombreMapa || ''),
      rmSinResultado: ok ? false : Boolean(r?.rmSinResultado),
      enMapa: ok ? false : Boolean(r?.enMapa),
      elegido: ok ? false : Boolean(r?.elegido),
      parecidos: ok ? false : Boolean(r?.parecidos),
      mapa: ok ? null : (r?.mapa || null),
      irAlMapa: ok ? false : Boolean(r?.irAlMapa),
      yaEnMapa: ok ? false : Boolean(r?.yaEnMapa)
    };
  }

  if (runtime?.onMessage?.addListener) {
    runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.type !== 'ODN_ACCION') return undefined;
      const { accion, datos = {} } = message;
      // v3.13.0: los registros del Diagnóstico de esta pestaña dicen de qué grupo es (lo manda background).
      if (message.grupo != null) ODN.grupoActual = message.grupo;
      if (accion === 'BUSCAR_FAT') {
        // Solo responde el marco principal; si el visualizador está en un iframe, searchAndValidate le reenvía.
        if (window.top !== window.self) return undefined;
        protegido('ODN · BUSCAR_FAT', async () => {
          await cerrarAvisosOdn(document);
          const vuelta = await volverAPassiveDevice(document); // si quedó en el detalle del FAT anterior
          if (!vuelta.ok) return { stage: 'search', codigo: vuelta.codigo, error: vuelta.error };
          // v3.12.0: si ODN quedó en el Resource Map, NO se pulsa «ODN Resource»: se busca directo en el mapa
          // (el panel llama BUSCAR_RM). Así nunca se escribe en la caja de regiones del mapa.
          if (enResourceMap(document)) {
            return { stage: 'search', irAlMapa: true, yaEnMapa: true, error: 'ODN está en el Resource Map: busco directo ahí.' };
          }
          // Un filtro de la búsqueda anterior puede esconder el FAT en SUB BOX / END BOX: Clear.
          const limpiarFiltro = botonArriba(document, 'Clear');
          if (limpiarFiltro) {
            // v3.13.0: sin 0,4 s fijos: se sigue apenas «Clear» desaparece (como en filtrarPor).
            clickElement(limpiarFiltro);
            await waitFor(() => (botonArriba(document, 'Clear') ? null : true), 1500, 80);
          }
          ODN.candidatosFat = [];
          ODN.parecidosFat = [];
          ODN.resultadoMapa = null;
          ODN.nombreForzado = datos.nombreExacto || null; // el usuario eligió entre varios FAT parecidos
          // v3.11.0: «Expansión» marcada en TOA → solo sirve el FAT con EXP/Exp; sin marcar → sin EXP.
          ODN.expansionBuscada = typeof datos.expansion === 'boolean' ? datos.expansion : null;
          try {
            const r = await searchAndValidate({ plano: datos.plano, nroFat: datos.nroFat, cintillos: [], noCintillos: true, expansion: ODN.expansionBuscada }, { broadcast: true });
            if (r?.stage !== 'done' && ODN.candidatosFat?.length > 1) {
              return { ...r, candidatos: [...new Set(ODN.candidatosFat)].slice(0, 6), ...(ODN.resultadoMapa?.enMapa ? { enMapa: true } : {}) };
            }
            // v3.11.1: solo hay nombres con otra letra u otro número → se pregunta «¿Es este?» antes del mapa manual.
            if (r?.stage !== 'done' && ODN.parecidosFat?.length && !ODN.resultadoMapa?.elegido) {
              return { ...r, candidatos: [...ODN.parecidosFat], parecidos: true, mapa: ODN.resultadoMapa ? { ...ODN.resultadoMapa } : null };
            }
            if (r?.stage !== 'done' && ODN.resultadoMapa) return { ...r, ...ODN.resultadoMapa };
            return r;
          } finally {
            ODN.nombreForzado = null;
            ODN.expansionBuscada = null;
          }
        }, (e) => ({ stage: 'exception', error: `Error inesperado buscando en ODN: ${e?.message || e}` }))
          .then((r) => sendResponse(formatearBusqueda(r)));
        return true;
      }
      if (accion === 'BUSCAR_RM') {
        // Segundo intento en Resource Map con el nombre completo (plano + hilos escritos por el usuario).
        if (window.top !== window.self) return undefined;
        protegido('ODN · BUSCAR_RM', async () => {
          // v3.12.0: si aún no está en el mapa, pulsar «Resource Map» y responder ya (la página cambia).
          if (!enResourceMap(document) && !datos.sinNavegar) {
            const ir = irAlMapa(document);
            return ir.ok ? { ok: false, stage: 'search', navegando: true } : { ok: false, stage: 'search', error: ir.error };
          }
          await cerrarAvisosOdn(document);
          ODN.candidatosFat = [];
          ODN.parecidosFat = [];
          ODN.nombreForzado = datos.nombreExacto || null;
          ODN.expansionBuscada = typeof datos.expansion === 'boolean' ? datos.expansion : null;
          try {
            const r = await buscarEnResourceMap(document, datos.plano, datos.nroFat, 100, datos.consulta);
            const candidatos = ODN.candidatosFat?.length > 1 ? [...new Set(ODN.candidatosFat)].slice(0, 6) : [];
            if (!candidatos.length && ODN.parecidosFat?.length && !ODN.resultadoMapa?.elegido) {
              return { ok: false, stage: 'search', error: r?.error, candidatos: [...ODN.parecidosFat], parecidos: true, enMapa: true, mapa: ODN.resultadoMapa ? { ...ODN.resultadoMapa } : { esperaMapa: true, elegido: false, nombreMapa: datos.consulta || datos.plano } };
            }
            return { ok: false, stage: 'search', error: r?.error || 'Resource Map sin resultado.', candidatos, ...(ODN.resultadoMapa || {}), enMapa: true };
          } finally {
            ODN.nombreForzado = null;
            ODN.expansionBuscada = null;
          }
        }, (e) => ({ ok: false, stage: 'exception', error: `Error inesperado en Resource Map: ${e?.message || e}` }))
          .then(sendResponse);
        return true;
      }
      if (accion === 'IR_AL_MAPA') {
        if (window.top !== window.self) return undefined;
        sendResponse(enResourceMap(document) ? { ok: true, yaEnMapa: true } : irAlMapa(document));
        return false;
      }
      if (accion === 'BUSCAR_SN') {
        // Responde el marco que muestra el buscador de ODN (Filter) o el detalle de un FAT.
        if (!puedeAtender(accion, document)) return undefined;
        protegido('ODN · BUSCAR_SN', () => buscarPorSn(document, datos.sn, { nombreExacto: datos.nombreExacto || null }),
          (e) => ({ ok: false, stage: 'exception', error: `Error inesperado buscando por SN: ${e?.message || e}` }))
          .then(sendResponse);
        return true;
      }
      if (!puedeAtender(accion, document)) return undefined; // otro marco (o ninguno) responderá
      const tareas = {
        ABRIR_DIAGRAMA: () => abrirDiagrama(document),
        CORREGIR_NOMBRE: () => corregirNombre(document, datos.nombre),
        LEER_FAT_ABIERTO: () => leerFatAbierto(document),
        LEER_REGION: () => leerRegion(document),
        CAMBIAR_REGION: () => cambiarRegion(document, datos.plano),
        MODIFICAR_FAT: () => modificarFat(document, { nombre: datos.nombre || null, region: datos.region || null })
      };
      protegido(`ODN · ${accion}`, tareas[accion], (e) => ({ ok: false, stage: 'exception', error: `Error inesperado en ODN (${accion}): ${e?.message || e}` }))
        .then(sendResponse);
      return true;
    });
  }

  Object.assign(ODN, { SEL_ODN: SEL, cerrarAvisosOdn, volverAPassiveDevice, enDetalleDeFat, leerNombreBasicInfo, leerFatAbierto, abrirDiagrama, corregirNombre, buscarPorFiltro, buscarEnResourceMap, buscarAlternativa, buscarRapida, buscarPorSistema, consultarSistema, elegirEnSistema, irAlMapa, filtrarPor, filtroAplicado, enResourceMap, cajaMapa, cajaRegiones, irAOdnResource, popupSugerencias, itemsSugerencias, elegirEnLista, leerRegion, cambiarRegion, modificarFat, buscarPorSn, elementosConNombreFat });
  ODN.cargados['14-odn-acciones'] = true;
})();
