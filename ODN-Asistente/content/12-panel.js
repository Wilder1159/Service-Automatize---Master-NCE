// ODN Asistente · 12-panel.js
// Panel flotante en Oracle (revisión de actividades y acceso a Limpieza ODN) y su reaparición periódica.
// v3.8.0: se quitó «Validar en ODN» (proceso antiguo que se colgaba).
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['12-panel']) return;
  const { ORACLE, queryDeep, runtime, sendMessage, VERSION, leerDiagnostico, limpiarDiagnostico, textoDiagnostico, registrarDiagnostico } = ODN;

  function isOraclePage() {
    const url = String(window.location.href || '').toLowerCase();
    const title = String(document.title || '').toLowerCase();
    if (/odn|visuali[sz]|31943|huawei|imaster/i.test(url + ' ' + title)) return false;
    if (/oracle|etadirect|field\s*service|toa|mobility|ofsc/i.test(url + ' ' + title)) return true;
    return queryDeep(document, ORACLE.plano).length > 0 || queryDeep(document, ORACLE.cintillos).length > 0;
  }

  function injectOracleFloatingMenu(force = false) {
    if (window.self !== window.top) return;
    if (!force && !isOraclePage()) return;
    if (document.getElementById('odn-floating-assistant-host')) return;

    const host = document.createElement('div');
    host.id = 'odn-floating-assistant-host';
    Object.assign(host.style, {
      position: 'fixed',
      bottom: '20px',
      right: '20px',
      zIndex: '2147483647',
      fontFamily: '"Segoe UI", system-ui, sans-serif'
    });

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .panel {
          width: 340px;
          background: #0f172a;
          color: #f8fafc;
          border-radius: 14px;
          box-shadow: 0 20px 40px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255,255,255,0.15);
          overflow: hidden;
        }
        .panel.minimized { width: auto; border-radius: 999px; }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 14px;
          background: #1e293b;
          cursor: grab;
          user-select: none;
        }
        .header:active { cursor: grabbing; }
        .brand {
          display: flex;
          align-items: center;
          gap: 8px;
          font-weight: 700;
          font-size: 13px;
          color: #5eead4;
        }
        .controls { display: flex; gap: 6px; }
        .btn-icon {
          background: rgba(255,255,255,0.1);
          border: none;
          color: #cbd5e1;
          width: 24px;
          height: 24px;
          border-radius: 6px;
          cursor: pointer;
          font-size: 14px;
          display: grid;
          place-items: center;
        }
        .btn-icon:hover { background: rgba(255,255,255,0.25); color: #fff; }
        .body {
          padding: 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-height: 420px;
          overflow-y: auto;
        }
        .panel.minimized .body { display: none; }
        .panel.minimized .header { padding: 8px 14px; gap: 10px; }
        .btn-validate {
          width: 100%;
          padding: 10px 14px;
          background: #0d9488;
          color: #fff;
          border: none;
          border-radius: 8px;
          font-weight: 600;
          font-size: 13px;
          cursor: pointer;
        }
        .btn-validate:hover:not(:disabled) { background: #0f766e; }
        .btn-validate:disabled { opacity: 0.6; cursor: wait; }
        .status { font-size: 12px; color: #94a3b8; line-height: 1.4; }
        .result { display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
        .result[hidden] { display: none; }
        .summary { padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; gap: 2px; }
        .summary.ok { background: rgba(13, 148, 136, 0.2); border: 1px solid #0d9488; color: #5eead4; }
        .summary.bad { background: rgba(225, 29, 72, 0.2); border: 1px solid #e11d48; color: #fda4af; }
        .row { background: #1e293b; padding: 8px 10px; border-radius: 8px; display: flex; flex-direction: column; gap: 3px; }
        .row header { display: flex; justify-content: space-between; font-weight: 600; color: #e2e8f0; }
        .badge { padding: 1px 6px; border-radius: 4px; font-size: 11px; }
        .badge.ok, .badge.filled { background: #065f46; color: #6ee7b7; }
        .badge.mismatch, .badge.missing, .badge.unexpected { background: #881337; color: #fda4af; }
        .row small { color: #94a3b8; font-size: 11px; }
        .error { color: #fda4af; background: rgba(225, 29, 72, 0.15); padding: 8px; border-radius: 6px; }
        .note { color: #cbd5e1; background: rgba(255,255,255,0.06); padding: 8px; border-radius: 6px; white-space: pre-wrap; }
        .obs { color: #fde68a; background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(245, 158, 11, 0.5); padding: 8px; border-radius: 6px; white-space: pre-wrap; }
        .obs strong { display: block; margin-bottom: 2px; }
        .diag[hidden], .main[hidden] { display: none; }
        .diag { display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
        .diag-list { max-height: 260px; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
        .diag-item { background: #1e293b; border-radius: 8px; padding: 8px; border-left: 3px solid #e11d48; }
        .diag-item.aviso { border-left-color: #f59e0b; }
        .diag-item small { color: #94a3b8; display: block; margin-top: 2px; }
        .diag-actions { display: flex; gap: 6px; }
        .btn-sec { flex: 1; padding: 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: transparent; color: #e2e8f0; cursor: pointer; font-size: 12px; font-weight: 600; }
        .btn-sec:hover { background: rgba(255,255,255,0.08); }
        .foot { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #64748b; }
        .link { background: none; border: none; color: #5eead4; cursor: pointer; font-size: 11px; text-decoration: underline; padding: 0; }
        .body { max-height: 78vh; overflow-y: auto; }
        .acciones { display: flex; gap: 6px; }
        .btn-flujo { flex: 1; padding: 9px 8px; border-radius: 10px; border: 1px solid #0d9488; background: transparent; color: #5eead4; font-weight: 700; font-size: 12px; cursor: pointer; }
        .btn-limpieza { width: 100%; margin-top: 8px; padding: 9px 8px; border-radius: 10px; border: 1px dashed #a78bfa; background: transparent; color: #c4b5fd; font-weight: 700; font-size: 12px; cursor: pointer; }
        .btn-limpieza:hover { background: rgba(167, 139, 250, 0.12); }
        .btn-flujo:hover { background: rgba(13, 148, 136, 0.15); }
        .flujo { display: flex; flex-direction: column; gap: 8px; font-size: 12px; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 10px; }
        .flujo[hidden] { display: none; }
        .flujo-cab { font-size: 11px; color: #94a3b8; }
        .flujo-titulo { font-size: 14px; font-weight: 700; color: #f8fafc; }
        .flujo-msg { color: #cbd5e1; line-height: 1.45; }
        .flujo-botones { display: flex; flex-wrap: wrap; gap: 6px; }
        .fb { flex: 1 1 45%; padding: 9px 8px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.2); background: transparent; color: #e2e8f0; cursor: pointer; font-weight: 700; font-size: 12px; }
        .fb.p { background: #0d9488; border-color: #0d9488; color: #fff; }
        .fb.peligro { border-color: #e11d48; color: #fda4af; }
        .fb:hover { filter: brightness(1.15); }
        .flujo-tabla { width: 100%; border-collapse: collapse; font-size: 11px; }
        .flujo-tabla th, .flujo-tabla td { padding: 4px; border-bottom: 1px solid rgba(255,255,255,0.08); text-align: left; }
        .tag { padding: 1px 5px; border-radius: 4px; font-size: 10px; }
        .tag.ok { background: #065f46; color: #6ee7b7; }
        .tag.cambio { background: #713f12; color: #fde68a; }
        .tag.mal { background: #881337; color: #fda4af; }
        .obs-lista { display: flex; flex-direction: column; gap: 4px; }
        .obs-op { display: flex; gap: 6px; align-items: flex-start; color: #e2e8f0; cursor: pointer; }
        .obs-otra, .obs-editor { width: 100%; min-height: 60px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: #1e293b; color: #f8fafc; padding: 6px; font-family: inherit; font-size: 12px; }
        .obs-editor { min-height: 140px; }
      </style>
      <div class="panel" id="panel">
        <div class="header" id="dragHeader" title="Arrastra para mover">
          <div class="brand"><span>●</span><span>ODN Asistente</span></div>
          <div class="controls"><button class="btn-icon" id="btnMin" title="Minimizar / Expandir">−</button></div>
        </div>
        <div class="body">
          <div class="main" id="mainView">
            <div class="acciones">
              <button class="btn-flujo" id="btnUna" type="button" title="Revisa la actividad abierta (Detalles o RF - ODN) de principio a fin">Revisar esta actividad</button>
              <button class="btn-flujo" id="btnContinua" type="button" title="Desde la Consola de despacho: revisa una actividad tras otra">Revisión continua</button>
            </div>
            <button class="btn-limpieza" id="btnLimpieza" type="button" title="Abre el panel de Limpieza ODN en la pestaña de ODN Visualizer">Abrir panel de Limpieza ODN →</button>
            <p class="status" id="statusText">Listo para revisar actividades.</p>
          </div>
          <div class="flujo" id="flujoBox" hidden></div>
          <div class="diag" id="diagView" hidden>
            <strong>Diagnóstico (errores y avisos)</strong>
            <div class="diag-list" id="diagList"></div>
            <div class="diag-actions">
              <button class="btn-sec" id="btnCopy" type="button">Copiar diagnóstico</button>
              <button class="btn-sec" id="btnClear" type="button">Borrar</button>
              <button class="btn-sec" id="btnBack" type="button">Volver</button>
            </div>
            <small class="status" id="diagStatus">Copia el texto y pégalo a quien revise el código (o a otra IA junto con el README).</small>
          </div>
          <div class="foot">
            <span id="versionText"></span>
            <button class="link" id="btnDiag" type="button" title="Ver errores registrados">Diagnóstico</button>
          </div>
        </div>
      </div>
    `;

    (document.body || document.documentElement).appendChild(host);

    const panel = shadow.getElementById('panel');
    const dragHeader = shadow.getElementById('dragHeader');
    const btnMin = shadow.getElementById('btnMin');
    const statusText = shadow.getElementById('statusText');
    const mainView = shadow.getElementById('mainView');
    const diagView = shadow.getElementById('diagView');
    const diagList = shadow.getElementById('diagList');
    const diagStatus = shadow.getElementById('diagStatus');
    shadow.getElementById('versionText').textContent = `v${VERSION || ''}`;
    ODN.panelShadow = shadow; // 15-flujo.js dibuja sus preguntas en #flujoBox
    shadow.getElementById('btnUna').addEventListener('click', () => { ODN.flujo?.iniciar('una'); });
    shadow.getElementById('btnContinua').addEventListener('click', () => { ODN.flujo?.iniciar('continua'); });
    shadow.getElementById('btnLimpieza').addEventListener('click', async () => {
      statusText.textContent = 'Abriendo el panel de Limpieza en ODN…';
      try {
        const r = await sendMessage({ type: 'ABRIR_LIMPIEZA' });
        statusText.textContent = r?.ok ? 'Panel de Limpieza abierto en la pestaña de ODN.' : (r?.error || 'No pude abrir el panel de Limpieza.');
      } catch (e) {
        registrarDiagnostico({ codigo: 'E-LIM-01', mensaje: `Abrir Limpieza: ${e?.message || e}`, error: e });
        statusText.textContent = 'No pude abrir el panel de Limpieza (ver Diagnóstico).';
      }
    });

    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    setTimeout(() => { ODN.alCrearPanel?.(); }, 300);

    btnMin.addEventListener('click', (e) => {
      e.stopPropagation();
      const isMin = panel.classList.toggle('minimized');
      btnMin.textContent = isMin ? '+' : '−';
    });

    let dragging = false, startX = 0, startY = 0, initLeft = 0, initTop = 0;
    dragHeader.addEventListener('mousedown', (e) => {
      if (e.target === btnMin) return;
      dragging = true;
      const rect = host.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      initLeft = rect.left;
      initTop = rect.top;
      host.style.bottom = 'auto';
      host.style.right = 'auto';
      host.style.left = `${initLeft}px`;
      host.style.top = `${initTop}px`;
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      host.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, initLeft + dx))}px`;
      host.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, initTop + dy))}px`;
    });

    window.addEventListener('mouseup', () => { dragging = false; });

    async function mostrarDiagnostico() {
      mainView.hidden = true;
      diagView.hidden = false;
      diagStatus.textContent = 'Cargando…';
      const lista = await leerDiagnostico();
      diagList.innerHTML = lista.length
        ? lista.slice().reverse().map((r) => `
          <div class="diag-item ${esc(r.nivel)}">
            <strong>${esc(r.codigo)} · ${esc(r.titulo)}</strong>
            <small>${esc(r.fecha.replace('T', ' ').slice(0, 19))} · ${esc(r.pagina)}</small>
            <small>${esc(r.mensaje)}</small>
            <small>Qué revisar: ${esc(r.revisar)}</small>
          </div>`).join('')
        : '<div class="note">Sin errores registrados.</div>';
      // v3.11.1: resumen de tiempos (los 3 pasos más lentos) debajo de los errores.
      const tiempos = ODN.resumenTiempos ? ODN.resumenTiempos(await ODN.leerTiempos()) : [];
      if (tiempos.length) {
        diagList.insertAdjacentHTML('afterbegin', `<div class="diag-item aviso"><strong>Pasos más lentos (promedio)</strong>${
          tiempos.slice(0, 3).map((d) => `<small>${esc(d.paso)} · ${(d.promedio / 1000).toFixed(1)} s (${d.veces} vez/veces)</small>`).join('')}</div>`);
      }
      diagStatus.textContent = `${lista.length} registro(s). Copia el texto y pégalo a quien revise el código (o a otra IA junto con el README).`;
    }

    shadow.getElementById('btnDiag').addEventListener('click', () => { mostrarDiagnostico(); });
    shadow.getElementById('btnBack').addEventListener('click', () => { diagView.hidden = true; mainView.hidden = false; });
    shadow.getElementById('btnClear').addEventListener('click', async () => { await limpiarDiagnostico(); await ODN.limpiarTiempos?.(); mostrarDiagnostico(); });
    shadow.getElementById('btnCopy').addEventListener('click', async () => {
      const bitacora = ODN.leerBitacora ? await ODN.leerBitacora() : [];
      const texto = `${textoDiagnostico(await leerDiagnostico())}\n\n=== BITÁCORA (últimas actividades revisadas) ===\n${
        bitacora.slice(-30).map((b) => `${b.fecha} · ${b.actividad || '—'} · ${b.plano || ''} FAT ${b.nroFat || ''} · ${b.resultado} · ${b.observacion || ''}`).join('\n') || 'Sin actividades.'}${
        ODN.textoTiempos ? `\n\n=== TIEMPOS POR PASO ===\n${ODN.textoTiempos(await ODN.leerTiempos())}` : ''}`;
      try {
        await navigator.clipboard.writeText(texto);
        diagStatus.textContent = 'Copiado. Pégalo en un mensaje o archivo de texto.';
      } catch (e) {
        // Si el portapapeles está bloqueado, se muestra el texto para copiarlo a mano.
        diagList.innerHTML = `<textarea style="width:100%;height:220px;font-size:11px">${esc(texto)}</textarea>`;
        diagStatus.textContent = 'No pude copiar automáticamente: selecciona el texto (Ctrl+A) y cópialo (Ctrl+C).';
      }
    });

  }

  if (runtime?.onMessage?.addListener) {
    runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === 'TOGGLE_FLOATING_UI') {
        // v3.8.0: en la pestaña de ODN el ícono muestra / oculta el panel de Limpieza.
        if (!isOraclePage() && ODN.limpieza?.esPaginaOdn?.()) {
          ODN.limpieza.alternar();
          sendResponse({ ok: true });
          return true;
        }
        const host = document.getElementById('odn-floating-assistant-host');
        if (host) {
          host.style.display = host.style.display === 'none' ? 'block' : 'none';
        } else {
          injectOracleFloatingMenu(true);
        }
        sendResponse({ ok: true });
        return true;
      }
    });
  }

  setInterval(() => injectOracleFloatingMenu(false), 2000);

  // Verifica que todos los módulos de manifest.json se hayan cargado. Si alguno falló
  // (por ejemplo, por un error de sintaxis tras una edición), queda registrado en Diagnóstico.
  // Se revisa 4 s después de cargar, cuando ya cargaron también los módulos posteriores (13, 14, 15).
  setTimeout(() => { try {
    const esperados = (runtime?.getManifest?.().content_scripts?.[0]?.js || [])
      .map((ruta) => ruta.split('/').pop().replace(/\.js$/, ''));
    const faltan = esperados.filter((clave) => !ODN.cargados[clave]);
    if (faltan.length && window.self === window.top) {
      registrarDiagnostico({
        codigo: 'E-EXT-01',
        mensaje: `Módulos que no cargaron: ${faltan.join(', ')}. La extensión no funcionará bien.`,
        detalle: 'Revisar la consola (F12) de esta pestaña: el primer error rojo indica el archivo y la línea.'
      });
    }
  } catch (e) {
    // Sin manifest disponible (por ejemplo, en pruebas): no se verifica.
  } }, 4000);

  Object.assign(ODN, { isOraclePage, injectOracleFloatingMenu });
  ODN.cargados['12-panel'] = true;
})();
