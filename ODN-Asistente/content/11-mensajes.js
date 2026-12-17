// ODN Asistente · 11-mensajes.js
// Recibe los mensajes de background.js y publica la API de pruebas __FAT_VALIDATOR__.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['11-mensajes']) return;
  const { CHANNEL, READ_ORIGIN_DATA, SEARCH_AND_VALIDATE, buildComparison, collectPortRows, describeBadCintillos, deviceNameRegExp, ensurePageSize, extractDeviceName, fillCintillos, findCategoryTab, findDeviceElement, findPlanoNode, findPortTable, findSearchInput, namesMatch, noticeForResult, payloadOf, portFromCell, portFromLabel, readOriginData, searchAndValidate, sendMessage, setInputValue, showPageNotice, protegido, revisarNombreFat, revisarConteo, sinCeroInicial, textoDiagnostico, registrarResultado } = ODN;

  const runtime = globalThis.chrome?.runtime;
  if (runtime?.onMessage?.addListener) {
    runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return undefined;
      if (message.type === 'SHOW_PAGE_NOTICE') {
        sendResponse({ ok: showPageNotice(message.notice) });
        return true;
      }
      if (message.type === READ_ORIGIN_DATA) {
        protegido('Leer RF - ODN en Oracle', () => readOriginData(document), (error) => ({
          ok: false, stage: 'exception', error: `Error inesperado leyendo Oracle: ${error?.message || error}`
        })).then(sendResponse);
        return true;
      }
      if (message.type === SEARCH_AND_VALIDATE) {
        protegido('Buscar y validar en ODN', () => searchAndValidate(payloadOf(message), { broadcast: true }), (error) => ({
          ok: false, stage: 'exception', error: `Error inesperado en ODN: ${error?.message || error}`
        })).then((result) => {
          const notice = noticeForResult(result);
          if (notice) showPageNotice(notice);
          sendResponse(result);
        });
        return true;
      }
      return undefined;
    });
  }

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.type !== SEARCH_AND_VALIDATE || !data.requestId) return;
    protegido('Buscar y validar en ODN (iframe)', () => searchAndValidate(data.payload, { broadcast: false }), (error) => ({
      ok: false, stage: 'exception', error: `Error inesperado en ODN (iframe): ${error?.message || error}`
    })).then((result) => {
      event.source?.postMessage({
        channel: CHANNEL,
        type: 'SEARCH_RESULT',
        requestId: data.requestId,
        result
      }, '*');
    });
  });

  globalThis.__FAT_VALIDATOR__ = {
    READ_ORIGIN_DATA,
    SEARCH_AND_VALIDATE,
    sendMessage,
    readOriginData,
    searchAndValidate,
    findSearchInput,
    findPlanoNode,
    findDeviceElement,
    findCategoryTab,
    findPortTable,
    collectPortRows,
    deviceNameRegExp,
    extractDeviceName,
    portFromLabel,
    portFromCell,
    buildComparison,
    fillCintillos,
    describeBadCintillos,
    namesMatch,
    setInputValue,
    ensurePageSize,
    showPageNotice,
    revisarNombreFat,
    revisarConteo,
    sinCeroInicial,
    textoDiagnostico,
    registrarResultado
  };

  Object.assign(ODN, { runtime });
  ODN.cargados['11-mensajes'] = true;
})();
