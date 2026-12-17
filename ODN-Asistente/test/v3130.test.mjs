// Pruebas v3.13.0: grupos (varios TOA + varios ODN), reserva de actividades, orden de búsqueda «árbol primero»
// y búsqueda en SUB BOX / END BOX sin esperas fijas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const sources = manifest.content_scripts[0].js.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ─────────────── Background de grupos (vm) ───────────────

function bootGrupos(pestanas, ventanas = {}) {
  const sesion = {};
  const enviados = [];
  const registros = [];
  let alCerrar = null;
  const chrome = {
    storage: { session: { async get(k) { return { [k]: sesion[k] && JSON.parse(JSON.stringify(sesion[k])) }; }, async set(o) { Object.assign(sesion, JSON.parse(JSON.stringify(o))); } } },
    tabs: {
      async query() { return pestanas.slice(); },
      async get(id) { const t = pestanas.find((x) => x.id === id); if (!t) throw new Error('No tab'); return t; },
      onRemoved: { addListener(fn) { alCerrar = fn; } }
    },
    windows: { async get(id) { return { id, state: ventanas[id] || 'normal' }; } }
  };
  const ctx = { chrome, console, setTimeout, clearTimeout, Promise, Date, Math, JSON, Object, Number, String, Set, Map };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../grupos-background.js', import.meta.url), 'utf8'), ctx);
  const G = ctx.__ODN_GRUPOS__;
  const odnScore = (t) => (/31943|odn/i.test(`${t.url} ${t.title}`) ? 10 : 0);
  G.configurar({ odnScore, sendToTab: async (id, m) => { enviados.push([id, m]); return { ok: true }; }, registrar: (d) => registros.push(d) });
  const enviar = (msg, tabId) => new Promise((resolve) => {
    const r = G.atender(msg, { tab: { id: tabId } }, resolve);
    if (r !== true) resolve(undefined);
  });
  return { G, enviar, enviados, registros, cerrar: (id) => { const i = pestanas.findIndex((t) => t.id === id); if (i >= 0) pestanas.splice(i, 1); return alCerrar(id); }, sesion };
}
const toa = (id, w) => ({ id, windowId: w, index: 0, active: true, url: 'https://amx-peru.fs.ocs.oraclecloud.com/', title: 'Oracle Field Service' });
const odn = (id, w) => ({ id, windowId: w, index: 0, active: true, url: 'https://192.168.57.45:31943/odnresourcewebsite/index.html', title: 'iMaster NCE' });

test('v3.13.0 · Grupos: con un solo ODN libre se vincula solo; ese ODN ya no es de otro TOA', async () => {
  const b = bootGrupos([toa(1, 10), odn(2, 20), toa(3, 30)]);
  const r1 = await b.enviar({ type: 'GRUPO_VINCULAR' }, 1);
  assert.equal(r1.ok, true);
  assert.equal(r1.grupo, 1);
  assert.equal(r1.odnTabId, 2);
  const r3 = await b.enviar({ type: 'GRUPO_VINCULAR' }, 3);
  assert.equal(r3.ok, false);
  assert.equal(r3.sinOdn, true, 'el único ODN ya es del grupo 1');
  assert.match(r3.error, /otro grupo/);
});

test('v3.13.0 · Grupos: con varios ODN libres pregunta (Opción A/B con aviso en cada ODN) y vincula el elegido', async () => {
  const b = bootGrupos([toa(1, 10), odn(2, 20), odn(4, 40), toa(3, 30)]);
  const r = await b.enviar({ type: 'GRUPO_VINCULAR' }, 1);
  assert.equal(r.ok, false);
  assert.equal(r.elegir, true);
  assert.deepEqual(r.opciones.map((o) => [o.letra, o.id]), [['A', 2], ['B', 4]]);
  await sleep(10);
  assert.deepEqual(b.enviados.map(([id, m]) => [id, m.notice.title]), [[2, 'ODN · Opción A'], [4, 'ODN · Opción B']]);
  const v = await b.enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 1);
  assert.equal(v.ok, true);
  assert.equal(v.odnTabId, 4);
  // El segundo TOA ya no ve el ODN 4: se vincula solo con el que queda (2) y es el grupo 2.
  const w = await b.enviar({ type: 'GRUPO_VINCULAR' }, 3);
  assert.equal(w.ok, true);
  assert.equal(w.odnTabId, 2);
  assert.equal(w.grupo, 2);
  // Pedir un ODN ya tomado: se rechaza.
  const x = await b.enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 3);
  assert.equal(x.ok, false);
  assert.equal(x.ocupado, true);
});

