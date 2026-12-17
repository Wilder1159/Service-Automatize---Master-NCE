// Pruebas de las Etapas 2 a 5 (v3.3.0): acciones en Oracle, acciones en ODN y flujo completo.
// Los fragmentos de Oracle imitan el HTML real visto en capturas (cl-row, data-label Z_full_claro,
// Z_RF_ODN_VMESA, aria-label en el input, etiqueta .title-text).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));

function boot(html, url = 'https://amx-peru.fs.ocs.oraclecloud.com/') {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const datos = {};
  dom.window.chrome = {
    runtime: {
      onMessage: { addListener() {} },
      sendMessage() { return Promise.resolve(); }
    },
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

function casilla(nombre, dataLabel, { aria = true } = {}) {
  return `<div class="cl-row form-element-row row-checkbox writable component_visibility_readwrite has-value">
    <div class="form-element__wrapper form-element__checkbox"><div class="cl-fld-value"><div class="cl-value__checkbox text-field-value">
      <div class="cl-fld-inner"><div class="cl-fld-wrapper">
        <input class="form-item" type="checkbox" ${dataLabel ? `data-label="${dataLabel}"` : ''} ${aria ? `aria-label="${nombre}"` : ''} value="1">
      </div></div></div></div>
      <div class="cl-fld-label"><label class="cl-fld-title__inline-wrapper" aria-label="${nombre}"><span class="title-text">${nombre}</span></label></div>
    </div></div>`;
}
function campo(nombre, control) {
  return `<div class="cl-row form-element-row writable"><div class="form-element__wrapper">
    <div class="cl-fld-label"><label aria-label="${nombre}"><span class="title-text">${nombre}</span></label></div>
    <div class="cl-fld-value">${control}</div></div></div>`;
}

// HTML real de Aprovisionamiento (v3.7.0): input combobox data-label="Z_ODN_APROV" + lista #list_index_2.
const APROV_REAL = (codigo) => `<div class="cl-row form-element-row writable mandatory"><div class="form-element__wrapper form-element__dropdown"><div>
  <div class="form-text-field custom-text-field text-field-value"><div class="form-item form-item__select" role tabindex="-1">
    <input class="form-item dropdown-value" type="text" role="combobox" aria-haspopup="listbox" aria-label="Aprovisionamiento" aria-controls="list_index_2" data-label="Z_ODN_APROV" id="id_index_2" data-value="${codigo}" value="${{ CAPRO: 'Creación + aprovisionamiento', FATOBS: 'FAT Observado', SAPRO: 'Solo aprovisionamiento' }[codigo] || ''}">
    <button type="button" class="icon-buttons icon-buttons__list" id="abrirAprov"></button>
    <div class="dropdown-list" role="listbox" id="list_index_2" hidden>
      <div role="option" class="list-option" data-value="0" title>(vacío)</div>
      <div role="option" class="list-option" data-value="CAPRO" title="Creación + aprovisionamiento">Creación + aprovisionamiento</div>
      <div role="option" class="list-option" data-value="FATOBS" title="FAT Observado">FAT Observado</div>
      <div role="option" class="list-option" data-value="SAPRO" title="Solo aprovisionamiento">Solo aprovisionamiento</div>
    </div></div></div><abbr class="symbol-asterisk">Requerido</abbr></div></div></div>`;

function activarAprovReal(d) {
  const input = d.getElementById('id_index_2');
  if (!input) return;
  d.getElementById('abrirAprov').addEventListener('click', () => { d.getElementById('list_index_2').hidden = false; });
  for (const op of d.querySelectorAll('#list_index_2 .list-option')) {
    op.addEventListener('click', () => {
      input.setAttribute('data-value', op.getAttribute('data-value'));
      input.value = op.getAttribute('data-value') === '0' ? '' : op.textContent;
      d.getElementById('list_index_2').hidden = true;
    });
  }
}

const rfOdn = ({ aprov = 'Creación + aprovisionamiento', casos = '', expansion = false, plano = 'CZSS052-F', nroFat = '4', fotos = true, aprovReal = null } = {}) => `
  <a id="volverDetalles">Detalles de actividad</a>
  <h1>RF - ODN</h1>
  <input data-label="RF_PLANO" value="${plano}" />
  <input data-label="RF_NroFAT" value="${nroFat}" />
  ${campo('Bornes Ocupados', '<input type="text" value="0" />')}
  <section><h3>Borne 01</h3>${fotos ? '<img src="https://amx-peru.fs.ocs.oraclecloud.com/files/b01.jpg" />' : ''}<input data-label="Z_Num_Cintillo_01" value="" /></section>
  <section><h3>Borne 07</h3>${fotos ? '<img src="https://amx-peru.fs.ocs.oraclecloud.com/files/b07.jpg" />' : ''}<input data-label="Z_Num_Cintillo_07" value="${fotos ? '7783011' : ''}" /></section>
  <section><h3>Borne 08</h3><input data-label="Z_Num_Cintillo_08" value="" /></section>
  ${aprovReal != null ? APROV_REAL(aprovReal) : campo('Aprovisionamiento', `<span class="val">${aprov}</span>`)}
  ${campo('Casos FAT', `<span class="val">${casos}</span>`)}
  ${casilla('Expansión', 'Z_5')}
  ${casilla('Registro ODN', null, { aria: false })}
  ${casilla('Verificador de Mesa ODN', 'Z_RF_ODN_VMESA')}
  ${campo('Observaciones Asesor', '<textarea></textarea>')}
  <div class="pie"><button id="cancelar">Cancelar</button><button id="ok">OK</button></div>`;
const RF_ODN = rfOdn();

const DETALLES = `
  <h1>Detalles de actividad</h1>
  <div class="toolbar"><div class="toolbar-item" data-ofsc-id="rf_ODN" id="barraRf"><button>RF - ODN</button></div></div>
  <h2>Datos de la actividad</h2>
  <div><div>ID de actividad</div><div>24044101</div></div>
  ${casilla('Full Claro', 'Z_full_claro')}
  ${casilla('Revisión Overlap', null)}
  <button id="mas" data-ofsc-id="toolbar-button-more" aria-label="Acciones">⋯</button>
  <ul id="menu" hidden><li id="opInventario">Inventario</li><li id="opRf">RF - ODN</li></ul>
  <div class="pie"><button id="cancelarDet">Cancelar</button><button id="okDet">OK</button></div>`;

function nombreFecha(fecha) {
  const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  return `${dias[fecha.getDay()]}, ${meses[fecha.getMonth()]} ${fecha.getDate()}. °, ${fecha.getFullYear()}`;
}

// Oracle simulado con tres pantallas y el diálogo «¿Guardar los cambios?».
// v3.3.0: consola con barras Gantt reales (.toaGantt-tb[aid]), botón reloj, flechas Anterior/Siguiente
// y el enlace del menú lateral «Consola de despacho» (a.global-navigation-item--activities).
function oracleSimulado(inicio = 'rfodn', opciones = {}) {
  const dom = boot(`
    <nav><a class="global-navigation-item global-navigation-item--activities" title="Consola de despacho" id="menuConsola">Consola de despacho</a></nav>
    <div id="consola" ${inicio === 'consola' ? '' : 'hidden'}>
      <button data-ofsc-id="dc__top_panel__page_selector__time__btn" id="reloj" aria-label="Vista de tiempo">🕒</button>
      <div class="barra"><button id="prev" title="Anterior">‹</button><span id="fecha"></span><button id="next" title="Siguiente">›</button></div>
      <div class="gantt">
        <div role="button" class="toaGantt-tb" aid="24044017" data-activity-status="started" aria-label="started regular Construcción de FAT's activity">Construcción de FAT's</div>
        <div role="button" class="toaGantt-tb" aid="24044000" data-activity-status="complete" aria-label="complete regular 💯Construcción de FAT's activity">💯Construcción de FAT's</div>
        <div role="button" class="toaGantt-tb" aid="24044050" data-activity-status="complete" aria-label="complete regular ⭕Construcción de FAT's activity">⭕Construcción de FAT's</div>
        <div role="button" class="toaGantt-tb" aid="24044101" id="abrir" data-activity-status="complete" aria-label="complete regular Construcción de FAT's activity">Construcción de FAT's</div>
      </div>
    </div>
    <div id="detalles" ${inicio === 'detalles' ? '' : 'hidden'}>${DETALLES}</div>
    <div id="rfodn" ${inicio === 'rfodn' ? '' : 'hidden'}>${rfOdn(opciones)}</div>
    <div id="dlg" hidden><div>¿Guardar los cambios?</div><p>Los cambios no se han enviado.</p><button id="descartar">Descartar</button><button id="guardar">Guardar</button></div>
  `);
  const d = dom.window.document;
  const $ = (id) => d.getElementById(id);
  const ver = (id) => { for (const p of ['consola', 'detalles', 'rfodn']) $(p).hidden = p !== id; };
  const registro = { ok: 0, okDetalles: 0, guardar: 0, descartar: 0, reloj: 0, abiertas: [] };
  activarAprovReal(d);
  let destino = null;
  let fecha = new Date();
  fecha.setDate(fecha.getDate() - 2);
  $('fecha').textContent = nombreFecha(fecha);
  $('prev').addEventListener('click', () => { fecha.setDate(fecha.getDate() - 1); $('fecha').textContent = nombreFecha(fecha); });
  $('next').addEventListener('click', () => { fecha.setDate(fecha.getDate() + 1); $('fecha').textContent = nombreFecha(fecha); });
  for (const b of d.querySelectorAll('.toaGantt-tb')) b.addEventListener('click', () => { registro.abiertas.push(b.getAttribute('aid')); ver('detalles'); });
  $('reloj').addEventListener('click', () => { registro.reloj += 1; });
  $('barraRf').querySelector('button').addEventListener('click', () => { destino = 'rfodn'; $('dlg').hidden = false; });
  $('mas').addEventListener('click', () => { $('menu').hidden = !$('menu').hidden; });
  $('opRf').addEventListener('click', () => { $('menu').hidden = true; destino = 'rfodn'; $('dlg').hidden = false; });
  $('menuConsola').addEventListener('click', () => { destino = 'consola'; $('dlg').hidden = false; });
  $('volverDetalles').addEventListener('click', () => ver('detalles'));
  // Sin destino (diálogo que sale al marcar Full Claro), se queda en la pantalla actual.
  $('guardar').addEventListener('click', () => { registro.guardar += 1; $('dlg').hidden = true; if (destino) ver(destino); destino = null; });
  $('descartar').addEventListener('click', () => { registro.descartar += 1; $('dlg').hidden = true; if (destino) ver(destino); destino = null; });
  $('ok').addEventListener('click', () => { registro.ok += 1; ver('detalles'); });
  $('okDet').addEventListener('click', () => { registro.okDetalles += 1; ver('consola'); }); // OK de Detalles guarda y vuelve a la consola
  return { dom, d, $, registro, fechaActual: () => fecha };
}

function odnSimulado(dom, respuestas) {
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.type !== 'ODN_ACCION') return undefined;
    return respuestas[m.accion] ?? { ok: false, error: 'sin simular' };
  };
  return pedidos;
}

