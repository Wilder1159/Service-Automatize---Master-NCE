// Pruebas v3.12.0: búsqueda por el sistema, Resource Map sin tocar la caja de regiones ni «ODN Resource»,
// paso al mapa sin reiniciar la búsqueda.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(html, url = 'https://192.168.57.45:31943/odnresourcewebsite/index.html', { enviados = [], respuestas = {}, almacen = {} } = {}) {
  const dom = new JSDOM(`<!doctype html><html><head><title>iMaster NCE</title></head><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const oyentes = [];
  const cambios = [];
  dom.window.chrome = {
    runtime: {
      onMessage: { addListener(fn) { oyentes.push(fn); } },
      sendMessage(m) { enviados.push(m); return Promise.resolve(respuestas[m.type] ?? { ok: true }); }
    },
    storage: {
      local: {
        get(k, cb) { const r = typeof k === 'string' ? { [k]: almacen[k] } : { ...almacen }; if (cb) { cb(r); return undefined; } return Promise.resolve(r); },
        async set(o) { Object.assign(almacen, o); },
        async remove() {}
      },
      onChanged: { addListener(fn) { cambios.push(fn); } }
    }
  };
  for (const s of sources) dom.window.eval(s);
  dom.oyentes = oyentes;
  return dom;
}
const ODN = (dom) => dom.window.__ODN_ASISTENTE__;

function pedir(dom, accion, datos = {}) {
  return new Promise((resolve) => {
    let respondido = false;
    for (const fn of dom.oyentes) {
      const r = fn({ type: 'ODN_ACCION', accion, datos }, {}, (x) => { if (!respondido) { respondido = true; resolve(x); } });
      if (r === true || respondido) return;
    }
    if (!respondido) resolve(undefined);
  });
}

// ─────────────── Búsqueda por el sistema ───────────────

test('v3.12.0 · Sistema: la consulta codifica el texto DOS veces (como la página) y lleva la sesión', async () => {
  const dom = boot('');
  let pedido = null;
  dom.window.fetch = async (url, opciones) => { pedido = { url, opciones }; return { ok: true, status: 200, json: async () => [] }; };
  const r = await ODN(dom).consultarSistema('CHI023-S/FAT[01,53,03] (140)');
  assert.deepEqual(r.lista, []);
  assert.match(pedido.url, /^\/rest\/odnvisualizerservice\/web\/v1\/gis\/fuzzy-search-device\?input=CHI023-S%252FFAT%255B01%252C53%252C03%255D%2520\(140\)&mapType=OSM&searchType=Name$/);
  assert.equal(pedido.opciones.credentials, 'include');
});

test('v3.12.0 · Sistema: elige el FAT por número y reglas; varios → candidatos; otro número → ninguno', () => {
  const o = ODN(boot(''));
  const lista = [
    { value: 'CJCB001-F/FAT[01,06,01](24)', sn: 'SN24' },
    { value: 'CJCB001-F/FAT[01,07,01](27)', sn: 'SN27' },
    { value: 'CJCB001-F./1C03', sn: 'SNC03' },
    { value: 'FTTH01/CJCB001-F[01-12]', sn: 'SNHUB' }
  ];
  assert.deepEqual({ ...o.elegirEnSistema(lista, 'CJCB001-F', '27').elegido }, { nombre: 'CJCB001-F/FAT[01,07,01](27)', sn: 'SN27', puntaje: 1 });
  assert.equal(o.elegirEnSistema(lista, 'CJCB001-F', '8').ninguno, true);
  const dobles = [...lista, { value: 'CJCB001-F/FAT[01,09,01](27)', sn: 'SN27b' }];
  assert.equal(o.elegirEnSistema(dobles, 'CJCB001-F', '27').candidatos.length, 2);
  o.parecidosFat = [];
  assert.equal(o.elegirEnSistema([{ value: 'AQPP063-F/FAT[01,16,01](14)', sn: 'X' }], 'AQPP062-F', '14').ninguno, true, 'otra cifra en el plano: no se toma');
});

test('v3.12.0 · Búsqueda alternativa: Filter → Sistema → avisa «irAlMapa» SIN pulsar «Resource Map»', async () => {
  const dom = boot('<span id="rm" title="Resource Map">Resource Map</span>');
  let pulsado = 0;
  dom.window.document.getElementById('rm').addEventListener('click', () => { pulsado += 1; });
  dom.window.fetch = async () => ({ ok: true, status: 200, json: async () => [{ value: 'OTRO001-F/FAT[01,01,01](01)', sn: 'S1' }] });
  const r = await ODN(dom).buscarAlternativa(dom.window.document, 'CZSS052-F', '4', { intervalMs: 20 });
  assert.equal(r.device, null);
  assert.equal(r.irAlMapa, true);
  assert.ok(r.intentos.some((t) => /Sistema/.test(t)));
  await sleep(300);
  assert.equal(pulsado, 0, 'no navega a mitad de la búsqueda');
});

test('v3.12.0 · BUSCAR_FAT con ODN en el Resource Map: no pulsa «ODN Resource» ni escribe en la caja de regiones', async () => {
  const dom = boot(`<span id="menu" title="ODN Resource">ODN Resource</span>
    <input class="ev_searchInput" placeholder="Enter a region name." id="region" value="">
    <input id="ev_search_10001_searchInput" class="ev_searchInput search-input" placeholder="Enter a device name.">`,
  'https://192.168.57.45:31943/odnvisualizerwebsite/index.html#/resource/resourceShow');
  let menu = 0;
  dom.window.document.getElementById('menu').addEventListener('click', () => { menu += 1; });
  const r = await pedir(dom, 'BUSCAR_FAT', { plano: 'AQPP062-F', nroFat: '8' });
  assert.equal(r.irAlMapa, true);
  assert.equal(r.yaEnMapa, true);
  assert.equal(menu, 0, 'no pulsa «ODN Resource»');
  assert.equal(dom.window.document.getElementById('region').value, '', 'no escribe en «Enter a region name»');
});

test('v3.12.0 · IR_AL_MAPA responde antes de pulsar «Resource Map» (la página cambia después)', async () => {
  const dom = boot('<span id="rm" title="Resource Map">Resource Map</span>');
  let pulsado = 0;
  dom.window.document.getElementById('rm').addEventListener('click', () => { pulsado += 1; });
  const r = await pedir(dom, 'IR_AL_MAPA');
  assert.equal(r.ok, true);
  assert.equal(r.navegando, true);
  assert.equal(pulsado, 0);
  await sleep(300);
  assert.equal(pulsado, 1);
});
