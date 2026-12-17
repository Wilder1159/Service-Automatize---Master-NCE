// ODN Asistente · background.js (service worker de la extensión)
// Coordina Oracle y ODN: lee la actividad en la pestaña de Oracle, busca la pestaña de ODN,
// le pide validar el FAT, escribe los cintillos en Oracle y muestra la alerta.
// También REGISTRA EN EL DIAGNÓSTICO cada resultado con error u observación (ver content/00-diagnostico.js).

// Mismo catálogo de errores que usan las páginas.
try {
  importScripts('content/00-diagnostico.js');
} catch (e) {
  console.error('[ODN Asistente] No se pudo cargar content/00-diagnostico.js en background.', e);
}
const DIAG = globalThis.__ODN_ASISTENTE__ || {};
function registrar(datos) {
  try { if (DIAG.registrarDiagnostico) DIAG.registrarDiagnostico(datos); } catch (e) { /* sin acción */ }
}
function registrarResultado(result) {
  try { if (DIAG.registrarResultado) DIAG.registrarResultado(result); } catch (e) { /* sin acción */ }
}

// v3.13.0: grupos de trabajo (varios TOA + varios ODN a la vez). Ver grupos-background.js.
try {
  importScripts('grupos-background.js');
} catch (e) {
  console.error('[ODN Asistente] No se pudo cargar grupos-background.js.', e);
}
const GRUPOS = globalThis.__ODN_GRUPOS__ || null;

// ODN que atiende a la pestaña que pide (su grupo). Sin grupos: la búsqueda de siempre (findOdnTab).
async function odnPara(senderTabId, desdeOdn = false) {
  if (!GRUPOS) return { tab: await findOdnTab() };
  return GRUPOS.odnDelGrupo(senderTabId, { desdeOdn, legado: findOdnTab });
}

// Errores no controlados del propio background.
self.addEventListener('error', (event) => {
  registrar({ codigo: 'E-EXT-01', mensaje: `background: ${event.message}`, error: event.error });
});
self.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  registrar({ codigo: 'E-EXT-01', mensaje: `background (promesa): ${reason?.message || reason}`, error: reason instanceof Error ? reason : null });
});

// Archivos del content script, en el MISMO orden que manifest.json.
// Se usan para volver a inyectarlos si una pestaña no responde.
const CONTENT_FILES = chrome.runtime.getManifest().content_scripts[0].js;

const READ_ORIGIN_DATA = 'READ_ORIGIN_DATA';
const SEARCH_AND_VALIDATE = 'SEARCH_AND_VALIDATE';

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_FLOATING_UI' }, { frameId: 0 });
  } catch (err) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: false },
        files: CONTENT_FILES
      });
      await chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_FLOATING_UI' }, { frameId: 0 });
    } catch (e) {}
  }
});