async function pulsar(dom, accion, timeout = 6000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const b = ODN(dom).panelShadow?.querySelector(`#flujoBox [data-accion="${accion}"]`);
    if (b) { b.click(); await sleep(30); return; }
    await sleep(40);
  }
  const caja = ODN(dom).panelShadow?.getElementById('flujoBox');
  throw new Error(`No apareció el botón «${accion}». Panel: ${caja?.textContent?.replace(/\s+/g, ' ').slice(0, 300)}`);
}

async function esperarFin(dom, timeout = 12000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const caja = ODN(dom).panelShadow?.getElementById('flujoBox');
    if (/Revisión terminada/.test(caja?.textContent || '')) return caja.textContent;
    await sleep(50);
  }
  throw new Error('El flujo no terminó.');
}

// ─────────────── Oracle ───────────────

test('Oracle · encuentra casillas por data-label, aria-label y etiqueta, y las marca', async () => {
  const { dom, d } = oracleSimulado('rfodn');
  const o = ODN(dom);
  assert.equal(o.buscarCasilla(d, 'verificadorMesa').getAttribute('data-label'), 'Z_RF_ODN_VMESA');
  assert.ok(o.buscarCasilla(d, 'registroOdn'), 'Registro ODN se encuentra por su etiqueta visible');
  assert.equal(o.buscarCasilla(d, 'fullClaro').getAttribute('data-label'), 'Z_full_claro');
  const r = await o.marcarCasilla(d, 'registroOdn', true);
  assert.equal(r.ok, true);
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'registroOdn')), true);
  assert.equal((await o.marcarCasilla(d, 'registroOdn', false)).ok, true);
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'registroOdn')), false);
  assert.equal(o.pantallaOracle(d), 'rfodn');
});

test('Oracle · escribe Observaciones Asesor, Bornes Ocupados y sobrescribe cintillos', () => {
  const { dom, d } = oracleSimulado('rfodn');
  const o = ODN(dom);
  assert.equal(o.escribirCampo(d, 'observacionesAsesor', 'FAT sin imagen IA.').ok, true);
  assert.equal(d.querySelector('textarea').value, 'FAT sin imagen IA.');
  assert.equal(o.escribirCampo(d, 'bornesOcupados', '2').ok, true);
  const w = o.escribirCintillos(d, [{ port: 1, value: '7783011' }, { port: 7, value: '7378321' }]);
  assert.equal(w.ok, true);
  assert.equal(d.querySelector('[data-label="Z_Num_Cintillo_07"]').value, '7378321');
});

test('Oracle · fecha de la consola, barras Gantt (omite 💯/⭕/iniciadas), barra RF - ODN y diálogo Guardar', async () => {
  const { dom, d, registro } = oracleSimulado('consola');
  const o = ODN(dom);
  assert.equal(o.pantallaOracle(d), 'consola');
  const fecha = o.leerFecha({ innerText: 'Sábado, Octubre 24. °, 2026' });
  assert.equal(fecha.getMonth(), 9);
  assert.equal(fecha.getDate(), 24);
  const f = await o.ponerFechaHoy(d);
  assert.equal(f.ok, true, f.error);
  const fila = await o.siguienteActividad(d, []);
  assert.equal(fila.id, '24044101');
  assert.equal(await o.siguienteActividad(d, ['24044101']), null, '💯, ⭕ e iniciadas no se abren');
  assert.equal((await o.abrirActividad(d, fila)).ok, true);
  assert.equal(o.pantallaOracle(d), 'detalles');
  assert.equal(o.leerIdActividad(d), '24044101');
  const rf = await o.abrirRfOdn(d);
  assert.equal(rf.ok, true, rf.error);
  assert.equal(registro.guardar, 1);
  assert.equal(o.pantallaOracle(d), 'rfodn');
});

// ─────────────── ODN ───────────────

const FAT_ABIERTO = `
  <div class="crumb">Passive Device &gt; 2114260912BAN7002475</div>
  <div class="cab"><span class="t">Basic Infomation</span><span class="icon-edit" title=""></span></div>
  <div class="info"><div class="lbl">Device Name:</div><div class="val" id="nombre">PLANO CZSS052-F [01,85,01](04)</div></div>
  <a id="diagrama">View Installation Diagram&gt;&gt;</a>
  <table id="ports"><thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
    <tbody><tr><td>1</td><td>7783011</td></tr><tr><td>7</td><td>7378321</td></tr></tbody></table>`;

test('ODN · lee el FAT abierto, abre el diagrama y corrige el nombre en Modify', async () => {
  const dom = boot(FAT_ABIERTO, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  const o = ODN(dom);
  let diagrama = 0;
  d.getElementById('diagrama').addEventListener('click', () => { diagrama += 1; });
  d.querySelector('.icon-edit').addEventListener('click', () => {
    const dlg = d.createElement('div');
    dlg.id = 'modify';
    dlg.innerHTML = '<div class="titulo">Modify</div><label>* Name</label><input id="name" value="PLANO CZSS052-F [01,85,01](04)"><button id="cancel">Cancel</button><button id="okm">OK</button>';
    d.body.appendChild(dlg);
    d.getElementById('okm').addEventListener('click', () => {
      d.getElementById('nombre').textContent = d.getElementById('name').value;
      dlg.remove();
    });
  });
  const leido = await o.leerFatAbierto(d);
  assert.equal(leido.ok, true);
  assert.equal(leido.deviceName, 'PLANO CZSS052-F [01,85,01](04)');
  assert.equal(JSON.stringify(leido.puertos.map((p) => [p.port, p.ont])), JSON.stringify([[1, '7783011'], [7, '7378321']]));
  assert.equal((await o.abrirDiagrama(d)).ok, true);
  assert.equal(diagrama, 1);
  const r = await o.corregirNombre(d, 'CZSS052-F/FAT[01,85,01](04)');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.nombreFinal, 'CZSS052-F/FAT[01,85,01](04)');
});

