// Pruebas v3.11.1: similitud solo por formato, Resource Map (volver a ODN Resource, sugerencias),
// tiempos por paso y memoria de columnas de la Vista de lista.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
function boot(html, url = 'https://192.168.57.45:31943/odnvisualizerwebsite/index.html') {
  const dom = new JSDOM(`<!doctype html><html><head><title>iMaster NCE</title></head><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.chrome = { runtime: { onMessage: { addListener() {} }, sendMessage() { return Promise.resolve(); } }, storage: { local: { async get() { return {}; }, async set() {}, async remove() {} } } };
  for (const s of sources) dom.window.eval(s);
  return dom;
}
const ODN = (dom) => dom.window.__ODN_ASISTENTE__;

test('v3.11.1 · Similitud: AQPP063-F no se toma como AQPP062-F (queda como parecido); el formato sí se perdona', () => {
  const o = ODN(boot(''));
  o.parecidosFat = [];
  assert.equal(o.extractDeviceName('AQPP063-F/FAT[01,16,01](14)', 'AQPP062-F', '14'), null);
  assert.deepEqual([...o.parecidosFat], ['AQPP063-F/FAT[01,16,01](14)']);
  assert.equal(o.extractDeviceName('AQPP062-F/FAT[01,16,01](14)', 'AQPP062-F', '14'), 'AQPP062-F/FAT[01,16,01](14)');
  assert.equal(o.extractDeviceName('AQPP062_F/FAT[01,16,01](14)', 'AQPP062-F', '14'), 'AQPP062_F/FAT[01,16,01](14)');
  assert.equal(o.extractDeviceName('AQPP062F/FAT[01,16,01](14)', 'AQPP062-F', '14'), 'AQPP062F/FAT[01,16,01](14)');
  assert.equal(o.soloFormato('AQPP062 - F/FAT(14)', 'AQPP062-F'), true);
  assert.equal(o.soloFormato('AQPP063-F/FAT(14)', 'AQPP062-F'), false);
});

test('v3.11.1 · Resource Map: si ODN quedó en el mapa, vuelve a «ODN Resource» antes de usar el árbol', async () => {
  const dom = boot(`
    <span id="menu" title="ODN Resource">ODN Resource</span>
    <div id="mapa"><input class="ev_searchInput" placeholder="Enter a region name." id="region">
      <input id="ev_search_10001_searchInput" class="ev_searchInput search-input" placeholder="Enter a device name.">
      <div id="resource-map"><div class="ol-viewport"><canvas></canvas></div></div></div>`);
  const d = dom.window.document;
  d.getElementById('menu').addEventListener('click', () => { d.getElementById('mapa').remove(); });
  const o = ODN(dom);
  assert.equal(o.enResourceMap(d), true);
  const r = await o.irAOdnResource(d, 20);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.cambio, true);
  assert.equal(o.enResourceMap(d), false);
  assert.equal((await o.irAOdnResource(d, 20)).cambio, false, 'si ya está en ODN Resource no hace nada');
});

test('v3.11.1 · Resource Map: la caja de arriba nunca es la de regiones', () => {
  const dom = boot(`<input class="ev_searchInput" placeholder="Enter a region name." id="region">
    <input id="ev_search_10001_searchInput" class="ev_searchInput search-input" placeholder="Enter a device name.">`);
  const o = ODN(dom);
  const d = dom.window.document;
  assert.equal(o.cajaMapa(d).id, 'ev_search_10001_searchInput');
  assert.equal(o.cajaRegiones(d).id, 'region');
});

test('v3.11.1 · Tiempos: medirPaso guarda el tiempo y el resumen ordena del más lento al más rápido', async () => {
  const o = ODN(boot(''));
  await o.limpiarTiempos();
  await o.medirPaso('rápido', async () => 1);
  await o.medirPaso('lento', () => new Promise((r) => setTimeout(() => r(2), 60)));
  const resumen = o.resumenTiempos(await o.leerTiempos());
  assert.equal(resumen[0].paso, 'lento');
  assert.ok(resumen[0].promedio >= 50);
  assert.match(o.textoTiempos(await o.leerTiempos()), /lento · 1 vez/);
});
