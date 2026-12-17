// Pruebas v3.12.1: búsqueda rápida (sistema primero) y diálogo «¿Guardar?» sin esperas fijas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function boot(html, url = 'https://192.168.57.45:31943/odnresourcewebsite/index.html') {
  const dom = new JSDOM(`<!doctype html><html><head><title>iMaster NCE</title></head><body>${html}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const oyentes = [];
  dom.window.chrome = {
    runtime: { onMessage: { addListener(fn) { oyentes.push(fn); } }, sendMessage() { return Promise.resolve({ ok: true }); } },
    storage: { local: { get(k, cb) { const r = {}; if (cb) { cb(r); return undefined; } return Promise.resolve(r); }, async set() {}, async remove() {} }, onChanged: { addListener() {} } }
  };
  for (const s of sources) dom.window.eval(s);
  dom.oyentes = oyentes;
  return dom;
}
const ODN = (dom) => dom.window.__ODN_ASISTENTE__;
function pedir(dom, accion, datos = {}) {
  return new Promise((resolve) => {
    let listo = false;
    for (const fn of dom.oyentes) {
      const r = fn({ type: 'ODN_ACCION', accion, datos }, {}, (x) => { if (!listo) { listo = true; resolve(x); } });
      if (r === true || listo) return;
    }
    if (!listo) resolve(undefined);
  });
}
const respuesta = (lista) => async () => ({ ok: true, status: 200, json: async () => lista });

// ─────────────── Búsqueda rápida ───────────────

// v3.13.0: el orden volvió a ser «árbol (region name) primero». Estas dos pruebas se reescribieron para
// el orden nuevo (antes comprobaban «sin árbol»). Ver también test/v3130.test.mjs.
test('v3.13.0 · Árbol primero: si el sistema confirma que el FAT no existe, deja el árbol a los 2 s y va al mapa sin Filter', async () => {
  const dom = boot('<input class="ev_searchInput" placeholder="Enter a region name." id="region"><div class="ev_tree"></div>');
  dom.window.fetch = respuesta([{ value: 'AQPP062-F/FAT[01,08,01](30)', sn: 'S30' }, { value: 'AQPP062-F/FAT[01,01,01](02)', sn: 'S02' }]);
  const inicio = Date.now();
  const r = await pedir(dom, 'BUSCAR_FAT', { plano: 'AQPP062-F', nroFat: '8' });
  assert.equal(r.irAlMapa, true, 'directo al Resource Map');
  assert.match(r.error, /no tiene el FAT 8/);
  assert.equal(dom.window.document.getElementById('region').value, 'AQPP062-F', 'primero escribió en «Enter a region name»');
  assert.doesNotMatch(r.error, /Filter/, 'no usó el Filter');
  assert.ok(Date.now() - inicio < 4000, `sin esperar los 6 s del árbol (${Date.now() - inicio} ms)`);
});

test('v3.13.0 · Árbol primero: si el árbol falla y hay varios FAT posibles → pregunta', async () => {
  const dom = boot('<input class="ev_searchInput" placeholder="Enter a region name." id="region">');
  dom.window.fetch = respuesta([{ value: 'CJCB001-F/FAT[01,07,01](27)', sn: 'A' }, { value: 'CJCB001-F/FAT[01,09,01](27)', sn: 'B' }]);
  const r = await pedir(dom, 'BUSCAR_FAT', { plano: 'CJCB001-F', nroFat: '27' });
  assert.equal(r.candidatos.length, 2);
  assert.equal(dom.window.document.getElementById('region').value, 'CJCB001-F', 'usó primero el árbol');
});

test('v3.13.0 · Otra cifra en el plano (AQPP063-F) → «¿Es este?» (tras el árbol)', async () => {
  const dom = boot('<input class="ev_searchInput" placeholder="Enter a region name." id="region">');
  dom.window.fetch = respuesta([{ value: 'AQPP063-F/FAT[01,16,01](14)', sn: 'X' }]);
  const r = await pedir(dom, 'BUSCAR_FAT', { plano: 'AQPP062-F', nroFat: '14' });
  assert.equal(r.parecidos, true);
  assert.deepEqual([...r.candidatos], ['AQPP063-F/FAT[01,16,01](14)']);
});

test('v3.13.0 · Lista incompleta (20) o sistema caído → el árbol funciona igual', async () => {
  for (const fetch of [
    respuesta(Array.from({ length: 20 }, (_, i) => ({ value: `CJCB001-F/FAT[01,0${i % 9},01](${i + 40})`, sn: `S${i}` }))),
    async () => { throw new Error('sin red'); }
  ]) {
    const dom = boot('<input class="ev_searchInput" placeholder="Enter a region name." id="region">');
    dom.window.fetch = fetch;
    const r = await ODN(dom).searchAndValidate({ plano: 'CJCB001-F', nroFat: '8', cintillos: [], noCintillos: true }, { timeoutMs: 600, intervalMs: 30, sinAlternativa: true });
    assert.equal(r.ok, false);
    assert.equal(dom.window.document.getElementById('region').value, 'CJCB001-F', 'usó el árbol de respaldo');
  }
});

// ─────────────── Diálogo «¿Guardar?» ───────────────

function oracle(html) {
  return boot(html, 'https://claro.etadirect.com/');
}

test('v3.12.1 · ¿Guardar?: si llega la pantalla sin diálogo, sigue al instante (sin espera fija)', async () => {
  const dom = oracle('<div id="x"></div>');
  let llego = false;
  setTimeout(() => { llego = true; }, 120);
  const inicio = Date.now();
  const r = await ODN(dom).esperarDialogoOPantalla(dom.window.document, () => llego, { maxMs: 5000, intervalMs: 20 });
  assert.equal(r.ok, true);
  assert.equal(r.dialogos, 0);
  assert.ok(Date.now() - inicio < 600, `siguió apenas llegó (${Date.now() - inicio} ms)`);
});

test('v3.12.1 · ¿Guardar?: si sale el diálogo, pulsa Guardar una vez y sigue', async () => {
  const dom = oracle('<div id="dlg"><h2>¿Guardar los cambios?</h2><button id="g">Guardar</button><button>Descartar</button></div>');
  const d = dom.window.document;
  let llego = false;
  let clics = 0;
  d.getElementById('g').addEventListener('click', () => { clics += 1; d.getElementById('dlg').remove(); setTimeout(() => { llego = true; }, 50); });
  const r = await ODN(dom).esperarDialogoOPantalla(d, () => llego, { maxMs: 5000, intervalMs: 20 });
  assert.equal(r.ok, true);
  assert.equal(r.dialogos, 1);
  assert.equal(clics, 1);
});

test('v3.12.1 · ¿Guardar?: si el diálogo vuelve una y otra vez, se detiene (no entra en bucle)', async () => {
  const dom = oracle('<div id="zona"></div>');
  const d = dom.window.document;
  let clics = 0;
  const poner = () => {
    d.getElementById('zona').innerHTML = '<div><h2>¿Guardar los cambios?</h2><button id="g">Guardar</button></div>';
    d.getElementById('g').addEventListener('click', () => { clics += 1; d.getElementById('zona').innerHTML = ''; setTimeout(poner, 30); });
  };
  poner();
  const r = await ODN(dom).esperarDialogoOPantalla(d, () => false, { maxMs: 5000, intervalMs: 20 });
  assert.equal(r.ok, false);
  assert.equal(r.bucle, true);
  assert.equal(clics, 2, 'como máximo 2 Guardar por paso');
});