test('v3.11.1 · ODN · Resource Map: elige «Device Name», escribe el plano, elige la sugerencia del FAT y deja al usuario ubicarlo', async () => {
  const dom = boot(`
    <span class="_22UGaVst6Qh0ozpI4eUcAv" title="Resource Map">Resource Map</span>
    <div id="mapa" hidden>
      <div class="busqueda"><span id="tipo">ONU Alias</span><input id="q" type="text" /></div>
      <div id="ev_slt_10000_pop" class="ev_popup_bottom" hidden><div class="ev_popup_container">
        <span title="Device Name" class="ev_popup_option" role="option">Device Name</span>
        <span title="ONU Alias" class="ev_popup_option" role="option">ONU Alias</span>
      </div></div>
      <ul id="resultados" class="ev_popup search-result"></ul>
    </div>
    <div id="detalle" hidden>${FAT_ABIERTO}</div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  d.querySelector('[title="Resource Map"]').addEventListener('click', () => { d.getElementById('mapa').hidden = false; });
  d.getElementById('tipo').addEventListener('click', () => { d.getElementById('ev_slt_10000_pop').hidden = false; });
  d.querySelector('.ev_popup_option[title="Device Name"]').addEventListener('click', () => {
    d.getElementById('tipo').textContent = 'Device Name';
    d.getElementById('ev_slt_10000_pop').hidden = true;
  });
  d.getElementById('q').addEventListener('input', () => {
    if (d.getElementById('tipo').textContent !== 'Device Name') return;
    d.getElementById('resultados').innerHTML = '<li id="res">CZSS052-F/FAT[01,85,01](04)</li>';
    d.getElementById('res').addEventListener('click', () => { d.getElementById('detalle').hidden = false; });
  });
  const r = await ODN(dom).buscarEnResourceMap(d, 'CZSS052-F', '4', 30);
  assert.equal(d.getElementById('tipo').textContent, 'Device Name');
  assert.equal(d.getElementById('q').value, 'CZSS052-F');
  assert.equal(r.esperaMapa, true, 'queda a cargo del usuario ubicarlo (supervisión)');
  assert.equal(r.elegido, true, 'v3.11.1: hizo clic en la sugerencia del FAT');
  assert.equal(r.nombreMapa, 'CZSS052-F/FAT[01,85,01](04)');
});

// ─────────────── Flujo completo ───────────────

const RESPUESTAS_ODN = {
  BUSCAR_FAT: { ok: true, deviceName: 'CZSS052-F/FAT[01,85,01](04)', puertos: [{ port: 1, ont: '7783011' }, { port: 7, ont: '07378321' }] },
  ABRIR_DIAGRAMA: { ok: true }
};

test('Flujo · actividad CONFORME: pega cintillos de ODN, marca casillas, OK y Guardar', async () => {
  const { dom, d, $, registro } = oracleSimulado('rfodn');
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(pedidos.filter((p) => p.type === 'ODN_ACCION').map((p) => p.accion).join(','), 'BUSCAR_FAT,LEER_REGION,ABRIR_DIAGRAMA'); // v3.6.0: revisa la Region
  assert.equal(d.querySelector('[data-label="Z_Num_Cintillo_01"]').value, '7783011');
  assert.equal(d.querySelector('[data-label="Z_Num_Cintillo_07"]').value, '7378321', 'ODN manda y sin 0 inicial');
  assert.equal(d.querySelector('[data-label="Z_Num_Cintillo_08"]').value, '', 'borne sin foto no se toca');
  assert.equal($('rfodn').querySelector('input[type="text"]').value, '2', 'Bornes Ocupados = puertos ODN');
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'registroOdn')), true);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'verificadorMesa')), true);
  assert.equal(registro.ok, 1);
  assert.equal(registro.okDetalles, 1, 'sale de Detalles con su OK');
  assert.equal(registro.guardar, 0, 'sin «¿Guardar los cambios?» al volver');
  assert.equal($('consola').hidden, false);
  const bitacora = dom.almacen.odnBitacora;
  assert.equal(bitacora.at(-1).resultado, 'conforme');
});

test('Flujo · actividad OBSERVADA (sin IA): solo Verificador, observación y Revisión Overlap', async () => {
  const { dom, d, $, registro } = oracleSimulado('rfodn');
  odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'no');
  await pulsar(dom, 'escribir');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal($('rfodn').querySelector('textarea').value, 'FAT sin imagen IA.');
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'registroOdn')), false);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'verificadorMesa')), true);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'revisionOverlap')), true);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'fullClaro')), false, 'v3.10: observado → Full Claro sin marcar');
  assert.equal(registro.ok, 1);
  assert.equal(registro.okDetalles, 1, 'sale de Detalles con su OK');
  assert.equal(registro.guardar, 0, 'sin «¿Guardar los cambios?» al volver');
  assert.equal(dom.almacen.odnBitacora.at(-1).observacion, 'FAT sin imagen IA.');
});

test('Flujo · si no encuentra un elemento, pide hacerlo a mano y lo registra en Diagnóstico', async () => {
  const { dom, d } = oracleSimulado('rfodn');
  odnSimulado(dom, RESPUESTAS_ODN);
  d.querySelector('[data-label="Z_RF_ODN_VMESA"]').closest('.cl-row').remove();
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'si');
  await pulsar(dom, 'continuar'); // "Necesito tu ayuda": Verificador no existe
  await pulsar(dom, 'detener');
  await esperarFin(dom);
  await fin;
  const diag = await ODN(dom).leerDiagnostico();
  assert.ok(diag.some((r) => r.codigo === 'E-FLU-07'), JSON.stringify(diag.map((r) => r.codigo)));
});

test('Flujo · modo continuo: fecha de hoy, abre la actividad, Full Claro, RF - ODN y termina la lista', async () => {
  const { dom, d, $, registro, fechaActual } = oracleSimulado('consola');
  odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('continua');
  await pulsar(dom, 'si', 15000);
  await pulsar(dom, 'aceptar');
  const texto = await esperarFin(dom, 20000);
  await fin;
  assert.match(texto, /No hay más actividades/);
  const hoy = new Date();
  assert.equal(fechaActual().getDate(), hoy.getDate());
  assert.equal(ODN(dom).estaMarcada(d.querySelector('[data-label="Z_full_claro"]')), true);
  assert.equal(registro.ok, 1);
  assert.equal(registro.guardar, 1, 'Guardar solo al abrir RF - ODN');
  assert.equal(registro.okDetalles, 1, 'vuelve a la consola con el OK de Detalles');
  assert.equal(JSON.stringify(dom.almacen.odnFlujo.procesadas), JSON.stringify(['24044101']));
});

test('Flujo · nombre fuera de nomenclatura: propone y corrige en ODN (Modify) antes de seguir', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = odnSimulado(dom, {
    ...RESPUESTAS_ODN,
    BUSCAR_FAT: { ...RESPUESTAS_ODN.BUSCAR_FAT, deviceName: 'PLANO CZSS052-F [01,85,01](04)' },
    LEER_REGION: { ok: true, region: 'CZSS052-F' },
    MODIFICAR_FAT: { ok: true, nombreFinal: 'CZSS052-F/FAT[01,85,01](04)' }
  });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'corregir');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  const correccion = pedidos.find((p) => p.accion === 'MODIFICAR_FAT'); // v3.7.0: Name y Region en una sola pasada
  assert.equal(correccion.datos.nombre, 'CZSS052-F/FAT[01,85,01](04)');
  assert.equal(correccion.datos.region, 'CZSS052-F');
  assert.equal(registro.ok, 1);
  assert.equal(dom.almacen.odnBitacora.at(-1).resultado, 'conforme');
});

test('Flujo · FAT no encontrado: el usuario lo abre a mano y se lee el FAT abierto', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = odnSimulado(dom, {
    ...RESPUESTAS_ODN,
    BUSCAR_FAT: { ok: false, stage: 'device', error: 'No encontré el FAT 4.' },
    LEER_FAT_ABIERTO: RESPUESTAS_ODN.BUSCAR_FAT
  });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'abierto');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.ok(pedidos.some((p) => p.accion === 'LEER_FAT_ABIERTO'));
  assert.equal(registro.ok, 1);
});

test('v3.10 · Flujo · cantidad distinta YA NO observa: Bornes Ocupados = ODN y queda conforme', async () => {
  const { dom, d, $ } = oracleSimulado('rfodn');
  odnSimulado(dom, {
    ...RESPUESTAS_ODN,
    BUSCAR_FAT: { ...RESPUESTAS_ODN.BUSCAR_FAT, puertos: [{ port: 1, ont: '7783011' }, { port: 7, ont: '7378321' }, { port: 3, ont: '8076241' }] }
  });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal($('rfodn').querySelector('textarea').value, '', 'sin observación');
  assert.equal($('rfodn').querySelector('input[type="text"]').value, '3', 'Bornes Ocupados según ODN');
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'registroOdn')), true, 'conforme');
});

test('v3.10 · Flujo · TOA con fotos y ODN sin registros: pausa y pregunta; «Observar» → observado', async () => {
  const { dom, d, $ } = oracleSimulado('rfodn');
  odnSimulado(dom, { ...RESPUESTAS_ODN, BUSCAR_FAT: { ...RESPUESTAS_ODN.BUSCAR_FAT, puertos: [] } });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'observar');
  await pulsar(dom, 'si');
  await pulsar(dom, 'escribir');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal($('rfodn').querySelector('textarea').value, 'Cantidad de bornes con foto no coincide con ODN.');
  assert.equal($('rfodn').querySelector('input[type="text"]').value, '0', 'Bornes Ocupados = 0 (ODN)');
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'fullClaro')), false, 'observado → sin Full Claro');
});

// ─────────────── v3.3.0: reglas nuevas y HTML exacto ───────────────

test('v3.3 · Oracle · si «RF - ODN» no cabe en la barra, usa el menú ⋯ (Acciones)', async () => {
  const { dom, d, $ } = oracleSimulado('detalles');
  $('barraRf').classList.add('does-not-fit');
  $('barraRf').setAttribute('aria-hidden', 'true');
  const r = await ODN(dom).abrirRfOdn(d);
  assert.equal(r.ok, true, r.error);
  assert.equal(ODN(dom).pantallaOracle(d), 'rfodn');
});

test('v3.4 · Oracle · volver a la consola con el OK de Detalles (sin «¿Guardar?») y refrescar con el reloj', async () => {
  const { dom, d, registro } = oracleSimulado('detalles');
  const r = await ODN(dom).volverAConsola(d, true);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.via, 'ok-detalles');
  assert.equal(ODN(dom).pantallaOracle(d), 'consola');
  assert.equal(registro.okDetalles, 1);
  assert.equal(registro.guardar, 0, 'no pasa por el diálogo Guardar');
  assert.equal(registro.reloj, 1, 'pulsa el reloj para refrescar');
});

test('v3.4 · Oracle · «Saltar actividad» (descartar) sigue usando el menú lateral', async () => {
  const { dom, d, registro } = oracleSimulado('detalles');
  const r = await ODN(dom).volverAConsola(d, false);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.via, 'menu-lateral');
  assert.equal(registro.descartar, 1);
  assert.equal(registro.okDetalles, 0);
});

test('v3.3 · Nomenclatura · acepta «EXP» al final y lo conserva en la propuesta', () => {
  const dom = boot('');
  const o = ODN(dom);
  const ok = o.revisarNombreFat('LBOL012-F/FAT[01,33,01](10)EXP', 'LBOL012-F', '10');
  assert.equal(ok.valido, true);
  assert.equal(ok.expansion, true);
  const mal = o.revisarNombreFat('LBOL012-F/FAT[01,33,01](1)EXP', 'LBOL012-F', '10');
  assert.equal(mal.propuesta, 'LBOL012-F/FAT[01,33,01](10)EXP');
  assert.equal(o.revisarNombreFat('LBOL012-F/FAT[01,33,01](10)', 'LBOL012-F', '10').expansion, false);
});

test('v3.3 · Flujo · FAT Observado con Caso FAT: sin ODN, Registro + Verificador, OK y sin Overlap', async () => {
  const { dom, d, registro } = oracleSimulado('rfodn', { aprov: 'FAT Observado', casos: 'FAT SIN QR' });
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(pedidos.filter((p) => p.type === 'ODN_ACCION').length, 0, 'no busca en ODN');
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'registroOdn')), true);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'verificadorMesa')), true);
  assert.equal(ODN(dom).estaMarcada(ODN(dom).buscarCasilla(d, 'revisionOverlap')), false, 'sin Revisión Overlap');
  assert.equal(registro.ok, 1);
  assert.equal(dom.almacen.odnBitacora.at(-1).resultado, 'fat-observado');
  assert.match(dom.almacen.odnBitacora.at(-1).observacion, /FAT SIN QR/);
});

test('v3.3 · Flujo · FAT Observado con Casos FAT vacío: pausa hasta la conformidad', async () => {
  const { dom, registro } = oracleSimulado('rfodn', { aprov: 'FAT Observado', casos: '' });
  odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'continuar');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(registro.ok, 1);
  assert.ok((await ODN(dom).leerDiagnostico()).some((r) => r.codigo === 'E-FLU-15'));
});

test('v3.3 · Flujo · Expansión no coincide: alerta, pausa y vuelve a verificar tras «Ya lo corregí»', async () => {
  const { dom, d, registro } = oracleSimulado('rfodn');
  const exp = { ...RESPUESTAS_ODN.BUSCAR_FAT, deviceName: 'CZSS052-F/FAT[01,85,01](04)EXP' };
  const pedidos = odnSimulado(dom, { ...RESPUESTAS_ODN, BUSCAR_FAT: exp, LEER_FAT_ABIERTO: exp });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'corregido'); // aún sin marcar → vuelve a avisar
  await pulsar(dom, 'corregido');
  await ODN(dom).marcarCasilla(d, 'expansion', true);
  await pulsar(dom, 'corregido');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.ok(pedidos.filter((p) => p.accion === 'LEER_FAT_ABIERTO').length >= 2, 'relee el nombre en ODN');
  assert.ok((await ODN(dom).leerDiagnostico()).some((r) => r.codigo === 'E-FLU-14'));
  assert.equal(registro.ok, 1);
});

test('v3.3 · Flujo · «Detener» corta al instante y dice la actividad y el paso', async () => {
  const { dom, registro } = oracleSimulado('detalles');
  dom.window.chrome.runtime.sendMessage = () => new Promise(() => {}); // ODN nunca responde
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await sleep(1500);
  const t0 = Date.now();
  await pulsar(dom, 'detener');
  const texto = await esperarFin(dom, 3000);
  await fin;
  assert.ok(Date.now() - t0 < 1500, 'se detiene sin esperar a ODN');
  assert.match(texto, /Detenido en la actividad 24044101, paso «odn-buscar»/);
  assert.equal(registro.ok, 0);
  await sleep(300);
  const diag = await ODN(dom).leerDiagnostico();
  assert.ok(diag.some((r) => r.codigo === 'E-FLU-16' && /24044101/.test(JSON.stringify(r.detalle))), JSON.stringify(diag.map((r) => [r.codigo, r.detalle])));
});

// ── ODN con el HTML exacto de iMaster NCE ──

test('v3.3 · ODN · Modify exacto (div.edit → .ev_Dialog) y OK de la ventana de confirmación', async () => {
  const dom = boot(`<div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div>
    <div class="info"><div class="lbl">Device Name:</div><div class="val" id="nombre">CZSS052-F/FAT[01,85,01](4)</div></div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  let confirmado = 0;
  d.querySelector('.edit').addEventListener('click', () => {
    const dlg = d.createElement('div');
    dlg.className = 'ev_Dialog';
    dlg.innerHTML = '<span title="Modify">Modify</span><input id="name" value="CZSS052-F/FAT[01,85,01](4)"><input value="x"><button>Cancel</button><button id="okm">OK</button>';
    d.body.appendChild(dlg);
    d.getElementById('okm').addEventListener('click', () => {
      d.getElementById('nombre').textContent = d.getElementById('name').value;
      dlg.remove();
      const conf = d.createElement('div');
      conf.className = 'ev_Dialog';
      conf.innerHTML = '<span>Information</span><p>Operation succeeded.</p><button id="okc">OK</button>';
      d.body.appendChild(conf);
      d.getElementById('okc').addEventListener('click', () => { confirmado += 1; conf.remove(); });
    });
  });
  const r = await ODN(dom).corregirNombre(d, 'CZSS052-F/FAT[01,85,01](04)');
  assert.equal(r.ok, true, r.error);
  assert.equal(confirmado, 1, 'pulsa OK en la ventana de confirmación');
  assert.equal(r.nombreFinal, 'CZSS052-F/FAT[01,85,01](04)');
});

test('v3.3 · ODN · Modify: si la confirmación es un error, se informa su texto', async () => {
  const dom = boot(`<div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  d.querySelector('.edit').addEventListener('click', () => {
    const dlg = d.createElement('div');
    dlg.className = 'ev_Dialog';
    dlg.innerHTML = '<span title="Modify">Modify</span><input id="name" value="X"><button>Cancel</button><button id="okm">OK</button>';
    d.body.appendChild(dlg);
    d.getElementById('okm').addEventListener('click', () => {
      dlg.remove();
      const conf = d.createElement('div');
      conf.className = 'ev_Dialog';
      conf.innerHTML = '<span>Error</span><p>The device name already exists.</p><button>OK</button>';
      d.body.appendChild(conf);
      conf.querySelector('button').addEventListener('click', () => conf.remove());
    });
  });
  const r = await ODN(dom).corregirNombre(d, 'CZSS052-F/FAT[01,85,01](04)');
  assert.equal(r.ok, false);
  assert.match(r.error, /already exists/);
});

test('v3.3 · ODN · si quedó en el detalle del FAT, vuelve con «Passive Device»', async () => {
  const dom = boot(`<div id="det" class="resourcedetailpage"><div class="crumbs"><a id="pd">Passive Device</a> &gt; <span>FAT</span></div>
    <div class="visualdetailtitle"><span>Basic Infomation</span></div></div><div id="lista" hidden>árbol</div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  d.getElementById('pd').addEventListener('click', () => { d.getElementById('det').remove(); d.getElementById('lista').hidden = false; });
  const r = await ODN(dom).volverAPassiveDevice(d);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.cambio, true);
  assert.equal((await ODN(dom).volverAPassiveDevice(d)).cambio, false, 'si ya está en la lista no hace nada');
});

test('v3.3 · ODN · Resource Map exacto: OK al Warning, Device Name, caja ev_searchInput y resultado', async () => {
  const dom = boot(`
    <a href="#/resource/resourceShow"><span title="Resource Map">Resource Map</span></a>
    <div id="mapa" hidden>
      <span class="ev_select search-select" title="ONU Alias" id="tipo">ONU Alias</span>
      <div class="ev_popup_container" id="pop" hidden><span title="Device Name" class="ev_popup_option" role="option">Device Name</span></div>
      <span class="ev_searchInput"><input class="ev_searchInput search-input" placeholder="Enter a device name." id="q"><span class="ev_searchInput_search" id="lupa"></span></span>
      <div id="ev_popup_10000" class="ev_popup search-result"></div>
    </div>
    <div id="detalle" hidden>${FAT_ABIERTO}</div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  let avisoCerrado = 0;
  let lupa = 0;
  d.querySelector('[title="Resource Map"]').addEventListener('click', () => {
    d.getElementById('mapa').hidden = false;
    const w = d.createElement('div');
    w.className = 'ev_Dialog';
    w.innerHTML = '<span>Warning</span><p>Requesting map resources timed out.</p><button>OK</button>';
    d.body.appendChild(w);
    w.querySelector('button').addEventListener('click', () => { avisoCerrado += 1; w.remove(); });
  });
  d.getElementById('tipo').addEventListener('click', () => { d.getElementById('pop').hidden = false; });
  d.querySelector('.ev_popup_option').addEventListener('click', () => {
    const t = d.getElementById('tipo'); t.textContent = 'Device Name'; t.setAttribute('title', 'Device Name'); d.getElementById('pop').hidden = true;
  });
  d.getElementById('lupa').addEventListener('click', () => {
    lupa += 1;
    if (d.getElementById('q').value !== 'CZSS052-F') return;
    d.getElementById('ev_popup_10000').innerHTML = '<li id="res">CZSS052-F/FAT[01,85,01](04)</li>';
    d.getElementById('res').addEventListener('click', () => { d.getElementById('detalle').hidden = false; });
  });
  const r = await ODN(dom).buscarEnResourceMap(d, 'CZSS052-F', '4', 30);
  assert.equal(avisoCerrado, 1, 'cierra el Warning');
  assert.equal(d.getElementById('q').value, 'CZSS052-F');
  assert.equal(lupa >= 1, true, 'v3.11.1: si no sale la lista, pulsa la lupa');
  assert.equal(r.esperaMapa, true, 'queda a cargo del usuario ubicarlo');
  assert.equal(r.elegido, true, 'eligió la sugerencia');
  assert.equal(d.getElementById('detalle').hidden, false, 'hizo clic en la sugerencia');
});

// v3.11.1: el Filter por plano usa la MISMA secuencia que ya funciona con el SN (HTML real de ODN):
// Clear (si hay búsqueda previa) → Filter → «Device Name» en azul → pegar → OK de la caja → OK de ARRIBA.
function odnConFiltro({ busquedaPrevia = false, okArribaAplica = true } = {}) {
  const gris = 'color: rgb(51, 51, 51);';
  const azul = 'color: rgb(27, 138, 219);';
  const dom = boot(`
    <div><ul class="search-selected"><li id="filtro"><img class="filter-icon"><p>Filter</p></li>
      <li id="arriba" style="visibility: ${busquedaPrevia ? 'visible' : 'hidden'};"><button id="ev_bt_1001" class="ev_button default" type="button"><span class="ev_button_text">Clear</span></button><button id="ev_bt_1002" class="ev_button primary" type="button"><span class="ev_button_text">OK</span></button></li></ul>
    <ul class="search-area" id="area" style="display: none;">
      <ul class="search-area"><li class="search-style">
        <ul class="search-input">
          <li id="tDn"><p style="${gris}">Device Name</p><span><svg></svg></span></li>
          <li id="tSn"><p style="${azul}">Device SN</p><span><svg></svg></span></li>
        </ul></li>
        <li><li><div class="ev_textField"><input id="ev_tf_10000_input" type="search" class="ev_input ev_textField_input" value="${busquedaPrevia ? 'VIEJO' : ''}"></div>
          <button id="ev_bt_1003" class="ev_button primary input-after-button" type="button"><span class="ev_button_text">OK</span></button></li></li>
      </ul></ul></div>
    <table id="tabla"><tbody><tr><td>OTRO001-F/FAT[01,01,01](01)</td></tr></tbody></table>
    <div><span id="total">Total records: 500</span></div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  const log = [];
  const $ = (id) => d.getElementById(id);
  const elegir = (id) => { for (const li of d.querySelectorAll('ul.search-input > li')) li.querySelector('p').setAttribute('style', li.id === id ? azul : gris); };
  $('filtro').addEventListener('click', () => { log.push('filter'); $('area').style.display = 'block'; });
  $('ev_bt_1001').addEventListener('click', () => { log.push('clear'); $('ev_tf_10000_input').value = ''; elegir('tSn'); $('arriba').style.visibility = 'hidden'; $('area').style.display = 'none'; });
  $('tDn').querySelector('p').addEventListener('click', () => { log.push('device-name'); elegir('tDn'); });
  $('ev_bt_1003').addEventListener('click', () => {
    log.push(`ok-caja:${$('ev_tf_10000_input').value}:${$('tDn').querySelector('p').getAttribute('style') === azul ? 'dn' : 'otro'}`);
    $('arriba').style.visibility = 'visible';
  });
  $('ev_bt_1002').addEventListener('click', () => {
    log.push('ok-arriba');
    if (!okArribaAplica) return;
    $('tabla').querySelector('tbody').innerHTML = '<tr><td>CZSS052-F/FAT[01,85,01](02)</td></tr><tr><td id="fat">CZSS052-F/FAT[01,85,01](04)</td></tr>';
    $('total').textContent = 'Total records: 2';
  });
  return { dom, d, log };
}

test('v3.11.1 · ODN · Filter por plano: Device Name en azul → OK de la caja → OK de ARRIBA → encuentra el FAT', async () => {
  const { dom, d, log } = odnConFiltro();
  const r = await ODN(dom).buscarPorFiltro(d, 'CZSS052-F', '4', 30);
  assert.ok(r.device, r.error);
  assert.equal(r.device.element.id, 'fat');
  assert.deepEqual(log, ['filter', 'device-name', 'ok-caja:CZSS052-F:dn', 'ok-arriba'], 'pulsa también el OK de arriba');
  assert.match(r.via, /^Filter/);
});

test('v3.11.1 · ODN · Filter por plano con búsqueda anterior: Clear primero', async () => {
  const { dom, d, log } = odnConFiltro({ busquedaPrevia: true });
  const r = await ODN(dom).buscarPorFiltro(d, 'CZSS052-F', '4', 30);
  assert.ok(r.device, r.error);
  assert.equal(log[0], 'clear');
  assert.ok(log.includes('ok-arriba'));
});

test('v3.11.1 · ODN · Filter por plano: si Total records no cambia, reintenta una vez y avisa que no se aplicó', async () => {
  const { dom, d, log } = odnConFiltro({ okArribaAplica: false });
  const r = await ODN(dom).buscarPorFiltro(d, 'CZSS052-F', '4', 30);
  assert.equal(r.device, undefined);
  assert.match(r.error, /no se aplicó/);
  assert.equal(log.filter((x) => x === 'ok-arriba').length, 2, 'un intento y un reintento');
});


// ─────────────── v3.4.0 ───────────────

test('v3.4 · Nombre · el FAT 2 es el (02) final, no un «02» dentro de los corchetes', () => {
  const o = ODN(boot(''));
  assert.equal(o.extractDeviceName('LMBV008-S/FAT[01,02,02](107)', 'LMBV008-S', '2'), null);
  assert.equal(o.extractDeviceName('LMBV008-S/FAT[01,02,02][01,01,02](02)', 'LMBV008-S', '2'), 'LMBV008-S/FAT[01,02,02][01,01,02](02)');
});

test('v3.4 · Nombre · regla del 90 %: acepta un plano mal escrito con el mismo número y rechaza otro número', () => {
  const o = ODN(boot(''));
  assert.equal(o.extractDeviceName('0SMRJ008-F/FAT[01,37,01](04)', 'SMRJ008-F', '4'), '0SMRJ008-F/FAT[01,37,01](04)');
  // v3.11.1: falta un número en el plano (LMBV08 ≠ LMBV008): no se acepta solo; queda como «parecido» para preguntar.
  o.parecidosFat = [];
  assert.equal(o.extractDeviceName('LMBV08-S/FAT[01,02,02](02)', 'LMBV008-S', '2'), null);
  assert.deepEqual([...o.parecidosFat], ['LMBV08-S/FAT[01,02,02](02)']);
  // Solo formato («_», sin guion, minúsculas): se acepta solo.
  assert.equal(o.extractDeviceName('LMBV008_S/FAT[01,02,02](02)', 'LMBV008-S', '2'), 'LMBV008_S/FAT[01,02,02](02)');
  assert.equal(o.extractDeviceName('lmbv008s/FAT[01,02,02](02)', 'LMBV008-S', '2'), 'lmbv008s/FAT[01,02,02](02)');
  assert.equal(o.extractDeviceName('LMBV08-S/FAT[01,02,02](12)', 'LMBV008-S', '2'), null, 'el número debe ser el mismo');
  assert.equal(o.extractDeviceName('LXXV9-S/FAT[01,02,02](02)', 'LMBV008-S', '2'), null, 'menos del 90 %');
  assert.ok(o.similitudFat('LMBV08-S/FAT[01](02)', 'LMBV008-S', '2') >= 0.9);
});

test('v3.4 · ODN · en la lista elige el (02) exacto aunque haya otros con «02» en los corchetes', () => {
  const dom = boot(`<ul><li>LMBV008-S/FAT[01,02,02](107)</li><li id="ok">LMBV008-S/FAT[01,02,02][01,01,02](02)</li><li>LMBV008-S/FAT[01,02,02](16)</li></ul>`, 'https://10.0.0.1:31943/odn');
  const r = ODN(dom).findDeviceElement(dom.window.document, 'LMBV008-S', '2');
  assert.equal(r?.element?.id, 'ok');
});

test('v3.4 · ODN · varios FAT parecidos: no elige solo y deja la lista para el usuario', () => {
  const dom = boot(`<ul><li>LMBV08-S/FAT[01,02,02](02)</li><li>LMBV0O8-S/FAT[01,01,02](02)</li></ul>`, 'https://10.0.0.1:31943/odn');
  const o = ODN(dom);
  o.candidatosFat = [];
  o.parecidosFat = [];
  assert.equal(o.findDeviceElement(dom.window.document, 'LMBV008-S', '2'), null);
  // v3.11.1: los dos tienen otra letra / otro número en el plano → «parecidos»: el usuario confirma con la foto.
  assert.deepEqual([...o.parecidosFat].sort(), ['LMBV08-S/FAT[01,02,02](02)', 'LMBV0O8-S/FAT[01,01,02](02)'].sort());
  o.nombreForzado = 'LMBV0O8-S/FAT[01,01,02](02)';
  assert.equal(o.findDeviceElement(dom.window.document, 'LMBV008-S', '2')?.text, 'LMBV0O8-S/FAT[01,01,02](02)', 'con el nombre elegido abre ese');
  o.nombreForzado = null;
});

test('v3.11 · ODN · Resource Map real: OK del Warning (.ev_MessageDialog), escribe en la caja de arriba y se detiene (mapa = canvas)', async () => {
  const dom = boot(`
    <a href="#/resource/resourceShow"><span title="Resource Map">Resource Map</span></a>
    <div id="mapa" hidden>
      <span class="ev_select search-select" title="Device Name">Device Name</span>
      <span class="ev_searchInput"><input class="ev_searchInput search-input" placeholder="Enter a device name." id="q"><span class="ev_searchInput_search"></span></span>
      <div id="ev_popup_10000" class="ev_popup search-result"></div>
      <div id="resource-map" class="map-element"><div class="ol-viewport"><canvas width="873" height="895"></canvas></div></div>
    </div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  let aviso = 0;
  let elegido = null;
  d.querySelector('[title="Resource Map"]').addEventListener('click', () => {
    d.getElementById('mapa').hidden = false;
    const w = d.createElement('div');
    w.innerHTML = `<div id="ev_MessageDialog_10000" class="ev_MessageDialog"><div class="ev_MessageDialog_Panel">
      <div class="ev_MessageDialogHeader">Warning</div>
      <div class="ev_MessageDialog_PanelContent"><div class="ev_MessageDialog_PanelTextArea">Requesting map resources timed out. Check whether the network connection is normal.</div></div>
      <div class="ev_MessageDialog_ButtonArea"><button id="ev_bt_1000" class="ev_button primary" type="button"><span class="ev_button_text">OK</span></button></div></div></div>`;
    d.body.appendChild(w);
    d.getElementById('ev_bt_1000').addEventListener('click', () => { aviso += 1; w.remove(); });
  });
  d.getElementById('q').addEventListener('input', () => {
    d.getElementById('ev_popup_10000').innerHTML = '<li>0SMRJ008-F/FAT[01,37,01](14)</li><li id="res">0SMRJ008-F/FAT[01,37,01](04)</li>';
    d.getElementById('res').addEventListener('click', () => { elegido = 'res'; d.getElementById('ev_popup_10000').innerHTML = ''; });
  });
  const o = ODN(dom);
  const r = await o.buscarEnResourceMap(d, 'SMRJ008-F', '4', 30);
  assert.equal(aviso, 1, 'pulsa OK en el Warning (.ev_MessageDialog)');
  assert.equal(elegido, 'res', 'v3.11.1: elige en las sugerencias el FAT (04), no el (14)');
  assert.equal(r.device, undefined, 'no intenta pulsar el canvas');
  assert.equal(r.esperaMapa, true);
  assert.equal(r.elegido, true);
  assert.equal(r.nombreMapa, '0SMRJ008-F/FAT[01,37,01](04)');
  // v3.11: esperar al usuario en el mapa es un paso normal, no se registra como error.
});

test('v3.5 · ODN · Resource Map con el nombre completo (hilos) cuando el plano no da resultado', async () => {
  const dom = boot(`
    <a href="#/resource/resourceShow"><span title="Resource Map">Resource Map</span></a>
    <div id="mapa" hidden>
      <span class="ev_select search-select" title="Device Name">Device Name</span>
      <span class="ev_searchInput"><input class="ev_searchInput search-input" id="q"><span class="ev_searchInput_search"></span></span>
      <div id="ev_popup_10000" class="ev_popup search-result"></div>
    </div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  const escrito = [];
  d.querySelector('[title="Resource Map"]').addEventListener('click', () => { d.getElementById('mapa').hidden = false; });
  d.getElementById('q').addEventListener('input', (e) => {
    escrito.push(e.target.value);
    d.getElementById('ev_popup_10000').innerHTML = e.target.value.includes('FAT')
      ? '<li>CZSC009-F/FAT[01,06,02](20)</li>' : '<span>No data</span>';
  });
  const o = ODN(dom);
  o.parecidosFat = [];
  const plano = await o.buscarEnResourceMap(d, 'CZSC09-F', '20', 30);
  assert.equal(plano.rmSinResultado, true, 'v3.11.1: con el plano no está → el panel pide los hilos');
  const completo = await o.buscarEnResourceMap(d, 'CZSC09-F', '20', 30, 'CZSC09-F/FAT[01,06,02](20)');
  assert.equal(completo.esperaMapa, true);
  assert.equal(completo.elegido, false, 'CZSC009 ≠ CZSC09: no lo elige solo');
  assert.deepEqual([...o.parecidosFat], ['CZSC009-F/FAT[01,06,02](20)'], 'queda como parecido para preguntar');
  assert.equal(completo.nombreMapa, 'CZSC09-F/FAT[01,06,02](20)');
  assert.deepEqual(escrito, ['CZSC09-F', 'CZSC09-F/FAT[01,06,02](20)']);
});

test('v3.5 · Flujo · Resource Map: pide los hilos, busca el nombre completo, espera el clic en el mapa y continúa solo', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = [];
  let lecturas = 0;
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.accion === 'BUSCAR_FAT') return { ok: false, error: 'Resource Map: No data', rmSinResultado: true };
    if (m.accion === 'BUSCAR_RM') return { ok: false, error: 'falta el clic', esperaMapa: true, nombreMapa: 'CZSS052-F/FAT[01,85,01](04)' };
    if (m.accion === 'LEER_FAT_ABIERTO') {
      lecturas += 1;
      return lecturas < 2 ? { ok: false, error: 'aún no' } : { ...RESPUESTAS_ODN.BUSCAR_FAT };
    }
    return RESPUESTAS_ODN[m.accion] ?? { ok: false };
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  const panel = () => ODN(dom).panelShadow;
  for (let i = 0; i < 50 && !panel().querySelector('[data-hilos]'); i += 1) await sleep(100);
  panel().querySelector('[data-hilos]').value = '01 85 01';
  await pulsar(dom, 'buscar');
  await pulsar(dom, 'si', 12000);       // el panel avanzó solo al detectar el FAT abierto
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  const rm = pedidos.find((p) => p.accion === 'BUSCAR_RM');
  assert.equal(rm.datos.consulta, 'CZSS052-F/FAT[01,85,01](04)', 'arma el nombre completo con los hilos y el número');
  assert.ok(pedidos.filter((p) => p.accion === 'LEER_FAT_ABIERTO').every((p) => p.datos.silencioso), 'las consultas de espera son silenciosas');
  assert.equal(registro.ok, 1);
});

test('v3.11.1 · Flujo · nombre con otra letra o número (AQPP063-F vs AQPP062-F): pregunta «¿Es este?» y abre el elegido', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.accion === 'BUSCAR_FAT' && !m.datos.nombreExacto) {
      return { ok: false, error: 'no está el exacto', candidatos: ['CZSS053-F/FAT[01,85,01](04)'], parecidos: true };
    }
    return RESPUESTAS_ODN[m.accion] ?? { ok: false };
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  const texto = async () => {
    for (let i = 0; i < 60; i += 1) {
      const t = ODN(dom).panelShadow?.getElementById('flujoBox')?.textContent || '';
      if (/¿Es este el FAT\?/.test(t)) return t;
      await sleep(100);
    }
    return '';
  };
  assert.match(await texto(), /letra o un número distinto/);
  await pulsar(dom, 'c0');
  await pulsar(dom, 'si', 12000);
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  const abrir = pedidos.filter((p) => p.accion === 'BUSCAR_FAT').pop();
  assert.equal(abrir.datos.nombreExacto, 'CZSS053-F/FAT[01,85,01](04)', 'abre solo el que confirmó el usuario');
  assert.equal(registro.ok, 1);
});