// Envía mensaje a una pestaña con tiempo límite estricto (evita colgarse si el SW o la pestaña se suspenden)
async function sendToTab(tabId, message, frameId = null, maxMs = 16000) {
  const deliver = () => (
    frameId == null
      ? chrome.tabs.sendMessage(tabId, message)
      : chrome.tabs.sendMessage(tabId, message, { frameId })
  );

  const runWithTimeout = async (fn, ms) => {
    let timerId = null;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, reject) => {
          timerId = setTimeout(() => reject(new Error('Tiempo agotado esperando respuesta de la pestaña.')), ms);
        })
      ]);
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  };

  const nombreMsg = message && (message.accion || message.type) ? ` [${message.accion || message.type}]` : '';
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  // Errores de canal (v3.6.0): la pestaña no tenía los scripts (p. ej. se actualizó la extensión sin
  // pulsar F5) o el marco que iba a responder se recargó. Se reinyecta y se reintenta hasta 2 veces.
  const esDeCanal = (e) => /Receiving end does not exist|message channel closed|Could not establish connection|message port closed/i.test(String((e && e.message) || e || ''));

  try {
    return await runWithTimeout(deliver, maxMs);
  } catch (error) {
    let ultimo = error;
    let injectMsg = '';
    try {
      await chrome.scripting.executeScript({
        target: frameId == null ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] },
        files: CONTENT_FILES
      });
    } catch (errInject) {
      injectMsg = String((errInject && errInject.message) || '');
      const sinAcceso = /Cannot access|cannot be scripted|chrome:\/\/|edge:\/\/|permission|Missing host/i.test(injectMsg);
      if (sinAcceso) {
        return { ok: false, stage: 'inject', error: `${(error && error.message) || 'No hubo respuesta de la pestaña.'}${nombreMsg} | Reinyección: ${injectMsg}` };
      }
    }
    for (let intento = 0; intento < 2; intento += 1) {
      await pausa(intento === 0 ? 400 : 900); // dar tiempo a que los scripts recién inyectados escuchen
      try {
        return await runWithTimeout(deliver, maxMs);
      } catch (err2) {
        ultimo = err2;
        if (!esDeCanal(err2)) break;
      }
    }
    return {
      ok: false,
      stage: 'runtime',
      error: `${(error && error.message) || 'No hubo respuesta de la pestaña.'}${nombreMsg} | Tras reinyectar: ${(ultimo && ultimo.message) || ultimo}${injectMsg ? ` | Reinyección: ${injectMsg}` : ''}. Si acabas de instalar o recargar la extensión, pulsa F5 en Oracle y en ODN.`
    };
  }
}

function oracleActivity(data, tabId) {
  if (!data || data.stage !== 'oracle') return null;
  if (data.ok || 'plano' in data || 'cintillos' in data) {
    return Object.assign({}, data, { tabId });
  }
  return null;
}

async function readOracle(senderTabId = null) {
  if (senderTabId) {
    const data = await sendToTab(senderTabId, { type: READ_ORIGIN_DATA }, null, 3500);
    const activity = oracleActivity(data, senderTabId);
    if (activity) return activity;
  }

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || tab.id === senderTabId) continue;
    const data = await sendToTab(tab.id, { type: READ_ORIGIN_DATA }, null, 2000);
    const activity = oracleActivity(data, tab.id);
    if (activity) return activity;
  }

  return {
    ok: false,
    stage: 'oracle',
    tabId: null,
    error: 'No encontré la actividad de Oracle (Plano / Cintillos).'
  };
}

function odnScore(tab) {
  const haystack = `${tab.title || ''} ${tab.url || ''}`;
  let score = 0;
  if (/odn/i.test(haystack)) score += 3;
  if (/visuali[sz]/i.test(haystack)) score += 3;
  if (/nce|huawei|imaster/i.test(haystack)) score += 2;
  try {
    if (new URL(tab.url).port === '31943') score += 4;
  } catch (e) {}
  return score;
}

async function findOdnTab() {
  const tabs = await chrome.tabs.query({});
  const ranked = tabs
    .map((tab) => ({ tab, score: odnScore(tab) }))
    .filter((item) => item.score > 0 && item.tab.id)
    .sort((a, b) => b.score - a.score);
  return ranked.length > 0 ? ranked.at(0).tab : null;
}

// Agrega a la alerta las observaciones de la Etapa 1 (cantidad y nomenclatura).
function observacionesEtapa1(result) {
  const lineas = [];
  if (result && result.conteo && !result.conteo.coincide) lineas.push(result.conteo.texto);
  const nom = result && result.nomenclatura;
  if (nom && nom.difiereDeToa) lineas.push(`Nombre distinto a TOA: ${nom.textoToa}`);
  if (nom && !nom.valido) lineas.push(`Nombre fuera de nomenclatura${nom.propuesta ? `. Propuesta: ${nom.propuesta}` : ''}.`);
  return lineas;
}

function odnNotice(result) {
  const base = odnNoticeBase(result);
  if (!base || !result || result.stage !== 'done') return base;
  const extra = observacionesEtapa1(result);
  if (!extra.length) return base;
  return {
    tone: base.tone === 'success' ? 'warn' : base.tone,
    title: base.title,
    body: `${base.body}\n${extra.join('\n')}`
  };
}

