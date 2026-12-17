// Pruebas v3.8.0: Limpieza ODN (panel, búsqueda por Device SN, plantilla, hoja de Google)
// y el código de Apps Script (apps-script/Code.gs) con una hoja simulada.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const codeGs = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

function boot(html, url = 'https://10.0.0.1:31943/odn') {
  const dom = new JSDOM(`<!doctype html><html><head><title>ODN Visualizer</title></head><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const datos = {};
  dom.window.chrome = {
    runtime: { onMessage: { addListener() {} }, sendMessage() { return Promise.resolve(); } },
    storage: {
      local: {
        async get(k) { return { [k]: datos[k] }; },
        async set(o) { Object.assign(datos, JSON.parse(JSON.stringify(o))); },
        async remove(k) { delete datos[k]; }
      }
    }
  };
  for (const s of sources) dom.window.eval(s);
  dom.almacen = datos;
  return dom;
}
const ODN = (dom) => dom.window.__ODN_ASISTENTE__;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─────────────── Reglas del nombre y plantilla ───────────────

test('v3.8 · Plantilla · plano del nombre y de la Region (4 letras + 3 números + - + S/F)', () => {
  const L = ODN(boot('')).limpieza;
  assert.equal(L.planoDe('HURP011-F/FAT[01,55,02](27)'), 'HURP011-F');
  assert.equal(L.planoDe('hurp011 - s'), 'HURP011-S');
  assert.equal(L.planoDe('HURP011'), '', 'sin letra no es un plano completo');
});

test('v3.8 · Plantilla · lee FAT nuevo y tradicional desde el nombre', () => {
  const L = ODN(boot('')).limpieza;
  const nuevo = L.plantillaDesdeNombre('HURP011-F/FAT[01,55,02](27)', 'HURP011-F');
  assert.equal(JSON.stringify(nuevo), JSON.stringify({ modo: 'nuevo', plano: 'HURP011', letra: 'F', grupo1: ['01', '55', '02'], grupo2: ['', '', ''], numero: '27', exp: false }));
  const trad = L.plantillaDesdeNombre('hyhy023-s/fat[01,03,03][01,04,03](8)EXP', 'HYHY023-S');
  assert.equal(trad.modo, 'tradicional');
  assert.equal(trad.numero, '08');
  assert.equal(trad.exp, true);
  assert.equal(L.armarNombre(trad), 'HYHY023-S/FAT[01,03,03][01,04,03](08)EXP');
});

test('v3.8 · Plantilla · valida hilos y NN de 2 o 3 números, plano y letra', () => {
  const L = ODN(boot('')).limpieza;
  const ok = L.validarPlantilla({ modo: 'tradicional', plano: 'czss052', letra: 'f', grupo1: ['01', '85', '01'], grupo2: ['01', '104', '03'], numero: '108', exp: false });
  assert.equal(ok.ok, true, ok.errores?.join(' '));
  assert.equal(ok.nombre, 'CZSS052-F/FAT[01,85,01][01,104,03](108)');
  assert.equal(ok.region, 'CZSS052-F');
  const mal = L.validarPlantilla({ modo: 'nuevo', plano: 'CZS052', letra: 'X', grupo1: ['1', '85', '01'], grupo2: [], numero: '4', exp: false });
  assert.equal(mal.ok, false);
  assert.equal(mal.errores.length, 4);
});

// ─────────────── Panel de Oracle sin «Validar en ODN» ───────────────

test('v3.8 · Panel Oracle · ya no tiene «Validar en ODN» y tiene el botón de Limpieza', async () => {
  const dom = boot('<input data-label="RF_PLANO" value="CZSS052-F">', 'https://amx-peru.fs.ocs.oraclecloud.com/');
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => { pedidos.push(m); return { ok: true }; };
  ODN(dom).injectOracleFloatingMenu(true);
  const sh = ODN(dom).panelShadow;
  assert.equal(sh.getElementById('btnValidate'), null);
  assert.ok(!/Validar en ODN/.test(sh.textContent));
  sh.getElementById('btnLimpieza').click();
  await sleep(30);
  assert.equal(pedidos[0]?.type, 'ABRIR_LIMPIEZA');
});

// ─────────────── ODN: búsqueda por Device SN ───────────────

// HTML real de ODN (v3.9.0): Filter → ul.search-input con 4 opciones (li > p), la elegida en azul;
// una sola caja (#ev_tf_10000_input) + OK al lado (input-after-button); Clear/OK arriba solo tras buscar.
function odnConFiltroSn({ filas = [['HURP011-F/FAT[01,55,02](27)', '48575443ABCD']], busquedaPrevia = false } = {}) {
  const gris = 'color: rgb(51, 51, 51);';
  const azul = 'color: rgb(27, 138, 219);';
  const dom = boot(`
    <div><ul class="search-selected"><li id="filtro" style="cursor: pointer;"><img class="filter-icon"><p>Filter</p></li>
      <li id="arriba" style="visibility: ${busquedaPrevia ? 'visible' : 'hidden'};"><button id="ev_bt_1001" class="ev_button default" type="button"><span class="ev_button_text">Clear</span></button><button id="ev_bt_1002" class="ev_button primary" type="button"><span class="ev_button_text">OK</span></button></li></ul>
    <ul class="search-area" id="area" style="display: none;">
      <li><div class="ev_datepicker"><input type="text" readonly="" class="ev_datepicker_input"></div></li>
      <ul class="search-area"><li class="search-style"><li><div class="divStyleLable">More:</div></li>
        <ul class="search-input">
          <li id="tDn"><p style="${azul}">Device Name</p><span><svg></svg></span></li>
          <li id="tSn"><p style="${gris}">Device SN</p><span><svg></svg></span></li>
          <li><p style="${gris}">Model</p><span><svg></svg></span></li>
          <li><p style="${gris}">Installation Address</p><span><svg></svg></span></li>
        </ul></li>
        <li><li><div id="ev_tf_10000" class="ev_textField"><input id="ev_tf_10000_input" type="search" class="ev_input ev_textField_input" value="${busquedaPrevia ? 'VIEJO' : ''}"></div>
          <button id="ev_bt_1003" class="ev_button primary input-after-button" type="button"><span class="ev_button_text">OK</span></button></li></li>
      </ul></ul></div>
    <table id="tabla"><tbody><tr><td><a>LBOL012-F/FAT[01,33,01](10)</a></td><td>AAAA</td></tr></tbody></table>
    <div id="detalle"></div>`);
  const d = dom.window.document;
  const log = [];
  const $ = (id) => d.getElementById(id);
  const elegir = (id) => { for (const li of d.querySelectorAll('ul.search-input > li')) li.querySelector('p').setAttribute('style', li.id === id ? azul : gris); };
  $('filtro').addEventListener('click', () => { log.push('filter'); $('area').style.display = 'block'; });
  $('ev_bt_1001').addEventListener('click', () => { log.push('clear'); $('ev_tf_10000_input').value = ''; elegir('tDn'); $('arriba').style.visibility = 'hidden'; $('area').style.display = 'none'; });
  $('tSn').querySelector('p').addEventListener('click', () => { log.push('device-sn'); elegir('tSn'); });
  $('ev_bt_1003').addEventListener('click', () => {
    const sn = $('ev_tf_10000_input').value;
    log.push(`ok-lado:${sn}:${$('tSn').querySelector('p').getAttribute('style') === azul ? 'sn' : 'otro'}`);
    $('arriba').style.visibility = 'visible';
  });
  $('ev_bt_1002').addEventListener('click', () => {
    const sn = $('ev_tf_10000_input').value;
    log.push('ok-arriba');
    const visibles = filas.filter(([, s]) => s === sn);
    d.querySelector('#tabla tbody').innerHTML = visibles.map(([n], i) => `<tr><td><a id="fat${i}">${n}</a></td></tr>`).join('');
    visibles.forEach(([n], i) => $(`fat${i}`).addEventListener('click', () => {
      log.push(`abrir:${n}`);
      $('detalle').innerHTML = `<div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div><div><div>Device Name:</div><div>${n}</div></div>`;
    }));
  });
  return { dom, d, log };
}

test('v3.9 · ODN · BUSCAR_SN (HTML real): Filter → Device SN (azul) → pegar → OK de al lado → OK de arriba → abre el FAT', async () => {
  const { dom, d, log } = odnConFiltroSn();
  const r = await ODN(dom).buscarPorSn(d, '48575443ABCD', { intervalMs: 30 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.deviceName, 'HURP011-F/FAT[01,55,02](27)');
  // El clic se hace como en la búsqueda de actividades (clickElement + click): puede abrir dos veces.
  assert.deepEqual([...new Set(log)], ['filter', 'device-sn', 'ok-lado:48575443ABCD:sn', 'ok-arriba', 'abrir:HURP011-F/FAT[01,55,02](27)']);
});

test('v3.9 · ODN · BUSCAR_SN con una búsqueda anterior: Clear primero, luego Filter, Device SN en azul, OK y OK', async () => {
  const { dom, d, log } = odnConFiltroSn({ busquedaPrevia: true });
  const r = await ODN(dom).buscarPorSn(d, '48575443ABCD', { intervalMs: 30 });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual([...new Set(log)], ['clear', 'filter', 'device-sn', 'ok-lado:48575443ABCD:sn', 'ok-arriba', 'abrir:HURP011-F/FAT[01,55,02](27)']);
});

test('v3.8 · ODN · BUSCAR_SN: SN sin resultado → noEncontrado (para preguntar Observado / Pendiente)', async () => {
  const { dom, d } = odnConFiltroSn({ filas: [] });
  const r = await ODN(dom).buscarPorSn(d, 'NOEXISTE', { intervalMs: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.noEncontrado, true);
});

test('v3.8 · ODN · BUSCAR_SN: dos FAT con el mismo SN → candidatos; con nombreExacto abre el elegido', async () => {
  const filas = [['HURP011-F/FAT[01,55,02](27)', 'SN1'], ['HURP011-F/FAT[01,55,03](28)', 'SN1']];
  const a = odnConFiltroSn({ filas });
  const r = await ODN(a.dom).buscarPorSn(a.d, 'SN1', { intervalMs: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.candidatos.length, 2);
  const b = odnConFiltroSn({ filas });
  const r2 = await ODN(b.dom).buscarPorSn(b.d, 'SN1', { intervalMs: 30, nombreExacto: 'HURP011-F/FAT[01,55,03](28)' });
  assert.equal(r2.ok, true, r2.error);
  assert.ok(b.log.includes('abrir:HURP011-F/FAT[01,55,03](28)'));
});

test('v3.8 · ODN · LEER_REGION también devuelve el Name de «Modify»', async () => {
  const dom = boot(`<div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div>`);
  const d = dom.window.document;
  d.querySelector('.edit').addEventListener('click', () => {
    d.body.insertAdjacentHTML('beforeend', `<div class="ev_Dialog" id="m"><span title="Modify">Modify</span>
      <div><span>* Name</span><input value="HURP011-F/FAT[01,55,02](27)"></div>
      <div class="custom-text-field"><span>* Region</span><div id="regionName"><input value="HURP011-F" readonly></div></div>
      <button id="c">Cancel</button><button>OK</button></div>`);
    d.getElementById('c').addEventListener('click', () => d.getElementById('m').remove());
  });
  const r = await ODN(dom).leerRegion(d);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.nombre, 'HURP011-F/FAT[01,55,02](27)');
  assert.equal(r.region, 'HURP011-F');
});

// ─────────────── Flujo de Limpieza (ODN y hoja simulados) ───────────────

function limpiezaSimulada(dom, { filas, odn }) {
  const pedidos = [];
  const hoja = { escritas: [], liberadas: [], reservas: 0 };
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.type === 'ODN_ACCION') {
      const r = odn[m.accion];
      return typeof r === 'function' ? r(m.datos) : (r ?? { ok: false, error: 'sin simular' });
    }
    if (m.type === 'LIMPIEZA_SHEET') {
      const p = m.datos;
      if (p.accion === 'hojas') return { ok: true, hojas: ['VALI (plano + fat + región)', 'OTRA'] };
      if (p.accion === 'contar') return { ok: true, libres: filas.length, mias: 0 };
      if (p.accion === 'reservar') { hoja.reservas += 1; const lote = filas.filter((f) => !p.excluir.includes(f.fila)).slice(0, p.n); filas = filas.filter((f) => !lote.includes(f)); return { ok: true, filas: lote }; }
      if (p.accion === 'escribir') { hoja.escritas.push(p); return { ok: true }; }
      if (p.accion === 'liberar') { hoja.liberadas.push(p); return { ok: true }; }
    }
    return undefined;
  };
  return { pedidos, hoja };
}

async function abrirPanel(dom) {
  await dom.window.chrome.storage.local.set({ odnLimpieza: { url: 'https://script.google.com/macros/s/X/exec', clave: 'k', asesor: 'Richard', hoja: 'VALI (plano + fat + región)' } });
  ODN(dom).limpieza.mostrar();
  const sh = () => ODN(dom).limpieza.shadow;
  const inicio = Date.now();
  while (Date.now() - inicio < 3000) {
    const b = sh()?.getElementById('btnIniciar');
    if (b && !b.disabled) return sh();
    await sleep(30);
  }
  throw new Error(`El botón Iniciar no se habilitó: ${sh()?.textContent}`);
}

async function pulsarL(dom, accion, antes = null, timeout = 5000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const box = ODN(dom).limpieza.shadow?.getElementById('limBox');
    const b = box?.querySelector(`[data-accion="${accion}"]`);
    if (b) { antes?.(box); b.click(); await sleep(30); return; }
    await sleep(30);
  }
  throw new Error(`No apareció «${accion}». Panel: ${ODN(dom).limpieza.shadow?.getElementById('limBox')?.textContent?.replace(/\s+/g, ' ').slice(0, 300)}`);
}

async function esperarResumen(dom, timeout = 6000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const t = ODN(dom).limpieza.shadow?.getElementById('limBox')?.textContent || '';
    if (/Limpieza terminada/.test(t)) return t;
    await sleep(30);
  }
  throw new Error('La limpieza no terminó.');
}

test('v3.9 · Limpieza · coinciden: abre el diagrama, pregunta «¿Está bien?», Sí → Modify y TERMINADO', async () => {
  const dom = boot('');
  const { pedidos, hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 7, sn: 'SN7', tipo: 'PRIORIZAR' }],
    odn: {
      BUSCAR_SN: { ok: true, deviceName: 'hurp011-F/FAT[1,55,02](27)' },
      LEER_REGION: { ok: true, nombre: 'hurp011-F/FAT[01,55,02](27)', region: 'HURP011-F' },
      ABRIR_DIAGRAMA: { ok: true },
      MODIFICAR_FAT: { ok: true }
    }
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await pulsarL(dom, 'si', (box) => {
    assert.match(box.textContent, /¿Está bien\?/);
    assert.match(box.textContent, /hurp011-F\/FAT\[01,55,02\]\(27\)/, 'muestra lo actual');
    assert.match(box.textContent, /HURP011-F\/FAT\[01,55,02\]\(27\)/, 'y la propuesta');
  });
  const texto = await esperarResumen(dom);
  assert.ok(pedidos.some((p) => p.accion === 'ABRIR_DIAGRAMA'), 'abre el diagrama aunque coincidan');
  const mod = pedidos.find((p) => p.accion === 'MODIFICAR_FAT');
  assert.equal(JSON.stringify(mod.datos), JSON.stringify({ nombre: 'HURP011-F/FAT[01,55,02](27)', region: 'HURP011-F' }));
  assert.equal(hoja.escritas.length, 1);
  assert.equal(JSON.stringify(hoja.escritas[0]), JSON.stringify({ url: 'https://script.google.com/macros/s/X/exec', clave: 'k', accion: 'escribir', hoja: 'VALI (plano + fat + región)', fila: 7, sn: 'SN7', asesor: 'Richard', estado: 'TERMINADO', deviceName: 'HURP011-F/FAT[01,55,02](27)' }));
  assert.match(texto, /TERMINADO: 1/);
  assert.match(ODN(dom).limpieza.shadow.getElementById('titulo').textContent, /1 revisadas/);
});

test('v3.9 · Limpieza · no coinciden: propone con el plano de la Region; «No, corregir» → plantilla (errores en rojo) → Modify → TERMINADO', async () => {
  const dom = boot('');
  const { pedidos, hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 9, sn: 'SN9', tipo: 'INSTALACIONES' }],
    odn: {
      BUSCAR_SN: { ok: true },
      LEER_REGION: { ok: true, nombre: 'XXXX011-F/FAT[01,55,02](27)', region: 'HURP011-F' },
      ABRIR_DIAGRAMA: { ok: true },
      MODIFICAR_FAT: { ok: true }
    }
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await pulsarL(dom, 'corregir', (box) => {
    assert.match(box.textContent, /no coincide con la Region/);
    assert.match(box.textContent, /HURP011-F\/FAT\[01,55,02\]\(27\)/, 'propuesta con el plano de la Region');
  });
  const poner = (box, sel, v) => { const i = box.querySelector(sel); i.value = v; i.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  // Primero un dato mal escrito: no toca ODN y marca la caja en rojo.
  await pulsarL(dom, 'continuar', (box) => {
    assert.equal(box.querySelector('#tPlano').value, 'HURP011', 'la plantilla llega con la propuesta');
    poner(box, '#tNum', '7');
  });
  await pulsarL(dom, 'continuar', (box) => {
    assert.ok(box.querySelector('#tNum').classList.contains('bad'), 'caja con error en rojo');
    assert.equal(pedidos.some((p) => p.accion === 'MODIFICAR_FAT'), false);
    box.querySelector('[data-modo="tradicional"]').click();
    ['01', '04', '03'].forEach((v, i) => poner(box, `[data-g="2"][data-i="${i}"]`, v));
    poner(box, '#tNum', '27');
    assert.equal(box.querySelector('#tVista').textContent, 'HURP011-F/FAT[01,55,02][01,04,03](27)');
  });
  await esperarResumen(dom);
  const mod = pedidos.find((p) => p.accion === 'MODIFICAR_FAT');
  assert.equal(mod.datos.nombre, 'HURP011-F/FAT[01,55,02][01,04,03](27)');
  assert.equal(mod.datos.region, 'HURP011-F');
  assert.equal(hoja.escritas[0].estado, 'TERMINADO');
});

test('v3.9 · Limpieza · OBSERVADO desde «¿Está bien?» (imagen que no se ve): solo la hoja, sin Modify', async () => {
  const dom = boot('');
  const { pedidos, hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 11, sn: 'SN11', tipo: 'PRIORIZAR' }],
    odn: { BUSCAR_SN: { ok: true }, LEER_REGION: { ok: true, nombre: 'HURP011-F/FAT[01,55,02](27)', region: 'HURP011-F' }, ABRIR_DIAGRAMA: { ok: true } }
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await pulsarL(dom, 'observado');
  await pulsarL(dom, 'guardar', (box) => { box.querySelector('[data-obs="1"]').checked = true; });
  await esperarResumen(dom);
  assert.equal(hoja.escritas[0].estado, 'OBSERVADO');
  assert.equal(hoja.escritas[0].observaciones, 'Sin foto del FAT rotulado');
  assert.equal(hoja.escritas[0].deviceName, undefined);
  assert.equal(pedidos.some((p) => p.accion === 'MODIFICAR_FAT'), false);
});

test('v3.8 · Limpieza · SN no encontrado → OBSERVADO con «FAT no encontrado por SN» y sin tocar ODN', async () => {
  const dom = boot('');
  const { pedidos, hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 3, sn: 'SN3', tipo: 'PRIORIZAR' }],
    odn: { BUSCAR_SN: { ok: false, noEncontrado: true, error: 'No encontré el FAT con SN SN3.' } }
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await pulsarL(dom, 'observado');
  await pulsarL(dom, 'guardar', (box) => {
    const marcadas = [...box.querySelectorAll('[data-obs]')].filter((c) => c.checked).map((c) => c.parentElement.textContent.trim());
    assert.deepEqual(marcadas, ['FAT no encontrado por SN']);
    box.querySelector('#obsOtra').value = 'Revisar en campo';
  });
  await esperarResumen(dom);
  assert.equal(hoja.escritas[0].estado, 'OBSERVADO');
  assert.equal(hoja.escritas[0].observaciones, 'FAT no encontrado por SN. Revisar en campo');
  assert.equal(hoja.escritas[0].deviceName, undefined, 'OBSERVADO no escribe Device_Name');
  assert.equal(pedidos.some((p) => p.accion === 'MODIFICAR_FAT' || p.accion === 'LEER_REGION'), false);
});

test('v3.8 · Limpieza · PENDIENTE libera la fila y no la vuelve a tomar en la sesión', async () => {
  const dom = boot('');
  const { hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 4, sn: 'SN4', tipo: 'PRIORIZAR' }],
    odn: { BUSCAR_SN: { ok: true }, LEER_REGION: { ok: true, nombre: 'HURP011-F/FAT[01,55,02](27)', region: 'HURP011-F' }, ABRIR_DIAGRAMA: { ok: true } }
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await pulsarL(dom, 'pendiente');
  const t = await esperarResumen(dom);
  assert.equal(hoja.liberadas.length, 1);
  assert.equal(hoja.liberadas[0].fila, 4);
  assert.equal(hoja.escritas.length, 0);
  assert.match(t, /PENDIENTE: 1/);
});

test('v3.8 · Limpieza · Detener corta de inmediato e indica la fila y el SN', async () => {
  const dom = boot('');
  const { hoja } = limpiezaSimulada(dom, {
    filas: [{ fila: 5, sn: 'SN5', tipo: 'PRIORIZAR' }],
    odn: { BUSCAR_SN: () => new Promise(() => {}) } // ODN no responde nunca
  });
  const sh = await abrirPanel(dom);
  sh.getElementById('btnIniciar').click();
  await sleep(150);
  sh.getElementById('btnDetener').click();
  const t = await esperarResumen(dom);
  assert.match(t, /Detenido en la fila 5 \(SN SN5\)/);
  assert.equal(hoja.escritas.length, 0);
});

// ─────────────── Apps Script (Code.gs) con una hoja simulada ───────────────

function hojaSimulada(filas) {
  const valores = filas.map((f) => f.slice());
  const formatos = {};
  const hoja = {
    getName: () => 'VALI',
    getDataRange: () => ({ getValues: () => valores.map((f) => f.slice()) }),
    getRange: (r, c) => {
      const rango = {
        setValue(v) { valores[r - 1][c - 1] = v; return rango; },
        setNumberFormat(f) { formatos[`${r},${c}`] = f; return rango; },
        getValue: () => valores[r - 1][c - 1]
      };
      return rango;
    }
  };
  const libro = { getSheetByName: (n) => (n === 'VALI' ? hoja : null), getSheets: () => [hoja], getSpreadsheetTimeZone: () => 'America/Lima' };
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => libro, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { formatDate: () => '04/12/2026' },
    Session: { getScriptTimeZone: () => 'America/Lima' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => ({ texto: t }) }) }
  };
  vm.createContext(ctx);
  vm.runInContext(codeGs, ctx);
  const llamar = (p) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ clave: 'CAMBIA-ESTA-CLAVE', hoja: 'VALI', ...p }) } }).texto);
  return { valores, formatos, llamar, ctx };
}

const ENC = ['Device_Name', 'Device_SN', 'TIPO', 'ASESOR', 'ESTADO', 'FOTO', 'OBSERVACIONES', 'FECHA'];

test('v3.8 · Apps Script · clave incorrecta y lista de hojas', () => {
  const { ctx, llamar } = hojaSimulada([ENC]);
  const r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ clave: 'mala', accion: 'hojas' }) } }).texto);
  assert.equal(r.ok, false);
  assert.deepEqual(llamar({ accion: 'hojas' }).hojas, ['VALI']);
});

test('v3.8 · Apps Script · reservar: primero las propias, luego libres (PRIORIZAR / INSTALACIONES, ASESOR vacío, ESTADO vacío o PENDIENTE)', () => {
  const { valores, llamar } = hojaSimulada([
    ENC,
    ['', 'SN2', 'PRIORIZAR', '', '', '', '', ''],          // 2 libre
    ['', 'SN3', 'OTRO', '', '', '', '', ''],               // 3 tipo no válido
    ['', 'SN4', 'INSTALACIONES', 'Ana', '', '', '', ''],   // 4 de otra persona
    ['', 'SN5', 'INSTALACIONES', '', 'PENDIENTE', '', '', ''], // 5 libre (pendiente)
    ['', 'SN6', 'PRIORIZAR', '', 'TERMINADO', '', '', ''],  // 6 ya terminado
    ['', 'SN7', 'PRIORIZAR', 'richard', '', '', '', ''],    // 7 ya era mía
    ['', '', 'PRIORIZAR', '', '', '', '', '']               // 8 sin SN
  ]);
  const c = llamar({ accion: 'contar', asesor: 'Richard' });
  assert.equal(c.libres, 2);
  assert.equal(c.mias, 1);
  const r = llamar({ accion: 'reservar', asesor: 'Richard', n: 5, excluir: [] });
  assert.deepEqual(r.filas.map((f) => f.fila), [7, 2, 5]);
  assert.equal(valores[1][3], 'Richard');
  assert.equal(valores[4][3], 'Richard');
  assert.equal(valores[3][3], 'Ana', 'no toca filas de otros');
});

test('v3.8 · Apps Script · escribir TERMINADO / OBSERVADO, fila de otro asesor y fila movida (se ubica por SN)', () => {
  const { valores, formatos, llamar } = hojaSimulada([
    ENC,
    ['VIEJO', 'SN2', 'PRIORIZAR', 'Richard', '', 'foto', '', ''],
    ['', 'SN3', 'PRIORIZAR', 'Richard', '', '', '', ''],
    ['', 'SN4', 'PRIORIZAR', 'Ana', '', '', '', '']
  ]);
  const t = llamar({ accion: 'escribir', fila: 2, sn: 'SN2', asesor: 'Richard', estado: 'TERMINADO', deviceName: 'HURP011-F/FAT[01,55,02](27)' });
  assert.equal(t.ok, true, t.error);
  assert.deepEqual(valores[1], ['HURP011-F/FAT[01,55,02](27)', 'SN2', 'PRIORIZAR', 'Richard', 'TERMINADO', 'foto', '', '04/12/2026']);
  assert.equal(formatos['2,8'], '@', 'la FECHA se escribe como texto dd/mm/aaaa');
  const o = llamar({ accion: 'escribir', fila: 2, sn: 'SN3', asesor: 'Richard', estado: 'OBSERVADO', observaciones: 'Sin foto del FAT rotulado' });
  assert.equal(o.fila, 3, 'el número no coincidía con el SN: la ubica por SN');
  assert.deepEqual(valores[2], ['', 'SN3', 'PRIORIZAR', 'Richard', 'OBSERVADO', '', 'Sin foto del FAT rotulado', '04/12/2026']);
  const x = llamar({ accion: 'escribir', fila: 4, sn: 'SN4', asesor: 'Richard', estado: 'TERMINADO', deviceName: 'X' });
  assert.equal(x.ok, false);
  assert.equal(x.codigo, 'ocupada');
  assert.equal(valores[3][0], '');
});

test('v3.8 · Apps Script · liberar (PENDIENTE) borra solo el ASESOR propio', () => {
  const { valores, llamar } = hojaSimulada([
    ENC,
    ['', 'SN2', 'PRIORIZAR', 'Richard', 'PENDIENTE', '', '', ''],
    ['', 'SN3', 'PRIORIZAR', 'Ana', '', '', '', '']
  ]);
  assert.equal(llamar({ accion: 'liberar', fila: 2, sn: 'SN2', asesor: 'Richard' }).ok, true);
  assert.deepEqual(valores[1], ['', 'SN2', 'PRIORIZAR', '', 'PENDIENTE', '', '', '']);
  llamar({ accion: 'liberar', fila: 3, sn: 'SN3', asesor: 'Richard' });
  assert.equal(valores[2][3], 'Ana');
});

// ─────────────── Oracle: Vista de lista (v3.9.0) ───────────────

// Cuadrícula oj-datagrid como en la captura del usuario: columnas en otro orden (Actividad primero).
function consolaLista() {
  const cols = ['Actividad', 'ID de actividad', 'Recurso', 'Tipo de Orden', 'Estado'];
  const filas = [
    ['💯Construcción de FAT\'s', '24890991', 'TÉCNICO A', 'Construcción de FAT\'s', 'Completado'],
    ['Retiro de Acometidas', '24891038', 'TÉCNICO B', 'Retiro de Acometidas', 'Completado'],
    ['⭕Construcción de FAT\'s', '24891056', 'TÉCNICO C', 'Construcción de FAT\'s', 'Completado'],
    ['Construcción de FAT\'s', '24891189', 'TÉCNICO D', 'Construcción de FAT\'s', 'Iniciado'],
    ['Construcción de FAT\'s', '24891155', 'TÉCNICO E', 'Construcción de FAT\'s', 'Completado']
  ];
  const html = `<button data-ofsc-id="dc__top_panel__page_selector__time__btn" aria-label="Vista de tiempo">t</button>
    <button data-ofsc-id="dc__top_panel__page_selector__list__btn" id="lista" aria-label="Vista de lista">l</button>
    <div class="oj-datagrid"><div class="oj-datagrid-column-header">${cols.map((c, i) => `<div class="oj-datagrid-header-cell" data-column-index="${i}">${c}</div>`).join('')}</div>
    <div class="oj-datagrid-databody"><div class="oj-datagrid-scroller">${filas.map((f, r) => f.map((v, c) =>
      `<div class="oj-datagrid-cell" data-row-index="${r}" data-column-index="${c}" ${c === 1 ? 'data-field="aid"' : ''}>${c === 0 ? `<span class="chip">${v}</span>` : v}</div>`).join('')).join('')}</div></div></div>`;
  const dom = boot(html, 'https://amx-peru.fs.ocs.oraclecloud.com/');
  return { dom, d: dom.window.document };
}

test('v3.9 · Oracle · Vista de lista: columnas por título; salta 💯, ⭕, Iniciado y Retiro de Acometidas', async () => {
  const { dom, d } = consolaLista();
  const o = ODN(dom);
  const filas = o.filasDeLista(d);
  assert.equal(filas.length, 5);
  const fila = await o.siguienteActividad(d, []);
  assert.equal(fila?.id, '24891155');
  assert.equal(fila.fuente, 'lista');
  assert.equal(await o.siguienteActividad(d, ['24891155']), null, 'no quedan otras que sirvan');
  assert.equal(o.pantallaOracle(d), 'consola');
});

test('v3.9 · Oracle · refrescar la consola pulsa «Vista de lista» (no el reloj)', async () => {
  const { dom, d } = consolaLista();
  let lista = 0;
  d.getElementById('lista').addEventListener('click', () => { lista += 1; });
  assert.equal(await ODN(dom).refrescarConsola(d), true);
  assert.equal(lista, 1);
});

// ─────────────── v3.9.1: pantalla de inicio como el diseño (1.2 / 1.3) ───────────────

test('v3.9.1 · Limpieza · primera vez: solo «Conectar con la hoja»; al conectar: «Conectado como», Hoja, contadores e Iniciar', async () => {
  const dom = boot('');
  limpiezaSimulada(dom, { filas: [{ fila: 2, sn: 'SN2', tipo: 'PRIORIZAR' }], odn: {} });
  ODN(dom).limpieza.mostrar();
  await sleep(100);
  const sh = ODN(dom).limpieza.shadow;
  assert.match(sh.querySelector('style').textContent, /\[hidden\]\s*\{\s*display:\s*none\s*!important/, 'lo oculto se oculta aunque la clase tenga display');
  assert.equal(sh.getElementById('conexion').hidden, false);
  assert.equal(sh.getElementById('lineaConectado').hidden, true, 'sin «Conectado como» la primera vez');
  assert.equal(sh.getElementById('zonaHoja').hidden, true, 'sin Hoja, contadores ni Iniciar la primera vez');
  sh.getElementById('asesor').value = 'ROLLY';
  sh.getElementById('url').value = 'https://script.google.com/macros/s/X/exec';
  sh.getElementById('clave').value = 'k';
  sh.getElementById('btnConectar').click();
  await sleep(200);
  assert.equal(sh.getElementById('conexion').hidden, true);
  assert.equal(sh.getElementById('lineaConectado').hidden, false);
  assert.match(sh.getElementById('lineaConectado').textContent, /Conectado como ROLLY/);
  assert.equal(sh.getElementById('zonaHoja').hidden, false);
  assert.equal(sh.getElementById('btnIniciar').disabled, false);
  sh.getElementById('btnCambiar').click();
  assert.equal(sh.getElementById('conexion').hidden, false, '«Cambiar» vuelve a mostrar la conexión');
  assert.equal(sh.getElementById('zonaHoja').hidden, true);
});


// ─────────────── v3.10.0 ───────────────

test('v3.10 · ODN · BUSCAR_SN: si no está en SUB BOX, lo busca en END BOX y lo abre', async () => {
  const { dom, d, log } = odnConFiltroSn({ filas: [] });
  // Pestañas SUB BOX / END BOX: en END BOX el filtro sí encuentra el SN.
  d.body.insertAdjacentHTML('afterbegin', '<div role="tablist"><div role="tab" id="tSub" class="ev_tab_title">SUB BOX</div><div role="tab" id="tEnd" class="ev_tab_title">END BOX</div></div><div id="total">Total records: 127900</div>');
  let caja = 'SUB';
  d.getElementById('tSub').addEventListener('click', () => { caja = 'SUB'; log.push('tab:SUB'); });
  d.getElementById('tEnd').addEventListener('click', () => { caja = 'END'; log.push('tab:END'); });
  d.getElementById('ev_bt_1002').addEventListener('click', () => {
    const tb = d.querySelector('#tabla tbody');
    if (caja === 'END') {
      d.getElementById('total').textContent = 'Total records: 1';
      tb.innerHTML = '<tr><td><a id="fatEnd">PUJL081-F/FAT[01,120,01](44)</a></td><td>SNX</td></tr>';
      d.getElementById('fatEnd').addEventListener('click', () => {
        log.push('abrir-end');
        d.getElementById('detalle').innerHTML = '<div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div><div><div>Device Name:</div><div>PUJL081-F/FAT[01,120,01](44)</div></div>';
      });
    } else {
      d.getElementById('total').textContent = 'Total records: 0';
    }
  });
  const r = await ODN(dom).buscarPorSn(d, 'SNX', { intervalMs: 30 });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.caja, 'END BOX');
  assert.ok(log.includes('tab:SUB') && log.includes('tab:END') && log.includes('abrir-end'), log.join(' · '));
});

test('v3.10 · Oracle · lista angosta: lee Estado y Tipo de Orden aunque no estén dibujadas', async () => {
  // Solo se dibujan ID, Actividad y Recurso; Estado y Tipo de Orden llegan al desplazar a la derecha.
  const filas = [
    ['24895966', 'Construcción de FAT\'s', 'A', 'Construcción de FAT\'s', 'Iniciado'],
    ['24895855', '💯Construcción de FAT\'s', 'B', 'Construcción de FAT\'s', 'Completado'],
    ['24895809', 'Construcción de FAT\'s', 'C', 'Construcción de FAT\'s', 'Completado']
  ];
  const cols = ['ID de actividad', 'Actividad', 'Recurso', 'Tipo de Orden', 'Estado'];
  const dom = boot(`<button data-ofsc-id="dc__top_panel__page_selector__list__btn">l</button>
    <div class="oj-datagrid"><div class="oj-datagrid-column-header" id="cab"></div><div class="oj-datagrid-databody" id="body"><div id="scroller"></div></div></div>`, 'https://amx-peru.fs.ocs.oraclecloud.com/');
  const d = dom.window.document;
  const body = d.getElementById('body');
  let izquierda = 0;
  Object.defineProperty(body, 'scrollWidth', { get: () => 1400 });
  Object.defineProperty(body, 'clientWidth', { get: () => 500 });
  Object.defineProperty(body, 'scrollLeft', { get: () => izquierda, set: (v) => { izquierda = v; dibujar(); } });
  function dibujar() {
    const visibles = izquierda > 0 ? [0, 3, 4] : [0, 1, 2]; // virtualización de columnas
    d.getElementById('cab').innerHTML = visibles.map((c) => `<div class="oj-datagrid-header-cell" data-column-index="${c}">${cols[c]}</div>`).join('');
    d.getElementById('scroller').innerHTML = filas.map((f, r) => visibles.map((c) => `<div class="oj-datagrid-cell" data-row-index="${r}" data-column-index="${c}" ${c === 0 ? 'data-field="aid"' : ''}>${f[c]}</div>`).join('')).join('');
  }
  dibujar();
  const fila = await ODN(dom).siguienteActividad(d, []);
  assert.equal(fila?.id, '24895809', 'salta la Iniciado y la 💯');
  assert.equal(izquierda, 0, 'vuelve a la posición original');
});

test('v3.10 · Oracle · lee Estado y Tipo de Orden en «Detalles de actividad»', () => {
  const dom = boot(`<div><div>Estado</div><div>Completado</div></div><div><div>Tipo de Orden</div><div>Construcción de FAT's</div></div>`, 'https://amx-peru.fs.ocs.oraclecloud.com/');
  const o = ODN(dom);
  assert.equal(o.leerDatoDetalles(dom.window.document, 'Estado'), 'Completado');
  assert.equal(o.leerDatoDetalles(dom.window.document, 'Tipo de Orden'), "Construcción de FAT's");
});