test('v3.12.0 · Flujo · irAlMapa: IR_AL_MAPA → BUSCAR_RM (sin repetir BUSCAR_FAT) → pide los hilos', async () => {
  const { dom } = oracleSimulado('rfodn');
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.accion === 'BUSCAR_FAT') return { ok: false, error: 'no está en ODN Resource', irAlMapa: true };
    if (m.accion === 'IR_AL_MAPA') return { ok: true, navegando: true };
    if (m.accion === 'BUSCAR_RM') return { ok: false, error: 'sin sugerencia', rmSinResultado: true, enMapa: true };
    if (m.accion === 'LEER_FAT_ABIERTO') return { ok: false, error: 'aún no' };
    return RESPUESTAS_ODN[m.accion] ?? { ok: false };
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una').catch(() => {});
  const panel = () => ODN(dom).panelShadow?.getElementById('flujoBox')?.textContent || '';
  for (let i = 0; i < 80 && !/HILOS/.test(panel()); i += 1) await sleep(100);
  assert.match(panel(), /HILOS/);
  const orden = pedidos.filter((p) => p.type === 'ODN_ACCION').map((p) => p.accion);
  assert.deepEqual(orden.slice(0, 3), ['BUSCAR_FAT', 'IR_AL_MAPA', 'BUSCAR_RM']);
  assert.equal(orden.filter((a) => a === 'BUSCAR_FAT').length, 1, 'la búsqueda no se reinicia');
  await pulsar(dom, 'detener');
  await fin;
});