function odnNoticeBase(result) {
  const stage = result && result.stage;
  const device = result && result.deviceName ? `${result.deviceName}. ` : '';
  if (stage === 'done' && result.verdict === 'filled') {
    if (result.ok) {
      const note = result.fillNote ? `\n${result.fillNote}` : '';
      return { tone: 'success', title: 'Cintillos completados', body: `${device}Copié el ODN de cada puerto a la orden.${note}` };
    }
    return { tone: 'warn', title: 'No pude completar los cintillos', body: `${device}${result.error || 'El FAT no tiene ODN para estos puertos.'}` };
  }
  if (stage === 'done' && result.verdict === 'clear') {
    return { tone: 'success', title: 'Todo está en orden', body: `${device}En el TOA no hay cintillos y en ODN no hay puertos.` };
  }
  if (stage === 'done' && result.verdict === 'unregistered') {
    return { tone: 'warn', title: 'No está regularizado en el TOA', body: `${device}${result.error || 'ODN tiene puertos y en la orden no hay cintillos.'}` };
  }
  if (stage === 'done' && result.ok) {
    const skipped = result.skippedNote ? ` ${result.skippedNote}` : '';
    return { tone: 'success', title: 'FAT encontrado', body: `${device}${skipped ? 'Los cintillos con foto coinciden con los puertos.' : 'Los cintillos coinciden con los puertos.'}${skipped}` };
  }
  if (stage === 'done') {
    const count = Number(result.mismatchCount) || 0;
    return { tone: 'warn', title: count === 1 ? 'Cintillo incorrecto' : 'Cintillos incorrectos', body: `${device}${result.error || 'Hay cintillos que no coinciden. Revísalos en la orden.'}` };
  }
  if (stage === 'table') {
    return { tone: 'error', title: 'No pude leer los puertos', body: 'El FAT está, pero falta la tabla. Compáralo manualmente.' };
  }
  if (stage === 'tree' || stage === 'category' || stage === 'device' || stage === 'search') {
    return { tone: 'error', title: 'No encontré el FAT', body: 'Búscalo manualmente en SUB BOX o END BOX.' };
  }
  return null;
}

async function fillOracleCintillos(tabId, fills) {
  const readApplied = async () => chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: (items) => globalThis.__FAT_VALIDATOR__ && globalThis.__FAT_VALIDATOR__.fillCintillos(items) || null,
    args: [fills]
  });

  try {
    let results = await readApplied();
    if (!(results || []).some((item) => item && item.result)) {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: CONTENT_FILES });
      results = await readApplied();
    }
    const applied = [];
    for (const item of results || []) {
      const list = (item && item.result && item.result.applied) || [];
      for (const row of list) {
        if (!applied.some((current) => current.port === row.port)) applied.push(row);
      }
    }
    return { applied };
  } catch (error) {
    return { applied: [], error: (error && error.message) || 'No pude escribir en Oracle.' };
  }
}

async function presentNotice(tabId, notice, switchToTab = false) {
  if (!tabId || !notice) return;
  if (switchToTab) {
    try {
      await chrome.tabs.update(tabId, { active: true });
      await new Promise((resolve) => setTimeout(resolve, 180));
    } catch (e) {}
  }
  await sendToTab(tabId, { type: 'SHOW_PAGE_NOTICE', notice }, 0, 2500);
}