test('v3.13.0 · Grupos: cada TOA habla con SU ODN; sin grupos se usa la búsqueda de siempre', async () => {
  const b = bootGrupos([toa(1, 10), odn(2, 20), toa(3, 30), odn(4, 40)]);
  const legado = async () => ({ id: 99 });
  assert.equal((await b.G.odnDelGrupo(1, { legado })).tab.id, 99, 'sin grupos: modo de siempre');
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 1);
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 2 }, 3);
  assert.equal((await b.G.odnDelGrupo(1, { legado })).tab.id, 4);
  assert.equal((await b.G.odnDelGrupo(3, { legado })).tab.id, 2);
  assert.equal((await b.G.odnDelGrupo(2, { desdeOdn: true, legado })).tab.id, 2, 'la Limpieza habla con su propia pestaña');
});

test('v3.13.0 · Reservas: otro grupo no puede tomar la misma actividad; se libera al terminar o al cerrar la pestaña', async () => {
  const b = bootGrupos([toa(1, 10), odn(2, 20), toa(3, 30), odn(4, 40)]);
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 2 }, 1);
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 3);
  // Dos TOA reservan a la vez la misma actividad: solo uno gana.
  const [a, c] = await Promise.all([b.enviar({ type: 'GRUPO_RESERVAR', id: '25039498' }, 1), b.enviar({ type: 'GRUPO_RESERVAR', id: '25039498' }, 3)]);
  assert.deepEqual([a.ok, c.ok], [true, false]);
  assert.equal(c.grupo, 1, 'dice qué grupo la tiene');
  assert.deepEqual([...(await b.enviar({ type: 'GRUPO_RESERVAS' }, 3)).ids], ['25039498']);
  assert.deepEqual([...(await b.enviar({ type: 'GRUPO_RESERVAS' }, 1)).ids], [], 'las propias no se cuentan');
  await b.enviar({ type: 'GRUPO_LIBERAR', id: '25039498' }, 1);
  assert.equal((await b.enviar({ type: 'GRUPO_RESERVAR', id: '25039498' }, 3)).ok, true);
  // Se cierra el TOA 3: su grupo se deshace y la reserva queda libre.
  await b.cerrar(3);
  assert.equal((await b.enviar({ type: 'GRUPO_RESERVAR', id: '25039498' }, 1)).ok, true);
  assert.ok(b.registros.some((r) => r.codigo === 'E-GRP-02'));
  assert.equal((await b.G.odnDelGrupo(1, {})).tab.id, 2);
});

test('v3.13.0 · Grupos: avisa si la ventana del ODN está minimizada o su pestaña no está a la vista', async () => {
  const pestanas = [toa(1, 10), odn(2, 20), toa(3, 30), odn(4, 40)];
  const b = bootGrupos(pestanas, { 20: 'minimized' });
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 2 }, 1);
  await b.enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 3);
  assert.deepEqual([...(await b.enviar({ type: 'GRUPO_ESTADO' }, 1)).ocultos], ['ODN']);
  pestanas[3].active = false;
  assert.deepEqual([...(await b.enviar({ type: 'GRUPO_ESTADO' }, 3)).ocultos], ['ODN']);
  assert.deepEqual([...(await b.enviar({ type: 'GRUPO_ESTADO' }, 3)).ocultos].length, 1);
});

// ─────────────── background.js: enrutamiento al ODN del grupo ───────────────