test('v3.11.1 · Flujo · Resource Map: sin sugerencia → pide hilos; «No los tengo» → búsqueda manual en el mapa', async () => {
  const { dom } = oracleSimulado('rfodn');
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.accion === 'BUSCAR_FAT') return { ok: false, error: 'Resource Map: sin sugerencia', rmSinResultado: true, enMapa: true };
    if (m.accion === 'LEER_FAT_ABIERTO') return { ok: false, error: 'aún no' };
    return RESPUESTAS_ODN[m.accion] ?? { ok: false };
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una').catch(() => {});
  await pulsar(dom, 'omitir');                       // «No los tengo»
  const panel = () => ODN(dom).panelShadow?.getElementById('flujoBox')?.textContent || '';
  for (let i = 0; i < 40 && !/Resource Map: necesito tu ayuda/.test(panel()); i += 1) await sleep(100);
  assert.match(panel(), /Búscalo tú en el mapa/);
  assert.equal(pedidos.filter((p) => p.accion === 'BUSCAR_RM').length, 0, 'sin hilos no vuelve a buscar');
  await pulsar(dom, 'detener');
  await fin;
});

test('v3.4 · Flujo · Plano de TOA fuera de nomenclatura: propone, corrige en Oracle tras aceptar y luego busca', async () => {
  const { dom, d } = oracleSimulado('rfodn', { plano: 'czss052f' });
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'corregir');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(d.querySelector('[data-label="RF_PLANO"]').value, 'CZSS052-F');
  const busqueda = pedidos.find((p) => p.accion === 'BUSCAR_FAT');
  assert.equal(busqueda.datos.plano, 'CZSS052-F', 'busca en ODN con el plano ya corregido');
  assert.ok((await ODN(dom).leerDiagnostico()).some((r) => r.codigo === 'E-FLU-18'));
});