async function validateInOdn(origin) {
  const destino = await odnPara(origin.tabId);
  const odnTab = destino.tab;
  if (!odnTab) {
    return {
      ok: false,
      stage: 'odn-tab',
      plano: origin.plano,
      nroFat: origin.nroFat,
      error: destino.error || 'No hay una pestaña de ODN Visualizer abierta. Ábrela y vuelve a validar.'
    };
  }

  // Límite de 45 segundos: SUB BOX / END BOX con paginación y, si fallan, Filter y Resource Map (v3.2.0)
  const result = await sendToTab(odnTab.id, {
    type: SEARCH_AND_VALIDATE,
    payload: {
      plano: origin.plano,
      nroFat: origin.nroFat,
      cintillos: origin.cintillos,
      skippedPorts: origin.skippedPorts || [],
      noCintillos: Boolean(origin.noCintillos),
      fillFromOdn: Boolean(origin.fillFromOdn)
    }
  }, 0, 45000);

  if (result && result.verdict === 'filled' && result.fills && result.fills.length && origin.tabId) {
    const written = await fillOracleCintillos(origin.tabId, result.fills);
    const applied = written.applied || [];
    if (!applied.length) {
      result.ok = false;
      result.fillNote = '';
      result.error = 'Encontré el ODN de los puertos, pero no pude escribirlo en los cintillos de la orden.';
      registrar({ codigo: 'E-ORA-03', mensaje: result.error, detalle: { error: written.error || '', fills: result.fills } });
    } else {
      result.applied = applied;
      const lines = applied.map((item) => `Cintillo ${String(item.port).padStart(2, '0')}: «${item.value}»`);
      const missed = result.fills.filter((item) => !applied.some((row) => row.port === item.port));
      if (missed.length) lines.push(`No pude escribir ${missed.map((item) => `el cintillo ${String(item.port).padStart(2, '0')}`).join(', ')}.`);
      result.fillNote = lines.join('\n');
    }
  }

  // Solo redirige el foco a ODN Visualizer cuando encuentra y valida el FAT (stage === 'done')
  const fatEncontrado = Boolean(result && result.stage === 'done');
  const notice = odnNotice(result);
  if (notice) {
    await presentNotice(odnTab.id, notice, fatEncontrado);
  } else if (fatEncontrado) {
    try {
      await chrome.tabs.update(odnTab.id, { active: true });
    } catch (e) {}
  }

  return result;
}

// Etapas 2–4: el flujo (content/15-flujo.js, en Oracle) pide acciones en ODN.
// BUSCAR_FAT va al marco principal (searchAndValidate reenvía a iframes); las demás van a todos
// los marcos y responde el que tenga el elemento (content/14-odn-acciones.js → puedeAtender).
const TIEMPO_ODN = { BUSCAR_FAT: 90000, BUSCAR_RM: 40000, IR_AL_MAPA: 8000, LEER_FAT_ABIERTO: 12000, ABRIR_DIAGRAMA: 8000, CORREGIR_NOMBRE: 15000, LEER_REGION: 15000, CAMBIAR_REGION: 40000, MODIFICAR_FAT: 45000, BUSCAR_SN: 60000 };
const CODIGO_ODN = { ABRIR_DIAGRAMA: 'E-ODN-07', CORREGIR_NOMBRE: 'E-ODN-08', LEER_FAT_ABIERTO: 'E-ODN-11', LEER_REGION: 'E-ODN-16', CAMBIAR_REGION: 'E-ODN-16', MODIFICAR_FAT: 'E-ODN-08', BUSCAR_SN: 'E-LIM-04' };

