// ODN Asistente · 13-oracle-acciones.js
// Acciones sobre las pantallas de Oracle Field Service (Etapas 2 y 3):
//   - Consola de despacho: fecha de hoy, lista de actividades, abrir una actividad.
//   - Detalles de actividad: casillas Full Claro y Revisión Overlap, menú ⋯ → RF - ODN.
//   - RF - ODN: casillas Registro ODN / Verificador de Mesa ODN, Observaciones Asesor,
//     Bornes Ocupados, cintillos (sobrescribiendo con ODN) y botón OK.
//   - Diálogo "¿Guardar los cambios?" → Guardar / Descartar.
//
// Cómo encuentra cada elemento (en este orden):
//   1. data-label conocido (visto en el HTML real: Z_full_claro, Z_RF_ODN_VMESA).
//   2. aria-label igual al texto visible (Oracle lo pone en el <input>).
//   3. Texto visible de la etiqueta (<label><span class="title-text">) y su fila .cl-row.
// Si no lo encuentra, devuelve null / ok:false: el flujo (15-flujo.js) pausa y pide hacerlo a mano.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['13-oracle-acciones']) return;
  const { ORACLE, queryDeep, isVisible, clickElement, setNativeValue, readControlValue, subtreeSize, sleep, waitFor, portFromLabel, valueOf } = ODN;

  // Campos y casillas de Oracle. data-label: los confirmados con capturas van primero.
  const CAMPOS = {
    fullClaro: { nombre: 'Full Claro', dataLabels: ['Z_full_claro'] },
    revisionOverlap: { nombre: 'Revisión Overlap', dataLabels: ['Z_revision_overlap', 'Z_Revision_Overlap'] },
    registroOdn: { nombre: 'Registro ODN', dataLabels: ['Z_RF_ODN_REGISTRO', 'Z_RF_ODN_REG', 'Z_Registro_ODN'] },
    verificadorMesa: { nombre: 'Verificador de Mesa ODN', dataLabels: ['Z_RF_ODN_VMESA'] },
    observacionesAsesor: { nombre: 'Observaciones Asesor', dataLabels: ['Z_RF_ODN_OBS_ASESOR', 'Z_Observaciones_Asesor', 'RF_OBS_ASESOR'] },
    bornesOcupados: { nombre: 'Bornes Ocupados', dataLabels: ['RF_Bornes_Ocupados', 'Z_Bornes_Ocupados', 'RF_BornesOcupados', 'Z_RF_Bornes_Ocupados'] },
    expansion: { nombre: 'Expansión', dataLabels: ['Z_5'] },               // confirmado con captura (v3.3.0)
    aprovisionamiento: { nombre: 'Aprovisionamiento', dataLabels: ['Z_ODN_APROV'] },   // confirmado (v3.7.0)
    casosFat: { nombre: 'Casos FAT', dataLabels: [] },
    plano: { nombre: 'Plano', dataLabels: ['RF_PLANO'] }                   // para corregir la nomenclatura en TOA (v3.4.0)
  };

  // Selectores exactos confirmados con el HTML real (v3.3.0).
  const SEL = {
    consolaMenu: 'a.global-navigation-item--activities[title="Consola de despacho"], a.global-navigation-item--activities',
    reloj: 'button[data-ofsc-id="dc__top_panel__page_selector__time__btn"]',
    // v3.9.0: «Vista de lista» (confirmado con el HTML real). También refresca la consola.
    vistaLista: 'button[data-ofsc-id="dc__top_panel__page_selector__list__btn"]',
    // Lista de actividades = cuadrícula de Oracle JET (oj-datagrid). Celdas con data-row-index,
    // data-column-index y data-field (el ID es data-field="aid").
    celdaLista: '.oj-datagrid-cell[data-row-index]',
    encabezadoLista: '.oj-datagrid-header-cell, [role="columnheader"]',
    rfOdnBarra: '[data-ofsc-id="rf_ODN"]',
    menuMas: 'button[data-ofsc-id="toolbar-button-more"]',
    fechaAnterior: 'button[title="Anterior"], [role="button"][title="Anterior"]',
    fechaSiguiente: 'button[title="Siguiente"], [role="button"][title="Siguiente"]',
    actividadGantt: '.toaGantt-tb[aid]',
    botonOk: '.submit-line-links button.button.submit',
    botonCancelar: '.submit-line-links button.button.dismiss'
  };

  // Texto normalizado: minúsculas, sin tildes, espacios simples.
  function norm(valor) {
    return String(valor ?? '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function textoDe(el) {
    if (!el) return '';
    return String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  // El panel flotante vive dentro de la página de Oracle: se ignora para no confundir sus textos,
  // botones o la tabla de cintillos con elementos de Oracle.
  function fueraDelPanel(el) {
    const raiz = el?.getRootNode?.();
    return !(raiz && raiz.host && raiz.host.id === 'odn-floating-assistant-host') && el?.id !== 'odn-floating-assistant-host';
  }

  function deOracle(root, selector) {
    return queryDeep(root, selector).filter(fueraDelPanel);
  }

  function visibles(root, selector) {
    return deOracle(root, selector).filter(isVisible);
  }

  // Elemento visible más pequeño cuyo texto (o aria-label / title) coincide con alguno de los textos.
  function buscarPorTexto(root, textos, opciones = {}) {
    const selector = opciones.selector || 'button, a, [role="button"], [role="menuitem"], [role="option"], [role="link"], li, span, div, label';
    const buscados = (Array.isArray(textos) ? textos : [textos]).map(norm);
    const exacto = opciones.exacto !== false;
    let mejor = null;
    let mejorTam = Infinity;
    for (const el of visibles(root, selector)) {
      const candidatos = [textoDe(el), el.getAttribute?.('aria-label'), el.getAttribute?.('title')].map(norm).filter(Boolean);
      const coincide = candidatos.some((c) => buscados.some((b) => (exacto ? c === b : c.includes(b))));
      if (!coincide) continue;
      const tam = subtreeSize(el);
      if (tam < mejorTam) {
        mejor = el;
        mejorTam = tam;
      }
    }
    return mejor;
  }

  // UN solo clic: eventos de presionar/soltar (algunas páginas escuchan mousedown) + click() nativo.
  // (No se usa clickElement + click() juntos porque eso dispara DOS clics y abre/cierra menús.)
  function clic(el) {
    if (!el) return false;
    const view = el.ownerDocument?.defaultView;
    const init = { bubbles: true, cancelable: true, view };
    for (const [nombre, tipo] of [['PointerEvent', 'pointerdown'], ['MouseEvent', 'mousedown'], ['PointerEvent', 'pointerup'], ['MouseEvent', 'mouseup']]) {
      const Ctor = view?.[nombre];
      if (Ctor) el.dispatchEvent(new Ctor(tipo, init));
    }
    if (typeof el.click === 'function') el.click();
    else if (view?.MouseEvent) el.dispatchEvent(new view.MouseEvent('click', init));
    return true;
  }

  // Fila contenedora de un campo de Oracle (estructura vista: .cl-row > .form-element__wrapper).
  function filaDe(el) {
    return el?.closest?.('.cl-row, .form-element-row, .form-element__wrapper') || el?.parentElement?.parentElement?.parentElement || null;
  }

  function porEtiqueta(root, nombre, selectorControl) {
    const buscado = norm(nombre);
    const etiquetas = deOracle(root, 'label, .cl-fld-label, .title-text, span, div').filter((el) => {
      const t = norm(el.getAttribute?.('aria-label') || textoDe(el));
      return t === buscado;
    });
    etiquetas.sort((a, b) => subtreeSize(a) - subtreeSize(b));
    for (const etiqueta of etiquetas) {
      const fila = filaDe(etiqueta);
      const control = fila?.querySelector?.(selectorControl);
      if (control) return control;
    }
    return null;
  }

  // ── Casillas (checkbox) ──
  function buscarCasilla(root, campo) {
    const spec = typeof campo === 'string' ? CAMPOS[campo] : campo;
    if (!spec) return null;
    for (const dl of spec.dataLabels || []) {
      const el = deOracle(root, `input[type="checkbox"][data-label="${dl}"]`)[0];
      if (el) return el;
    }
    const buscado = norm(spec.nombre);
    const porAria = deOracle(root, 'input[type="checkbox"]').find((el) => norm(el.getAttribute('aria-label')) === buscado);
    if (porAria) return porAria;
    return porEtiqueta(root, spec.nombre, 'input[type="checkbox"]');
  }

  function estaMarcada(el) {
    if (!el) return false;
    return Boolean(el.checked) || el.getAttribute?.('aria-checked') === 'true';
  }

//FUNCIONES PARA REEMPLAZAR Y AUMENTAR LA VELOCIDAD DE ABRIR LA ACTIVIDAD	
 async function marcarCasilla(root, campo, valor = true) {
    const el = buscarCasilla(root, campo);
    const nombre = (typeof campo === 'string' ? CAMPOS[campo]?.nombre : campo?.nombre) || String(campo);
    if (!el) return { ok: false, encontrado: false, error: `No encontré la casilla «${nombre}».` };
    if (estaMarcada(el) === valor) return { ok: true, encontrado: true, cambio: false };
    clic(el);
    const cambio = () => (estaMarcada(el) === valor ? true : null);
    await waitFor(cambio, 200, 25);
    if (estaMarcada(el) !== valor) {
      const etiqueta = filaDe(el)?.querySelector?.('label');
      if (etiqueta) clic(etiqueta);
      await waitFor(cambio, 200, 25);
    }
    const ok = estaMarcada(el) === valor;
    return { ok, encontrado: true, cambio: ok, error: ok ? null : `La casilla «${nombre}» no cambió al hacer clic.` };
  }

  // ── Campos de texto / número / lista ──
  function buscarCampo(root, campo) {
    const spec = typeof campo === 'string' ? CAMPOS[campo] : campo;
    if (!spec) return null;
    const controles = 'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), [contenteditable="true"]';
    for (const dl of spec.dataLabels || []) {
      const el = deOracle(root, `[data-label="${dl}"]`).find((x) => x.matches?.(controles));
      if (el) return el;
    }
    const buscado = norm(spec.nombre);
    const porAria = deOracle(root, controles).find((el) => norm(el.getAttribute('aria-label')) === buscado);
    if (porAria) return porAria;
    return porEtiqueta(root, spec.nombre, controles);
  }

  function escribirEn(el, valor) {
    if (!el) return false;
    const texto = String(valor ?? '');
    if (el.tagName === 'SELECT') {
      const opcion = [...el.options].find((o) => norm(o.value) === norm(texto) || norm(o.textContent) === norm(texto));
      if (!opcion) return false;
      el.value = opcion.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    el.focus?.();
    if (el.isContentEditable) el.textContent = texto;
    else setNativeValue(el, texto);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return readControlValue(el) === texto;
  }

  function escribirCampo(root, campo, valor) {
    const el = buscarCampo(root, campo);
    const nombre = (typeof campo === 'string' ? CAMPOS[campo]?.nombre : campo?.nombre) || String(campo);
    if (!el) return { ok: false, encontrado: false, error: `No encontré el campo «${nombre}».` };
    const ok = escribirEn(el, valor);
    return { ok, encontrado: true, error: ok ? null : `El campo «${nombre}» no aceptó el valor «${valor}».` };
  }

  // Valor visible de un campo de lista de Oracle (Aprovisionamiento, Casos FAT…).
  // Oracle muestra la etiqueta y debajo el valor elegido; se lee el texto de la fila sin la etiqueta.
  function leerValorCampo(root, campo) {
    const spec = typeof campo === 'string' ? CAMPOS[campo] : campo;
    const control = buscarCampo(root, spec);
    if (control && control.tagName === 'SELECT') return textoDe(control.selectedOptions?.[0]) || '';
    const buscado = norm(spec.nombre);
    const etiquetas = visibles(root, 'label, .cl-fld-label, .title-text, span, div').filter((el) => norm(el.getAttribute?.('aria-label') || textoDe(el)) === buscado);
    etiquetas.sort((a, b) => subtreeSize(a) - subtreeSize(b));
    for (const etiqueta of etiquetas) {
      const fila = filaDe(etiqueta);
      if (!fila || !isVisible(fila)) continue;
      const resto = textoDe(fila).replace(new RegExp(`^\\s*${spec.nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '').trim();
      const visible = resto.split(/\n/)[0].trim();
      if (visible) return visible;
      const valor = control && 'value' in control ? String(control.value || '').trim() : '';
      return /^\d+$/.test(valor) ? '' : valor; // un código interno numérico no sirve como texto
    }
    if (control && 'value' in control) return String(control.value || '').trim();
    return null; // null = no existe el campo; '' = existe y está vacío
  }

  // ── Aprovisionamiento (v3.7.0, HTML confirmado) ──
  //   <input class="form-item dropdown-value" role="combobox" data-label="Z_ODN_APROV" data-value="CAPRO" aria-controls="list_index_2">
  //   <button class="icon-buttons icon-buttons__list">  →  <div id="list_index_2" class="dropdown-list" role="listbox">
  //     <div class="list-option" data-value="0">(Valor vacío)  · "CAPRO" Creación + aprovisionamiento · "FATOBS" FAT Observado · "SAPRO" Solo aprovisionamiento
  const APROV = { CAPRO: 'Creación + aprovisionamiento', FATOBS: 'FAT Observado', SAPRO: 'Solo aprovisionamiento' };

  function inputAprovisionamiento(root) {
    return deOracle(root, 'input[data-label="Z_ODN_APROV"]')[0] || buscarCampo(root, 'aprovisionamiento');
  }

  // null = no existe el campo · { codigo, texto, vacio }
  function leerAprovisionamiento(root = document) {
    const input = inputAprovisionamiento(root);
    if (!input) return null;
    const codigo = String(input.getAttribute('data-value') ?? '').trim();
    const texto = String(input.value ?? '').trim();
    const vacio = (!codigo || codigo === '0') && (!texto || /valor vac/i.test(texto));
    return { codigo: vacio ? '' : codigo, texto: vacio ? '' : (APROV[codigo] || texto), vacio };
  }

  async function ponerAprovisionamiento(root = document, codigo = 'CAPRO') {
    const input = inputAprovisionamiento(root);
    if (!input) return { ok: false, error: 'No encontré el campo «Aprovisionamiento» (data-label="Z_ODN_APROV").' };
    if (input.getAttribute('data-value') === codigo) return { ok: true, cambio: false };
    // ojo: el propio input tiene la clase «form-item»; el contenedor correcto es .form-item__select
    const boton = (input.closest('.form-item__select') || input.parentElement)?.querySelector('button.icon-buttons__list');
    clic(boton || input);
    const idLista = input.getAttribute('aria-controls');
    const opcion = await waitFor(() => {
      const lista = (idLista && root.getElementById?.(idLista)) || (idLista && (root.ownerDocument || document).getElementById(idLista)) || visibles(root, '.dropdown-list[role="listbox"]')[0];
      const op = lista?.querySelector(`.list-option[data-value="${codigo}"]`);
      return op && isVisible(op) ? op : null;
    }, 3000, 120);
    if (!opcion) return { ok: false, error: `No apareció la opción «${APROV[codigo] || codigo}» en la lista de Aprovisionamiento.` };
    clic(opcion);
    const listo = await waitFor(() => (input.getAttribute('data-value') === codigo || norm(input.value) === norm(APROV[codigo]) ? true : null), 2500, 120);
    return listo ? { ok: true, cambio: true } : { ok: false, error: `Elegí «${APROV[codigo] || codigo}», pero Aprovisionamiento no cambió.` };
  }

  // Fotos subidas por el técnico dentro del formulario RF - ODN (bornes, FAT rotulado).
  function hayFotosRfOdn(root = document) {
    return visibles(root, 'img').some((img) => {
      if (!img.closest('form, .form-component, .cl-columns-container')) return false;
      const pista = `${img.getAttribute('src') || ''} ${img.className || ''} ${img.getAttribute('alt') || ''}`;
      return !/\.svg|data:image\/svg|icon|logo|sprite|marker|tile/i.test(pista);
    });
  }

  // Plantilla vacía en TOA: sin Plano, sin Número de FAT, sin Aprovisionamiento y sin fotos.
  function plantillaVacia(root = document) {
    const plano = deOracle(root, ORACLE.plano)[0];
    const nro = deOracle(root, ORACLE.nroFat)[0];
    if (!plano && !nro) return false; // no es RF - ODN
    const vacio = (el) => !el || (!String(el.value ?? '').trim() && (!el.getAttribute('data-value') || el.getAttribute('data-value') === '0'));
    const aprov = leerAprovisionamiento(root);
    return vacio(plano) && vacio(nro) && (!aprov || aprov.vacio) && !hayFotosRfOdn(root);
  }

  // Escribe los cintillos SOBRESCRIBIENDO el valor del técnico (ODN manda).
  function escribirCintillos(root, lista) {
    const aplicados = [];
    const fallidos = [];
    for (const item of lista || []) {
      const port = Number(item?.port);
      const valor = String(item?.value ?? '').trim();
      if (!Number.isFinite(port) || !valor) continue;
      const campo = deOracle(root, ORACLE.cintillos).find((el) => portFromLabel(el.getAttribute('data-label') || '') === port);
      if (!campo) { fallidos.push(port); continue; }
      if (valueOf(campo) === valor) { aplicados.push({ port, value: valor, sinCambio: true }); continue; }
      if (escribirEn(campo, valor)) aplicados.push({ port, value: valor });
      else fallidos.push(port);
    }
    return { ok: fallidos.length === 0, aplicados, fallidos };
  }

  // ── Pantallas ──
  // Pantalla actual de Oracle: 'rfodn' | 'detalles' | 'consola' | 'desconocida'.
  function pantallaOracle(root = document) {
    if (deOracle(root, ORACLE.plano).some(isVisible)) return 'rfodn';
    const fullClaro = buscarCasilla(root, 'fullClaro');
    if (fullClaro && isVisible(fullClaro)) return 'detalles';
    if (buscarPorTexto(root, 'Datos de la actividad', { selector: 'h1, h2, h3, h4, div, span' })) return 'detalles';
    if (visibles(root, SEL.actividadGantt).length || visibles(root, SEL.reloj).length || visibles(root, SEL.vistaLista).length) return 'consola';
    if (buscarPorTexto(root, 'ID de actividad', { selector: 'th, [role="columnheader"], div, span' })) return 'consola';
    return 'desconocida';
  }

  function leerIdActividad(root = document) {
    const etiqueta = buscarPorTexto(root, 'ID de actividad', { selector: 'div, span, label, dt, td' });
    if (etiqueta) {
      let sig = etiqueta.nextElementSibling;
      for (let i = 0; i < 3 && sig; i += 1) {
        const m = textoDe(sig).match(/\b(\d{6,})\b/);
        if (m) return m[1];
        sig = sig.nextElementSibling;
      }
      const m = textoDe(etiqueta.parentElement).match(/ID de actividad\s*(\d{6,})/i);
      if (m) return m[1];
    }
    return null;
  }

  // ── Diálogo "¿Guardar los cambios?" ──
  function dialogoGuardar(root = document) {
    const titulo = buscarPorTexto(root, ['¿Guardar los cambios?', 'Guardar los cambios?', 'Guardar los cambios'], { exacto: false, selector: 'h1, h2, h3, h4, div, span, p' });
    if (!titulo) return null;
    let cont = titulo;
    for (let i = 0; i < 6 && cont; i += 1) {
      const boton = [...cont.querySelectorAll('button, [role="button"], a')].find((b) => isVisible(b) && norm(textoDe(b)) === 'guardar');
      if (boton) return { titulo, contenedor: cont, guardar: boton, descartar: [...cont.querySelectorAll('button, [role="button"], a')].find((b) => norm(textoDe(b)) === 'descartar') || null };
      cont = cont.parentElement;
    }
    return null;
  }

  async function resolverDialogoGuardar(root = document, guardar = true, esperaMs = 3000) {
    const d = await waitFor(() => dialogoGuardar(root), esperaMs, 150);
    if (!d) return { ok: true, habia: false };
    clic(guardar ? d.guardar : (d.descartar || d.guardar));
    const cerrado = await waitFor(() => (dialogoGuardar(root) ? null : true), 5000, 150);
    return { ok: Boolean(cerrado), habia: true, error: cerrado ? null : 'El diálogo «¿Guardar los cambios?» no se cerró.' };
  }

  // v3.12.1: «lo que pase primero». Espera A LA VEZ el diálogo «¿Guardar los cambios?» y la pantalla siguiente:
  //   - sale el diálogo → Guardar (una vez) → espera a que se cierre → sigue esperando la pantalla;
  //   - llega la pantalla → no hubo diálogo → sigue al instante (antes se esperaban 1,5–2,5 s fijos «por si acaso»).
  // Contra bucles: si en el mismo paso el diálogo aparece más de maxDialogos veces, se detiene (E-FLU-21).
  // Los tiempos máximos de cada pantalla no cambian (los días lentos de Oracle).
  async function esperarDialogoOPantalla(root, llego, { guardar = true, maxMs = 12000, intervalMs = 40, maxDialogos = 2 } = {}) {
    let dialogos = 0;
    const inicio = Date.now();
    while (Date.now() - inicio < maxMs) {
      if (llego()) return { ok: true, dialogos };
      const d = dialogoGuardar(root);
      if (d) {
        dialogos += 1;
        if (dialogos > maxDialogos) {
          ODN.registrarDiagnostico?.({ codigo: 'E-FLU-21', mensaje: `El diálogo «¿Guardar los cambios?» apareció ${dialogos} veces en el mismo paso.` });
          return { ok: false, dialogos, bucle: true, error: 'El diálogo «¿Guardar los cambios?» apareció más de 2 veces en el mismo paso. Me detuve para no entrar en bucle: resuélvelo a mano y continúa.' };
        }
        clic(guardar ? d.guardar : (d.descartar || d.guardar));
        const cerrado = await waitFor(() => (dialogoGuardar(root) ? null : true), 5000, intervalMs);
        if (!cerrado) return { ok: false, dialogos, error: 'El diálogo «¿Guardar los cambios?» no se cerró.' };
        continue;
      }
      await sleep(intervalMs);
    }
    return { ok: Boolean(llego()), dialogos };
  }


  // ── Detalles de actividad → ⋯ → RF - ODN ──
  function opcionRfOdn(root) {
    return buscarPorTexto(root, 'RF - ODN', { selector: '[role="menuitem"], [role="option"], li, a, button, span, div' });
  }

  function botonesMenu(root) {
    const patron = /^(⋯|\.\.\.|…|•••|⋮)$/;
    return visibles(root, 'button, [role="button"], a').filter((el) => {
      const t = textoDe(el);
      const aria = norm(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.className || ''}`);
      return patron.test(t) || /(mas|more|acciones|opciones|menu|overflow|kebab|ellipsis)/.test(aria);
    });
  }

  // RF - ODN está en la barra de Detalles de actividad: div.toolbar-item[data-ofsc-id="rf_ODN"].
  // Si no cabe en pantalla (toolbar-item--does-not-fit / aria-hidden), se usa el menú ⋯ (Acciones).
  function botonRfOdnBarra(root) {
    for (const item of deOracle(root, SEL.rfOdnBarra)) {
      if (item.getAttribute('aria-hidden') === 'true' || /does-not-fit/.test(item.className || '')) continue;
      const boton = item.querySelector('button, [role="button"], a') || item;
      if (isVisible(boton)) return boton;
    }
    return null;
  }

    // Flujo real: Full Claro → «¿Guardar los cambios?» → Guardar → RF - ODN. Si el diálogo ya está
    // abierto (salió al marcar Full Claro), se resuelve ANTES de pulsar RF - ODN (v3.4.1).
    // Si el diálogo ya está abierto (salió al marcar Full Claro), se resuelve antes (sin espera fija: solo si está).
    async function abrirRfOdn(root = document) {
    	if (dialogoGuardar(root)) await resolverDialogoGuardar(root, true, 0);
    	let objetivo = botonRfOdnBarra(root);
	    if (!objetivo) {
      	const mas = visibles(root, SEL.menuMas)[0] || botonesMenu(root)[0];
      	  if (mas) {
        clic(mas);
        objetivo = await waitFor(() => opcionRfOdn(root), 2000, 40);
      }
    }
    if (!objetivo) objetivo = opcionRfOdn(root);
    if (!objetivo) return { ok: false, error: 'No encontré «RF - ODN» en la barra de Detalles de actividad ni en el menú ⋯ (Acciones).' };
    clic(objetivo);
    const r = await esperarDialogoOPantalla(root, () => pantallaOracle(root) === 'rfodn', { maxMs: 12000, intervalMs: 40 });
    if (r.bucle) return { ok: false, error: r.error };
    return { ok: Boolean(r.ok), error: r.ok ? null : (r.error || 'Pulsé «RF - ODN», pero el formulario no apareció.') };
  }


  // ── RF - ODN → OK ──
  // OK de RF - ODN y OK de Detalles de actividad: mismo HTML confirmado (v3.4.2), nunca visibles a la vez:
  //   <div class="submit-line-links"><button class="button dismiss">Cancelar</button><button type="submit" class="button submit">OK</button></div>
  function botonOk(root) {
    const exacto = visibles(root, SEL.botonOk)[0];
    if (exacto) return exacto;
    const candidatos = visibles(root, 'button, [role="button"], input[type="submit"], input[type="button"]')
      .filter((b) => norm(textoDe(b) || b.value) === 'ok');
    if (!candidatos.length) return null;
    // Preferir el que está junto a "Cancelar" (pie del formulario).
    return candidatos.find((b) => [...(b.parentElement?.children || [])].some((x) => norm(textoDe(x)) === 'cancelar')) || candidatos[candidatos.length - 1];
  }

  function erroresVisibles(root) {
    return visibles(root, '[role="alert"], .jbf-form-row-error, .error, .cl-err-msg')
      .map(textoDe).filter((t) => t && t.length < 200);
  }

  async function pulsarOkRfOdn(root = document) {
    const boton = botonOk(root);
    if (!boton) return { ok: false, error: 'No encontré el botón «OK» al final de RF - ODN.' };
    clic(boton);
    const r = await esperarDialogoOPantalla(root, () => pantallaOracle(root) !== 'rfodn', { maxMs: 10000 });
    if (r.bucle) return { ok: false, error: r.error };
    if (r.ok) return { ok: true };
    const errores = erroresVisibles(root);
    return { ok: false, error: `Pulsé «OK», pero RF - ODN sigue abierto.${errores.length ? ` Oracle muestra: ${errores.slice(0, 3).join(' | ')}` : ''}` };
  }

  // ── Volver a la consola ──
  // Camino real de Oracle (v3.4.0): RF - ODN → OK → Detalles de actividad → OK → Consola de despacho.
  // El OK de Detalles guarda y regresa solo a la consola; así NO aparece el «¿Guardar los cambios?»
  // que rompía el flujo al ir por el menú lateral. El menú lateral queda como respaldo y para
  // «Saltar actividad» (descartar).
  async function volverAConsola(root = document, guardar = true) {
    if (pantallaOracle(root) === 'consola') return { ok: true, via: 'ya-estaba' };
    if (guardar && pantallaOracle(root) === 'rfodn') {
      const r = await pulsarOkRfOdn(root);
      if (!r.ok) return r;
    }
    if (guardar) {
      await waitFor(() => (pantallaOracle(root) !== 'rfodn' ? true : null), 5000, 100);
      if (pantallaOracle(root) === 'detalles') {
        const ok = botonOk(root);
        if (ok) {
          clic(ok);
          const r = await esperarDialogoOPantalla(root, () => pantallaOracle(root) === 'consola', { maxMs: 12000 });
          if (r.bucle) return { ok: false, error: r.error };
          if (r.ok) {
            await refrescarConsola(root);
            return { ok: true, via: 'ok-detalles' };
          }
        }
      }
    }
    // Respaldo: enlace del menú lateral (a.global-navigation-item--activities) + diálogo Guardar/Descartar.
    const enlace = deOracle(root, SEL.consolaMenu)[0]
      || buscarPorTexto(root, 'Consola de despacho', { selector: 'a, button, [role="link"], [role="button"]' });
    if (!enlace) return { ok: false, error: 'No encontré el OK de Detalles de actividad ni el enlace «Consola de despacho» del menú lateral.' };
    clic(enlace);
    const rr = await esperarDialogoOPantalla(root, () => pantallaOracle(root) === 'consola', { guardar, maxMs: 12000 });
    if (rr.bucle) return { ok: false, error: rr.error };
    const ok = rr.ok;
    if (!ok) return { ok: false, error: 'Pulsé «OK» en Detalles y luego «Consola de despacho» en el menú lateral, pero la consola no apareció.' };
    await refrescarConsola(root);
    return { ok: true, via: 'menu-lateral' };
  }

  // v3.9.0: refresca con «Vista de lista» (deja la consola en la lista, donde se buscan las actividades).
  // Si no está el botón, usa el reloj «Vista de tiempo» como antes.
  async function refrescarConsola(root = document) {
    const boton = visibles(root, SEL.vistaLista)[0] || visibles(root, SEL.reloj)[0];
    if (!boton) return false;
    // v3.11.1: antes 1,5 s fijos. Ahora sigue en cuanto la lista vieja desaparece y la nueva tiene filas
    // (como máximo los mismos 1,5 s). Así no se leen filas viejas que la página está por reemplazar.
    const vieja = filasDeLista(root)[0]?.el || null;
    clic(boton);
    const inicio = Date.now();
    if (vieja) await waitFor(() => (!vieja.isConnected ? true : null), 1500, 80);
    else await sleep(300);
    const resto = Math.max(200, 1500 - (Date.now() - inicio));
    await waitFor(() => (filasActividades(root).length ? true : null), resto, 80);
    return true;
  }

  // ── Consola: fecha ──
  const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const RE_FECHA = /(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s*,\s*([a-z]+)\s+(\d{1,2})\b[^0-9]*(\d{4})?/;

  // Elementos más internos cuyo texto es una fecha, en el orden en que aparecen en la página.
  function elementosFecha(root) {
    const todos = visibles(root, 'span, div, button, h2, h3').filter((el) => RE_FECHA.test(norm(textoDe(el))) && textoDe(el).length < 60);
    return todos.filter((el) => !todos.some((otro) => otro !== el && el.contains(otro)));
  }

  function leerFecha(el) {
    const m = norm(textoDe(el)).match(RE_FECHA);
    if (!m || !MESES[m[2]]) return null;
    const anio = m[4] ? Number(m[4]) : new Date().getFullYear();
    return new Date(anio, MESES[m[2]] - 1, Number(m[3]));
  }

  function flechasDe(el) {
    const anterior = visibles(el.ownerDocument, SEL.fechaAnterior);
    const siguiente = visibles(el.ownerDocument, SEL.fechaSiguiente);
    if (anterior.length && siguiente.length) {
      // El par más cercano a la fecha (en la página hay un solo selector de fecha en la consola).
      return { anterior: anterior[anterior.length - 1], siguiente: siguiente[siguiente.length - 1] };
    }
    let cont = el.parentElement;
    for (let i = 0; i < 4 && cont; i += 1) {
      const botones = [...cont.querySelectorAll('button, [role="button"], a')].filter((b) => isVisible(b) && !b.contains(el) && !el.contains(b));
      const antes = botones.filter((b) => b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      const despues = botones.filter((b) => b.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING);
      if (antes.length && despues.length) return { anterior: antes[antes.length - 1], siguiente: despues[0] };
      cont = cont.parentElement;
    }
    return null;
  }

  // Deja en la fecha de hoy el selector de fecha de la lista (el último de la página).
  async function ponerFechaHoy(root = document) {
    const hoy = new Date();
    const hoySinHora = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    for (let intento = 0; intento < 40; intento += 1) {
      const lista = elementosFecha(root);
      const el = lista[lista.length - 1];
      if (!el) return { ok: false, error: 'No encontré el selector de fecha de la consola.' };
      const fecha = leerFecha(el);
      if (!fecha) return { ok: false, error: `No pude leer la fecha «${textoDe(el)}».` };
      const dias = Math.round((hoySinHora - fecha) / 86400000);
      if (dias === 0) return { ok: true, fecha: textoDe(el) };
      if (Math.abs(dias) > 31) return { ok: false, error: `La fecha de la consola (${textoDe(el)}) está a ${dias} días de hoy; cámbiala a mano.` };
      const flechas = flechasDe(el);
      if (!flechas) return { ok: false, error: 'No encontré las flechas ‹ › junto a la fecha.' };
      const antes = textoDe(el);
      clic(dias > 0 ? flechas.siguiente : flechas.anterior);
      await waitFor(() => {
        const l = elementosFecha(root);
        const actual = l[l.length - 1];
        return actual && textoDe(actual) !== antes ? true : null;
      }, 3000, 150);
    }
    return { ok: false, error: 'No logré llegar a la fecha de hoy con las flechas.' };
  }

  // ── Consola: lista de actividades ──
  // Lee una fila celda por celda (así el ID no se pega al texto vecino).
  function celdasDe(fila) {
    const celdas = [...fila.querySelectorAll('td, [role="gridcell"], [role="cell"]')];
    return celdas.length ? celdas.map(textoDe) : [textoDe(fila)];
  }

  // ── Vista de lista (v3.9.0): cuadrícula oj-datagrid ──
  // Las columnas se ubican por el TÍTULO del encabezado («Actividad», «ID de actividad», «Estado»,
  // «Tipo de Orden»), porque el usuario puede moverlas. Las celdas traen data-column-index.
  function columnaDe(cel) {
    return cel.getAttribute('data-column-index');
  }

  function mapaColumnas(root) {
    const mapa = {};
    const encabezados = deOracle(root, SEL.encabezadoLista);
    encabezados.forEach((h, i) => {
      const t = norm(textoDe(h) || h.getAttribute('aria-label') || '');
      const indice = h.getAttribute('data-column-index') ?? h.closest('[data-column-index]')?.getAttribute('data-column-index') ?? String(i);
      if (/^id de actividad/.test(t)) mapa.id = indice;
      else if (/^actividad/.test(t)) mapa.actividad = indice;
      else if (/^estado/.test(t)) mapa.estado = indice;
      else if (/^tipo de orden/.test(t)) mapa.tipo = indice;
    });
    return mapa;
  }

  // Texto completo de una celda (la columna puede ser angosta: se lee el texto, no lo que se ve).
  function textoCelda(cel) {
    if (!cel) return '';
    return [cel.textContent, cel.getAttribute('title'), cel.getAttribute('aria-label'),
      ...[...cel.querySelectorAll('[title], [aria-label]')].map((x) => `${x.getAttribute('title') || ''} ${x.getAttribute('aria-label') || ''}`)]
      .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  function filasDeLista(root, { conSinId = false } = {}) {
    const celdas = deOracle(root, SEL.celdaLista);
    if (!celdas.length) return [];
    const mapa = mapaColumnas(root);
    const porFila = new Map();
    for (const c of celdas) {
      const r = c.getAttribute('data-row-index');
      if (!porFila.has(r)) porFila.set(r, []);
      porFila.get(r).push(c);
    }
    const filas = [];
    for (const [indice, cs] of porFila) {
      const en = (col) => (col == null ? null : cs.find((c) => columnaDe(c) === String(col)) || null);
      const celId = cs.find((c) => c.getAttribute('data-field') === 'aid') || en(mapa.id);
      const id = (textoDe(celId).match(/\d{6,10}/) || [])[0] || null;
      const celAct = en(mapa.actividad);
      const textoAct = textoCelda(celAct);
      const celEstado = en(mapa.estado);
      const celTipo = en(mapa.tipo);
      const estado = norm(textoCelda(celEstado));
      const tipo = norm(textoCelda(celTipo));
      const todo = cs.map(textoCelda).join(' | ');
      // v3.10.0: la lista solo dibuja las columnas que caben en pantalla. Si Estado o Tipo de Orden
      // no están dibujadas, el dato queda «desconocido» (null) y se completa desplazando la lista.
      const estadoVisto = Boolean(celEstado) || /\b(completado|iniciado|pendiente|cancelado|suspendido|no realizado)\b/i.test(todo);
      const tipoVisto = Boolean(celTipo);
      filas.push({
        el: celAct || celId || cs[0],
        celdas: cs,
        celId,
        id,
        indice: Number(indice),
        // Estado: solo «Completado». Iniciado (verde) u otros se saltan. null = no se ve.
        completado: celEstado ? estado === 'completado' : (estadoVisto ? /\bcompletado\b/i.test(todo) : null),
        // Tipo de Orden: solo «Construcción de FAT's». «Retiro de Acometidas» y otros se saltan.
        // Si la columna no se ve, se usa el nombre de la actividad (también dice «Construcción de FAT's»).
        construccion: celTipo ? /^construccion de fat/.test(tipo) : /construcci[oó]n de fat/i.test(textoAct || todo),
        tipoVisto,
        // 💯 = ya validada · ⭕ = observada → se saltan sin abrirlas.
        marcada: /💯|⭕/u.test(textoAct || todo),
        texto: todo,
        fuente: 'lista'
      });
    }
    return filas.filter((f) => conSinId || f.id).sort((a, b) => a.indice - b.indice);
  }

  function contenedorConScrollH(el) {
    let cont = el?.parentElement;
    while (cont) {
      if (cont.scrollWidth > cont.clientWidth + 20) return cont;
      cont = cont.parentElement;
    }
    return null;
  }

  // v3.10.0: si Estado o Tipo de Orden no están dibujadas (ventana angosta), desplaza la lista hacia la
  // derecha, las lee por número de fila y vuelve a su posición.
  // v3.11.1: lo ya leído de cada actividad (Tipo de Orden; Estado solo si es «Completado», que no
  // vuelve atrás) se recuerda por su ID, para no desplazar la lista otra vez en cada vuelta.
  const memoriaColumnas = new Map();
  function aplicarMemoria(f) {
    const m = f.id ? memoriaColumnas.get(f.id) : null;
    if (!m) return f;
    return {
      ...f,
      completado: f.completado ?? (m.completado === true ? true : null),
      construccion: f.tipoVisto ? f.construccion : (m.construccion ?? f.construccion),
      tipoVisto: f.tipoVisto || m.construccion != null
    };
  }
  function recordar(f) {
    if (!f.id) return;
    const m = memoriaColumnas.get(f.id) || {};
    if (f.completado === true) m.completado = true;
    if (f.tipoVisto && m.construccion == null) m.construccion = f.construccion;
    memoriaColumnas.set(f.id, m);
  }

  async function completarColumnasOcultas(root, filasLeidas) {
    filasLeidas.forEach(recordar);
    const filas = filasLeidas.map(aplicarMemoria);
    const faltan = filas.filter((f) => f.completado == null || !f.tipoVisto);
    if (!faltan.length) return filas;
    const scroll = contenedorConScrollH(filas[0]?.el);
    if (!scroll) return filas;
    const izquierda = scroll.scrollLeft;
    const datos = new Map();
    const pasos = Math.min(6, Math.ceil(scroll.scrollWidth / Math.max(200, scroll.clientWidth)));
    for (let i = 1; i <= pasos; i += 1) {
      scroll.scrollLeft = Math.min(scroll.scrollWidth, i * Math.max(200, scroll.clientWidth - 60));
      await sleep(300);
      for (const f of filasDeLista(root, { conSinId: true })) {
        const d = datos.get(f.indice) || {};
        if (f.completado != null && d.completado == null) d.completado = f.completado;
        if (f.tipoVisto && d.construccion == null) d.construccion = f.construccion;
        datos.set(f.indice, d);
      }
    }
    scroll.scrollLeft = izquierda;
    await sleep(300);
    return filasDeLista(root).map((f) => {
      const d = datos.get(f.indice) || {};
      const completa = { ...f, completado: f.completado ?? d.completado ?? null, construccion: f.tipoVisto ? f.construccion : (d.construccion ?? f.construccion), tipoVisto: f.tipoVisto || d.construccion != null };
      recordar(completa);
      return aplicarMemoria(completa);
    });
  }

  // Dato de «Detalles de actividad» por su etiqueta (ej. «Estado» → «Completado»).
  function leerDatoDetalles(root, etiqueta) {
    const buscada = norm(etiqueta);
    const etiquetas = visibles(root, 'div, span, label, dt, td, p').filter((el) => norm(textoDe(el)) === buscada)
      .sort((a, b) => (a.querySelectorAll('*').length - b.querySelectorAll('*').length));
    for (const el of etiquetas) {
      let sig = el.nextElementSibling;
      for (let i = 0; i < 3 && sig; i += 1) {
        const t = textoDe(sig).trim();
        if (t && norm(t) !== buscada) return t;
        sig = sig.nextElementSibling;
      }
      const padre = textoDe(el.parentElement).trim();
      const resto = padre.slice(padre.toLowerCase().indexOf(etiqueta.toLowerCase()) + etiqueta.length).trim();
      if (resto && resto.length < 80) return resto;
    }
    return null;
  }

  // Actividades de la consola.
  //   v3.9.0: principal = Vista de lista (oj-datagrid). Respaldo: barras del gráfico de tiempo
  //   <div role="button" class="toaGantt-tb" aid="24794887" data-activity-status="complete">💯Construcción de FAT's</div>
  //   complete = Completado · started = Iniciado (verde, se ignora)
  //   💯 = ya validada con Full Claro · ⭕ = observada → se saltan sin abrirlas.
  function filasActividades(root = document) {
    const lista = filasDeLista(root);
    if (lista.length) return lista;
    const barras = deOracle(root, SEL.actividadGantt).map((el) => {
      const texto = textoDe(el) || el.getAttribute('aria-label') || '';
      return {
        el,
        id: el.getAttribute('aid'),
        completado: el.getAttribute('data-activity-status') === 'complete',
        construccion: /construcci[oó]n de fat/i.test(texto),
        marcada: /💯|⭕/u.test(texto) || /💯|⭕/u.test(el.getAttribute('aria-label') || ''),
        texto,
        fuente: 'gantt'
      };
    });
    if (barras.length) return barras;
    return visibles(root, 'tr, [role="row"]').map((el) => {
      const celdas = celdasDe(el);
      const texto = celdas.join(' | ');
      const id = celdas.map((c) => c.trim()).find((c) => /^\d{7,9}$/.test(c)) || (texto.match(/(?:^|\D)(\d{8})(?:\D|$)/) || [])[1] || null;
      return { el, id, completado: /\bcompletado\b/i.test(texto), construccion: /construcci[oó]n de fat/i.test(texto), marcada: /💯|⭕/u.test(texto), texto, fuente: 'tabla' };
    }).filter((f) => f.id && f.texto.length < 800);
  }

  function contenedorConScroll(el) {
    let cont = el?.parentElement;
    while (cont) {
      if (cont.scrollHeight > cont.clientHeight + 20) return cont;
      cont = cont.parentElement;
    }
    return null;
  }

  // v3.11.1: tras desplazar la lista, sigue en cuanto cambian las filas dibujadas (máximo 700 ms, como antes).
  async function esperarRedibujo(root, filasAntes) {
    const firma = (lista) => lista.map((f) => f.id || f.indice).join(',');
    const antes = firma(filasAntes);
    await waitFor(() => (firma(filasActividades(root)) !== antes ? true : null), 700, 60);
    await sleep(100);
  }

  // Busca la siguiente actividad Completado + Construcción de FAT's que no esté en "omitir".
  async function siguienteActividad(root, omitir = []) {
    const vistos = new Set(omitir.map(String));
    if (!filasActividades(root).length) {
      if (!(await waitFor(() => (filasActividades(root).length ? true : null), 10000, 60))) {
        await refrescarConsola(root);
        if (!(await waitFor(() => (filasActividades(root).length ? true : null), 10000, 60))) return null;
      }
      await sleep(80);
    }
    let primera = true;
    for (let vuelta = 0; vuelta < 60; vuelta += 1) {
      let filas = filasActividades(root);
      if (filas[0]?.fuente === 'lista') filas = await completarColumnasOcultas(root, filas);
      if (primera && filas[0]?.fuente === 'lista') {
        primera = false;
        const s0 = contenedorConScroll(filas[0].el);
        if (s0 && s0.scrollTop > 0) { s0.scrollTop = 0; await esperarRedibujo(root, filas); continue; }
      }
      const elegida = filas.find((f) => f.completado !== false && f.construccion && !f.marcada && !vistos.has(f.id));
      if (elegida) return elegida;
      if (filas[0]?.fuente === 'gantt') return null;
      const scroll = contenedorConScroll(filas[filas.length - 1]?.el);
      if (!scroll) return null;
      const antes = scroll.scrollTop;
      scroll.scrollTop += Math.max(200, scroll.clientHeight - 40);
      await esperarRedibujo(root, filas);
      if (scroll.scrollTop === antes) return null;
    }
    return null;
  }


  // Un clic; si no abre, doble clic; se repite hasta 3 veces por objetivo.
    async function abrirActividad(root, fila) {
            const enlaceLista = fila.fuente === 'lista'
         ? (fila.el.querySelector('a, [role="link"]') || fila.celId?.querySelector('a, [role="link"]'))
      : null;
    const objetivos = fila.fuente === 'gantt' ? [fila.el] : fila.fuente === 'lista' ? [
      enlaceLista,
      fila.el.querySelector('[role="button"], span, div') || fila.el,
      fila.el,
      fila.celId
    ].filter((x, i, arr) => x && arr.indexOf(x) === i) : [
      fila.el.querySelector('a, [role="link"]'),
      [...fila.el.querySelectorAll('td, [role="gridcell"], [role="cell"]')].find((c) => textoDe(c) === fila.id),
      fila.el
    ].filter(Boolean);

    const abierta = () => (pantallaOracle(root) === 'detalles' ? true : null);
    for (const objetivo of objetivos) {
      for (let intento = 0; intento < 3; intento += 1) {
        objetivo.scrollIntoView?.({ block: 'center', inline: 'center' });
        clic(objetivo);
        if (abierta()) return { ok: true };
        // En Vista de lista (oj-datagrid) sin <a>, el 1er clic selecciona la fila y dblclick la abre sin esperar 3,5 s.
        if (fila.fuente === 'lista' && !enlaceLista) {
          await sleep(60);
          if (abierta()) return { ok: true };
          objetivo.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: objetivo.ownerDocument?.defaultView }));
        }
        if (await waitFor(abierta, 3500, 40)) return { ok: true };
        if (fila.fuente !== 'lista' || enlaceLista) {
          objetivo.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: objetivo.ownerDocument?.defaultView }));
          if (await waitFor(abierta, 3500, 40)) return { ok: true };
        }
      }
    }
    return { ok: false, error: `No pude abrir la actividad ${fila.id} (ni con un clic ni con doble clic).` };
  }


  Object.assign(ODN, {
    CAMPOS_ORACLE: CAMPOS,
    SEL_ORACLE: SEL,
    leerValorCampo,
    APROV,
    leerAprovisionamiento,
    ponerAprovisionamiento,
    hayFotosRfOdn,
    plantillaVacia,
    refrescarConsola,
    filasDeLista,
    leerDatoDetalles,
    norm,
    textoDe,
    buscarPorTexto,
    clic,
    buscarCasilla,
    estaMarcada,
    marcarCasilla,
    buscarCampo,
    escribirCampo,
    escribirCintillos,
    pantallaOracle,
    leerIdActividad,
    dialogoGuardar,
    resolverDialogoGuardar, esperarDialogoOPantalla,
    abrirRfOdn,
    pulsarOkRfOdn,
    volverAConsola,
    leerFecha,
    ponerFechaHoy,
    filasActividades,
    siguienteActividad,
    abrirActividad
  });
  ODN.cargados['13-oracle-acciones'] = true;
})();