test('v3.4 · Flujo · varios FAT parecidos: el usuario elige y se vuelve a buscar con ese nombre', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.accion === 'BUSCAR_FAT' && !m.datos.nombreExacto) {
      return { ok: false, error: 'varios', candidatos: ['CZSS052-F/FAT[01,85,01](04)', 'CZSS052-F/FAT[01,86,01](04)'] };
    }
    if (m.accion === 'BUSCAR_FAT') return { ...RESPUESTAS_ODN.BUSCAR_FAT, deviceName: m.datos.nombreExacto };
    return RESPUESTAS_ODN[m.accion] ?? { ok: false };
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'c1');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  const busquedas = pedidos.filter((p) => p.accion === 'BUSCAR_FAT');
  assert.equal(busquedas.length, 2);
  assert.equal(busquedas[1].datos.nombreExacto, 'CZSS052-F/FAT[01,86,01](04)');
  assert.equal(registro.ok, 1);
});

test('v3.4.1 · Flujo real: Full Claro → «¿Guardar los cambios?» → Guardar → RF - ODN → OK → OK de Detalles → consola → reloj', async () => {
  const { dom, d, $, registro } = oracleSimulado('consola');
  // En Oracle el diálogo sale al marcar Full Claro, y mientras está abierto la barra no responde.
  const fc = d.querySelector('[data-label="Z_full_claro"]');
  fc.addEventListener('click', () => { if (fc.checked) $('dlg').hidden = false; });
  const barra = $('barraRf').querySelector('button');
  barra.addEventListener('click', (e) => { if (!$('dlg').hidden) e.stopImmediatePropagation(); }, true);
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('continua');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  const texto = await esperarFin(dom, 20000);
  await fin;
  assert.match(texto, /No hay más actividades/);
  assert.ok(registro.guardar >= 1, 'Guardar en el diálogo que sale tras Full Claro');
  assert.equal(registro.ok, 1, 'OK de RF - ODN');
  assert.equal(registro.okDetalles, 1, 'OK de Detalles');
  assert.ok(registro.reloj >= 1, 'reloj para refrescar');
  assert.equal($('consola').hidden, false);
  assert.ok(pedidos.some((p) => p.accion === 'BUSCAR_FAT'));
});