async function relayOdn(message, senderTabId = null) {
  const accion = message && message.accion;
  if (!TIEMPO_ODN[accion]) return { ok: false, stage: 'input', error: `Acción de ODN desconocida: ${accion}` };
  // v3.13.0: cada TOA habla con el ODN de SU grupo; la Limpieza (desdeOdn) con su propia pestaña.
  const destino = await odnPara(senderTabId, Boolean(message.desdeOdn));
  const odnTab = destino.tab;
  if (!odnTab) {
    const r = { ok: false, stage: 'odn-tab', error: destino.error || 'No hay una pestaña de ODN Visualizer abierta. Ábrela y vuelve a intentar.' };
    registrar({ codigo: destino.error ? 'E-GRP-01' : 'E-ODN-01', mensaje: r.error, detalle: { accion } });
    return r;
  }
  const frameId = accion === 'BUSCAR_FAT' || accion === 'BUSCAR_RM' || accion === 'IR_AL_MAPA' ? 0 : null;
  let r = await sendToTab(odnTab.id, { type: 'ODN_ACCION', accion, datos: message.datos || {}, grupo: destino.grupo || null }, frameId, TIEMPO_ODN[accion]);
  if (!r) r = { ok: false, stage: 'runtime', error: 'No hubo respuesta de ODN.' };
  if (!r || !r.ok) {
    const stage = r && r.stage;
    const sinRespuesta = stage === 'runtime' && /port closed|Receiving end|no response|No hubo respuesta/i.test((r && r.error) || '');
    const codigo = (r && r.codigo)
      || (sinRespuesta && CODIGO_ODN[accion])
      || (accion === 'BUSCAR_SN' ? CODIGO_ODN[accion] : null)
      || (stage && stage !== 'exception' ? DIAG.codigoPorEtapa && DIAG.codigoPorEtapa(stage) : null);
    // v3.11.0: elegir entre varios FAT, «no encontrado» o «espera el clic en el mapa» son preguntas normales, no errores.
    const pregunta = r && ((r.candidatos && r.candidatos.length) || r.noEncontrado || r.esperaMapa || r.rmSinResultado || r.irAlMapa || r.navegando);
    // silencioso: consultas repetidas (esperar a que el usuario abra el FAT) no llenan el Diagnóstico.
    if (codigo && !pregunta && stage !== 'exception' && !(message.datos && message.datos.silencioso)) {
      registrar({ codigo, mensaje: (r && r.error) || `ODN no respondió a ${accion}.`, detalle: { accion, datos: message.datos || {}, stage } });
    }
    if (sinRespuesta && CODIGO_ODN[accion]) {
      return { ok: false, stage, codigo: CODIGO_ODN[accion], error: `ODN no tiene a la vista lo necesario para «${accion}» (¿está abierto el FAT en ODN?).` };
    }
  }
  return r;
}


// ── Limpieza ODN (v3.8.0) ──
// Abre el panel de Limpieza en la pestaña de ODN (lo pide el botón del panel de Oracle).
async function abrirLimpieza(senderTabId = null) {
  const destino = await odnPara(senderTabId);
  const odnTab = destino.tab;
  if (!odnTab) {
    const error = destino.error || 'No hay una pestaña de ODN Visualizer abierta. Ábrela y vuelve a pulsar el botón.';
    registrar({ codigo: 'E-LIM-01', mensaje: error });
    return { ok: false, error };
  }
  try { await chrome.tabs.update(odnTab.id, { active: true }); } catch (e) { /* sin acción */ }
  const r = await sendToTab(odnTab.id, { type: 'MOSTRAR_LIMPIEZA' }, 0, 5000);
  if (!r || !r.ok) {
    const error = `No pude mostrar el panel en ODN: ${(r && r.error) || 'sin respuesta'}. Pulsa F5 en ODN y vuelve a intentar.`;
    registrar({ codigo: 'E-LIM-01', mensaje: error });
    return { ok: false, error };
  }
  return { ok: true };
}

// Llama a la aplicación web de Apps Script (hoja «LIMPIEZA ODN»). Va desde aquí (background)
// porque las páginas de Oracle / ODN no pueden llamar a script.google.com por CORS.
const URL_APPS_SCRIPT = /^https:\/\/script\.google(?:usercontent)?\.com\//i;
async function llamarHoja(datos) {
  const { url, ...pedido } = datos || {};
  if (!URL_APPS_SCRIPT.test(String(url || ''))) {
    return { ok: false, codigo: 'E-LIM-02', error: 'La URL no es de una aplicación web de Apps Script (debe empezar con https://script.google.com/…).' };
  }
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 30000);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // text/plain evita la consulta previa (preflight)
      body: JSON.stringify(pedido),
      redirect: 'follow',
      signal: control.signal
    });
    const texto = await resp.text();
    try {
      return JSON.parse(texto);
    } catch (e) {
      const inicio = texto.replace(/\s+/g, ' ').slice(0, 160);
      const error = /<html|<!doctype/i.test(texto)
        ? `La hoja respondió una página y no datos (HTTP ${resp.status}). Revisa que la implementación tenga acceso «Cualquier persona» y que la URL termine en /exec.`
        : `Respuesta no válida de la hoja (HTTP ${resp.status}): ${inicio}`;
      return { ok: false, codigo: 'E-LIM-02', error };
    }
  } catch (error) {
    const msg = error && error.name === 'AbortError' ? 'La hoja tardó más de 30 s en responder.' : `Sin conexión con la hoja: ${(error && error.message) || error}`;
    return { ok: false, codigo: 'E-LIM-02', error: msg };
  } finally {
    clearTimeout(reloj);
  }
}

