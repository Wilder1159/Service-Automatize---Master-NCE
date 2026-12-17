// ODN Asistente · 01-base.js
// Constantes, espera (sleep / waitFor) y envío de mensajes a la extensión.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['01-base']) return;

  const CHANNEL = 'fat-validator';
  const READ_ORIGIN_DATA = 'READ_ORIGIN_DATA';
  const SEARCH_AND_VALIDATE = 'SEARCH_AND_VALIDATE';

  const ORACLE = {
    plano: 'input[data-label="RF_PLANO"]',
    nroFat: 'input[data-label="RF_NroFAT"]',
    cintillos: 'input[data-label^="Z_Num_Cintillo_"]'
  };

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function sendMessage(message) {
    const rt = globalThis.chrome?.runtime;
    if (!rt?.sendMessage) {
      throw new Error('Contexto de extensión no disponible.');
    }
    try {
      return await rt.sendMessage(message);
    } catch (err) {
      const msg = String(err?.message || '');
      if (/Receiving end does not exist|Could not establish connection|Extension context invalidated/i.test(msg)) {
        await sleep(200);
        return await rt.sendMessage(message);
      }
      throw err;
    }
  }


  async function waitFor(read, timeoutMs, intervalMs) {
    const start = Date.now();
    let value = read();
    while (!value) {
      if (Date.now() - start >= timeoutMs) return null;
      await sleep(intervalMs);
      value = read();
    }
    return value;
  }

  Object.assign(ODN, { CHANNEL, READ_ORIGIN_DATA, SEARCH_AND_VALIDATE, ORACLE, sleep, sendMessage, waitFor });
  ODN.cargados['01-base'] = true;
})();