test('v3.4.2 · Oracle · OK exacto de Detalles: .submit-line-links button.button.submit (no otro «OK» de la página)', async () => {
  const dom = boot(`
    <div id="consola" hidden><button data-ofsc-id="dc__top_panel__page_selector__time__btn">🕒</button><div role="button" class="toaGantt-tb" aid="1" data-activity-status="complete">Construcción de FAT's</div></div>
    <div id="detalles">
      <h2>Datos de la actividad</h2>
      <label><input type="checkbox" data-label="Z_full_claro" aria-label="Full Claro" checked> Full Claro</label>
      <button id="otroOk">OK</button>
      <form class="submitform form-component"><div class="submit-line"><div class="submit-line-links">
        <button type="button" class="button dismiss" history-direction="back">Cancelar</button>
        <button type="submit" class="button submit" id="okReal">OK</button>
      </div></div></form>
    </div>`);
  const d = dom.window.document;
  let otro = 0;
  d.getElementById('otroOk').addEventListener('click', () => { otro += 1; });
  d.querySelector('form').addEventListener('submit', (e) => e.preventDefault());
  d.getElementById('okReal').addEventListener('click', () => { d.getElementById('detalles').hidden = true; d.getElementById('consola').hidden = false; });
  const r = await ODN(dom).volverAConsola(d, true);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.via, 'ok-detalles');
  assert.equal(otro, 0, 'no pulsa otro botón OK');
});

// ─────────────── v3.6.0: Region en «Modify» ───────────────

function odnConModifyRegion(regionInicial = 'HURP011-X') {
  const dom = boot(`
    <div class="visualdetailtitle"><span>Basic Infomation</span><div class="edit" title="edit"></div></div>
    <div class="info"><div>Device Name:</div><div id="nombre">HURP011-F/FAT[01,55,02](27)</div></div>`, 'https://10.0.0.1:31943/odn');
  const d = dom.window.document;
  const log = [];
  d.querySelector('.edit').addEventListener('click', () => {
    const m = d.createElement('div');
    m.className = 'ev_Dialog';
    m.id = 'modify';
    m.innerHTML = `<span title="Modify">Modify</span>
      <div><span>* Name</span><input id="name" value="HURP011-F/FAT[01,55,02](27)"></div>
      <div class="custom-text-field"><span>* Region</span><div id="regionName" class="ev_textField hasButton"><input id="reg" value="${regionInicial}" readonly></div>
        <div><button id="ev_bt_1006" class="ev_button default browse-button" type="button"></button></div></div>
      <button id="cancelM">Cancel</button><button id="okM">OK</button>`;
    d.body.appendChild(m);
    d.getElementById('cancelM').addEventListener('click', () => { log.push('cancel-modify'); m.remove(); });
    d.getElementById('okM').addEventListener('click', () => {
      log.push(`ok-modify:${d.getElementById('reg').value}`);
      m.remove();
      const c = d.createElement('div');
      c.className = 'ev_MessageDialog';
      c.innerHTML = '<div class="ev_MessageDialog_Panel">Information Operation succeeded.<button class="ev_button primary"><span class="ev_button_text">OK</span></button></div>';
      d.body.appendChild(c);
      c.querySelector('button').addEventListener('click', () => { log.push('ok-confirmacion'); c.remove(); });
    });
    d.getElementById('ev_bt_1006').addEventListener('click', () => {
      const ch = d.createElement('div');
      ch.className = 'ev_Dialog';
      ch.innerHTML = `<div class="ev_Dialog_Header">Choose</div>
        <div class="dialog-with-table"><div>
          <ul class="search-selected"><li id="filtro" style="cursor:pointer"><p>Filter</p></li><li id="chip" hidden><span>Selected: Region Name</span><button class="ev_button default">Clear</button><button id="ev_bt_1016" class="ev_button primary"><span class="ev_button_text">OK</span></button></li></ul>
          <ul class="search-area" hidden><ul class="search-input"><li><div class="ev_textField"><input id="rn"></div>
            <button id="ev_bt_1012" class="ev_button primary input-after-button"><span class="ev_button_text">OK</span></button></li></ul></ul>
        </div>
        <table><tbody id="filas">
          <tr><td><div role="radio" class="ev_radio" aria-checked="false"><span class="ev_radio_span"></span></div></td><td title="CENTRO">CENTRO</td><td>/</td></tr>
          <tr><td><div role="radio" class="ev_radio" aria-checked="false"><span class="ev_radio_span"></span></div></td><td title="AYACUCHO">AYACUCHO</td><td>/CENTRO</td></tr>
        </tbody></table></div>
        <div class="dialog-button"><button id="cancelC" class="ev_button default">Cancel</button><button id="okC" class="ev_button primary">OK</button></div>`;
      d.body.appendChild(ch);
      const $c = (id) => ch.querySelector(`#${id}`);
      $c('filtro').addEventListener('click', () => { log.push('filter'); ch.querySelector('.search-area').hidden = false; });
      $c('ev_bt_1012').addEventListener('click', () => { log.push(`buscar:${$c('rn').value}`); $c('chip').hidden = false; });
      $c('ev_bt_1016').addEventListener('click', () => {
        log.push('ok-chip');
        $c('filas').innerHTML = `<tr data-id="0"><td><div id="ev_radio_10030" role="radio" class="ev_radio" aria-checked="false"><span class="ev_radio_span"></span></div></td><td title="${$c('rn').value}">${$c('rn').value}</td><td>/CENTRO/HUANUCO/RUPA RUPA</td></tr>`;
        const r = ch.querySelector('#ev_radio_10030');
        r.addEventListener('click', () => { r.setAttribute('aria-checked', 'true'); r.closest('tr').classList.add('ev_tr_checked'); });
      });
      $c('cancelC').addEventListener('click', () => { log.push('cancel-choose'); ch.remove(); });
      $c('okC').addEventListener('click', () => {
        const marcada = ch.querySelector('tr.ev_tr_checked td[title]');
        if (marcada) d.getElementById('reg').value = marcada.getAttribute('title');
        log.push('ok-choose');
        ch.remove();
      });
    });
  });
  return { dom, d, log };
}