async function startValidation(senderTabId = null) {
  const origin = await readOracle(senderTabId);
  if (!origin || !origin.ok) {
    registrarResultado(origin || { ok: false, stage: 'oracle', error: 'Sin respuesta al leer Oracle.' });
    return origin;
  }
  const result = await validateInOdn(origin);
  registrarResultado(result);
  return result;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return undefined;

  if (message.type === 'PING') {
    sendResponse({ ok: true, alive: true });
    return false;
  }

  if (message.type === 'GET_VERSION') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version, diagnostico: DIAG.VERSION || '' });
    return false;
  }

  // v3.13.0: grupos (GRUPO_CONTEXTO, GRUPO_VINCULAR, GRUPO_RESERVAR, …).
  if (GRUPOS && typeof message.type === 'string' && message.type.startsWith('GRUPO_')) {
    return GRUPOS.atender(message, sender, sendResponse);
  }

  if (message.type === 'ODN_ACCION') {
    relayOdn(message, sender && sender.tab ? sender.tab.id : null)
      .then((res) => sendResponse(res))
      .catch((error) => {
        registrar({ codigo: 'E-EXT-01', mensaje: `ODN_ACCION ${message.accion}: ${error?.message || error}`, error });
        sendResponse({ ok: false, stage: 'runtime', error: (error && error.message) || 'Error en background.' });
      });
    return true;
  }

  if (message.type === 'ABRIR_LIMPIEZA') {
    abrirLimpieza(sender && sender.tab ? sender.tab.id : null).then(sendResponse).catch((error) => sendResponse({ ok: false, error: (error && error.message) || 'Error en background.' }));
    return true;
  }

  if (message.type === 'LIMPIEZA_SHEET') {
    llamarHoja(message.datos)
      .then((r) => {
        if (r && !r.ok) {
          // La clave nunca se guarda en el Diagnóstico.
          const accion = message.datos && message.datos.accion;
          registrar({ codigo: r.codigo === 'E-LIM-02' ? 'E-LIM-02' : 'E-LIM-03', mensaje: `Hoja (${accion}): ${r.error}`, detalle: { accion, hoja: message.datos && message.datos.hoja, fila: message.datos && message.datos.fila } });
        }
        sendResponse(r || { ok: false, error: 'Sin respuesta de la hoja.' });
      })
      .catch((error) => sendResponse({ ok: false, codigo: 'E-LIM-02', error: (error && error.message) || 'Error en background.' }));
    return true;
  }

  if (message.type === 'START_VALIDATION') {
    const senderTabId = sender && sender.tab ? sender.tab.id : null;
    startValidation(senderTabId)
      .then((res) => sendResponse(res))
      .catch((error) => {
        registrar({ codigo: 'E-EXT-01', mensaje: `START_VALIDATION: ${error?.message || error}`, error });
        sendResponse({
          ok: false,
          stage: 'runtime',
          error: (error && error.message) || 'No se pudo validar.'
        });
      });
    return true;
  }

  return undefined;
});

// v3.13.0: los grupos usan las mismas utilidades que el resto del background.
if (GRUPOS) GRUPOS.configurar({ odnScore, sendToTab, registrar });
