// ODN Asistente · 16-limpieza.js  (v3.8.0)
// Proceso «Limpieza ODN»: segundo panel flotante, en la pestaña de ODN Visualizer.
//
// Qué hace, fila por fila, con la hoja de Google «LIMPIEZA ODN» (a través de Apps Script):
//   1. Reserva filas en lotes de 5 escribiendo el nombre del asesor (así nadie más las toma).
//      Primero retoma las filas que ya estaban reservadas a su nombre.
//      Se toman filas con TIPO = PRIORIZAR o INSTALACIONES, ASESOR vacío y ESTADO vacío o PENDIENTE.
//   2. Busca el Device_SN en ODN: Filter → Clear → Device SN → pegar → OK (SUB BOX / END BOX) y abre el FAT.
//   3. Lee Name y Region en «Modify» (y lo cierra sin cambiar nada).
//   4. v3.9.0: SIEMPRE abre «View Installation Diagram» y arma una propuesta:
//        · Si el plano del Name coincide con la Region → el nombre corregido (mayúsculas, ceros, formato).
//        · Si no coincide → la misma propuesta, pero con el plano de la Region.
//      Muestra lo actual y la propuesta y pregunta «¿Está bien?»:
//        Sí → Modify (Name + Region) → TERMINADO · No → plantilla con la propuesta para corregir
//        → Modify → TERMINADO · OBSERVADO → solo la hoja · PENDIENTE → la fila queda como estaba.
//   5. Name y Region se ponen en una sola pasada por «Modify».
//   5. Escribe en la hoja: ASESOR, Device_Name, ESTADO = TERMINADO, FECHA (dd/mm/aaaa).
//      OBSERVADO → solo OBSERVACIONES + ESTADO + FECHA (no cambia nada en ODN).
//      PENDIENTE → la fila se libera y queda como estaba.
// Comunicación: ODN_ACCION (14-odn-acciones.js, vía background) y LIMPIEZA_SHEET (background → Apps Script).
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['16-limpieza']) return;
  const { sendMessage, registrarDiagnostico, runtime, VERSION } = ODN;

  const CLAVE_CONFIG = 'odnLimpieza';
  const LOTE = 5;
  const OBS_LIMPIEZA = ['Rotulado ilegible en la foto', 'Sin foto del FAT rotulado', 'FAT no encontrado por SN'];
  const HOST_ID = 'odn-limpieza-host';

  // ───────────── Reglas del nombre (se prueban sin navegador) ─────────────

  // Plano completo: 4 letras + 3 dígitos + «-» + S o F (ej. CZSS052-F). Devuelve '' si no se reconoce.
  function planoDe(texto) {
    const p = ODN.partesDelPlano ? ODN.partesDelPlano(texto) : { base: null, letra: null };
    return p.base && p.letra ? `${p.base}-${p.letra}` : '';
  }

  // Convierte un Device Name en los datos de la plantilla.
  function plantillaDesdeNombre(nombre, planoPreferido = '') {
    const partes = ODN.partesDelNombre ? ODN.partesDelNombre(nombre) : { grupos: [] };
    const plano = planoDe(planoPreferido) || planoDe(nombre);
    const grupos = (partes.grupos || []).map((g) => g.replace(/[[\]]/g, '').split(',').map((x) => x.trim()));
    const tradicional = grupos.length >= 2;
    const vacio = ['', '', ''];
    const tres = (g) => (g && g.length === 3 ? g : vacio.slice());
    return {
      modo: tradicional ? 'tradicional' : 'nuevo',
      plano: plano ? plano.split('-')[0] : '',
      letra: plano ? plano.split('-')[1] : '',
      grupo1: tres(grupos[0]),
      grupo2: tres(grupos[1]),
      numero: partes.numero ? String(partes.numero).replace(/^0+(?=\d{2})/, '').padStart(2, '0') : '',
      exp: ODN.esExpansion ? ODN.esExpansion(nombre) : /EXP$/i.test(String(nombre || '').trim())
    };
  }

  // Revisa la plantilla. Devuelve { ok, errores, nombre, region }.
  // Devuelve { ok, errores, invalidos (ids de las cajas con error), nombre, region }.
  function validarPlantilla(t) {
    const errores = [];
    const invalidos = [];
    const plano = String(t.plano || '').trim().toUpperCase();
    const letra = String(t.letra || '').trim().toUpperCase();
    if (!/^[A-Z]{4}\d{3}$/.test(plano)) { errores.push('El plano debe tener 4 letras y 3 números (ej. CZSS052).'); invalidos.push('tPlano'); }
    if (!/^[SF]$/.test(letra)) { errores.push('Después del plano va S o F.'); invalidos.push('tLetra'); }
    const grupos = t.modo === 'tradicional' ? [t.grupo1, t.grupo2] : [t.grupo1];
    grupos.forEach((g, i) => {
      (g || []).forEach((h, j) => {
        if (!/^\d{2,3}$/.test(String(h || '').trim())) { errores.push(`Hilo ${j + 1} del grupo ${i + 1}: debe tener 2 o 3 números.`); invalidos.push(`g${i + 1}-${j}`); }
      });
    });
    const numero = String(t.numero || '').trim();
    if (!/^\d{2,3}$/.test(numero)) { errores.push('El número de FAT (NN) debe tener 2 o 3 números.'); invalidos.push('tNum'); }
    if (errores.length) return { ok: false, errores, invalidos };
    return { ok: true, errores: [], invalidos: [], nombre: armarNombre(t), region: `${plano}-${letra}` };
  }

  function armarNombre(t) {
    const plano = String(t.plano || '').trim().toUpperCase();
    const letra = String(t.letra || '').trim().toUpperCase();
    const grupo = (g) => `[${(g || []).map((h) => String(h || '').trim()).join(',')}]`;
    const grupos = t.modo === 'tradicional' ? grupo(t.grupo1) + grupo(t.grupo2) : grupo(t.grupo1);
    return `${plano}-${letra}/FAT${grupos}(${String(t.numero || '').trim()})${t.exp ? 'EXP' : ''}`;
  }

  function esPaginaOdn() {
    const texto = `${location.href || ''} ${document.title || ''}`;
    return /odn|visuali[sz]|31943|huawei|imaster/i.test(texto);
  }

  // ───────────── Comunicación ─────────────
  async function odn(accion, datos = {}) {
    const r = await sendMessage({ type: 'ODN_ACCION', accion, datos, desdeOdn: true });
    return r || { ok: false, error: `ODN no respondió a ${accion}.` };
  }

  async function hoja(accion, datos = {}) {
    const r = await sendMessage({ type: 'LIMPIEZA_SHEET', datos: { url: config.url, clave: config.clave, accion, ...datos } });
    return r || { ok: false, error: 'La hoja no respondió.' };
  }

  // ───────────── Configuración guardada ─────────────
  let config = { url: '', clave: '', asesor: '', hoja: '' };
  function almacen() {
    try { return globalThis.chrome?.storage?.local || null; } catch (e) { return null; }
  }
  async function cargarConfig() {
    const s = almacen();
    if (!s) return config;
    try { const r = await s.get(CLAVE_CONFIG); config = { ...config, ...(r?.[CLAVE_CONFIG] || {}) }; } catch (e) { /* sin acción */ }
    return config;
  }
  async function guardarConfig() {
    const s = almacen();
    if (!s) return;
    try { await s.set({ [CLAVE_CONFIG]: config }); } catch (e) { /* sin acción */ }
  }

  // ───────────── Panel ─────────────
  let shadow = null;
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const $ = (id) => shadow?.getElementById(id) || null;

  const ESTILOS = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    [hidden] { display: none !important; }
    .panel { width: 380px; background: #111827; color: #f8fafc; border-radius: 14px; box-shadow: 0 12px 32px rgba(0,0,0,0.45); border: 1px solid rgba(167,139,250,0.35); overflow: hidden; font-size: 13px; }
    .header { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: #1e1b4b; cursor: move; user-select: none; }
    .brand { font-weight: 700; color: #c4b5fd; display: flex; gap: 6px; align-items: center; }
    .btn-icon { background: transparent; border: none; color: #e2e8f0; font-size: 16px; cursor: pointer; width: 26px; }
    .body { padding: 12px; display: flex; flex-direction: column; gap: 10px; max-height: 78vh; overflow: auto; }
    .panel.minimized .body { display: none; }
    label { display: flex; flex-direction: column; gap: 4px; color: #cbd5e1; font-size: 12px; }
    input[type=text], input[type=password], select, textarea { width: 100%; padding: 7px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.18); background: #1f2937; color: #f8fafc; font-family: inherit; font-size: 13px; }
    textarea { min-height: 56px; }
    .fila { display: flex; gap: 6px; align-items: center; }
    .btn { padding: 9px 10px; border-radius: 10px; border: none; font-weight: 700; font-size: 13px; cursor: pointer; }
    .btn.p { background: #7c3aed; color: #fff; flex: 1; }
    .btn.p:disabled { opacity: 0.5; cursor: default; }
    .btn.sec { background: transparent; border: 1px solid rgba(255,255,255,0.25); color: #e2e8f0; }
    .btn.obs { background: transparent; border: 1px solid #f59e0b; color: #fcd34d; }
    .btn.pen { background: transparent; border: 1px solid #64748b; color: #cbd5e1; }
    .btn.peligro { background: transparent; border: 1px solid #e11d48; color: #fda4af; }
    .link { background: none; border: none; color: #a5b4fc; cursor: pointer; font-size: 12px; text-decoration: underline; }
    .estado { color: #94a3b8; font-size: 12px; white-space: pre-line; }
    .error { color: #fda4af; font-size: 12px; white-space: pre-line; }
    .cab { font-size: 12px; color: #c4b5fd; font-weight: 700; }
    .contadores { display: flex; gap: 6px; }
    .cont { flex: 1; text-align: center; border-radius: 8px; padding: 6px 4px; background: #1f2937; font-size: 11px; color: #cbd5e1; }
    .cont b { display: block; font-size: 16px; }
    .cont.t b { color: #34d399; } .cont.o b { color: #fbbf24; } .cont.n b { color: #cbd5e1; }
    .caja { background: #1f2937; border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
    .titulo { font-weight: 700; color: #f8fafc; }
    .msg { color: #e2e8f0; font-size: 12px; white-space: pre-line; line-height: 1.4; }
    /* Como el diseño: acción principal y secundaria a lo ancho; OBSERVADO y PENDIENTE lado a lado. */
    .botones { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .botones .btn { grid-column: 1 / -1; }
    .botones .btn.obs, .botones .btn.pen { grid-column: auto; }
    .modos { display: flex; gap: 0; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; overflow: hidden; }
    .modos button { flex: 1; padding: 6px; background: transparent; border: none; color: #cbd5e1; cursor: pointer; font-size: 12px; font-weight: 600; }
    .modos button.activo { background: #7c3aed; color: #fff; }
    .plantilla { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; font-family: Consolas, monospace; font-size: 13px; }
    .plantilla input { width: 30px; padding: 5px 2px; text-align: center; font-family: inherit; }
    .plantilla input.plano { width: 66px; }
    .plantilla input.letra { width: 24px; }
    .plantilla span { color: #94a3b8; }
    .vista { font-family: Consolas, monospace; background: #0f172a; border-radius: 8px; padding: 6px 8px; color: #a7f3d0; word-break: break-all; }
    .ref { font-size: 11px; color: #94a3b8; font-family: Consolas, monospace; word-break: break-all; }
    .obs-op { display: flex; gap: 6px; align-items: flex-start; color: #e2e8f0; cursor: pointer; font-size: 12px; flex-direction: row; }
    .plantilla input.bad { border-color: #e11d48; background: #3f1220; }
    .avance { background: #1f2937; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
    .avance .linea { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
    .barra { height: 6px; background: #374151; border-radius: 3px; overflow: hidden; }
    .barra div { height: 6px; background: #a78bfa; border-radius: 3px; width: 0%; }
    .conectado { display: flex; justify-content: space-between; align-items: center; background: #1f2937; border-radius: 10px; padding: 9px 12px; font-size: 12px; }
    .ok { color: #34d399; }
    .comp { display: grid; grid-template-columns: 72px 1fr; gap: 4px 8px; font-size: 11px; }
    .comp dt { color: #a3aab8; } .comp dd { font-family: Consolas, monospace; word-break: break-all; color: #e5e7eb; }
    .comp dd.nuevo { color: #a7f3d0; }
    .t-aviso { color: #fbbf24; }
    .foot { display: flex; justify-content: space-between; color: #a3aab8; font-size: 11px; }
  `;

  function crearPanel() {
    if (window.self !== window.top) return null;
    const existente = document.getElementById(HOST_ID);
    if (existente) { shadow = existente.shadowRoot; return existente; }
    const host = document.createElement('div');
    host.id = HOST_ID;
    Object.assign(host.style, { position: 'fixed', bottom: '20px', left: '20px', zIndex: '2147483647', fontFamily: '"Segoe UI", system-ui, sans-serif' });
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${ESTILOS}</style>
      <div class="panel" id="panel">
        <div class="header" id="cabecera" title="Arrastra para mover">
          <div class="brand"><span>🧹</span><span id="titulo">Limpieza ODN</span></div>
          <div><button class="btn-icon" id="btnMin" title="Minimizar / Expandir">−</button><button class="btn-icon" id="btnCerrar" title="Ocultar">×</button></div>
        </div>
        <div class="body" id="cuerpo"></div>
      </div>`;
    (document.body || document.documentElement).appendChild(host);
    $('btnMin').addEventListener('click', (e) => {
      e.stopPropagation();
      const min = $('panel').classList.toggle('minimized');
      $('btnMin').textContent = min ? '+' : '−';
    });
    $('btnCerrar').addEventListener('click', (e) => { e.stopPropagation(); host.style.display = 'none'; });
    arrastrable(host, $('cabecera'));
    vistaInicio();
    return host;
  }

  function arrastrable(host, asa) {
    let mov = false; let x0 = 0; let y0 = 0; let l0 = 0; let t0 = 0;
    asa.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      mov = true;
      const r = host.getBoundingClientRect();
      x0 = e.clientX; y0 = e.clientY; l0 = r.left; t0 = r.top;
      Object.assign(host.style, { bottom: 'auto', right: 'auto', left: `${l0}px`, top: `${t0}px` });
    });
    window.addEventListener('mousemove', (e) => {
      if (!mov) return;
      host.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, l0 + e.clientX - x0))}px`;
      host.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, t0 + e.clientY - y0))}px`;
    });
    window.addEventListener('mouseup', () => { mov = false; });
  }

  function mostrar() {
    const host = crearPanel();
    if (host) host.style.display = 'block';
    return Boolean(host);
  }

  function alternar() {
    const host = document.getElementById(HOST_ID);
    if (!host) { mostrar(); return; }
    host.style.display = host.style.display === 'none' ? 'block' : 'none';
  }

  function pintar(html) {
    const c = $('cuerpo');
    if (c) c.innerHTML = `${html}<div class="foot"><span>v${esc(VERSION || '')}</span><span>Limpieza ODN</span></div>`;
  }

  // ── Vista 1: inicio (asesor, conexión con la hoja, hoja a usar) ──
  async function vistaInicio(aviso = '') {
    await cargarConfig();
    const conectado = Boolean(config.url && config.clave);
    actualizarTitulo('');
    pintar(`
      <div class="conectado" id="lineaConectado" ${conectado && config.asesor ? '' : 'hidden'}>
        <span><span class="ok">●</span> Conectado como <b>${esc(config.asesor)}</b></span>
        <button class="link" id="btnCambiar">Cambiar</button>
      </div>
      <div id="conexion" ${conectado && config.asesor ? 'hidden' : ''} class="caja">
        <div class="titulo">Conectar con la hoja</div>
        <div class="estado">Solo la primera vez. Queda guardado en este navegador.</div>
        <label>Tu nombre (columna ASESOR)<input type="text" id="asesor" value="${esc(config.asesor)}" placeholder="Ej. Richard Cabanillas"></label>
        <label>URL de la aplicación web (Apps Script)<input type="text" id="url" value="${esc(config.url)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
        <label>Clave secreta<input type="password" id="clave" value="${esc(config.clave)}"></label>
        <button class="btn p" id="btnConectar">Conectar</button>
      </div>
      <div class="error" id="aviso">${esc(aviso)}</div>
      <div id="zonaHoja" class="caja" hidden style="background: transparent; padding: 0">
        <label>Hoja<select id="hoja"><option value="">— Conecta para ver las hojas —</option></select></label>
        <div class="contadores" id="pendientes" hidden>
          <div class="cont"><b id="cLibres">0</b>por limpiar</div>
          <div class="cont o"><b id="cMias">0</b>reservadas a tu nombre</div>
        </div>
        <button class="btn p" id="btnIniciar" disabled>Iniciar limpieza</button>
      </div>`);
    $('btnCambiar')?.addEventListener('click', () => { $('conexion').hidden = false; $('lineaConectado').hidden = true; $('zonaHoja').hidden = true; });
    $('btnConectar').addEventListener('click', () => conectar());
    $('hoja').addEventListener('change', () => { config.hoja = $('hoja').value; guardarConfig(); contarPendientes(); });
    $('btnIniciar').addEventListener('click', () => iniciar());
    if (conectado) conectar();
  }

  function leerFormulario() {
    config.asesor = String($('asesor')?.value || '').trim();
    if ($('url')) config.url = String($('url').value || '').trim();
    if ($('clave')) config.clave = String($('clave').value || '').trim();
  }

  async function conectar() {
    leerFormulario();
    const aviso = $('aviso');
    const mostrarConexion = () => { $('conexion').hidden = false; $('lineaConectado').hidden = true; $('zonaHoja').hidden = true; };
    if (!config.url || !config.clave || !config.asesor) { aviso.textContent = 'Escribe tu nombre, la URL de la aplicación web y la clave.'; mostrarConexion(); return; }
    aviso.className = 'estado';
    aviso.textContent = 'Conectando con la hoja…';
    const r = await hoja('hojas');
    aviso.className = 'error';
    if (!r.ok) {
      aviso.textContent = `No pude conectar con la hoja: ${r.error || 'sin respuesta'}`;
      mostrarConexion();
      return;
    }
    aviso.textContent = '';
    await guardarConfig();
    $('conexion').hidden = true;
    $('zonaHoja').hidden = false;
    const linea = $('lineaConectado');
    linea.hidden = false;
    linea.querySelector('b').textContent = config.asesor;
    const sel = $('hoja');
    sel.innerHTML = (r.hojas || []).map((h) => `<option value="${esc(h)}" ${h === config.hoja ? 'selected' : ''}>${esc(h)}</option>`).join('')
      || '<option value="">(sin hojas)</option>';
    config.hoja = sel.value;
    await guardarConfig();
    contarPendientes();
  }

  async function contarPendientes() {
    const btn = $('btnIniciar');
    if (!config.hoja) { if (btn) btn.disabled = true; return; }
    leerFormulario();
    const r = await hoja('contar', { hoja: config.hoja, asesor: config.asesor });
    const p = $('pendientes');
    if (!p) return;
    if (!r.ok) { p.hidden = true; $('aviso').textContent = r.error || 'No pude contar las filas.'; if (btn) btn.disabled = true; return; }
    p.hidden = false;
    $('cLibres').textContent = r.libres;
    $('cMias').textContent = r.mias;
    if (btn) btn.disabled = !(r.libres || r.mias);
  }

  // ───────────── Detener ─────────────
  class Detenido extends Error {}
  let corriendo = false;
  let cortar = null;
  let senal = null;
  let actual = null; // fila en proceso

  function nuevaSenal() {
    senal = new Promise((_, rej) => { cortar = rej; });
    senal.catch(() => {});
  }
  const cortable = (p) => Promise.race([Promise.resolve(p), senal]);
  function textoDetenido() {
    return actual ? `Detenido en la fila ${actual.fila} (SN ${actual.sn}).` : 'Detenido.';
  }
  function detener() {
    cortar?.(new Detenido(textoDetenido()));
  }

  // ── Vista 2: progreso ──
  const totales = { TERMINADO: 0, OBSERVADO: 0, PENDIENTE: 0 };
  const avance = { hechas: 0, total: 0 };

  // Título de la barra: con el avance, para verlo aunque el panel esté minimizado.
  function actualizarTitulo(extra) {
    const t = $('titulo');
    if (t) t.textContent = extra ? `Limpieza ODN · ${extra}` : 'Limpieza ODN';
  }

  function vistaProgreso() {
    pintar(`
      <div class="avance">
        <div class="linea"><span class="cab">Hoja «${esc(config.hoja)}» · ${esc(config.asesor)}</span><span class="cab" id="nDeTotal"></span></div>
        <div class="msg" id="cabFila" style="font-family: Consolas, monospace; font-size: 11px">Preparando…</div>
        <div class="barra"><div id="barra"></div></div>
        <div class="contadores">
          <div class="cont t"><b id="cT">0</b>TERMINADO</div>
          <div class="cont o"><b id="cO">0</b>OBSERVADO</div>
          <div class="cont n"><b id="cP">0</b>PENDIENTE</div>
        </div>
      </div>
      <div class="caja" id="limBox"><div class="msg">Preparando…</div></div>
      <button class="btn peligro" id="btnDetener">Detener</button>`);
    $('btnDetener').addEventListener('click', () => detener());
  }

  function actualizarContadores() {
    if ($('cT')) $('cT').textContent = totales.TERMINADO;
    if ($('cO')) $('cO').textContent = totales.OBSERVADO;
    if ($('cP')) $('cP').textContent = totales.PENDIENTE;
    pintarAvance();
  }

  function pintarAvance() {
    const total = Math.max(avance.total, avance.hechas + (actual ? 1 : 0));
    const n = Math.min(total, avance.hechas + (corriendo && actual ? 1 : 0));
    const texto = total ? `${n} de ${total}` : '';
    if ($('nDeTotal')) $('nDeTotal').textContent = texto;
    if ($('barra')) $('barra').style.width = total ? `${Math.round((avance.hechas / total) * 100)}%` : '0%';
    actualizarTitulo(total ? `${n}/${total}` : '');
  }

  function cabeceraFila() {
    const c = $('cabFila');
    if (c && actual) c.textContent = `Fila ${actual.fila} · SN ${actual.sn}${actual.tipo ? ` · ${actual.tipo}` : ''}`;
    pintarAvance();
  }

  function trabajando(texto) {
    const box = $('limBox');
    if (box) box.innerHTML = `<div class="msg">⏳ ${esc(texto)}</div>`;
  }

  // Pregunta con botones: botones = [[id, texto, estilo]]. Devuelve { id, box }.
  function preguntar({ titulo, texto = '', html = '', botones, alAbrir = null }) {
    const p = new Promise((resolve) => {
      const box = $('limBox');
      if (!box) { resolve({ id: 'detener', box: null }); return; }
      box.innerHTML = `<div class="titulo">${esc(titulo)}</div>${texto ? `<div class="msg">${esc(texto)}</div>` : ''}${html}
        <div class="botones">${botones.filter(Boolean).map(([id, t, e = 'sec']) => `<button class="btn ${e}" data-accion="${esc(id)}">${esc(t)}</button>`).join('')}</div>`;
      alAbrir?.(box);
      box.querySelectorAll('.botones [data-accion]').forEach((b) => b.addEventListener('click', () => {
        resolve({ id: b.getAttribute('data-accion'), box });
      }));
    });
    return cortable(p);
  }

  // Observaciones: predefinidas (casillas) + texto libre.
  async function pedirObservacion(sugerida = null) {
    const html = `<div>${OBS_LIMPIEZA.map((o, i) => `<label class="obs-op"><input type="checkbox" data-obs="${i}" ${o === sugerida ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>
      <label>Otra observación<textarea id="obsOtra" placeholder="Escribe aquí (opcional)"></textarea></label>
      <div class="error" id="obsError"></div>`;
    for (;;) {
      const { id, box } = await preguntar({ titulo: 'Observación para la hoja', html, botones: [['guardar', 'Guardar como OBSERVADO', 'obs'], ['volver', 'Volver', 'sec']] });
      if (id === 'volver') return null;
      const elegidas = [...box.querySelectorAll('[data-obs]')].filter((c) => c.checked).map((c) => OBS_LIMPIEZA[Number(c.getAttribute('data-obs'))]);
      const otra = String(box.querySelector('#obsOtra')?.value || '').trim();
      if (otra) elegidas.push(otra);
      if (elegidas.length) return elegidas.join('. ');
    }
  }

  // ── Plantilla de escritura correcta ──
  function htmlPlantilla(t, referencia) {
    const malos = new Set(t.invalidos || []);
    const mal = (id) => (malos.has(id) ? ' class="bad"' : '');
    const g = (n, arr) => arr.map((h, i) => `<input type="text" data-g="${n}" data-i="${i}" value="${esc(h)}" maxlength="3" inputmode="numeric" aria-label="Hilo ${i + 1} del grupo ${n}"${malos.has(`g${n}-${i}`) ? ' class="bad"' : ''}>`).join('<span>,</span>');
    return `${referencia}
      <div class="modos"><button type="button" data-modo="nuevo" class="${t.modo === 'nuevo' ? 'activo' : ''}">FAT nuevo</button><button type="button" data-modo="tradicional" class="${t.modo === 'tradicional' ? 'activo' : ''}">Tradicional</button></div>
      <div class="plantilla">
        <input type="text" id="tPlano" value="${esc(t.plano)}" maxlength="7" placeholder="CZSS052" aria-label="Plano" class="plano${malos.has('tPlano') ? ' bad' : ''}"><span>-</span>
        <input type="text" id="tLetra" value="${esc(t.letra)}" maxlength="1" placeholder="F" aria-label="Letra S o F" class="letra${malos.has('tLetra') ? ' bad' : ''}"><span>/FAT[</span>
        ${g(1, t.grupo1)}<span>]</span>
        <span id="g2" ${t.modo === 'tradicional' ? '' : 'hidden'}><span>[</span>${g(2, t.grupo2)}<span>]</span></span>
        <span>(</span><input type="text" id="tNum" value="${esc(t.numero)}" maxlength="3" inputmode="numeric" placeholder="NN" aria-label="Número de FAT"${mal('tNum')}><span>)</span>
      </div>
      <label class="obs-op"><input type="checkbox" id="tExp" ${t.exp ? 'checked' : ''}> Es expansión (termina en EXP)</label>
      <div class="vista" id="tVista"></div>
      <div class="ref" id="tRegion"></div>
      <div class="error" id="tError"></div>`;
  }

  function leerPlantilla(box, modo) {
    const grupo = (n) => [0, 1, 2].map((i) => String(box.querySelector(`[data-g="${n}"][data-i="${i}"]`)?.value || '').trim());
    return {
      modo,
      plano: String(box.querySelector('#tPlano')?.value || '').trim().toUpperCase(),
      letra: String(box.querySelector('#tLetra')?.value || '').trim().toUpperCase(),
      grupo1: grupo(1),
      grupo2: grupo(2),
      numero: String(box.querySelector('#tNum')?.value || '').trim(),
      exp: Boolean(box.querySelector('#tExp')?.checked)
    };
  }

  // Devuelve { accion: 'aplicar', nombre, region } | { accion: 'observado' | 'pendiente' }.
  async function pedirPlantilla({ titulo, texto, inicial, referencia }) {
    let modo = inicial.modo;
    const alAbrir = (box) => {
      const refrescar = () => {
        const t = leerPlantilla(box, modo);
        box.querySelector('#tVista').textContent = armarNombre(t);
        box.querySelector('#tRegion').textContent = `Region: ${t.plano || '…'}-${t.letra || '…'}`;
      };
      box.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => {
        modo = b.getAttribute('data-modo');
        box.querySelectorAll('[data-modo]').forEach((x) => x.classList.toggle('activo', x === b));
        box.querySelector('#g2').hidden = modo !== 'tradicional';
        refrescar();
      }));
      box.querySelectorAll('input').forEach((i) => i.addEventListener('input', refrescar));
      refrescar();
    };
    for (;;) {
      const { id, box } = await preguntar({
        titulo, texto, html: htmlPlantilla({ ...inicial, modo }, referencia), alAbrir,
        botones: [['continuar', 'Continuar', 'p'], ['observado', 'OBSERVADO', 'obs'], ['pendiente', 'PENDIENTE', 'pen']]
      });
      if (id !== 'continuar') return { accion: id };
      const t = leerPlantilla(box, modo);
      const v = validarPlantilla(t);
      if (v.ok) return { accion: 'aplicar', nombre: v.nombre, region: v.region };
      inicial = { ...t, invalidos: v.invalidos }; // conserva lo escrito y marca en rojo las cajas con error
      texto = `Corrige lo siguiente:\n• ${v.errores.join('\n• ')}`;
    }
  }

  // ───────────── Proceso por fila ─────────────
  async function marcarObservado(fila, sugerida) {
    const obs = await pedirObservacion(sugerida);
    if (!obs) return null; // volvió atrás
    trabajando('Escribiendo OBSERVADO en la hoja…');
    const r = await escribirConReintento({ hoja: config.hoja, fila: fila.fila, sn: fila.sn, asesor: config.asesor, estado: 'OBSERVADO', observaciones: obs });
    return r ? 'OBSERVADO' : 'SALTADA';
  }

  async function marcarPendiente(fila) {
    trabajando('Liberando la fila (queda como estaba)…');
    const r = await cortable(hoja('liberar', { hoja: config.hoja, fila: fila.fila, sn: fila.sn, asesor: config.asesor }));
    if (!r.ok) registrarDiagnostico({ codigo: 'E-LIM-03', mensaje: `Liberar fila ${fila.fila}: ${r.error}`, detalle: { fila: fila.fila, sn: fila.sn } });
    return 'PENDIENTE';
  }

  async function escribirConReintento(datos) {
    for (;;) {
      const r = await cortable(hoja('escribir', datos));
      if (r.ok) return true;
      registrarDiagnostico({ codigo: 'E-LIM-03', mensaje: `Escribir fila ${datos.fila} (${datos.estado}): ${r.error}`, detalle: { fila: datos.fila, sn: datos.sn } });
      if (r.codigo === 'ocupada') {
        await preguntar({ titulo: 'Fila tomada por otro asesor', texto: `${r.error}\nNo escribí nada. Paso a la siguiente fila.`, botones: [['ok', 'Entendido', 'p']] });
        return false;
      }
      const { id } = await preguntar({ titulo: 'No pude escribir en la hoja', texto: `${r.error || 'Sin respuesta.'}\n\nEl cambio en ODN ya está hecho (si correspondía).`, botones: [['reintentar', 'Reintentar', 'p'], ['saltar', 'Saltar (la fila queda reservada a tu nombre)', 'sec']] });
      if (id === 'saltar') return false;
    }
  }

  // Busca la fila en ODN por Device SN. Devuelve 'abierto' o un resultado final de la fila.
  async function abrirPorSn(fila) {
    let nombreExacto = null;
    for (;;) {
      trabajando(`Buscando el SN ${fila.sn} en ODN (Filter → Device SN)…`);
      const r = await cortable(odn('BUSCAR_SN', { sn: fila.sn, nombreExacto }));
      if (r.ok) return 'abierto';
      if (r.candidatos?.length > 1) {
        const { id } = await preguntar({
          titulo: 'Hay varios FAT con ese SN',
          texto: `SN ${fila.sn}. Elige el FAT correcto:`,
          botones: [...r.candidatos.map((c, i) => [`c${i}`, c, 'sec']), ['observado', 'OBSERVADO', 'obs'], ['pendiente', 'PENDIENTE', 'pen']]
        });
        if (id.startsWith('c')) { nombreExacto = r.candidatos[Number(id.slice(1))]; continue; }
        return id;
      }
      if (!r.noEncontrado) registrarDiagnostico({ codigo: 'E-LIM-04', mensaje: r.error || 'Búsqueda por SN sin respuesta.', detalle: { fila: fila.fila, sn: fila.sn } });
      const { id } = await preguntar({
        titulo: r.noEncontrado ? 'FAT no encontrado por SN' : 'No pude buscar el SN',
        texto: `${r.error || ''}\n\n¿Cómo marco la fila ${fila.fila}?${r.noEncontrado ? '' : '\nTambién puedes abrir el FAT a mano y pulsar «Ya lo abrí».'}`,
        botones: [['observado', 'OBSERVADO', 'obs'], ['pendiente', 'PENDIENTE', 'pen'], ['reintentar', 'Reintentar', 'sec'], !r.noEncontrado && ['abierto', 'Ya lo abrí, continuar', 'p']]
      });
      if (id === 'reintentar') { nombreExacto = null; continue; }
      if (id === 'abierto') return 'abierto';
      return id === 'observado' ? 'observado-sn' : id;
    }
  }

  // Pone Name y Region en Modify (una pasada) y escribe TERMINADO. Devuelve el resultado de la fila
  // o null si el usuario pidió corregir la plantilla (entonces vuelve a preguntar).
  async function aplicarYTerminar(fila, p) {
    for (;;) {
      trabajando(`Aplicando en ODN: Name ${p.nombre} · Region ${p.region}…`);
      const m = await cortable(odn('MODIFICAR_FAT', { nombre: p.nombre, region: p.region }));
      if (m.ok) break;
      registrarDiagnostico({ codigo: 'E-LIM-05', mensaje: m.error || 'Modify sin respuesta.', detalle: { fila: fila.fila, sn: fila.sn, nombre: p.nombre, region: p.region } });
      const sinRegion = /choose|regi[oó]n/i.test(m.error || '');
      const { id } = await preguntar({
        titulo: sinRegion ? 'Pausa: revisa la Region' : 'No pude modificar el FAT',
        texto: `${m.error || 'Sin respuesta de ODN.'}${sinRegion ? `\n\nRevisa si la región «${p.region}» existe en «Choose».` : ''}`,
        botones: [['reintentar', 'Reintentar', 'p'], ['corregir', 'Corregir plantilla', 'sec'], ['observado', 'OBSERVADO', 'obs'], ['pendiente', 'PENDIENTE', 'pen']]
      });
      if (id === 'pendiente') return marcarPendiente(fila);
      if (id === 'observado') { const r = await marcarObservado(fila, null); if (r) return r; continue; }
      if (id === 'corregir') return null;
    }
    trabajando('Escribiendo TERMINADO en la hoja…');
    const ok = await escribirConReintento({ hoja: config.hoja, fila: fila.fila, sn: fila.sn, asesor: config.asesor, estado: 'TERMINADO', deviceName: p.nombre });
    return ok ? 'TERMINADO' : 'SALTADA';
  }

  function htmlComparacion(nombreActual, regionActual, propuesta) {
    const n = propuesta.ok ? propuesta.nombre : '—';
    const r = propuesta.ok ? propuesta.region : '—';
    return `<dl class="comp">
      <dt>Name actual</dt><dd>${esc(nombreActual || '—')}</dd>
      <dt>Region actual</dt><dd>${esc(regionActual || '—')}</dd>
      <dt>Propuesta</dt><dd class="nuevo">${esc(n)}</dd>
      <dt>Region</dt><dd class="nuevo">${esc(r)}</dd>
    </dl>`;
  }

  async function procesarFila(fila) {
    actual = fila;
    cabeceraFila();
    const busqueda = await abrirPorSn(fila);
    if (busqueda === 'pendiente') return marcarPendiente(fila);
    if (busqueda === 'observado' || busqueda === 'observado-sn') {
      const r = await marcarObservado(fila, busqueda === 'observado-sn' ? 'FAT no encontrado por SN' : null);
      return r || procesarFila(fila);
    }

    // 1) Modify: leer Name y Region (se cierra sin cambiar nada).
    trabajando('Leyendo Name y Region en «Modify»…');
    const lectura = await cortable(odn('LEER_REGION'));
    if (!lectura.ok) {
      registrarDiagnostico({ codigo: 'E-LIM-05', mensaje: `Leer Name/Region: ${lectura.error}`, detalle: { fila: fila.fila, sn: fila.sn } });
    }
    const nombreActual = String(lectura.nombre || '').trim();
    const regionActual = String(lectura.region || '').trim();
    const planoNombre = planoDe(nombreActual);
    const planoRegion = planoDe(regionActual);
    const coinciden = Boolean(lectura.ok && planoNombre && planoRegion && planoNombre === planoRegion);

    // 2) Siempre: abrir «View Installation Diagram» para comprobar con la imagen.
    trabajando('Abriendo «View Installation Diagram»…');
    const d = await cortable(odn('ABRIR_DIAGRAMA'));
    if (!d.ok) registrarDiagnostico({ codigo: 'E-ODN-07', mensaje: d.error || 'No se abrió el diagrama.', detalle: { fila: fila.fila, sn: fila.sn } });

    // 3) Propuesta: el nombre corregido; si no coinciden, con el plano de la Region.
    const inicial = plantillaDesdeNombre(nombreActual, regionActual);
    const propuesta = validarPlantilla(inicial);
    const avisoDiagrama = d.ok ? '' : '\n(No pude abrir el diagrama: ábrelo a mano para comprobar.)';
    let explicacion;
    if (!lectura.ok) explicacion = `No pude leer Name y Region (${lectura.error || 'sin respuesta'}).`;
    else if (coinciden) explicacion = 'El plano del Name coincide con la Region. Compara la propuesta con la imagen.';
    else explicacion = `El plano del Name (${planoNombre || '?'}) no coincide con la Region (${planoRegion || '?'}). La propuesta usa el plano de la Region: compruébalo con la imagen.`;

    let pregunta = true;
    for (;;) {
      if (pregunta && propuesta.ok) {
        const { id } = await preguntar({
          titulo: '¿Está bien?',
          texto: `${explicacion}${avisoDiagrama}`,
          html: htmlComparacion(nombreActual, regionActual, propuesta),
          botones: [['si', 'Sí, está bien', 'p'], ['corregir', 'No, corregir', 'sec'], ['observado', 'OBSERVADO', 'obs'], ['pendiente', 'PENDIENTE', 'pen']]
        });
        if (id === 'pendiente') return marcarPendiente(fila);
        if (id === 'observado') { const r = await marcarObservado(fila, null); if (r) return r; continue; }
        if (id === 'si') {
          const r = await aplicarYTerminar(fila, propuesta);
          if (r) return r;
        }
        pregunta = false; // «No, corregir» o «Corregir plantilla» → plantilla
      }
      // Plantilla con la propuesta cargada (o con lo que se pudo leer) para corregir.
      const p = await pedirPlantilla({
        titulo: 'Corrige el nombre',
        texto: propuesta.ok ? 'Cambia lo que falte mirando la imagen y pulsa «Continuar».' : `${explicacion}\nNo pude armar una propuesta completa: complétala mirando la imagen.${avisoDiagrama}`,
        inicial,
        referencia: htmlComparacion(nombreActual, regionActual, propuesta)
      });
      if (p.accion === 'pendiente') return marcarPendiente(fila);
      if (p.accion === 'observado') { const r = await marcarObservado(fila, null); if (r) return r; continue; }
      const r = await aplicarYTerminar(fila, p);
      if (r) return r;
    }
  }

  // ───────────── Bucle principal ─────────────
  async function iniciar() {
    if (corriendo) return;
    leerFormulario();
    if (!config.asesor) { $('aviso').textContent = 'Escribe tu nombre (se guarda para la próxima vez).'; return; }
    if (!config.hoja) { $('aviso').textContent = 'Elige la hoja.'; return; }
    await guardarConfig();
    corriendo = true;
    actual = null;
    totales.TERMINADO = 0; totales.OBSERVADO = 0; totales.PENDIENTE = 0;
    let saltadas = 0;
    const excluir = new Set();
    nuevaSenal();
    vistaProgreso();
    avance.hechas = 0;
    avance.total = 0;
    try {
      const c = await hoja('contar', { hoja: config.hoja, asesor: config.asesor });
      if (c.ok) avance.total = (c.libres || 0) + (c.mias || 0);
    } catch (e) { /* sin acción: el total se ajusta al avanzar */ }
    pintarAvance();
    let final = '';
    try {
      let cola = [];
      for (;;) {
        if (!cola.length) {
          trabajando(`Reservando ${LOTE} filas a tu nombre…`);
          const r = await cortable(hoja('reservar', { hoja: config.hoja, asesor: config.asesor, n: LOTE, excluir: [...excluir] }));
          if (!r.ok) {
            registrarDiagnostico({ codigo: 'E-LIM-03', mensaje: `Reservar filas: ${r.error}` });
            const { id } = await preguntar({ titulo: 'No pude reservar filas', texto: r.error || 'Sin respuesta de la hoja.', botones: [['reintentar', 'Reintentar', 'p'], ['terminar', 'Terminar', 'sec']] });
            if (id === 'reintentar') continue;
            break;
          }
          cola = (r.filas || []).filter((f) => !excluir.has(f.fila));
          if (!cola.length) break;
        }
        const fila = cola.shift();
        const resultado = await procesarFila(fila);
        if (totales[resultado] != null) totales[resultado] += 1; else saltadas += 1;
        excluir.add(fila.fila); // no se vuelve a tomar en esta sesión
        avance.hechas += 1;
        actual = null;
        actualizarContadores();
      }
      final = 'No quedan filas por limpiar en esta hoja.';
    } catch (e) {
      if (e instanceof Detenido) {
        final = e.message;
        registrarDiagnostico({ codigo: 'E-LIM-06', mensaje: e.message, detalle: { fila: actual?.fila, sn: actual?.sn } });
      } else {
        final = `Error inesperado: ${e?.message || e}`;
        registrarDiagnostico({ codigo: 'E-EXT-01', mensaje: `Limpieza ODN: ${e?.message || e}`, error: e });
      }
    } finally {
      corriendo = false;
    }
    let reservadas = 0;
    try { const c = await hoja('contar', { hoja: config.hoja, asesor: config.asesor }); reservadas = c.ok ? c.mias : 0; } catch (e) { /* sin acción */ }
    resumen(final, saltadas, reservadas);
  }

  function resumen(final, saltadas, reservadas) {
    const total = totales.TERMINADO + totales.OBSERVADO + totales.PENDIENTE + saltadas;
    const box = $('limBox');
    if (box) {
      box.innerHTML = `<div class="titulo">Limpieza terminada</div>
        <div class="msg">${esc(final)}\n\nFilas revisadas: ${total}\nTERMINADO: ${totales.TERMINADO}\nOBSERVADO: ${totales.OBSERVADO}\nPENDIENTE: ${totales.PENDIENTE}${saltadas ? `\nSaltadas: ${saltadas}` : ''}${reservadas ? `\n\nQuedan ${reservadas} fila(s) reservadas a tu nombre: se retoman la próxima vez.` : ''}</div>
        <div class="botones"><button class="btn p" data-accion="inicio">Volver al inicio</button></div>`;
      box.querySelector('[data-accion="inicio"]').addEventListener('click', () => vistaInicio());
    }
    const det = $('btnDetener');
    if (det) det.hidden = true;
    actualizarContadores();
    actualizarTitulo(`${avance.hechas} revisadas`);
  }

  // ───────────── Mensajes ─────────────
  if (runtime?.onMessage?.addListener && window.self === window.top) {
    runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type !== 'MOSTRAR_LIMPIEZA') return undefined;
      sendResponse({ ok: mostrar() });
      return false;
    });
  }

  ODN.limpieza = {
    esPaginaOdn, mostrar, alternar, iniciar, detener,
    planoDe, plantillaDesdeNombre, validarPlantilla, armarNombre,
    get shadow() { return shadow; },
    get totales() { return { ...totales }; }
  };
  ODN.cargados['16-limpieza'] = true;
})();