test('v3.6 · ODN · leer la Region abre Modify, la lee y cancela', async () => {
  const { dom, log } = odnConModifyRegion('HURP011-X');
  const r = await ODN(dom).leerRegion(dom.window.document);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.region, 'HURP011-X');
  assert.deepEqual(log, ['cancel-modify']);
});

test('v3.6 · ODN · cambiar Region: «…» → Choose → Filter → plano → OK → chip OK → fila → OK → Modify OK → confirmación', async () => {
  const { dom, log } = odnConModifyRegion('HURP011-X');
  const r = await ODN(dom).cambiarRegion(dom.window.document, 'HURP011-F');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.antes, 'HURP011-X');
  assert.deepEqual(log, ['filter', 'buscar:HURP011-F', 'ok-chip', 'ok-choose', 'ok-modify:HURP011-F', 'ok-confirmacion']);
});

test('v3.6 · ODN · si la Region ya es el plano, no cambia nada', async () => {
  const { dom, log } = odnConModifyRegion('HURP011-F');
  const r = await ODN(dom).cambiarRegion(dom.window.document, 'HURP011-F');
  assert.equal(r.ok, true);
  assert.equal(r.sinCambio, true);
  assert.deepEqual(log, ['cancel-modify']);
});

test('v3.6 · Flujo · nombre ODN = TOA y Region distinta: pregunta y cambia la Region', async () => {
  const { dom, registro } = oracleSimulado('rfodn');
  const pedidos = odnSimulado(dom, { ...RESPUESTAS_ODN, LEER_REGION: { ok: true, region: 'CZSS052-X' }, CAMBIAR_REGION: { ok: true, region: 'CZSS052-F' } });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'cambiar');
  await pulsar(dom, 'si');
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  const cambio = pedidos.find((p) => p.accion === 'CAMBIAR_REGION');
  assert.equal(cambio?.datos?.plano, 'CZSS052-F');
  assert.equal(registro.ok, 1);
});


// ─────────────── v3.7.0: Aprovisionamiento, plantilla vacía, Name + Region en una pasada ───────────────

test('v3.7 · Oracle · Aprovisionamiento real: lee data-value y elige «Creación + aprovisionamiento» (CAPRO)', async () => {
  const { dom, d } = oracleSimulado('rfodn', { aprovReal: '0' });
  const o = ODN(dom);
  assert.equal(JSON.stringify(o.leerAprovisionamiento(d)), JSON.stringify({ codigo: '', texto: '', vacio: true }));
  const r = await o.ponerAprovisionamiento(d, 'CAPRO');
  assert.equal(r.ok, true, r.error);
  assert.equal(d.getElementById('id_index_2').getAttribute('data-value'), 'CAPRO');
  assert.equal(o.leerAprovisionamiento(d).texto, 'Creación + aprovisionamiento');
});

test('v3.7 · Flujo · Aprovisionamiento vacío en actividad normal → se coloca CAPRO solo y se avisa en el resumen', async () => {
  const { dom, d, registro } = oracleSimulado('rfodn', { aprovReal: '0' });
  odnSimulado(dom, { ...RESPUESTAS_ODN, LEER_REGION: { ok: true, region: 'CZSS052-F' } });
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('una');
  await pulsar(dom, 'si');
  const panel = ODN(dom).panelShadow;
  for (let i = 0; i < 50 && !/Aprovisionamiento vacío/.test(panel.textContent); i += 1) await sleep(100);
  assert.match(panel.textContent, /Aprovisionamiento vacío → se colocó «Creación \+ aprovisionamiento»/);
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(d.getElementById('id_index_2').getAttribute('data-value'), 'CAPRO');
  assert.equal(registro.ok, 1);
});

test('v3.7 · Flujo · plantilla vacía: observación, Verificador ✔, CAPRO, OK, Revisión Overlap ✔ y Full Claro desmarcado', async () => {
  const { dom, d, registro } = oracleSimulado('detalles', { plano: '', nroFat: '', fotos: false, aprovReal: '0' });
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  const o = ODN(dom);
  o.injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = o.flujo.iniciar('una');
  await pulsar(dom, 'escribir');   // la observación «PLANTILLA VACÍA EN TOA.» viene sugerida
  await pulsar(dom, 'aceptar');
  await esperarFin(dom);
  await fin;
  assert.equal(pedidos.filter((p) => p.type === 'ODN_ACCION').length, 0, 'no busca en ODN');
  assert.match(d.querySelector('textarea').value, /PLANTILLA VACÍA EN TOA/);
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'verificadorMesa')), true);
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'registroOdn')), false);
  assert.equal(d.getElementById('id_index_2').getAttribute('data-value'), 'CAPRO');
  assert.equal(registro.ok, 1);
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'revisionOverlap')), true, 'Revisión Overlap ✔');
  assert.equal(o.estaMarcada(o.buscarCasilla(d, 'fullClaro')), false, 'Full Claro sin marcar');
  assert.equal(dom.almacen.odnBitacora.at(-1).resultado, 'plantilla-vacia');
});

test('v3.7 · ODN · una sola pasada por Modify: cambia Name y Region y pulsa un solo OK', async () => {
  const { dom, d, log } = odnConModifyRegion('HURP011-X');
  const r = await ODN(dom).modificarFat(d, { nombre: 'HURP011-F/FAT[01,55,02](27)', region: 'HURP011-F' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.regionCambiada, true);
  assert.deepEqual(log, ['filter', 'buscar:HURP011-F', 'ok-chip', 'ok-choose', 'ok-modify:HURP011-F', 'ok-confirmacion']);
});

// ── v3.13.0: grupos (la actividad reservada por otro grupo se salta sin abrirla) ──
test('v3.13.0 · Flujo continuo: salta la actividad que otro grupo tiene reservada (no la abre ni marca Full Claro)', async () => {
  const { dom, d, registro } = oracleSimulado('consola');
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  const base = dom.window.chrome.runtime.sendMessage;
  dom.window.chrome.runtime.sendMessage = async (m) => {
    if (m.type === 'GRUPO_CONTEXTO') return { ok: true };
    if (m.type === 'GRUPO_RESERVAS') { pedidos.push(m); return { ok: true, ids: ['24044101'] }; }
    return base(m);
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('continua');
  const texto = await esperarFin(dom, 20000);
  await fin;
  assert.match(texto, /1 en revisión por otros grupos/);
  assert.equal(ODN(dom).estaMarcada(d.querySelector('[data-label="Z_full_claro"]')), false, 'no tocó la actividad del otro grupo');
  assert.equal(registro.ok, 0);
});

test('v3.13.0 · Flujo continuo: si otro grupo la reserva en el mismo instante, la salta sin detenerse', async () => {
  const { dom, d, registro } = oracleSimulado('consola');
  const pedidos = odnSimulado(dom, RESPUESTAS_ODN);
  const base = dom.window.chrome.runtime.sendMessage;
  dom.window.chrome.runtime.sendMessage = async (m) => {
    if (m.type === 'GRUPO_CONTEXTO') return { ok: true };
    if (m.type === 'GRUPO_RESERVAR') { pedidos.push(m); return { ok: false, ocupada: true, grupo: 2 }; }
    return base(m);
  };
  ODN(dom).injectOracleFloatingMenu(true);
  await sleep(400);
  const fin = ODN(dom).flujo.iniciar('continua');
  const texto = await esperarFin(dom, 20000);
  await fin;
  assert.match(texto, /No hay más actividades/);
  assert.ok(pedidos.some((p) => p.type === 'GRUPO_RESERVAR' && p.id === '24044101'));
  assert.equal(ODN(dom).estaMarcada(d.querySelector('[data-label="Z_full_claro"]')), false);
  assert.equal(registro.ok, 0);
});
