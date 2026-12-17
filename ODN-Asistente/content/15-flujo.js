// ODN Asistente · 15-flujo.js
// El "director" del proceso (Etapas 2, 3, 4 y 5). Corre en la pestaña de Oracle, dentro del
// panel flotante, y hace el proceso acordado con el usuario:
//
//   Consola (fecha de hoy) → siguiente barra Gantt «complete» + Construcción de FAT's (sin 💯/⭕, sin Full Claro)
//   → marcar Full Claro → ⋯ → RF - ODN (Guardar) → leer plano/FAT/fotos/cintillos
//   → buscar el FAT en ODN (árbol → Filter → Resource Map; o el usuario lo abre a mano)
//   → revisar nombre (nomenclatura y TOA ↔ ODN; corregir en Modify si el usuario acepta)
//   → regla de cantidad y comparación de cintillos → abrir View Installation Diagram
//   → PREGUNTA: ¿cuenta con imagen IA?
//   → CONFORME: pegar cintillos (ODN manda) + Bornes Ocupados + Registro ODN + Verificador
//      OBSERVADO: pegar cintillos + Bornes Ocupados + solo Verificador + Observaciones Asesor
//   → PREGUNTA: ¿Todo correcto? → OK → (observado: Revisión Overlap) → volver a la consola (Guardar)
//   → siguiente actividad.
//
// Reglas de seguridad: NUNCA pulsa OK ni guarda sin el "Aceptar" del usuario. Si no encuentra un
// botón o casilla, no adivina: registra el error en Diagnóstico y pide hacerlo a mano (Continuar).
// El estado se guarda en chrome.storage.local ("odnFlujo", y desde v3.13.0 "odnFlujo_<sesión>_<pestaña>":
// uno por cada TOA) para retomar si la página se recarga. Cada actividad terminada se anota en la
// bitácora ("odnBitacora", común a todos los grupos; cada registro dice su grupo).
//
// v3.13.0 · GRUPOS: cada TOA trabaja con SU ODN (grupos-background.js). Al iniciar se vincula (si hay
// varios ODN libres, pregunta cuál). Antes de abrir una actividad la RESERVA: si otro grupo la tiene,
// la salta. La reserva y el ID de actividad NUNCA detienen la revisión (error de la versión 3.13.1 de
// otra IA, que exigía que el ID leído en Detalles coincidiera y se detenía antes de Full Claro).
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['15-flujo']) return;
  const {
    sleep, waitFor, sendMessage, readOriginData, buildComparison, revisarConteo, sinCeroInicial, revisarNombreFat,
    registrarDiagnostico, marcarCasilla, buscarCasilla, estaMarcada, escribirCampo, escribirCintillos, pantallaOracle,
    leerIdActividad, abrirRfOdn, pulsarOkRfOdn, volverAConsola, resolverDialogoGuardar, ponerFechaHoy, siguienteActividad, abrirActividad,
    leerValorCampo, esExpansion, norm, leerAprovisionamiento, ponerAprovisionamiento, plantillaVacia
  } = ODN;

  const CLAVE_ESTADO_BASE = 'odnFlujo';
  let CLAVE_ESTADO = CLAVE_ESTADO_BASE; // v3.13.0: una por pestaña de TOA (ver prepararClave)
  const CLAVE_BITACORA = 'odnBitacora';
  const CLAVE_OBS = 'odnObservaciones';
  const OBS_DEFECTO = [
    'FAT sin imagen IA.',
    'Fotos de bornes mal subidas o ilegibles.',
    'Cantidad de bornes con foto no coincide con ODN.',
    'Cintillo no coincide con ODN.',
    'Nombre del FAT no coincide entre TOA y ODN.',
    'FAT no encontrado en ODN.',
    'PLANTILLA VACÍA EN TOA.'
  ];
  // Motivos automáticos → observación predefinida que se marca sola.
  const MOTIVO = { sinIA: 0, cantidad: 2, nombre: 4, noEncontrado: 5, plantillaVacia: 6 };

  class Detenido extends Error {}
  class Saltar extends Error {}

  let estado = { activo: false };
  let corriendo = false;
  let detenerPedido = false;
  // «Detener» inmediato: cualquier espera en curso (ODN, Oracle, pantallas) se corta con esta señal.
  let cortar = null;
  let senalCorte = null;
  function nuevaSenal() {
    senalCorte = new Promise((_, rej) => { cortar = rej; });
    senalCorte.catch(() => {});
  }
  nuevaSenal();
  function cortable(promesa) {
    return Promise.race([Promise.resolve(promesa), senalCorte]);
  }
  function textoDetenido() {
    return `Detenido en la actividad ${estado.actividadId || '—'}, paso «${estado.paso || '?'}».`;
  }
  function pedirDetener() {
    detenerPedido = true;
    cortar?.(new Detenido(textoDetenido()));
  }

  // ── Almacenamiento ──
  function almacen() {
    try { return globalThis.chrome?.storage?.local || null; } catch (e) { return null; }
  }
  async function leer(clave, defecto) {
    const s = almacen();
    if (!s) return defecto;
    try { const r = await s.get(clave); return r?.[clave] ?? defecto; } catch (e) { return defecto; }
  }
  async function escribir(clave, valor) {
    const s = almacen();
    if (!s) return;
    try { await s.set({ [clave]: valor }); } catch (e) { /* sin acción */ }
  }
  async function guardarEstado(cambios) {
    estado = { ...estado, ...cambios, actualizado: new Date().toISOString() };
    await escribir(CLAVE_ESTADO, estado);
  }
  async function leerObservaciones() {
    const lista = await leer(CLAVE_OBS, null);
    return Array.isArray(lista) && lista.length ? lista : OBS_DEFECTO.slice();
  }
  async function leerBitacora() {
    const lista = await leer(CLAVE_BITACORA, []);
    return Array.isArray(lista) ? lista : [];
  }
  async function anotarBitacora(registro) {
    const lista = await leerBitacora();
    lista.push({ fecha: new Date().toISOString(), ...(grupo.numero ? { grupo: grupo.numero } : {}), ...registro });
    await escribir(CLAVE_BITACORA, lista.slice(-200));
  }

  // ── v3.13.0: grupos (un TOA + un ODN). Sin respuesta del background (pruebas, versión antigua) = modo de siempre. ──
  const grupo = { numero: null, tabId: null, avisoOculto: '' };
  let claveLista = false;
  let sinFondo = false; // el background no contestó GRUPO_CONTEXTO: no se le vuelve a preguntar por grupos
  // Máximo 4 s: si el background no contesta, se sigue en el modo de siempre (nunca se queda colgado aquí).
  async function preguntarAlFondo(mensaje, maxMs = 4000) {
    if (sinFondo) return undefined;
    try {
      return await Promise.race([Promise.resolve(sendMessage(mensaje)), sleep(maxMs).then(() => undefined)]);
    } catch (e) { return undefined; }
  }
  // Estado propio de esta pestaña: así dos TOA no se pisan el «retomar».
  async function prepararClave() {
    if (claveLista && grupo.tabId) return; // sin tabId (background dormido) se vuelve a intentar en el próximo inicio
    sinFondo = false;
    const r = await preguntarAlFondo({ type: 'GRUPO_CONTEXTO' }, 1500);
    if (r === undefined) sinFondo = true;
    if (r?.ok && r.tabId) {
      CLAVE_ESTADO = `${CLAVE_ESTADO_BASE}_${r.sesion}_${r.tabId}`;
      grupo.tabId = r.tabId;
      grupo.numero = r.grupo || null;
    }
    claveLista = true;
  }
  // Vincula este TOA con su ODN. Devuelve true para seguir o lanza Detenido con el motivo.
  async function vincularGrupo() {
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      const r = await preguntarAlFondo({ type: 'GRUPO_VINCULAR' });
      if (!r || typeof r.ok !== 'boolean') return true; // background sin grupos: modo de siempre
      if (r.ok) { grupo.numero = r.grupo || null; ODN.grupoActual = grupo.numero; return true; }
      if (r.sinOdn) throw new Detenido(r.error);
      if (!r.elegir || !r.opciones?.length) {
        // Falla rara del registro de grupos: no se bloquea el trabajo (se sigue como siempre) y queda anotado.
        registrarDiagnostico({ codigo: 'E-GRP-01', mensaje: `No pude vincular este TOA con su ODN: ${r.error || 'sin detalle'}. Sigo en el modo de siempre.` });
        return true;
      }
      const id = await preguntar({
        titulo: '¿Con qué ODN trabaja este TOA?',
        texto: 'Hay varias pestañas de ODN libres. Cada una muestra ahora un aviso «ODN · Opción A / B / C…». Elige la que corresponde a este TOA (quedará solo para él hasta que cierres alguna de las dos).',
        botones: [...r.opciones.map((o) => [`odn:${o.id}`, `Opción ${o.letra} · ${o.titulo}`, 'p']), ['detener', 'Cancelar']]
      });
      const destino = Number(String(id).replace('odn:', ''));
      const v = await preguntarAlFondo({ type: 'GRUPO_VINCULAR', destino });
      if (v?.ok) { grupo.numero = v.grupo || null; ODN.grupoActual = grupo.numero; return true; }
      // Otro TOA lo tomó justo antes: se vuelve a preguntar con los que quedan.
    }
    throw new Detenido('No pude asignar un ODN a este TOA. Vuelve a pulsar Iniciar.');
  }
  async function reservarActividad(id) {
    const r = await preguntarAlFondo({ type: 'GRUPO_RESERVAR', id });
    return !r || r.ok !== false; // sin respuesta: no se bloquea nada
  }
  function liberarActividad(id = null) {
    return preguntarAlFondo({ type: 'GRUPO_LIBERAR', id }).catch?.(() => {});
  }
  async function reservadasPorOtros() {
    const r = await preguntarAlFondo({ type: 'GRUPO_RESERVAS' });
    return Array.isArray(r?.ids) ? r.ids.map(String) : [];
  }
  // Aviso (no bloquea) si la ventana del TOA o del ODN de este grupo quedó oculta o minimizada.
  async function revisarVisibilidad() {
    const r = await preguntarAlFondo({ type: 'GRUPO_ESTADO' });
    const ocultos = Array.isArray(r?.ocultos) ? r.ocultos : [];
    const aviso = ocultos.length && (r.total || 0) > 1
      ? `⚠ Ventana oculta o minimizada: ${ocultos.join(' y ')}. El navegador la frena: déjala a la vista (puede ser pequeña).`
      : '';
    if (aviso && aviso !== grupo.avisoOculto) {
      registrarDiagnostico({ codigo: 'E-GRP-03', mensaje: aviso, detalle: { grupo: grupo.numero, actividad: estado.actividadId } });
    }
    grupo.avisoOculto = aviso;
  }

  // ── Interfaz dentro del panel (12-panel.js crea #flujoBox y publica ODN.panelShadow) ──
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function caja() {
    return ODN.panelShadow?.getElementById('flujoBox') || null;
  }

  function mostrar(html) {
    const c = caja();
    if (!c) return;
    c.hidden = false;
    c.innerHTML = html;
  }

  function encabezado() {
    const n = estado.contador || 0;
    const act = estado.actividadId ? ` · ID ${esc(estado.actividadId)}` : '';
    const fat = estado.plano ? ` · ${esc(estado.plano)} FAT ${esc(estado.nroFat || '')}` : '';
    const modo = estado.modo === 'continua' ? `Revisión continua · ${n} lista(s)` : 'Revisión de esta actividad';
    const g = grupo.numero ? `Grupo ${grupo.numero} · ` : '';
    const aviso = grupo.avisoOculto ? `<div class="flujo-msg">${esc(grupo.avisoOculto)}</div>` : '';
    return `<div class="flujo-cab">${g}${modo}${act}${fat}</div>${aviso}`;
  }

  // Muestra un mensaje de "trabajando" con botón Detener.
  function trabajando(texto) {
    mostrar(`${encabezado()}<div class="flujo-msg">⏳ ${esc(texto)}</div>
      <div class="flujo-botones"><button class="fb sec" data-accion="detener">Detener</button></div>`);
    caja()?.querySelector('[data-accion="detener"]')?.addEventListener('click', () => pedirDetener(), { once: true });
  }

  function revisarDetener() {
    if (detenerPedido) throw new Detenido(textoDetenido());
  }

  // Pregunta con botones. botones: [[id, texto, estilo]] estilo: 'p' (principal), 'sec', 'peligro'.
  function preguntar({ titulo, texto = '', html = '', botones }) {
    return new Promise((resolve, reject) => {
      const lista = botones.filter(Boolean).map(([id, etiqueta, estilo = 'sec']) =>
        `<button class="fb ${estilo}" data-accion="${esc(id)}">${esc(etiqueta)}</button>`).join('');
      mostrar(`${encabezado()}<div class="flujo-titulo">${esc(titulo)}</div>
        ${texto ? `<div class="flujo-msg">${esc(texto).replace(/\n/g, '<br>')}</div>` : ''}${html}
        <div class="flujo-botones">${lista}</div>`);
      const c = caja();
      if (!c) { reject(new Detenido('El panel no está disponible.')); return; }
      c.querySelectorAll('[data-accion]').forEach((b) => b.addEventListener('click', () => {
        const id = b.getAttribute('data-accion');
        if (id === 'detener') { detenerPedido = true; reject(new Detenido(textoDetenido())); return; }
        if (id === 'saltar') { reject(new Saltar('Actividad saltada por el usuario.')); return; }
        resolve(id);
      }, { once: true }));
    });
  }

  // Cuando la extensión no puede hacer un paso: lo registra y pide hacerlo a mano.
  async function pasoManual(codigo, mensaje, detalle) {
    registrarDiagnostico({ codigo, mensaje, detalle: { actividad: estado.actividadId, paso: estado.paso, ...(detalle || {}) } });
    await preguntar({
      titulo: 'Necesito tu ayuda',
      texto: `${mensaje}\n\nHazlo a mano y pulsa «Ya lo hice, continuar». (Quedó registrado en Diagnóstico: ${codigo})`,
      botones: [['continuar', 'Ya lo hice, continuar', 'p'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
    });
  }

  // v3.11.1: mide cuánto tarda un paso (se ve en Diagnóstico → «Copiar» → TIEMPOS POR PASO).
  async function medido(paso, fn) {
    return ODN.medirPaso ? ODN.medirPaso(paso, fn) : fn();
  }

  async function accionOdn(accion, datos = {}) {
    revisarDetener();
    try {
      const enviar = () => sendMessage({ type: 'ODN_ACCION', accion, datos });
      const r = await cortable(datos.silencioso ? enviar() : medido(`ODN · ${accion}`, enviar));
      return r || { ok: false, error: 'ODN no respondió.' };
    } catch (e) {
      if (e instanceof Detenido) throw e;
      return { ok: false, error: e?.message || 'No pude comunicarme con ODN.' };
    }
  }

  // ── Pasos de Oracle con ayuda manual si fallan ──
  async function conAyuda(paso, codigo, fn) {
    await guardarEstado({ paso });
    revisarDetener();
    const r = await cortable(medido(`Oracle · ${paso}`, fn));
    if (!r?.ok) await pasoManual(codigo, r?.error || `No pude completar: ${paso}.`);
    return r;
  }

  async function asegurarPantalla(esperada, codigo, mensaje) {
    const ok = await cortable(waitFor(() => (pantallaOracle(document) === esperada ? true : null), 6000, 80));
    if (!ok) await pasoManual(codigo, mensaje);
  }

  // ── Revisión de RF - ODN (una actividad) ──
  function tablaResumen(filas, escritura) {
    if (!filas.length) return '<div class="flujo-msg">No hay bornes con foto en TOA.</div>';
    const porPuerto = new Map(escritura.map((e) => [e.port, e.value]));
    const cuerpo = filas.map((f) => {
      const nuevo = porPuerto.get(f.port);
      const accion = !f.ont ? '<span class="tag mal">Sin ODN</span>'
        : f.status === 'ok' ? '<span class="tag ok">Igual</span>'
          : `<span class="tag cambio">Se pega ${esc(nuevo)}</span>`;
      return `<tr><td>${String(f.port).padStart(2, '0')}</td><td>${esc(f.oracle || '—')}</td><td>${esc(f.ont || '—')}</td><td>${accion}</td></tr>`;
    }).join('');
    return `<table class="flujo-tabla"><thead><tr><th>Borne</th><th>TOA</th><th>ODN</th><th></th></tr></thead><tbody>${cuerpo}</tbody></table>`;
  }

  // ── Resource Map (v3.5.0): el asistente selecciona el FAT en la lista y el usuario hace clic en el
  //    círculo del mapa → Details. Mientras tanto se consulta ODN cada 2,5 s y se continúa solo
  //    en cuanto aparece el detalle del FAT (o con «Ya lo abrí»).
  async function esperarClicEnMapa(nombre, elegido = false) {
    await guardarEstado({ paso: 'odn-mapa' });
    let terminado = false;
    const auto = (async () => {
      while (!terminado) {
        await sleep(2500);
        if (terminado) return null;
        const r = await accionOdn('LEER_FAT_ABIERTO', { silencioso: true });
        if (r?.ok) return { auto: true, r };
      }
      return null;
    })();
    const manual = preguntar({
      titulo: 'Resource Map: necesito tu ayuda',
      texto: elegido
        ? `No lo encontré en ODN Resource. En el Resource Map elegí en las sugerencias:\n${nombre}\n\nUbica su círculo en el mapa (mueve o acerca el mapa si no se ve), haz clic en él → «Details» y pulsa «Ya lo abrí».\nTambién continúo solo si detecto que ya está abierto.`
        : `No lo encontré en ODN Resource ni en las sugerencias del Resource Map. Escribí en la búsqueda de arriba:\n${nombre}\n\nBúscalo tú en el mapa (el círculo puede estar en cualquier parte: mueve o acerca el mapa), haz clic en él → «Details» y pulsa «Ya lo abrí».\nTambién continúo solo si detecto que ya está abierto.`,
      botones: [['abierto', 'Ya lo abrí', 'p'], ['noEncontrado', 'No existe: observar'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
    }).then((id) => ({ id }));
    try {
      const gano = await cortable(Promise.race([manual, auto.then((x) => x || new Promise(() => {}))]));
      if (gano.auto) return gano.r;
      if (gano.id === 'noEncontrado') return { ok: false, noEncontrado: true };
      trabajando('Leyendo el FAT abierto en ODN…');
      return await accionOdn('LEER_FAT_ABIERTO');
    } finally {
      terminado = true;
    }
  }

  // Segundo intento: el usuario escribe los hilos del FAT rotulado (ej. 01,06,02) o pega el nombre completo.
  async function pedirNombreCompleto(origen) {
    await guardarEstado({ paso: 'odn-hilos' });
    const nn = String(origen.nroFat || '').replace(/^0+(?=\d)/, '').padStart(2, '0');
    const d = await preguntar({
      titulo: 'No encontré el FAT por el plano',
      texto: `En Resource Map no apareció ${origen.plano} FAT ${origen.nroFat}.\nEscribe los HILOS del FAT rotulado (ej. 01,06,02) y lo busco con el nombre completo: ${origen.plano}/FAT[hilos](${nn}).\nTambién puedes pegar el nombre completo.`,
      html: '<input class="flujo-input" data-hilos placeholder="01,06,02  o  nombre completo" style="width:100%;box-sizing:border-box;margin:6px 0;padding:6px;border-radius:6px;border:1px solid #3a4a5c;background:#0f1a26;color:#e8eef3">',
      botones: [['buscar', 'Buscar', 'p'], ['omitir', 'No los tengo'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
    });
    const valor = String(caja()?.querySelector('[data-hilos]')?.value || '').trim();
    if (d !== 'buscar' || !valor) return null;
    if (/FAT/i.test(valor)) return valor.replace(/\s+/g, '');
    const hilos = valor.replace(/[\[\]()]/g, '').split(/[\s,;.\-]+/).filter(Boolean).map((h) => h.padStart(2, '0')).join(',');
    return hilos ? `${origen.plano}/FAT[${hilos}](${nn})` : null;
  }

  // v3.12.0: lleva ODN al Resource Map (si hace falta) y busca el plano en «Device Name».
  async function buscarEnMapa(origen, expansion, yaEnMapa) {
    if (!yaEnMapa) {
      trabajando(`No está en ODN Resource. Abriendo el Resource Map…`);
      const ir = await accionOdn('IR_AL_MAPA', {});
      if (ir?.ok === false && ir?.error) return { ok: false, error: ir.error };
      if (!ir?.yaEnMapa) await cortable(sleep(3000)); // la página del mapa tarda en cargar
    }
    trabajando(`Buscando ${origen.plano} en Resource Map (Device Name)…`);
    let r = null;
    for (let intento = 0; intento < 4; intento += 1) {
      r = await accionOdn('BUSCAR_RM', { plano: origen.plano, nroFat: origen.nroFat, expansion });
      if (!r?.navegando) break;
      await cortable(sleep(2500));
    }
    return r?.navegando ? { ok: false, error: 'El Resource Map no terminó de cargar.', esperaMapa: true, elegido: false, nombreMapa: origen.plano } : r;
  }

  //SE CAMBIA LA FUNCION PARA QUE NO BUSQUE EN MAPA
   async function buscarFatEnOdn(origen) {
    // v3.11.0: si «Expansión» está marcada en TOA, en ODN se busca el FAT con EXP/Exp (TOA no se cambia).
    const casillaExp = buscarCasilla(document, 'expansion');
    const expansion = casillaExp ? estaMarcada(casillaExp) : null;
    const conExp = expansion ? ' (con EXP)' : '';
    trabajando(`Buscando ${origen.plano} FAT ${origen.nroFat}${conExp} en ODN (árbol → Filter → sistema)…`);
    let odn = await accionOdn('BUSCAR_FAT', { plano: origen.plano, nroFat: origen.nroFat, expansion });
    while (!odn?.ok) {
      revisarDetener();
      // Varios FAT posibles, o un nombre con otra letra u otro número: el usuario confirma.
      if (odn?.candidatos?.length > 1 || (odn?.parecidos && odn?.candidatos?.length)) {
        const elegido = await preguntar({
          titulo: odn.parecidos ? '¿Es este el FAT?' : 'Varios FAT parecidos en ODN',
          texto: odn.parecidos
            ? `Para ${origen.plano} FAT ${origen.nroFat} no encontré el nombre exacto. Este nombre se parece, pero tiene una letra o un número distinto en el plano.\nCompáralo con la foto del FAT rotulado en TOA:`
            : `Para ${origen.plano} FAT ${origen.nroFat} encontré varios nombres posibles. Elige el correcto (compara con la foto del FAT rotulado):`,
          botones: [
            ...odn.candidatos.map((c, i) => [`c${i}`, odn.parecidos ? `Sí, es ${c}` : c, i === 0 && !odn.parecidos ? 'p' : undefined]),
            ['ninguno', odn.parecidos ? 'No es ninguno' : 'Ninguno de estos'],
            ['detener', 'Detener']
          ]
        });
        if (elegido !== 'ninguno') {
          const nombreExacto = odn.candidatos[Number(elegido.slice(1))];
          trabajando(`Abriendo ${nombreExacto} en ODN…`);
          odn = await accionOdn('BUSCAR_FAT', { plano: origen.plano, nroFat: origen.nroFat, nombreExacto, expansion });
          continue;
        }
      }
      const d = await preguntar({
        titulo: 'No encontré el FAT en ODN',
        texto: `${expansion ? `«Expansión» está marcada en TOA: busqué el FAT ${origen.nroFat} con EXP/Exp.\n` : ''}${odn?.error || ''}\n\nBúscalo a mano (SUB BOX / END BOX / Filter / Resource Map), ÁBRELO para que se vea «Basic Information» y la tabla de puertos, y pulsa «Ya lo abrí».`,
        botones: [['abierto', 'Ya lo abrí, continuar', 'p'], ['reintentar', 'Reintentar búsqueda'], ['noEncontrado', 'No existe: observar'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (d === 'noEncontrado') return { ok: false, noEncontrado: true };
      trabajando(d === 'abierto' ? 'Leyendo el FAT abierto en ODN…' : 'Buscando otra vez en ODN…');
      odn = d === 'abierto'
        ? await accionOdn('LEER_FAT_ABIERTO')
        : await accionOdn('BUSCAR_FAT', { plano: origen.plano, nroFat: origen.nroFat, expansion });
    }
    return odn;
  }


  // Plano = 4 letras + 3 números + guion + letra (S o F), al inicio del Device Name.
  function planoDeNombre(nombre) {
    return (String(nombre || '').toUpperCase().match(/[A-Z]{4}\d{3}-[A-Z]/) || [])[0] || '';
  }

  async function revisarNombre(origen, odn, motivos) {
    let nom = revisarNombreFat(odn.deviceName, origen.plano, origen.nroFat);
    if (nom.valido && !nom.difiereDeToa) return nom;
    // v3.7.0: la Region se revisa en la MISMA pasada por Modify. Si se corrige el Name al plano de TOA,
    // la Region también pasa a ese plano (opción B).
    let region = null;
    if (nom.propuesta) {
      trabajando('Leyendo la Region del FAT en ODN…');
      const lr = await accionOdn('LEER_REGION');
      region = lr?.ok ? lr.region : null;
    }
    const regionDifiere = region != null && norm(region) !== norm(origen.plano);
    const titulo = nom.difiereDeToa ? 'El nombre no coincide entre TOA y ODN' : 'Nombre del FAT fuera de nomenclatura';
    const html = `<div class="obs">ODN: ${esc(nom.nombre || '—')}<br>TOA: ${esc(origen.plano)} · FAT ${esc(origen.nroFat)}
      ${nom.textoToa ? `<br>${esc(nom.textoToa)}` : ''}${nom.motivos.length ? `<br>${esc(nom.motivos.join(' '))}` : ''}
      ${nom.propuesta ? `<br><strong>Name: ${esc(nom.nombre || '—')} → ${esc(nom.propuesta)}</strong>` : ''}
      ${regionDifiere ? `<br><strong>Region: ${esc(region || '(vacía)')} → ${esc(origen.plano)}</strong>` : ''}</div>
      <div class="flujo-msg">Verifica con la foto del FAT rotulado (manda la foto).</div>`;
    const d = await preguntar({
      titulo,
      html,
      botones: [
        nom.propuesta && ['corregir', regionDifiere ? 'Corregir Name y Region' : 'Corregir en ODN', 'p'],
        ['seguir', 'Está bien, continuar'],
        ['observar', 'Marcar como observado'],
        ['saltar', 'Saltar actividad'],
        ['detener', 'Detener']
      ]
    });
    if (d === 'observar') motivos.add(MOTIVO.nombre);
    if (d === 'corregir') {
      trabajando(`Corrigiendo en ODN: Name ${nom.propuesta}${regionDifiere ? ` y Region ${origen.plano}` : ''}…`);
      const r = await accionOdn('MODIFICAR_FAT', { nombre: nom.propuesta, region: origen.plano });
      if (!r?.ok) {
        await pasoManual(r?.codigo || 'E-ODN-08', `${r?.error || 'No pude corregir en Modify.'}\nCorrígelo a mano: ícono azul junto a «Basic Information» → Modify → Name: ${nom.propuesta}${regionDifiere ? ` · Region «…» → ${origen.plano}` : ''} → OK.`);
      }
      nom = revisarNombreFat(nom.propuesta, origen.plano, origen.nroFat);
      nom.regionRevisada = true;
    }
    return nom;
  }

  // sugeridas: Set de índices de OBS_DEFECTO detectados automáticamente.
  async function pedirObservacion(sugeridas, mensaje = 'Elige una o más observaciones (o escribe otra). Se escribirán en «Observaciones Asesor».') {
    const lista = await leerObservaciones();
    for (;;) {
      const textosSugeridos = [...sugeridas].map((i) => OBS_DEFECTO[i]);
      const faltantes = textosSugeridos.filter((t) => !lista.includes(t)); // si el usuario editó la lista
      const opciones = lista.map((texto, i) => `<label class="obs-op"><input type="checkbox" data-obs="${i}" ${textosSugeridos.includes(texto) ? 'checked' : ''}> ${esc(texto)}</label>`).join('');
      const html = `<div class="obs-lista">${opciones}</div>
        <textarea class="obs-otra" placeholder="Otra observación (opcional)">${esc(faltantes.join(' '))}</textarea>`;
      const d = await preguntar({
        titulo: 'Observaciones Asesor',
        texto: mensaje,
        html,
        botones: [['escribir', 'Escribir observación', 'p'], ['editar', 'Editar lista'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (d === 'editar') {
        await editarLista(lista);
        continue;
      }
      // El contenido sigue en pantalla hasta el próximo mostrar(): se lee aquí.
      const c = caja();
      const elegidas = [...(c?.querySelectorAll('[data-obs]') || [])].filter((x) => x.checked).map((x) => lista[Number(x.getAttribute('data-obs'))]);
      const otra = c?.querySelector('.obs-otra')?.value?.trim() || '';
      const texto = [...elegidas, otra].filter(Boolean).join(' ');
      if (texto) return texto;
    }
  }

  async function editarLista(lista) {
    const d = await preguntar({
      titulo: 'Editar observaciones predefinidas',
      texto: 'Una observación por línea. Se guardan para las próximas actividades.',
      html: `<textarea class="obs-editor">${esc(lista.join('\n'))}</textarea>`,
      botones: [['guardar', 'Guardar lista', 'p'], ['defecto', 'Restaurar lista inicial'], ['cancelar', 'Cancelar']]
    });
    if (d === 'guardar') {
      const texto = caja()?.querySelector('.obs-editor')?.value || '';
      const nueva = texto.split('\n').map((x) => x.trim()).filter(Boolean);
      if (nueva.length) { lista.splice(0, lista.length, ...nueva); await escribir(CLAVE_OBS, nueva); }
    }
    if (d === 'defecto') { lista.splice(0, lista.length, ...OBS_DEFECTO); await escribir(CLAVE_OBS, OBS_DEFECTO.slice()); }
  }

  async function confirmarEnvio(conforme, resumen, { sinObservar = false } = {}) {
    for (;;) {
      const d = await preguntar({
        titulo: '¿Todo correcto?',
        texto: `${resumen}\n\nAl aceptar se pulsará «OK» en RF - ODN${conforme ? '' : ', se marcará «Revisión Overlap»'} y se guardará.`,
        botones: [['aceptar', 'Aceptar y enviar', 'p'], ['pausar', 'No, pausar'], ['detener', 'Detener']]
      });
      if (d === 'aceptar') return 'aceptar';
      const p = await preguntar({
        titulo: 'En pausa',
        texto: 'Revisa o corrige lo necesario en Oracle. Cuando termines, elige cómo seguir.',
        botones: [['aceptar', 'Continuar y enviar', 'p'], conforme && !sinObservar && ['observar', 'Pasar a observado'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (p === 'aceptar') return 'aceptar';
      if (p === 'observar') return 'observar';
    }
  }

  // ── Nomenclatura en TOA (v3.4.0): Plano XXXX000-X y Número de FAT válidos ANTES de buscar en ODN ──
  const FORMATO_PLANO = /^[A-Z]{4}\d{3}-[A-Z]$/;

  function proponerPlano(plano) {
    let p = String(plano || '').toUpperCase().replace(/[\u2010\u2011\u2013\u2014\u2212_]/g, '-').replace(/\s+/g, '');
    p = p.replace(/^([A-Z]{4}\d{3})-*([A-Z])$/, '$1-$2');       // LMBV008S / LMBV008--S → LMBV008-S
    p = p.replace(/^0+(?=[A-Z]{4}\d{3}-[A-Z]$)/, '');           // 0SMRJ008-F → SMRJ008-F
    p = p.replace(/^([A-Z]{4})(\d{1,2})-([A-Z])$/, (_, l, d, x) => `${l}${d.padStart(3, '0')}-${x}`); // LMBV08-S → LMBV008-S
    return FORMATO_PLANO.test(p) ? p : null;
  }

  async function revisarNomenclaturaToa(origen) {
    for (;;) {
      revisarDetener();
      const planoOk = FORMATO_PLANO.test(String(origen.plano || '').trim());
      const nro = String(origen.nroFat || '').trim();
      const nroOk = /^\d{1,3}$/.test(nro) && Number(nro) > 0;
      if (planoOk && nroOk) return origen;
      await guardarEstado({ paso: 'toa-nomenclatura' });
      const propuesta = planoOk ? null : proponerPlano(origen.plano);
      registrarDiagnostico({ codigo: 'E-FLU-18', mensaje: `TOA fuera de nomenclatura: Plano «${origen.plano}» · FAT «${nro}».`, detalle: { actividad: estado.actividadId, propuesta } });
      const problemas = [
        !planoOk && `El Plano «${origen.plano || '—'}» no cumple el formato XXXX000-X (ej. LMBV008-S).`,
        !nroOk && `El Número de FAT «${nro || '—'}» no es válido.`
      ].filter(Boolean).join('\n');
      const d = await preguntar({
        titulo: 'TOA fuera de nomenclatura',
        texto: `${problemas}${propuesta ? `\n\nPropuesta para el Plano: ${propuesta}` : ''}\n\nRevisa con la foto del FAT rotulado antes de buscar en ODN.`,
        botones: [
          propuesta && nroOk && ['corregir', `Corregir Plano a ${propuesta}`, 'p'],
          ['releer', 'Ya lo corregí a mano, volver a leer'],
          ['seguir', 'Está bien así, buscar igual'],
          ['saltar', 'Saltar actividad'],
          ['detener', 'Detener']
        ]
      });
      if (d === 'seguir') return origen;
      if (d === 'corregir') {
        trabajando(`Escribiendo el Plano ${propuesta} en RF - ODN…`);
        const w = escribirCampo(document, 'plano', propuesta);
        if (!w.ok) await pasoManual('E-FLU-18', `${w.error} Escribe «${propuesta}» en el campo Plano a mano.`);
      }
      const nuevo = readOriginData(document);
      if (nuevo?.ok) origen = nuevo;
    }
  }

  // ── Regla Region (v3.6.0): nombre ODN = TOA ⇒ Region (en «Modify») = plano de TOA ──
  async function revisarRegion(origen) {
    await guardarEstado({ paso: 'odn-region' });
    trabajando('Revisando la Region del FAT en ODN (Modify)…');
    const leida = await accionOdn('LEER_REGION');
    if (!leida?.ok) {
      registrarDiagnostico({ codigo: 'E-ODN-16', mensaje: `No pude leer la Region: ${leida?.error || 'sin respuesta'}`, detalle: { actividad: estado.actividadId, plano: origen.plano } });
      return;
    }
    if (norm(leida.region) === norm(origen.plano)) return;
    const d = await preguntar({
      titulo: 'La Region no coincide con el plano',
      texto: `Region en ODN: ${leida.region || '(vacía)'}\nPlano en TOA: ${origen.plano}\n\n¿Cambio la Region a ${origen.plano}? (Modify → Region «…» → Choose → Filter → ${origen.plano} → OK)`,
      botones: [['cambiar', `Cambiar Region a ${origen.plano}`, 'p'], ['seguir', 'Dejarla así'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
    });
    if (d !== 'cambiar') return;
    trabajando(`Cambiando la Region a ${origen.plano} en ODN…`);
    const r = await accionOdn('CAMBIAR_REGION', { plano: origen.plano });
    if (!r?.ok) {
      await pasoManual(r?.codigo || 'E-ODN-16', `${r?.error || 'No pude cambiar la Region.'}\nHazlo a mano: ícono azul junto a «Basic Information» → Modify → Region «…» → Filter → ${origen.plano} → OK → marca la fila → OK → OK.`);
    }
  }

  // ── Regla Expansión: nombre ODN termina en «EXP» ⇔ casilla «Expansión» (Z_5) marcada ──
  async function revisarExpansion(nombreOdn) {
    for (;;) {
      revisarDetener();
      const casilla = buscarCasilla(document, 'expansion');
      const exp = esExpansion(nombreOdn);
      if (!casilla) {
        registrarDiagnostico({ codigo: 'E-FLU-17', mensaje: 'No encontré la casilla «Expansión» (Z_5).', detalle: { actividad: estado.actividadId, paso: estado.paso, nombreOdn } });
        await preguntar({
          titulo: 'Revisa «Expansión» a mano',
          texto: `No encontré la casilla «Expansión» en esta pantalla.\nEl nombre en ODN (${nombreOdn || '—'}) ${exp ? 'TERMINA' : 'NO termina'} en «EXP», así que «Expansión» debe estar ${exp ? 'MARCADA' : 'SIN marcar'}.`,
          botones: [['continuar', 'Ya lo revisé, continuar', 'p'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
        });
        return nombreOdn;
      }
      const marcada = estaMarcada(casilla);
      if (marcada === exp) return nombreOdn;
      registrarDiagnostico({ codigo: 'E-FLU-14', mensaje: `Expansión no coincide: ODN «${nombreOdn}» ${exp ? 'termina' : 'no termina'} en EXP y la casilla está ${marcada ? 'marcada' : 'sin marcar'}.`, detalle: { actividad: estado.actividadId, paso: estado.paso } });
      await guardarEstado({ paso: 'expansion' });
      await preguntar({
        titulo: '⚠ Expansión no coincide',
        texto: exp
          ? `El nombre en ODN termina en «EXP» (${nombreOdn}), pero la casilla «Expansión» NO está marcada en Oracle.`
          : `La casilla «Expansión» está marcada en Oracle, pero el nombre en ODN (${nombreOdn || '—'}) NO termina en «EXP».`,
        html: '<div class="flujo-msg">Corrige lo que corresponda (casilla en Oracle o nombre en ODN) y pulsa «Ya lo corregí». Lo vuelvo a verificar.</div>',
        botones: [['corregido', 'Ya lo corregí', 'p'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      trabajando('Verificando de nuevo «Expansión» y el nombre en ODN…');
      const r = await accionOdn('LEER_FAT_ABIERTO');
      if (r?.deviceName) nombreOdn = r.deviceName;
    }
  }

  // ── Aprovisionamiento = «FAT Observado»: sin búsqueda en ODN, se valida con Registro + Verificador ──
  async function validarFatObservado(origen, aprovisionamiento) {
    await guardarEstado({ paso: 'fat-observado' });
    let caso = leerValorCampo(document, 'casosFat');
    while (!caso) {
      registrarDiagnostico({ codigo: 'E-FLU-15', mensaje: 'Aprovisionamiento «FAT Observado» con «Casos FAT» vacío.', detalle: { actividad: estado.actividadId, paso: estado.paso } });
      const d = await preguntar({
        titulo: 'FAT Observado sin Caso FAT',
        texto: 'Aprovisionamiento dice «FAT Observado», pero «Casos FAT» está vacío.\nRevísalo. Cuando estés conforme, elige cómo seguir.',
        botones: [['continuar', 'Conforme, validar', 'p'], ['releer', 'Volver a leer Casos FAT'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (d === 'continuar') break;
      caso = leerValorCampo(document, 'casosFat');
    }
    await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'registroOdn', true));
    await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'verificadorMesa', true));
    await confirmarEnvio(true, `FAT OBSERVADO (Caso FAT: ${caso || 'vacío'}). No se busca en ODN.\nRegistro ODN y Verificador de Mesa ODN marcados. Aprovisionamiento y Casos FAT no se tocan. Sin Revisión Overlap.`, { sinObservar: true });
    revisarDetener();
    await guardarEstado({ paso: 'rfodn-ok', resultado: 'fat-observado' });
    trabajando('Pulsando OK en RF - ODN…');
    const ok = await cortable(pulsarOkRfOdn(document));
    if (!ok.ok) await pasoManual('E-FLU-10', `${ok.error} Pulsa «OK» a mano.`);
    return { resultado: 'fat-observado', observacion: `${aprovisionamiento}${caso ? ` · ${caso}` : ''}`, origen, odn: null };
  }

  // Revisa la actividad abierta en RF - ODN. Devuelve { resultado: 'conforme'|'observado', observacion }.
  // OK de RF - ODN; si Oracle no deja guardar y Aprovisionamiento está vacío → «Creación + aprovisionamiento» y otra vez OK.
  async function pulsarOkConAprovisionamiento() {
    let ok = await cortable(pulsarOkRfOdn(document));
    if (!ok.ok && leerAprovisionamiento(document)?.vacio) {
      trabajando('Oracle pide Aprovisionamiento: colocando «Creación + aprovisionamiento»…');
      const p = await ponerAprovisionamiento(document, 'CAPRO');
      if (p.ok) ok = await cortable(pulsarOkRfOdn(document));
    }
    if (!ok.ok) await pasoManual('E-FLU-10', `${ok.error} Pulsa «OK» a mano (si lo pide, elige Aprovisionamiento «Creación + aprovisionamiento»).`);
    return ok;
  }

  // ── Plantilla vacía en TOA (v3.7.0): sin Plano, FAT, Aprovisionamiento ni fotos → observada ──
  async function revisarPlantillaVacia() {
    await guardarEstado({ paso: 'plantilla-vacia' });
    registrarDiagnostico({ codigo: 'E-FLU-19', mensaje: 'Plantilla vacía en TOA (sin Plano, FAT, Aprovisionamiento ni fotos).', detalle: { actividad: estado.actividadId } });
    await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'registroOdn', false));
    await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'verificadorMesa', true));
    const observacion = await pedirObservacion(new Set([MOTIVO.plantillaVacia]), 'Plantilla vacía en TOA: no hay Plano, Número de FAT, Aprovisionamiento ni fotos. Elige la observación (o escríbela).');
    const w = escribirCampo(document, 'observacionesAsesor', observacion);
    if (!w.ok) await pasoManual('E-FLU-08', `${w.error} Escribe a mano en «Observaciones Asesor»: ${observacion}`);
    const p = await ponerAprovisionamiento(document, 'CAPRO');
    if (!p.ok) await pasoManual('E-FLU-17', `${p.error} Elige a mano Aprovisionamiento «Creación + aprovisionamiento».`);
    await confirmarEnvio(false, `PLANTILLA VACÍA (observada): ${observacion}\nVerificador de Mesa ODN ✔ · Aprovisionamiento → Creación + aprovisionamiento.\nAl volver a Detalles: Revisión Overlap ✔ y Full Claro sin marcar.`, { sinObservar: true });
    revisarDetener();
    await guardarEstado({ paso: 'rfodn-ok', resultado: 'plantilla-vacia', observacion });
    trabajando('Pulsando OK en RF - ODN…');
    await pulsarOkConAprovisionamiento();
    return { resultado: 'plantilla-vacia', observacion, origen: { plano: '', nroFat: '', cintillos: [] }, odn: null };
  }

  async function desmarcarFullClaro() {
    if (pantallaOracle(document) !== 'detalles') return;
    const r = await marcarCasilla(document, 'fullClaro', false);
    if (!r.ok) await pasoManual('E-FLU-04', `${r.error} Desmarca «Full Claro» a mano (observada: va Revisión Overlap, no Full Claro).`);
  }

  async function revisarRfOdn() {
    await guardarEstado({ paso: 'rfodn-leer' });
    if (plantillaVacia(document)) return revisarPlantillaVacia();
    let origen = readOriginData(document);
    while (!origen?.ok) {
      await pasoManual(origen?.stage === 'oracle' && !origen?.plano ? 'E-ORA-01' : 'E-ORA-02', origen?.error || 'No pude leer RF - ODN.');
      origen = readOriginData(document);
    }
    await guardarEstado({ plano: origen.plano, nroFat: origen.nroFat });
    if (!estado.actividadId) await guardarEstado({ actividadId: leerIdActividad(document) });

    // Aprovisionamiento (nunca se modifica): «FAT Observado» va por su propio camino.
    const aprov = leerAprovisionamiento(document);
    const aprovisionamiento = aprov ? aprov.texto : leerValorCampo(document, 'aprovisionamiento');
    if (aprovisionamiento == null) {
      registrarDiagnostico({ codigo: 'E-FLU-17', mensaje: 'No encontré el campo «Aprovisionamiento»; sigo con el flujo normal.', detalle: { actividad: estado.actividadId, paso: estado.paso } });
    }
    await guardarEstado({ aprovisionamiento: aprovisionamiento || '' });
    if (aprov?.codigo === 'FATOBS' || /fat\s*observado/i.test(aprovisionamiento || '')) return validarFatObservado(origen, aprovisionamiento);
    // v3.7.0: Aprovisionamiento vacío → «Creación + aprovisionamiento» automático (Oracle no deja guardar vacío).
    let notaAprov = '';
    if (aprov?.vacio) {
      const p = await ponerAprovisionamiento(document, 'CAPRO');
      notaAprov = p.ok ? '\nAprovisionamiento vacío → se colocó «Creación + aprovisionamiento».' : '';
      if (!p.ok) registrarDiagnostico({ codigo: 'E-FLU-17', mensaje: p.error, detalle: { actividad: estado.actividadId } });
    }

    origen = await revisarNomenclaturaToa(origen);
    await guardarEstado({ plano: origen.plano, nroFat: origen.nroFat });

    const motivos = new Set();

    // ODN
    await guardarEstado({ paso: 'odn-buscar' });
    const odn = await buscarFatEnOdn(origen);
    revisarDetener();
    let puertos = [];
    let nom = null;
    if (odn.noEncontrado) {
      motivos.add(MOTIVO.noEncontrado);
    } else {
      puertos = (odn.puertos || []).filter((p) => p.ont);
      await guardarEstado({ paso: 'odn-nombre', deviceName: odn.deviceName });
      nom = await revisarNombre(origen, odn, motivos);
      await guardarEstado({ paso: 'expansion' });
      const nombreFinal = await revisarExpansion(nom?.nombre || odn.deviceName);
      if (nombreFinal && nombreFinal !== (nom?.nombre || odn.deviceName)) {
        odn.deviceName = nombreFinal;
        nom = revisarNombreFat(nombreFinal, origen.plano, origen.nroFat);
      }
      // Region (v3.6.0): si el nombre de ODN coincide con TOA, la Region de «Modify» debe ser el plano.
      const planoOdn = planoDeNombre(nom?.nombre || odn.deviceName);
      if (!nom?.regionRevisada && planoOdn && norm(planoOdn) === norm(origen.plano)) await revisarRegion(origen);
    }

    // Comparación (ODN manda)
    // v3.10.0: la cantidad distinta YA NO es motivo de observado: Bornes Ocupados se corrige con lo de ODN.
    // Única excepción: TOA tiene fotos de bornes y ODN no tiene NINGÚN registro → pausa y pregunta.
    let conteo = revisarConteo(origen.cintillos, puertos);
    while (!odn.noEncontrado && conteo.fotosToa > 0 && conteo.puertosOdn === 0) {
      await guardarEstado({ paso: 'odn-sin-registros' });
      registrarDiagnostico({ codigo: 'E-FLU-20', mensaje: `TOA tiene ${conteo.fotosToa} borne(s) con foto y el FAT de ODN (${odn.deviceName || '?'}) no tiene registros.`, detalle: { actividad: estado.actividadId, plano: origen.plano, nroFat: origen.nroFat } });
      const d = await preguntar({
        titulo: 'ODN no tiene registros',
        texto: `TOA tiene ${conteo.fotosToa} borne(s) con foto, pero el FAT de ODN (${odn.deviceName || '?'}) no tiene ningún puerto registrado.\nPuede que no sea el FAT correcto. Revísalo a mano.\n\nSi el FAT no era el correcto: abre el correcto en ODN («Basic Information» y la tabla de puertos a la vista) y pulsa el primer botón.`,
        botones: [['otro', 'El FAT no era el correcto (ya abrí el correcto)', 'p'], ['observar', 'Observar'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (d === 'observar') { motivos.add(MOTIVO.cantidad); break; }
      trabajando('Leyendo el FAT que abriste en ODN…');
      const r = await accionOdn('LEER_FAT_ABIERTO');
      if (!r?.ok) { await pasoManual('E-ODN-11', `${r?.error || 'No pude leer el FAT abierto.'} Ábrelo en ODN y vuelve a intentar.`); continue; }
      odn.deviceName = r.deviceName || odn.deviceName;
      odn.puertos = r.puertos || [];
      puertos = odn.puertos.filter((x) => x.ont);
      nom = revisarNombreFat(odn.deviceName, origen.plano, origen.nroFat);
      if (!nom.valido || nom.difiereDeToa) motivos.add(MOTIVO.nombre);
      conteo = revisarConteo(origen.cintillos, puertos);
    }
    const filas = buildComparison(origen.cintillos, puertos);
    const escritura = origen.cintillos
      .map((c) => {
        const p = puertos.find((x) => Number(x.port) === Number(c.port));
        return p ? { port: c.port, value: sinCeroInicial(p.ont) } : null;
      })
      .filter(Boolean);

    // Imagen IA
    let iaTexto = '';
    if (!odn.noEncontrado) {
      await guardarEstado({ paso: 'odn-diagrama' });
      trabajando('Abriendo «View Installation Diagram» en ODN…');
      const dg = await accionOdn('ABRIR_DIAGRAMA');
      if (!dg?.ok) iaTexto = `<div class="obs">No pude abrir «View Installation Diagram» (${esc(dg?.error || '')}). Ábrelo a mano en ODN para revisar las fotos.</div>`;
      await guardarEstado({ paso: 'pregunta-ia' });
      const html = `${tablaResumen(filas, escritura)}
        <div class="flujo-msg">Bornes con foto en TOA: <strong>${conteo.fotosToa}</strong> · Puertos con ONT en ODN: <strong>${conteo.puertosOdn}</strong> → Bornes Ocupados = <strong>${conteo.puertosOdn}</strong> (manda ODN)</div>
        ${nom && (!nom.valido || nom.difiereDeToa) ? `<div class="obs">Nombre ODN: ${esc(nom.nombre)}</div>` : ''}
        ${motivos.size ? `<div class="obs">Observaciones detectadas: ${esc([...motivos].map((i) => OBS_DEFECTO[i]).join(' '))}</div>` : ''}${iaTexto}`;
      const ia = await preguntar({
        titulo: '¿El FAT cuenta con imagen IA?',
        html,
        botones: [['si', 'Sí, tiene IA', 'p'], ['no', 'No tiene IA', 'peligro'], ['saltar', 'Saltar actividad'], ['detener', 'Detener']]
      });
      if (ia === 'no') motivos.add(MOTIVO.sinIA);
    }
    let conforme = motivos.size === 0;

    // Escribir en RF - ODN
    await guardarEstado({ paso: 'rfodn-escribir' });
    trabajando('Escribiendo cintillos y Bornes Ocupados en RF - ODN…');
    if (escritura.length) {
      const w = escribirCintillos(document, escritura);
      if (!w.ok) await pasoManual('E-ORA-03', `No pude escribir los cintillos de los bornes ${w.fallidos.join(', ')}. Escríbelos a mano con el valor de ODN.`);
    }
    if (!odn.noEncontrado) {
      const bo = escribirCampo(document, 'bornesOcupados', String(conteo.puertosOdn));
      if (!bo.ok) await pasoManual('E-FLU-09', `${bo.error} Pon «${conteo.puertosOdn}» a mano en Bornes Ocupados.`);
    }

    let observacion = '';
    for (;;) {
      if (conforme) {
        await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'registroOdn', true));
        await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'verificadorMesa', true));
        const d = await confirmarEnvio(true, `CONFORME: cintillos pegados, Bornes Ocupados corregido, Registro ODN y Verificador de Mesa ODN marcados.${notaAprov}`);
        if (d === 'observar') { conforme = false; continue; }
        break;
      }
      // Observado
      await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'registroOdn', false));
      await conAyuda('rfodn-casillas', 'E-FLU-07', () => marcarCasilla(document, 'verificadorMesa', true));
      await guardarEstado({ paso: 'rfodn-observacion' });
      observacion = await pedirObservacion(motivos);
      const w = escribirCampo(document, 'observacionesAsesor', observacion);
      if (!w.ok) await pasoManual('E-FLU-08', `${w.error} Escribe a mano en «Observaciones Asesor»: ${observacion}`);
      await confirmarEnvio(false, `OBSERVADO: ${observacion}${notaAprov}\nAl volver a Detalles: Revisión Overlap ✔ y Full Claro sin marcar.`);
      break;
    }

    // OK
    revisarDetener();
    await guardarEstado({ paso: 'rfodn-ok', resultado: conforme ? 'conforme' : 'observado', observacion });
    trabajando('Pulsando OK en RF - ODN…');
    await pulsarOkConAprovisionamiento();
    return { resultado: conforme ? 'conforme' : 'observado', observacion, origen, odn };
  }

  async function marcarOverlap() {
    await guardarEstado({ paso: 'overlap' });
    if (pantallaOracle(document) !== 'detalles') {
      await pasoManual('E-FLU-11', 'No estoy en «Detalles de actividad». Ábrelo y marca «Revisión Overlap».');
      return;
    }
    const r = await marcarCasilla(document, 'revisionOverlap', true);
    if (!r.ok) await pasoManual('E-FLU-11', `${r.error} Marca «Revisión Overlap» a mano.`);
  }

  async function volverYGuardar(guardar = true) {
    await guardarEstado({ paso: 'volver-consola' });
    trabajando('Volviendo a la Consola de despacho…');
    revisarDetener();
    const r = await cortable(volverAConsola(document, guardar));
    if (!r.ok) await pasoManual('E-FLU-12', `${r.error} Vuelve a la Consola de despacho (y pulsa «Guardar» si lo pide).`);
  }

  // ── Una actividad (la que está abierta) ──
  async function revisarEstaActividad() {
    const pantalla = pantallaOracle(document);
    await guardarEstado({ actividadId: leerIdActividad(document) }); // se lee en Detalles, antes de entrar a RF - ODN
    if (pantalla === 'detalles') {
      await conAyuda('abrir-rfodn', 'E-FLU-05', () => abrirRfOdn(document));
    } else if (pantalla !== 'rfodn') {
      await pasoManual('E-FLU-06', 'Abre la actividad en «RF - ODN» (⋯ → RF - ODN).');
    }
    if (!estado.actividadId) await guardarEstado({ actividadId: leerIdActividad(document) });
    // v3.13.0: se reserva para que otro grupo no la tome. Si otro grupo ya la tiene, se avisa y el usuario decide
    // (es la actividad que él abrió a mano). Sin ID no se bloquea nada.
    if (estado.actividadId && !(await reservarActividad(estado.actividadId))) {
      await preguntar({
        titulo: 'Otro grupo tiene esta actividad',
        texto: `La actividad ${estado.actividadId} está reservada por otro grupo. ¿La reviso igual en este TOA?`,
        botones: [['continuar', 'Revisarla igual', 'p'], ['detener', 'Detener']]
      });
    }
    const r = await revisarRfOdn();
    if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await marcarOverlap();
        if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await desmarcarFullClaro(); // v3.10.0: o Full Claro o Overlap
    await volverYGuardar(true);
    await terminarActividad(r);
  }

  async function terminarActividad(r) {
    if (estado.actividadId) liberarActividad(estado.actividadId);
    const procesadas = [...(estado.procesadas || []), estado.actividadId].filter(Boolean);
    await guardarEstado({ procesadas, contador: (estado.contador || 0) + 1, paso: 'siguiente' });
    await anotarBitacora({
      actividad: estado.actividadId,
      plano: r.origen?.plano,
      nroFat: r.origen?.nroFat,
      deviceName: r.odn?.deviceName || '',
      aprovisionamiento: estado.aprovisionamiento || '',
      resultado: r.resultado,
      observacion: r.observacion || ''
    });
  }

   // ── Modo continuo ──
  async function bucleContinuo() {
    const ocupadasAhora = []; // tomadas por otro grupo en el mismo instante (se reintenta en la próxima vuelta)
    for (;;) {
      revisarDetener();
      await guardarEstado({ actividadId: null, plano: null, nroFat: null, paso: 'consola' });
      if (pantallaOracle(document) !== 'consola') await volverYGuardar(true);
      await asegurarPantalla('consola', 'E-FLU-02', 'No veo la Consola de despacho con la lista de actividades. Ábrela.');
      if (!estado.fechaLista) {
        trabajando('Poniendo la fecha de hoy en la consola…');
        await conAyuda('fecha', 'E-FLU-01', () => ponerFechaHoy(document));
        await guardarEstado({ fechaLista: true });
      }
      // v3.9.0: las actividades se buscan en «Vista de lista».
      if (!ODN.filasDeLista?.(document).length && document.querySelector(ODN.SEL_ORACLE?.vistaLista || '_')) {
        trabajando('Cambiando a «Vista de lista»…');
        await cortable(ODN.refrescarConsola(document));
      }
      await revisarVisibilidad();
      trabajando('Buscando la siguiente actividad (Completado · Construcción de FAT\'s)…');
      // v3.13.0: también se saltan las que otro grupo tiene reservadas (solo en esta vuelta: luego se liberan).
      const ajenas = await reservadasPorOtros();
      const omitir = [...(estado.procesadas || []), ...(estado.omitidas || []), ...ajenas, ...ocupadasAhora];
      const fila = await cortable(medido('Oracle · buscar siguiente actividad', () => siguienteActividad(document, omitir)));
      if (!fila) {
        const otros = ajenas.length ? ` (${ajenas.length} en revisión por otros grupos)` : '';
        mostrarFin(`No hay más actividades pendientes en la lista${otros}. Revisadas en esta sesión: ${estado.contador || 0}.`);
        return;
      }
      if (!(await reservarActividad(fila.id))) {
        // Otro grupo la reservó justo ahora: se toma la siguiente (sin abrirla, sin detener nada).
        ocupadasAhora.push(fila.id);
        continue;
      }
      ocupadasAhora.length = 0;
      guardarEstado({ actividadId: fila.id, paso: 'abrir' }); // sin await para no frenar el clic
      const inicioActividad = Date.now();
      try {
        trabajando(`Abriendo la actividad ${fila.id}…`);
        const ab = await cortable(medido('Oracle · abrir', () => abrirActividad(document, fila)));
        if (!ab?.ok) {
          await pasoManual('E-FLU-03', ab?.error || `No pude abrir la actividad ${fila.id}.`);
          await asegurarPantalla('detalles', 'E-FLU-03', `Abre a mano la actividad ${fila.id}.`);
        }
        // v3.10.0: respaldo de la Vista de lista: comprobar Estado y Tipo de Orden en Detalles.
        const estadoDet = ODN.leerDatoDetalles?.(document, 'Estado');
        const tipoDet = ODN.leerDatoDetalles?.(document, 'Tipo de Orden');
        if ((estadoDet && norm(estadoDet) !== 'completado') || (tipoDet && !/^construccion de fat/.test(norm(tipoDet)))) {
          await guardarEstado({ omitidas: [...(estado.omitidas || []), fila.id] });
          await anotarBitacora({ actividad: fila.id, resultado: 'omitida', observacion: `No es Completado / Construcción de FAT's (Estado: ${estadoDet || '?'} · Tipo: ${tipoDet || '?'}).` });
          liberarActividad(fila.id);
          await volverYGuardar(false);
          continue;
        }
        const fc = buscarCasilla(document, 'fullClaro');
        if (!fc) {
          await pasoManual('E-FLU-04', 'No encontré la casilla «Full Claro». Márcala a mano.');
        } else if (estaMarcada(fc)) {
          await guardarEstado({ omitidas: [...(estado.omitidas || []), fila.id] });
          await anotarBitacora({ actividad: fila.id, resultado: 'omitida', observacion: 'Ya tenía Full Claro (la está revisando otro asesor).' });
          liberarActividad(fila.id);
          await volverYGuardar(false);
          continue;
        } else {
          await conAyuda('full-claro', 'E-FLU-04', () => marcarCasilla(document, 'fullClaro', true));
          // Sin pausa fija de 400 ms: abrirRfOdn atiende el diálogo «¿Guardar los cambios?» al instante si aparece.
        }
        await conAyuda('abrir-rfodn', 'E-FLU-05', () => abrirRfOdn(document));
        const r = await revisarRfOdn();
        if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await marcarOverlap();
        if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await desmarcarFullClaro(); // v3.10.0: o Full Claro o Overlap
        await volverYGuardar(true);
        await terminarActividad(r);
        ODN.registrarTiempo?.('Total por actividad (abrir → volver a la Consola)', Date.now() - inicioActividad);
      } catch (e) {
        if (!(e instanceof Saltar)) throw e;
        await guardarEstado({ omitidas: [...(estado.omitidas || []), fila.id] });
        await anotarBitacora({ actividad: fila.id, resultado: 'saltada', observacion: 'Saltada por el usuario.' });
        liberarActividad(fila.id);
        const d = await preguntar({
          titulo: 'Actividad saltada',
          texto: '¿Guardar lo que se cambió en Oracle al salir? (Por ejemplo, Full Claro ya marcado).',
          botones: [['guardar', 'Guardar y volver', 'p'], ['descartar', 'Descartar y volver'], ['detener', 'Detener']]
        });
        await volverYGuardar(d === 'guardar');
      }
    }
  }


  function mostrarFin(texto) {
    mostrar(`${encabezado()}<div class="flujo-titulo">Revisión terminada</div><div class="flujo-msg">${esc(texto)}</div>
      <div class="flujo-botones"><button class="fb sec" data-accion="cerrar">Cerrar</button></div>`);
    caja()?.querySelector('[data-accion="cerrar"]')?.addEventListener('click', () => { const c = caja(); if (c) { c.hidden = true; c.innerHTML = ''; } });
  }

  // ── Inicio / reanudación ──
  async function iniciar(modo, reanudar = false) {
    if (corriendo) return;
    if (!caja()) return;
    corriendo = true;
    detenerPedido = false;
    nuevaSenal();
    // v3.13.0: identificar esta pestaña y vincularla con su ODN (antes de tocar nada en Oracle).
    try {
      await prepararClave();
      await vincularGrupo();
    } catch (e) {
      corriendo = false;
      mostrarFin(e instanceof Detenido ? e.message : `No pude preparar el grupo: ${e?.message || e}`);
      return;
    }
    if (!reanudar) {
      estado = { activo: true, modo, procesadas: [], omitidas: [], contador: 0, fechaLista: false, inicio: new Date().toISOString() };
    } else {
      estado = { ...estado, activo: true, modo };
    }
    await guardarEstado({});
    try {
      if (modo === 'continua') {
        if (reanudar && pantallaOracle(document) === 'rfodn' && estado.actividadId) {
          const r = await revisarRfOdn();
          if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await marcarOverlap();
        if (r.resultado === 'observado' || r.resultado === 'plantilla-vacia') await desmarcarFullClaro(); // v3.10.0: o Full Claro o Overlap
          await volverYGuardar(true);
          await terminarActividad(r);
        }
        await bucleContinuo();
      } else {
        await revisarEstaActividad();
        mostrarFin(`Actividad ${estado.actividadId || ''} terminada (${(await leerBitacora()).slice(-1)[0]?.resultado || ''}).`);
      }
    } catch (e) {
      if (e instanceof Detenido) {
        registrarDiagnostico({ codigo: 'E-FLU-16', mensaje: e.message, detalle: { actividad: estado.actividadId, paso: estado.paso } });
        mostrarFin(`${e.message} Revisadas en esta sesión: ${estado.contador || 0}.`);
      } else if (e instanceof Saltar) {
        mostrarFin(`${e.message} Revisadas en esta sesión: ${estado.contador || 0}.`);
      } else {
        registrarDiagnostico({ codigo: 'E-EXT-01', mensaje: `Flujo (${estado.paso || '?'}): ${e?.message || e}`, error: e, detalle: { actividad: estado.actividadId } });
        mostrarFin(`Error inesperado en el paso «${estado.paso || '?'}»: ${e?.message || e}. Quedó registrado en Diagnóstico.`);
      }
    } finally {
      corriendo = false;
      liberarActividad(null); // v3.13.0: suelta las reservas de este TOA (se detuvo o terminó)
      await guardarEstado({ activo: false });
    }
  }

  // Si la página se recargó a mitad de una revisión, ofrece retomarla.
  async function revisarReanudacion() {
    if (corriendo) return;
    await prepararClave();
    let guardado = await leer(CLAVE_ESTADO, null);
    if (!guardado?.activo && CLAVE_ESTADO !== CLAVE_ESTADO_BASE) {
      // Una revisión de la versión anterior (clave común «odnFlujo») se ofrece una vez y se borra.
      const viejo = await leer(CLAVE_ESTADO_BASE, null);
      if (viejo?.activo) { guardado = viejo; await escribir(CLAVE_ESTADO_BASE, { activo: false }); }
    }
    if (!guardado?.activo) return;
    estado = guardado;
    registrarDiagnostico({ codigo: 'E-FLU-13', mensaje: `La revisión se interrumpió en el paso «${guardado.paso}» (actividad ${guardado.actividadId || '—'}).` });
    try {
      const d = await preguntar({
        titulo: 'Revisión interrumpida',
        texto: `La página se recargó a mitad de la revisión (paso «${guardado.paso}», actividad ${guardado.actividadId || '—'}). ¿Qué hago?`,
        botones: [['retomar', 'Retomar', 'p'], ['descartar', 'Descartar']]
      });
      if (d === 'retomar') { iniciar(guardado.modo || 'continua', true); return; }
    } catch (e) { /* Detener */ }
    await guardarEstado({ activo: false });
    const c = caja();
    if (c) { c.hidden = true; c.innerHTML = ''; }
  }

  ODN.flujo = { detener: pedirDetener, iniciar, revisarReanudacion, leerBitacora, leerObservaciones, OBS_DEFECTO };
  ODN.alCrearPanel = () => { revisarReanudacion(); };
  Object.assign(ODN, { leerBitacora });
  ODN.cargados['15-flujo'] = true;
})();
