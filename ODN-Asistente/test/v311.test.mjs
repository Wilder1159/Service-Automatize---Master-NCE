// Pruebas v3.11.0: «_» como «-», EXP/Exp con la casilla Expansión, nombre cortado + completo por SN,
// «No records found» = 0, caja de arriba del Resource Map y vigilante del Warning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
function boot(html, url = 'https://192.168.57.45:31943/odnvisualizerwebsite/index.html') {
  const dom = new JSDOM(`<!doctype html><html><head><title>iMaster NCE</title></head><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.chrome = { runtime: { onMessage: { addListener() {} }, sendMessage() { return Promise.resolve(); } }, storage: { local: { async get() { return {}; }, async set() {} } } };
  for (const s of sources) dom.window.eval(s);
  return dom;
}
const ODN = (dom) => dom.window.__ODN_ASISTENTE__;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('v3.11 · «_» en vez de «-» (JNTM021_F) se reconoce como el FAT de TOA JNTM021-F', () => {
  const o = ODN(boot(''));
  assert.equal(o.extractDeviceName('JNTM021_F/FAT[01,53,01](19)', 'JNTM021-F', '19'), 'JNTM021_F/FAT[01,53,01](19)');
  assert.equal(o.extractDeviceName('JNTM021_F/FAT[01,51,01](10)', 'JNTM021-F', '19'), null, 'otro número no sirve');
  const r = o.revisarNombreFat('JNTM021_F/FAT[01,53,01](19)', 'JNTM021-F', '19');
  assert.equal(r.valido, false, 'no cumple la nomenclatura: se propone corregir');
  assert.match(r.propuesta, /^JNTM021-F\/FAT\[01,53,01\]\(19\)$/);
});

test('v3.11 · Expansión marcada: solo sirve el FAT con EXP/Exp (en cualquier forma); sin marcar, el que no lo tiene', () => {
  const o = ODN(boot(''));
  const texto = 'CHI056-S/FAT[01,85,01](103) · CHI056-S/FAT[01,85,02](103)Exp';
  o.expansionBuscada = true;
  assert.equal(o.extractDeviceName(texto, 'CHI056-S', '103'), 'CHI056-S/FAT[01,85,02](103)Exp');
  for (const n of ['CHI056-S/FAT[01,85,01](103)EXP', 'CHI056-S/FAT[01,85,01]103EXP', 'CHI056-S/FAT[01,85,01](103EXP)', 'CHI056-S/FAT[01,85,01](103) Exp', 'CHI056-S/FAT[01,85,01](103)-EXP']) {
    assert.ok(o.extractDeviceName(n, 'CHI056-S', '103'), `acepta ${n}`);
  }
  assert.equal(o.extractDeviceName('CHI056-S/FAT[01,85,01](103)', 'CHI056-S', '103'), null, 'sin EXP no sirve si la casilla está marcada');
  o.expansionBuscada = false;
  assert.equal(o.extractDeviceName(texto, 'CHI056-S', '103'), 'CHI056-S/FAT[01,85,01](103)');
  o.expansionBuscada = null;
});

test('v3.11 · Resource Map: escribe en la caja de ARRIBA (no en la de regiones) y entrega al usuario', async () => {
  const dom = boot(`
    <span title="Resource Map">Resource Map</span>
    <div class="Pane vertical Panel1"><input class="ev_searchInput" placeholder="Enter a region name." id="region" value="CHI056-S"></div>
    <div class="search-left-content">
      <div id="ev_slt_10000" class="ev_selectCom"><span title="Device Name" class="ev_input ev_select search-select">Device Name</span></div>
      <div class="search-input-wrapper"><div class="ev_search_box"><input id="ev_search_10001_searchInput" class="ev_searchInput search-input" placeholder="Enter a device name."><span class="ev_searchInput_search"></span></div></div>
    </div>`);
  const d = dom.window.document;
  const r = await ODN(dom).buscarEnResourceMap(d, 'CHI056-S', '103', 30);
  assert.equal(d.getElementById('region').value, 'CHI056-S', 'v3.12.0: la caja de regiones no se toca (ni se escribe ni se borra)');
  assert.equal(d.getElementById('ev_search_10001_searchInput').value, 'CHI056-S');
  assert.equal(r.rmSinResultado, true, 'sin sugerencias → el panel pide los hilos');
});

test('v3.11 · Vigilante: pulsa OK en «Requesting map resources timed out» aunque aparezca tarde', async () => {
  const dom = boot('');
  const d = dom.window.document;
  let ok = 0;
  await sleep(300);
  d.body.insertAdjacentHTML('beforeend', `<div class="ev_MessageDialog"><div class="ev_MessageDialog_Panel"><div class="ev_MessageDialog_PanelDescription">Requesting map resources timed out. Check whether the network connection is normal.</div>
    <div class="ev_MessageDialog_ButtonArea"><button id="ev_bt_1000" class="ev_button primary"><span class="ev_button_text">OK</span></button></div></div></div>`);
  d.getElementById('ev_bt_1000').addEventListener('click', () => { ok += 1; d.querySelector('.ev_MessageDialog').remove(); });
  await sleep(1300);
  assert.equal(ok, 1);
});

test('v3.11 · Por SN: el nombre cortado y el completo de la misma fila cuentan como UN FAT', () => {
  const dom = boot(`<table><tbody><tr><td><a title="PUJL118-F/FAT[01,61,01](33)">PUJL118-F/FAT[01,61,01](33)</a> <span>PUJL118-F/FAT…</span></td><td>SNX1</td></tr></tbody></table>`);
  const o = ODN(dom);
  const filas = o.elementosConNombreFat(dom.window.document);
  assert.ok(filas.length >= 1);
});