test('v3.13.0 · background: ODN_ACCION de cada TOA va a SU ODN y la Limpieza (desdeOdn) a su propia pestaña', async () => {
  const pestanas = [toa(1, 10), odn(2, 20), toa(3, 30), odn(4, 40)];
  const sesion = {};
  const oyentes = [];
  const entregas = [];
  const chrome = {
    runtime: { getManifest: () => ({ version: '3.13.0', content_scripts: [{ js: [] }] }), onMessage: { addListener(fn) { oyentes.push(fn); } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
    action: { onClicked: { addListener() {} }, setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {} },
    storage: { session: { async get(k) { return { [k]: sesion[k] }; }, async set(o) { Object.assign(sesion, JSON.parse(JSON.stringify(o))); } }, local: { async get() { return {}; }, async set() {} } },
    tabs: {
      async query() { return pestanas.slice(); },
      async get(id) { const t = pestanas.find((x) => x.id === id); if (!t) throw new Error('No tab'); return t; },
      async sendMessage(id, m) { entregas.push([id, m.accion || m.type, m.grupo]); return { ok: true }; },
      onRemoved: { addListener() {} }
    },
    windows: { async get(id) { return { id, state: 'normal' }; } },
    scripting: { async executeScript() { return []; } }
  };
  const archivos = { 'content/00-diagnostico.js': '../content/00-diagnostico.js', 'grupos-background.js': '../grupos-background.js' };
  const ctx = { chrome, console, setTimeout, clearTimeout, Promise, Date, Math, JSON, fetch: async () => ({}), AbortController, URL };
  ctx.self = { addEventListener() {} };
  ctx.globalThis = ctx;
  ctx.importScripts = (f) => vm.runInContext(readFileSync(new URL(archivos[f], import.meta.url), 'utf8'), ctx);
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../background.js', import.meta.url), 'utf8'), ctx);
  const enviar = (msg, tabId) => new Promise((resolve) => {
    for (const fn of oyentes) if (fn(msg, { tab: { id: tabId } }, resolve) === true) return;
    resolve(undefined);
  });
  await enviar({ type: 'GRUPO_VINCULAR', destino: 4 }, 1);
  await enviar({ type: 'GRUPO_VINCULAR', destino: 2 }, 3);
  await enviar({ type: 'ODN_ACCION', accion: 'LEER_FAT_ABIERTO', datos: {} }, 1);
  await enviar({ type: 'ODN_ACCION', accion: 'LEER_FAT_ABIERTO', datos: {} }, 3);
  await enviar({ type: 'ODN_ACCION', accion: 'BUSCAR_SN', datos: { sn: 'X' }, desdeOdn: true }, 4);
  assert.deepEqual(entregas, [[4, 'LEER_FAT_ABIERTO', 1], [2, 'LEER_FAT_ABIERTO', 2], [4, 'BUSCAR_SN', null]]);
});

// ─────────────── Flujo en TOA: vínculo, reserva, estado por pestaña ───────────────

function bootOracle() {
  // Consola mínima: sin actividades visibles alcanza para probar el inicio del grupo.
  const dom = new JSDOM('<!doctype html><html><head><title>Oracle</title></head><body><div>ID de actividad</div></body></html>', { url: 'https://amx-peru.fs.ocs.oraclecloud.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  const almacen = {};
  dom.almacen = almacen;
  dom.window.chrome = {
    runtime: { onMessage: { addListener() {} }, sendMessage: async () => undefined },
    storage: { local: { async get(k) { return { [k]: almacen[k] }; }, async set(o) { Object.assign(almacen, JSON.parse(JSON.stringify(o))); }, async remove() {} }, onChanged: { addListener() {} } }
  };
  for (const s of sources) dom.window.eval(s);
  return dom;
}
const O = (dom) => dom.window.__ODN_ASISTENTE__;
async function boton(dom, accion, timeout = 6000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const b = O(dom).panelShadow?.querySelector(`#flujoBox [data-accion="${accion}"]`);
    if (b) return b;
    await sleep(40);
  }
  throw new Error(`No apareció «${accion}»: ${O(dom).panelShadow?.getElementById('flujoBox')?.textContent}`);
}
async function textoFin(dom, timeout = 8000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeout) {
    const t = O(dom).panelShadow?.getElementById('flujoBox')?.textContent || '';
    if (/Revisión terminada/.test(t)) return t;
    await sleep(40);
  }
  throw new Error('no terminó');
}

test('v3.13.0 · Flujo: con varios ODN libres pregunta cuál, vincula y guarda el estado con clave propia de la pestaña', async () => {
  const dom = bootOracle();
  const pedidos = [];
  dom.window.chrome.runtime.sendMessage = async (m) => {
    pedidos.push(m);
    if (m.type === 'GRUPO_CONTEXTO') return { ok: true, tabId: 7, sesion: 's1', grupo: null };
    if (m.type === 'GRUPO_VINCULAR' && m.destino == null) return { ok: false, elegir: true, opciones: [{ id: 21, letra: 'A', titulo: 'iMaster NCE' }, { id: 22, letra: 'B', titulo: 'iMaster NCE' }] };
    if (m.type === 'GRUPO_VINCULAR') return { ok: true, grupo: 3, odnTabId: m.destino };
    return undefined;
  };
  O(dom).injectOracleFloatingMenu(true);
  await sleep(300);
  const fin = O(dom).flujo.iniciar('una');
  const b = await boton(dom, 'odn:22');
  assert.match(b.textContent, /Opción B/);
  b.click();
  await boton(dom, 'continuar'); // «Necesito tu ayuda» (no hay RF - ODN)…
  (await boton(dom, 'detener')).click(); // …y se detiene
  const t = await textoFin(dom);
  await fin;
  assert.match(t, /Grupo 3/, 'el panel muestra el número de grupo');
  assert.equal(pedidos.find((p) => p.type === 'GRUPO_VINCULAR' && p.destino != null).destino, 22);
  assert.ok(dom.almacen.odnFlujo_s1_7, 'estado propio de la pestaña');
  assert.equal(dom.almacen.odnFlujo, undefined, 'no pisa la clave común');
  assert.ok(pedidos.some((p) => p.type === 'GRUPO_LIBERAR' && p.id == null), 'al detener suelta sus reservas');
});

test('v3.13.0 · Flujo: sin ODN libre se detiene antes de tocar Oracle y explica qué hacer', async () => {
  const dom = bootOracle();
  dom.window.chrome.runtime.sendMessage = async (m) => {
    if (m.type === 'GRUPO_CONTEXTO') return { ok: true, tabId: 7, sesion: 's1' };
    if (m.type === 'GRUPO_VINCULAR') return { ok: false, sinOdn: true, error: 'Todas las pestañas de ODN ya pertenecen a otro grupo.' };
    return undefined;
  };
  O(dom).injectOracleFloatingMenu(true);
  await sleep(300);
  await O(dom).flujo.iniciar('continua');
  assert.match(await textoFin(dom), /ya pertenecen a otro grupo/);
});

test('v3.13.0 · Flujo: el background sin responder no deja colgado el inicio (modo de siempre)', async () => {
  const dom = bootOracle();
  dom.window.chrome.runtime.sendMessage = () => new Promise(() => {});
  O(dom).injectOracleFloatingMenu(true);
  await sleep(300);
  const t0 = Date.now();
  O(dom).flujo.iniciar('una');
  await boton(dom, 'detener', 5000);
  assert.ok(Date.now() - t0 < 3000, `empezó en ${Date.now() - t0} ms`);
  (await boton(dom, 'detener')).click();
  await textoFin(dom);
});

// ─────────────── Búsqueda: árbol primero y SUB/END BOX sin esperas fijas ───────────────

function bootOdn() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://192.168.57.45:31943/odnresourcewebsite/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.chrome = { runtime: { onMessage: { addListener() {} }, sendMessage: async () => undefined }, storage: { local: { async get() { return {}; }, async set() {} } } };
  for (const s of sources) dom.window.eval(s);
  const d = dom.window.document;
  d.body.innerHTML = `
    <label>Region <input id="q" placeholder="Enter a region name." /></label>
    <div role="treeitem" id="node" hidden>LBOL012</div>
    <div role="tab" id="sub" hidden>SUB BOX</div>
    <div role="tab" id="end" hidden>END BOX</div>
    <table id="lista"><tbody></tbody></table>`;
  d.getElementById('q').addEventListener('input', () => { setTimeout(() => { d.getElementById('node').hidden = false; }, 50); });
  d.getElementById('node').addEventListener('click', () => { d.getElementById('sub').hidden = false; d.getElementById('end').hidden = false; });
  const filas = (nombres) => { d.querySelector('#lista tbody').innerHTML = nombres.map((n) => `<tr><td><a>${n}</a></td><td>2114</td></tr>`).join(''); };
  d.getElementById('sub').addEventListener('click', () => setTimeout(() => filas(['LBOL012-F/FAT[01,01,01](01)', 'LBOL012-F/FAT[01,02,01](02)']), 60));
  d.getElementById('end').addEventListener('click', () => setTimeout(() => filas(['LBOL012-F/FAT[01,33,01](10)']), 60));
  return dom;
}

test('v3.13.0 · Búsqueda: escribe primero en «Enter a region name» y, si el FAT está en END BOX, no espera 1,1 s fijos en SUB BOX', async () => {
  const dom = bootOdn();
  let consultas = 0;
  dom.window.fetch = async () => { consultas += 1; return { ok: true, json: async () => [{ value: 'LBOL012-F/FAT[01,33,01](10)', sn: 'S10' }] }; };
  const o = O(dom);
  const r = await o.searchAndValidate({ plano: 'LBOL012', nroFat: '10', cintillos: [], noCintillos: true }, { timeoutMs: 3000, intervalMs: 30, sinAlternativa: true });
  // Solo se mide la BÚSQUEDA (Diagnóstico → TIEMPOS POR PASO); la lectura de puertos no es parte de esta prueba.
  const tiempos = await o.leerTiempos();
  const ms = tiempos.filter((t) => /árbol|SUB BOX/.test(t.paso)).reduce((a, t) => a + t.ms, 0);
  assert.ok(tiempos.some((t) => t.paso === 'ODN · SUB BOX / END BOX'), 'se mide cada parte de la búsqueda');
  assert.equal(dom.window.document.getElementById('q').value, 'LBOL012', 'usó el árbol (region name)');
  assert.equal(r.deviceName, 'LBOL012-F/FAT[01,33,01](10)', `encontró el FAT en END BOX: ${r.error || ''}`);
  assert.equal(r.via, 'árbol', 'lo abrió por el árbol, no por el sistema');
  assert.equal(consultas, 1, 'el sistema se consultó una vez, en paralelo');
  assert.ok(ms < 1500, `búsqueda rápida (${ms} ms)`);
});

test('v3.13.0 · Búsqueda: SUB BOX sin el FAT pasa a END BOX apenas la lista se queda quieta (≈0,3 s)', async () => {
  const dom = bootOdn();
  const d = dom.window.document;
  const o = O(dom);
  d.getElementById('node').hidden = false;
  d.getElementById('node').click();
  const t0 = Date.now();
  const r = await o.findDeviceInBoxes(d, 'LBOL012', '10', 3000, 30);
  const ms = Date.now() - t0;
  assert.equal(r.box, 'END BOX');
  assert.ok(ms < 1100, `antes esperaba 1,1 s solo en SUB BOX; ahora ${ms} ms en total`);
});

test('v3.13.0 · Búsqueda: si el sistema confirma que no existe, no revisa END BOX ni más páginas', async () => {
  const dom = bootOdn();
  const d = dom.window.document;
  const o = O(dom);
  d.getElementById('node').hidden = false;
  d.getElementById('node').click();
  let endPulsado = false;
  d.getElementById('end').addEventListener('click', () => { endPulsado = true; });
  const r = await o.findDeviceInBoxes(d, 'LBOL012', '99', 3000, 30, () => true);
  assert.equal(r.cancelado, true);
  assert.equal(endPulsado, false);
});
