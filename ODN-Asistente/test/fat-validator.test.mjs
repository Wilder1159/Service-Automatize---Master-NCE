import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

// Carga los módulos del content script en el mismo orden que manifest.json.
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const contentFiles = manifest.content_scripts[0].js;
const sources = contentFiles.map((file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

function boot(html = '<!doctype html><html><body></body></html>', url = 'https://odn.example/visualizer') {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.chrome = {
    runtime: {
      onMessage: { addListener() {} },
      sendMessage() { return Promise.resolve(); }
    }
  };
  for (const source of sources) dom.window.eval(source);
  return dom;
}

function api(dom) {
  return dom.window.__FAT_VALIDATOR__;
}

function same(actual, expected) {
  assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
}

test('Device Name acepta plano-S y plano-F con el número FAT', () => {
  const { extractDeviceName } = api(boot());
  const samples = [
    'LBOL012-S/FAT[01,33,01](10)',
    'LBOL012-F/FAT[01,33,01](10)',
    'lbol012-s/FAT[01,33,01](010)'
  ];
  for (const sample of samples) {
    assert.equal(extractDeviceName(sample, 'LBOL012', '10'), sample);
  }
  assert.equal(extractDeviceName('LBOL012-X/FAT[01,33,01](10)', 'LBOL012', '10'), null);
  assert.equal(extractDeviceName('LBOL012-S/FAT[01,33,01](11)', 'LBOL012', '10'), null);
  assert.equal(extractDeviceName('LBOL013-S/FAT[01,33,01](10)', 'LBOL012', '10'), null);
  assert.equal(extractDeviceName('LBOL012-S/FAT[01,33,01](100)', 'LBOL012', '10'), null);
  assert.equal(extractDeviceName('prefijo LBOL012-F/FAT[9](10)', 'LBOL012', '10'), 'LBOL012-F/FAT[9](10)');
  assert.equal(extractDeviceName('HCHC003-S/FAT[01,33,01](10)', 'HCHC003-S', '10'), 'HCHC003-S/FAT[01,33,01](10)');
  assert.equal(extractDeviceName('HCHC003-S/FAT[01,33,01](10)', 'HCHC003', '10'), 'HCHC003-S/FAT[01,33,01](10)');
  assert.equal(extractDeviceName('HYHY023-S/FAT[01,03,03][1,04,03](08)', 'HYHY023', '8'), 'HYHY023-S/FAT[01,03,03][1,04,03](08)');
  assert.equal(extractDeviceName('HYHY023-F/FAT[01,03,03][1,04,03](08)', 'HYHY023', '08'), 'HYHY023-F/FAT[01,03,03][1,04,03](08)');
  assert.equal(extractDeviceName('HYHY023-S/FAT[01,03,03][1,04,03](09)', 'HYHY023', '08'), null);
  assert.equal(extractDeviceName('HYTB071-F-F FAT[01,15,01][11]', 'HYTB071', '11'), 'HYTB071-F-F FAT[01,15,01][11]');
  assert.equal(extractDeviceName('HYTB071-F-F FAT[01,15,01][11]', 'HYTB071-F', '11'), 'HYTB071-F-F FAT[01,15,01][11]');
  assert.equal(extractDeviceName('HYTB071-S-S FAT[01,15,01][08]', 'HYTB071', '8'), 'HYTB071-S-S FAT[01,15,01][08]');
  assert.equal(extractDeviceName('HYTB071-F-F FAT[01,15,01][12]', 'HYTB071', '11'), null);
  assert.equal(extractDeviceName('HYTB071-F-F FAT[01,15,01] [11]', 'HYTB071', '11'), 'HYTB071-F-F FAT[01,15,01] [11]');
  assert.equal(extractDeviceName('HYTB071-F/FAT[01,04,01] (04)', 'HYTB071-F', '4'), 'HYTB071-F/FAT[01,04,01] (04)');
  assert.equal(extractDeviceName('ICAX019-S/FAT[01,98,01}(108)', 'ICAX019', '108'), 'ICAX019-S/FAT[01,98,01}(108)');
  assert.equal(extractDeviceName('ICAX019-S/FAT[01,98,01}(108)', 'ICAX019-S', '108'), 'ICAX019-S/FAT[01,98,01}(108)');
  assert.equal(extractDeviceName('ICAX019-S/FAT{01,98,01](108)', 'ICAX019', '108'), 'ICAX019-S/FAT{01,98,01](108)');
  assert.equal(extractDeviceName('ICAX019-S/FAT[01,98,01)(108)', 'ICAX019', '108'), 'ICAX019-S/FAT[01,98,01)(108)');
  assert.equal(extractDeviceName('ICAX019-S/FAT[01,98,01}(109)', 'ICAX019', '108'), null);
  assert.equal(extractDeviceName('HYTB070-F/FAT[04,13,04]][57]', 'HYTB070', '57'), 'HYTB070-F/FAT[04,13,04]][57]');
  assert.equal(extractDeviceName('HYTB070-F/FAT[04,13,04]][57]', 'HYTB070-F', '57'), 'HYTB070-F/FAT[04,13,04]][57]');
  assert.equal(extractDeviceName('HYTB070-F/FAT[04,13,04]][58]', 'HYTB070', '57'), null);
  for (const plano of ['LMMP050-S', 'LMMP050-F', 'LMMP050AS', 'LMMP050BS', 'LMMP050SR']) {
    const sample = `${plano}/FAT[01,02,03](10)`;
    assert.equal(extractDeviceName(sample, 'LMMP050', '10'), sample);
    assert.equal(extractDeviceName(sample, plano, '10'), sample);
  }
  // v3.11.1: «LMMP050AS» frente a «LMMP050-S» cambia una letra (A): ya no se acepta solo; se pregunta.
  assert.equal(extractDeviceName('LMMP050AS/FAT[01,02,03](10)', 'LMMP050-S', '10'), null);
  assert.equal(extractDeviceName('LMMP050SR/FAT[01,02,03](11)', 'LMMP050', '10'), null);
  // v3.4.0: ya no se acepta texto suelto donde el número no está en el lugar del FAT (causaba abrir otro FAT).
  assert.equal(extractDeviceName('LMMP050SR xx 01/02/03 nro 10', 'LMMP050', '10'), null);
});

test('el puerto del cintillo sale del sufijo y Port No 1 es el puerto 1', () => {
  const { portFromLabel, portFromCell, namesMatch } = api(boot());
  assert.equal(portFromLabel('Z_Num_Cintillo_01'), 1);
  assert.equal(portFromLabel('Z_Num_Cintillo_02'), 2);
  assert.equal(portFromLabel('Z_Num_Cintillo_Num_Cintillo_03'), 3);
  assert.equal(portFromCell('1'), 1);
  assert.equal(portFromCell('01'), 1);
  assert.equal(portFromCell('Port No 2'), 2);
  assert.equal(namesMatch('ont-a', 'ONT-A'), true);
  assert.equal(namesMatch('0012', '12'), true);
  assert.equal(namesMatch('ONT-A', 'ONT-B'), false);
});

test('lee plano, FAT y cintillos de Oracle aunque estén en un iframe', () => {
  const dom = boot('<iframe id="ofs"></iframe>', 'https://amx-peru.fs.ocs.oraclecloud.com/activity');
  const frame = dom.window.document.getElementById('ofs').contentDocument;
  frame.body.innerHTML = `
    <input data-label="RF_PLANO" value="LBOL012" />
    <input data-label="RF_NroFAT" value="10" />
    <input data-label="Z_Num_Cintillo_01" value="ONT-A" />
    <input data-label="Z_Num_Cintillo_02" value="ONT-B" />
    <input data-label="Z_Num_Cintillo_03" value="" />
  `;
  const data = api(dom).readOriginData(dom.window.document);
  assert.equal(data.ok, true);
  assert.equal(data.plano, 'LBOL012');
  assert.equal(data.nroFat, '10');
  same(data.cintillos.map((item) => [item.port, item.value]), [
    [1, 'ONT-A'],
    [2, 'ONT-B'],
    [3, '']
  ]);
});

test('omite el borne que no tiene foto y compara el que sí tiene', () => {
  const dom = boot(`
    <input data-label="RF_PLANO" value="LMCO035" />
    <input data-label="RF_NroFAT" value="2" />
    <section>
      <h3>Borne 01</h3>
      <img src="https://amx-peru.fs.ocs.oraclecloud.com/files/borne01.jpg" />
      <input data-label="Z_Num_Cintillo_01" value="6741469" />
    </section>
    <section>
      <h3>Borne 05</h3>
      <label><input type="checkbox" data-label="Z_Cintillo_Nuevo_Borne_05" /> Cintillo Nuevo Borne 05</label>
      <input data-label="Z_Num_Cintillo_05" value="" />
      <select data-label="Z_Estado_Cintillo_05"></select>
    </section>
    <section>
      <h3>Borne 06</h3>
      <input data-label="Z_Foto_Borne_06" value="" />
      <input data-label="Z_Num_Cintillo_06" value="8076241" />
    </section>
    <section>
      <h3>Borne 02</h3>
      <input data-label="Z_Foto_Borne_02" value="archivo-9988" />
      <input data-label="Z_Num_Cintillo_02" value="7918663" />
    </section>
  `);
  const data = api(dom).readOriginData(dom.window.document);
  assert.equal(data.ok, true);
  same(data.cintillos.map((item) => item.port), [1, 2]);
  same(data.skippedPorts, [5, 6]);
});

test('la foto del borne cuenta aunque esté al lado del cintillo y el archivo venga vacío', () => {
  const dom = boot(`
    <input data-label="RF_PLANO" value="LMCO035" />
    <input data-label="RF_NroFAT" value="2" />
    <div id="activity">
      <div class="group-title"><span>Borne 01</span></div>
      <div class="file">
        <img src="https://amx-peru.fs.ocs.oraclecloud.com/rest/ofscCore/v1/activities/1/files/9?thumbnail=true" />
        <input data-label="Z_Foto_Borne_01" value="" />
      </div>
      <div class="field"><input data-label="Z_Num_Cintillo_01" value="6741469" /></div>
      <div class="group-title"><span>Borne 05</span></div>
      <div class="file">
        <img src="/assets/camera-icon.svg" />
        <input data-label="Z_Foto_Borne_05" value="" />
      </div>
      <div class="field"><input data-label="Z_Num_Cintillo_05" value="" /></div>
      <div id="borne2"><span>Borne 02</span></div>
    </div>
  `);
  const host = dom.window.document.createElement('div');
  host.id = 'shot';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<img src="blob:https://amx-peru.fs.ocs.oraclecloud.com/8c1a" />';
  const borne2 = dom.window.document.getElementById('borne2');
  borne2.after(host);
  const field = dom.window.document.createElement('div');
  field.innerHTML = '<input data-label="Z_Num_Cintillo_02" value="7918663" />';
  host.after(field);
  const data = api(dom).readOriginData(dom.window.document);
  assert.equal(data.ok, true);
  same(data.cintillos.map((item) => item.port), [1, 2]);
  same(data.skippedPorts, [5]);
});

test('con foto y sin número deja los cintillos listos para copiar el ODN', () => {
  const dom = boot(`
    <input data-label="RF_PLANO" value="LMJR096" />
    <input data-label="RF_NroFAT" value="31" />
    <section>
      <h3>Borne 01</h3>
      <img src="https://amx-peru.fs.ocs.oraclecloud.com/files/borne01.jpg" />
      <input data-label="Z_Num_Cintillo_01" value="" />
    </section>
    <section>
      <h3>Borne 02</h3>
      <img src="https://amx-peru.fs.ocs.oraclecloud.com/files/borne02.jpg" />
      <input data-label="Z_Num_Cintillo_02" value="111" />
    </section>
  `);
  const ready = api(dom).readOriginData(dom.window.document);
  assert.equal(ready.fillFromOdn, false);
  dom.window.document.querySelector('[data-label="Z_Num_Cintillo_02"]').value = '';
  const empty = api(dom).readOriginData(dom.window.document);
  assert.equal(empty.fillFromOdn, true);
  same(empty.cintillos.map((item) => item.port), [1, 2]);
});

test('escribe el ODN en el cintillo vacío y no pisa uno que ya tiene valor', () => {
  const dom = boot(`
    <input data-label="Z_Num_Cintillo_01" value="" />
    <input data-label="Z_Num_Cintillo_02" value="YA" />
  `);
  const result = api(dom).fillCintillos([
    { port: 1, value: '6741469' },
    { port: 2, value: '999' }
  ]);
  assert.equal(result.ok, true);
  assert.equal(dom.window.document.querySelector('[data-label="Z_Num_Cintillo_01"]').value, '6741469');
  assert.equal(dom.window.document.querySelector('[data-label="Z_Num_Cintillo_02"]').value, 'YA');
});

test('sin fotos ni cintillos igual devuelve el plano para buscar el FAT', () => {
  const dom = boot(`
    <input data-label="RF_PLANO" value="LMJR096-F" />
    <input data-label="RF_NroFAT" value="31" />
    <section>
      <h3>Borne 01</h3>
      <input data-label="Z_Num_Cintillo_01" value="" />
    </section>
    <section>
      <h3>Borne 02</h3>
      <input data-label="Z_Num_Cintillo_02" value="" />
    </section>
  `);
  const data = api(dom).readOriginData(dom.window.document);
  assert.equal(data.ok, true);
  assert.equal(data.noCintillos, true);
  assert.equal(data.plano, 'LMJR096-F');
  assert.equal(data.nroFat, '31');
  same(data.cintillos, []);
});

test('encuentra el buscador dentro de un iframe y dentro de un shadow root', () => {
  const framed = boot('<iframe id="odn"></iframe>');
  const frameDoc = framed.window.document.getElementById('odn').contentDocument;
  frameDoc.body.innerHTML = `
    <input type="password" placeholder="Password" />
    <input id="real" placeholder="Search device" />
  `;
  const found = api(framed).findSearchInput(framed.window.document);
  assert.equal(found, frameDoc.getElementById('real'));

  const shadowed = boot('<div id="host"></div>');
  const host = shadowed.window.document.getElementById('host');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<input id="box" aria-label="Buscar dispositivo" /><input data-label="RF_PLANO" value="NO" />';
  const shadowFound = api(shadowed).findSearchInput(shadowed.window.document);
  assert.equal(shadowFound, shadow.getElementById('box'));
});

test('escribe el plano cuando el buscador aparece después', async () => {
  const dom = boot('<div id="toolbar"></div>');
  const { document } = dom.window;
  const pending = api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 1200, intervalMs: 30, broadcast: false });

  await new Promise((resolve) => setTimeout(resolve, 80));
  document.getElementById('toolbar').innerHTML = `
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">LBOL012</div>
    <div role="tab" id="sub">SUB BOX</div>
    <div role="tab" id="fat">FAT</div>
    <div id="device">LBOL012-S/FAT[01,33,01](10)</div>
    <table id="ports">
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `;
  const result = await pending;
  assert.equal(document.getElementById('q').value, 'LBOL012');
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'LBOL012-S/FAT[01,33,01](10)');
  assert.equal(result.rows[0].status, 'ok');
});

function installFlow(document) {
  document.body.innerHTML = `
    <input id="other" placeholder="Comentario" />
    <label>Device Name <input id="q" placeholder="Device Name" /></label>
    <button type="button" aria-label="Search">Search</button>
    <div role="treeitem" id="node">LBOL012</div>
    <div role="tab" id="fat" hidden>FAT</div>
    <div role="tab" id="sub" hidden>SUB BOX</div>
    <div role="tab" id="end" hidden>END BOX</div>
    <div id="device" hidden></div>
    <table id="ports" hidden>
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody>
        <tr><td>1</td><td>ONT-A</td></tr>
        <tr><td>2</td><td>ONT-B</td></tr>
        <tr><td>3</td><td></td></tr>
      </tbody>
    </table>
  `;
  document.getElementById('node').addEventListener('click', () => {
    document.getElementById('sub').hidden = false;
    document.getElementById('end').hidden = false;
    document.getElementById('fat').hidden = false;
  });
  document.getElementById('fat').addEventListener('click', () => {
    document.getElementById('device').textContent = 'NO-ABRIR';
  });
  document.getElementById('end').addEventListener('click', () => {
    document.getElementById('device').hidden = false;
  });
  document.getElementById('device').addEventListener('click', () => {
    document.getElementById('ports').hidden = false;
  });
}

test('sin cintillos, un FAT sin puertos está en orden y uno con puertos no está regularizado', async () => {
  const empty = boot('<div></div>');
  installFlow(empty.window.document);
  empty.window.document.getElementById('device').textContent = 'LBOL012-F/FAT[01,33,01](10)';
  empty.window.document.querySelector('#ports tbody').replaceChildren();
  const clear = await api(empty).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    cintillos: [],
    noCintillos: true
  }, { timeoutMs: 1500, intervalMs: 20, broadcast: false });
  assert.equal(clear.ok, true);
  assert.equal(clear.verdict, 'clear');
  assert.equal(clear.deviceName, 'LBOL012-F/FAT[01,33,01](10)');

  const occupied = boot('<div></div>');
  installFlow(occupied.window.document);
  occupied.window.document.getElementById('device').textContent = 'LBOL012-F/FAT[01,33,01](10)';
  const blocked = await api(occupied).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    cintillos: [],
    noCintillos: true
  }, { timeoutMs: 1500, intervalMs: 20, broadcast: false });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.verdict, 'unregistered');
  assert.match(blocked.error, /no está regularizado|ODN sí tiene puertos/i);
  assert.match(blocked.error, /Puerto 1: «ONT-A»/);
});

test('con cintillos vacíos copia el ODN del puerto correspondiente', async () => {
  const dom = boot('<div></div>');
  installFlow(dom.window.document);
  dom.window.document.getElementById('device').textContent = 'LBOL012-F/FAT[01,33,01](10)';
  const result = await api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    fillFromOdn: true,
    cintillos: [
      { label: 'Z_Num_Cintillo_01', port: 1, value: '' },
      { label: 'Z_Num_Cintillo_02', port: 2, value: '' },
      { label: 'Z_Num_Cintillo_03', port: 3, value: '' }
    ]
  }, { timeoutMs: 1500, intervalMs: 20, broadcast: false });
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'filled');
  same(result.fills.map((item) => [item.port, item.value]), [
    [1, 'ONT-A'],
    [2, 'ONT-B']
  ]);
  assert.match(result.fillNote, /Sin ODN en el puerto 3/);
});

test('abre el nodo, busca en END BOX si SUB BOX no tiene el FAT y compara el nombre -F', async () => {
  const dom = boot('<iframe id="odn"></iframe>');
  const frame = dom.window.document.getElementById('odn').contentDocument;
  installFlow(frame);
  frame.getElementById('device').textContent = 'LBOL012-F/FAT[01,33,01](10)';
  const result = await api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    cintillos: [
      { label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' },
      { label: 'Z_Num_Cintillo_02', port: 2, value: 'OTRO' },
      { label: 'Z_Num_Cintillo_03', port: 3, value: '' }
    ]
  }, { root: dom.window.document, timeoutMs: 1000, intervalMs: 20, broadcast: false });

  assert.equal(frame.getElementById('q').value, 'LBOL012');
  assert.equal(frame.getElementById('other').value, '');
  assert.equal(result.deviceName, 'LBOL012-F/FAT[01,33,01](10)');
  assert.equal(result.ok, false);
  same(result.rows.map((row) => [row.label, row.status]), [
    ['Num_Cintillo_01', 'ok'],
    ['Num_Cintillo_02', 'mismatch'],
    ['Num_Cintillo_03', 'ok']
  ]);
});

test('si hay un FAT abierto vuelve a Passive Device antes de buscar', async () => {
  const dom = boot(`
    <input id="global" placeholder="Search" />
    <nav class="breadcrumb">
      <a id="back">Passive Device</a>
      <span id="sn">2114260683AAN1031409</span>
    </nav>
    <button id="full">Full Topology</button>
    <div id="node-open">HYTB071-F/FAT[01,15,01](11)</div>
    <div id="list" hidden>
      <div>
        <input id="q" placeholder="Device Name" />
        <div role="tree"><div role="treeitem" id="node">HYTB071-F</div></div>
      </div>
      <div role="tab" id="sub">SUB BOX</div>
      <div id="device">HYTB071-F-F FAT[01,15,01][11]</div>
      <table id="ports">
        <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
        <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
      </table>
    </div>
  `);
  const { document } = dom.window;
  let backClicks = 0;
  document.getElementById('back').addEventListener('click', () => {
    backClicks += 1;
    document.querySelector('nav').hidden = true;
    document.getElementById('full').hidden = true;
    document.getElementById('node-open').hidden = true;
    document.getElementById('list').hidden = false;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 800, intervalMs: 20, broadcast: false });
  assert.ok(backClicks > 0);
  assert.equal(document.getElementById('global').value, '');
  assert.equal(document.getElementById('q').value, 'HYTB071');
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01][11]');
});

test('en el detalle del FAT, Sub Box no impide volver a Passive Device', async () => {
  const dom = boot(`
    <input id="global" placeholder="Search" />
    <nav class="breadcrumb">
      <a id="back">Passive Device</a>
      <span>2114260683AAN1031210</span>
    </nav>
    <button id="full">Full Topology</button>
    <div>Device Type</div>
    <div>Sub Box</div>
    <div id="open-name">HYTB070-F/FAT[04,13,04]][57]</div>
    <div id="list" hidden>
      <div>
        <input id="q" placeholder="Device Name" />
        <div role="tree"><div role="treeitem" id="node">HYTB070-F</div></div>
      </div>
      <div role="tab" id="sub">SUB BOX</div>
      <div id="device">HYTB070-F/FAT[04,13,04]][57]</div>
      <table id="ports">
        <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
        <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
      </table>
    </div>
  `);
  const { document } = dom.window;
  let backClicks = 0;
  document.getElementById('back').addEventListener('click', () => {
    backClicks += 1;
    document.querySelector('nav').hidden = true;
    document.getElementById('full').hidden = true;
    document.getElementById('open-name').hidden = true;
    document.getElementById('list').hidden = false;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB070',
    nroFat: '57',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 800, intervalMs: 20, broadcast: false });
  assert.ok(backClicks > 0);
  assert.equal(document.getElementById('global').value, '');
  assert.equal(document.getElementById('q').value, 'HYTB070');
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HYTB070-F/FAT[04,13,04]][57]');
});

test('no vuelve a Passive Device si SUB BOX ya está en pantalla', async () => {
  const dom = boot(`
    <nav class="breadcrumb">
      <a id="back">Passive Device</a>
      <span>2114260683AAN1031409</span>
    </nav>
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HYTB071-F</div>
    <div role="tab" id="sub">SUB BOX</div>
    <div id="device">HYTB071-F-F FAT[01,15,01][11]</div>
    <table id="ports">
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  let backClicks = 0;
  document.getElementById('back').addEventListener('click', () => {
    backClicks += 1;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 800, intervalMs: 20, broadcast: false });
  assert.equal(backClicks, 0);
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01][11]');
});

test('si el FAT ya está en SUB BOX no sigue al menú END BOX', async () => {
  const dom = boot(`
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HYTB071-F</div>
    <div role="tab" id="sub" class="active">SUBBOX</div>
    <div role="tab" id="end">ENDBOX</div>
    <div id="device">HYTB071-F-F FAT[01,15,01][11]</div>
    <table id="ports">
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  let endClicks = 0;
  document.getElementById('end').addEventListener('click', () => {
    endClicks += 1;
    document.getElementById('device').textContent = 'HYTB071-F-F FAT[09,09,09][99]';
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071-F',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 800, intervalMs: 20, broadcast: false });
  assert.equal(endClicks, 0);
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01][11]');
});

test('abre la pestaña SUBBOX sin espacio y no la salta hacia END BOX', async () => {
  const dom = boot(`
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HYTB071-F</div>
    <div role="tab" id="sub">SUBBOX</div>
    <div role="tab" id="end">ENDBOX</div>
    <div id="device" hidden></div>
    <table id="ports" hidden>
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  let endClicks = 0;
  document.getElementById('sub').addEventListener('click', () => {
    const device = document.getElementById('device');
    device.hidden = false;
    device.textContent = 'HYTB071-F-F FAT[01,15,01] [11]';
  });
  document.getElementById('end').addEventListener('click', () => {
    endClicks += 1;
  });
  document.getElementById('device').addEventListener('click', () => {
    document.getElementById('ports').hidden = false;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 800, intervalMs: 20, broadcast: false });
  assert.equal(endClicks, 0);
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01] [11]');
});

test('la búsqueda deja el paginador en 100 y lo repone si la página lo quita', async () => {
  const dom = boot(`
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HYTB071-F</div>
    <div role="tab" id="sub">SUB BOX</div>
    <div class="el-pagination">
      <span class="el-pagination__sizes"><input id="size" value="10" readonly /></span>
      <button id="next" class="btn-next">next</button>
    </div>
    <ul id="menu" class="el-select-dropdown" hidden>
      <li>10</li><li>20</li><li>50</li><li id="opt100">100</li>
    </ul>
    <div id="device" hidden>HYTB071-F-F FAT[01,15,01][11]</div>
    <table id="ports" hidden>
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  let page = 1;
  const size = document.getElementById('size');
  const menu = document.getElementById('menu');
  const device = document.getElementById('device');
  size.addEventListener('click', () => {
    menu.hidden = false;
  });
  document.getElementById('opt100').addEventListener('click', () => {
    size.value = '100';
    menu.hidden = true;
    device.hidden = page !== 2;
  });
  document.getElementById('next').addEventListener('click', () => {
    page = 2;
    size.value = '10';
    device.hidden = true;
  });
  device.addEventListener('click', () => {
    document.getElementById('ports').hidden = false;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 700, intervalMs: 20, broadcast: false });
  assert.equal(size.value, '100');
  assert.equal(page, 2);
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01][11]');
});

test('el selector de 100 también funciona cuando el número es un texto', async () => {
  const dom = boot(`
    <div class="devui-pagination">
      <span>Total records: 12</span>
      <div class="devui-select" id="box"><span id="shown">10</span></div>
    </div>
    <div id="menu" hidden>
      <div>10</div><div>20</div><div>50</div><div id="opt">100</div>
    </div>
  `);
  const { document } = dom.window;
  document.getElementById('box').addEventListener('click', () => {
    document.getElementById('menu').hidden = false;
  });
  document.getElementById('opt').addEventListener('click', () => {
    document.getElementById('shown').textContent = '100';
    document.getElementById('menu').hidden = true;
  });
  const applied = await api(dom).ensurePageSize(document, 100, 500, 20);
  assert.equal(applied, true);
  assert.equal(document.getElementById('shown').textContent, '100');
});

test('si el paginador ya está en 100 no vuelve a abrirlo', async () => {
  const dom = boot(`
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HYTB071-F</div>
    <div role="tab" id="sub">SUB BOX</div>
    <div class="el-pagination">
      <span class="el-pagination__sizes"><input id="size" value="100" readonly /></span>
    </div>
    <ul id="menu" class="el-select-dropdown" hidden><li id="opt100">100</li><li>10</li></ul>
    <div id="device">HYTB071-F-F FAT[01,15,01][11]</div>
    <table id="ports">
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  let opened = 0;
  document.getElementById('size').addEventListener('click', () => {
    opened += 1;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HYTB071',
    nroFat: '11',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 600, intervalMs: 20, broadcast: false });
  assert.equal(opened, 0);
  assert.equal(document.getElementById('size').value, '100');
  assert.equal(result.deviceName, 'HYTB071-F-F FAT[01,15,01][11]');
});

test('en END BOX sigue a la página siguiente cuando el FAT no está en la primera', async () => {
  const dom = boot(`
    <input id="q" placeholder="Device Name" />
    <div role="treeitem" id="node">HCHC003-S</div>
    <div role="tab">SUB BOX</div>
    <div role="tab" id="end">END BOX</div>
    <button id="next" class="btn-next" disabled>next</button>
    <div id="device" hidden title="HCHC003-S/FAT[01,33,01](10)">HCHC003-S/FA...</div>
    <table id="ports" hidden>
      <thead><tr><th>Port No</th><th>ONT Name</th></tr></thead>
      <tbody><tr><td>1</td><td>ONT-A</td></tr></tbody>
    </table>
  `);
  const { document } = dom.window;
  document.getElementById('end').addEventListener('click', () => {
    document.getElementById('next').disabled = false;
  });
  document.getElementById('next').addEventListener('click', () => {
    document.getElementById('device').hidden = false;
  });
  document.getElementById('device').addEventListener('click', () => {
    document.getElementById('ports').hidden = false;
  });
  const result = await api(dom).searchAndValidate({
    plano: 'HCHC003-S',
    nroFat: '10',
    cintillos: [{ label: 'Z_Num_Cintillo_01', port: 1, value: 'ONT-A' }]
  }, { timeoutMs: 400, intervalMs: 20, broadcast: false });
  assert.equal(document.getElementById('q').value, 'HCHC003-S');
  assert.equal(result.ok, true);
  assert.equal(result.deviceName, 'HCHC003-S/FAT[01,33,01](10)');
});

test('prioriza el buscador que está junto al árbol del plano', () => {
  const dom = boot(`
    <input id="global" placeholder="Search" />
    <div id="side">
      <input id="tree-search" />
      <div role="tree"><div role="treeitem">HCHC003-S</div></div>
    </div>
  `);
  assert.equal(api(dom).findSearchInput(dom.window.document).id, 'tree-search');
});

test('si el visualizador solo tiene un campo de texto, ese es el buscador', () => {
  const dom = boot('<input id="solo" />');
  assert.equal(api(dom).findSearchInput(dom.window.document), dom.window.document.getElementById('solo'));
  const busy = boot('<input id="a" /><input id="b" />');
  assert.equal(api(busy).findSearchInput(busy.window.document), null);
});

test('informa si ODN no tiene buscador', async () => {
  const dom = boot('<p>ODN todavía vacío</p>');
  const result = await api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    cintillos: [{ port: 1, value: 'A', label: 'Z_Num_Cintillo_01' }]
  }, { timeoutMs: 80, intervalMs: 20, broadcast: false });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'search');
});

test('lee cada Port No y ONT Name aunque NCE parta la tabla y pagine', async () => {
  const dom = boot(`<div class="ev_table" id="ports">
    <div class="ev_table_head"><table class="ev_table_tb"><thead><tr>
      <th><div class="ev_divHed_Text" title="Port No">Port No</div></th>
      <th><div class="ev_divHed_Text" title="ONT Name">ONT Name</div></th>
      <th>ONT SN</th>
    </tr></thead></table></div>
    <div class="ev_table_content"><table class="ev_table_tb"><tbody id="body">
      <tr data-id="0"><td title="1">1</td><td title="6607296">6607296</td><td>6607296</td></tr>
      <tr data-id="4"><td title="5">5</td><td title="6783165">6783165</td><td>6783165</td></tr>
    </tbody></table></div>
    <div class="ev_paging ev_table_paging">
      <span class="ev_paging_count">Total records: 8</span>
      <span class="ev_paging_arrow_boarder" aria-label="下一页" id="next"><span class="ev_paging_right_arrow"></span></span>
    </div>
  </div>`);
  const doc = dom.window.document;
  const first = api(dom).findPortTable(doc);
  same(first.rows.map((row) => [row.port, row.ont]), [[1, '6607296'], [5, '6783165']]);
  doc.getElementById('next').addEventListener('click', () => {
    doc.getElementById('body').innerHTML = '<tr><td title="6">6</td><td title="7000001">7000001</td><td>x</td></tr><tr><td title="8">8</td><td title="7000008">7000008</td><td>x</td></tr>';
    doc.getElementById('next').className = 'ev_paging_arrow_boarder ev_paging_boarder_locked';
  });
  const rows = await api(dom).collectPortRows(doc, 500, 20);
  same(rows.map((row) => [row.port, row.ont]), [[1, '6607296'], [5, '6783165'], [6, '7000001'], [8, '7000008']]);
  const compared = api(dom).buildComparison([
    { port: 1, value: '6607296', label: 'Z_Num_Cintillo_01' },
    { port: 6, value: '7000001', label: 'Z_Num_Cintillo_06' },
    { port: 8, value: 'otro', label: 'Z_Num_Cintillo_08' }
  ], rows);
  same(compared.map((row) => row.status), ['ok', 'ok', 'mismatch']);
});

test('al revisar los puertos deja el listado en 10 y nombra el cintillo mal', async () => {
  const dom = boot(`<div class="ev_table" id="ports">
    <div class="ev_table_head"><table><thead><tr>
      <th>Port No</th><th>ONT Name</th>
    </tr></thead></table></div>
    <div class="ev_table_content"><table><tbody id="body">
      <tr><td>1</td><td>6741469</td></tr>
      <tr><td>2</td><td>7918663</td></tr>
    </tbody></table></div>
    <div class="ev_paging">
      <span class="ev_paging_count">Total records: 3</span>
      <span class="ev_select" id="size" title="5">5</span>
    </div>
  </div>
  <div id="menu" hidden>
    <div id="opt5">5</div>
    <div id="opt10">10</div>
  </div>`);
  const doc = dom.window.document;
  doc.getElementById('size').addEventListener('click', () => {
    doc.getElementById('menu').hidden = false;
  });
  doc.getElementById('opt10').addEventListener('click', () => {
    const size = doc.getElementById('size');
    size.title = '10';
    size.textContent = '10';
    doc.getElementById('body').innerHTML = '<tr><td>1</td><td>6741469</td></tr><tr><td>2</td><td>7918663</td></tr><tr><td>6</td><td>8076241</td></tr>';
    doc.getElementById('menu').hidden = true;
  });
  const rows = await api(dom).collectPortRows(doc, 800, 20);
  assert.equal(doc.getElementById('size').title, '10');
  same(rows.map((row) => [row.port, row.ont]), [[1, '6741469'], [2, '7918663'], [6, '8076241']]);
  const compared = api(dom).buildComparison([
    { port: 1, value: '6741469', label: 'Z_Num_Cintillo_01' },
    { port: 2, value: '111', label: 'Z_Num_Cintillo_02' }
  ], rows);
  const text = api(dom).describeBadCintillos(compared);
  assert.match(text, /Cintillo 02 está mal/);
  assert.match(text, /Oracle «111»/);
  assert.match(text, /puerto 2 «7918663»/);
  assert.doesNotMatch(text, /Cintillo 01/);
});

test('la alerta se dibuja dentro de la página y no usa notificaciones de Chrome', () => {
  const dom = boot();
  const shown = api(dom).showPageNotice({
    tone: 'error',
    title: 'No encontré el FAT',
    body: 'Búscalo manualmente en SUB BOX o END BOX.'
  });
  assert.equal(shown, true);
  const host = dom.window.document.getElementById('odn-asistente-notice');
  const card = host.shadowRoot.querySelector('.card');
  const style = host.shadowRoot.querySelector('style').textContent;
  assert.equal(card.dataset.tone, 'error');
  assert.match(card.textContent, /No encontré el FAT/);
  assert.match(card.textContent, /Búscalo manualmente/);
  assert.match(style, /@keyframes odn-enter/);
  assert.match(style, /@keyframes odn-shake/);
  assert.equal(typeof dom.window.chrome.notifications, 'undefined');
});

// ───────────────────────── Etapa 1 (v3.1.0) ─────────────────────────

test('Etapa 1 · nomenclatura: valida el formato y propone el nombre correcto', () => {
  const { revisarNombreFat } = api(boot());
  const ok = revisarNombreFat('CZSS052-F/FAT[01,85,01](04)', 'CZSS052-F', '4');
  assert.equal(ok.valido, true);
  assert.equal(ok.difiereDeToa, false);
  assert.equal(revisarNombreFat('HYHY023-S/FAT[01,03,03][1,04,03](08)', 'HYHY023-S', '8').valido, true);

  const plano = revisarNombreFat('PLANO CZSS052-F [01,85,01](04)', 'CZSS052-F', '4');
  assert.equal(plano.valido, false);
  assert.equal(plano.propuesta, 'CZSS052-F/FAT[01,85,01](04)');
  assert.ok(plano.motivos.length > 0);

  assert.equal(revisarNombreFat('ICAX019-S/FAT[01,98,01}(108)', 'ICAX019-S', '108').propuesta, 'ICAX019-S/FAT[01,98,01](108)');
  assert.equal(revisarNombreFat('lbol012-s/FAT[01,33,01](010)', 'LBOL012-S', '10').valido, false);
  assert.equal(revisarNombreFat('LBOL012-S/FAT[01,33,01](010)', 'LBOL012-S', '10').valido, false);

  const distinto = revisarNombreFat('CZSS052-F/FAT[01,85,01](05)', 'CZSS052-F', '4');
  assert.equal(distinto.difiereDeToa, true);
  assert.match(distinto.textoToa, /FAT 4/);
  assert.equal(distinto.propuesta, 'CZSS052-F/FAT[01,85,01](04)');
});

test('Etapa 1 · regla de cantidad y cero inicial', () => {
  const { revisarConteo, sinCeroInicial } = api(boot());
  const igual = revisarConteo([{ port: 1 }, { port: 7 }], [{ port: 1, ont: '7783011' }, { port: 7, ont: '7378321' }]);
  assert.equal(igual.coincide, true);
  const distinto = revisarConteo([{ port: 1 }], [{ port: 1, ont: '7783011' }, { port: 7, ont: '7378321' }]);
  assert.equal(revisarConteo([{ port: 1 }], [{ port: 1, ont: 'A' }, { port: 3, ont: '' }]).coincide, true);
  assert.equal(distinto.coincide, false);
  assert.match(distinto.texto, /TOA tiene 1 borne\(s\) con foto y ODN tiene 2 puerto\(s\)/);
  assert.equal(revisarConteo([], [], 3).puertosOdn, 3);
  assert.equal(sinCeroInicial('07783011'), '7783011');
  assert.equal(sinCeroInicial('7783011'), '7783011');
  assert.equal(sinCeroInicial('ONT-A'), 'ONT-A');
});

test('Etapa 1 · al completar cintillos informa cantidad distinta y revisa el nombre', async () => {
  const dom = boot('<div></div>');
  installFlow(dom.window.document);
  dom.window.document.getElementById('device').textContent = 'LBOL012-F/FAT[01,33,01](10)';
  const result = await api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    fillFromOdn: true,
    cintillos: [
      { label: 'Z_Num_Cintillo_01', port: 1, value: '' },
      { label: 'Z_Num_Cintillo_02', port: 2, value: '' },
      { label: 'Z_Num_Cintillo_03', port: 3, value: '' }
    ]
  }, { timeoutMs: 1500, intervalMs: 20, broadcast: false });
  assert.equal(result.verdict, 'filled');
  assert.equal(result.conteo.coincide, false);
  assert.equal(result.conteo.fotosToa, 3);
  assert.equal(result.conteo.puertosOdn, 2);
  assert.match(result.fillNote, /Cantidad distinta/);
  assert.equal(result.nomenclatura.valido, true);
});

test('Etapa 1 · nombre fuera de nomenclatura se detecta aunque el FAT se encuentre', async () => {
  const dom = boot('<div></div>');
  installFlow(dom.window.document);
  dom.window.document.getElementById('device').textContent = 'PLANO LBOL012-F [01,33,01](10)';
  const result = await api(dom).searchAndValidate({
    plano: 'LBOL012',
    nroFat: '10',
    fillFromOdn: true,
    cintillos: [
      { label: 'Z_Num_Cintillo_01', port: 1, value: '' },
      { label: 'Z_Num_Cintillo_02', port: 2, value: '' }
    ]
  }, { timeoutMs: 1500, intervalMs: 20, broadcast: false });
  assert.equal(result.stage, 'done');
  assert.equal(result.conteo.coincide, true);
  assert.equal(result.nomenclatura.valido, false);
  assert.equal(result.nomenclatura.propuesta, 'LBOL012-F/FAT[01,33,01](10)');
});

test('Etapa 1 · diagnóstico registra errores con causa y texto para copiar', async () => {
  const dom = boot();
  const ODN = dom.window.__ODN_ASISTENTE__;
  ODN.registrarResultado({ ok: false, stage: 'device', plano: 'CZSS052-F', nroFat: '4', error: 'No encontré el FAT 4.' });
  ODN.registrarResultado({ ok: false, stage: 'done', verdict: 'filled', conteo: { coincide: false, texto: 'Cantidad distinta: 1 y 2' } });
  const lista = await ODN.leerDiagnostico();
  same(lista.map((r) => r.codigo), ['E-ODN-05', 'E-VAL-01']);
  const texto = ODN.textoDiagnostico(lista);
  assert.match(texto, /DIAGNÓSTICO ODN ASISTENTE/);
  assert.match(texto, /E-ODN-05/);
  assert.match(texto, /Causa probable:/);
  assert.match(texto, /Qué revisar:/);
  const fallo = await ODN.protegido('prueba', () => { throw new Error('explotó'); }, 'respaldo');
  assert.equal(fallo, 'respaldo');
  const conExcepcion = await ODN.leerDiagnostico();
  assert.equal(conExcepcion.at(-1).codigo, 'E-EXT-01');
  assert.match(conExcepcion.at(-1).pila, /explotó|Error/);
});

test('Etapa 1 · manifest carga todos los módulos y el diagnóstico va primero', () => {
  assert.equal(contentFiles[0], 'content/00-diagnostico.js');
  assert.ok(contentFiles.includes('content/03-nomenclatura.js'));
  assert.ok(manifest.permissions.includes('storage'));
  const dom = boot();
  const cargados = Object.keys(dom.window.__ODN_ASISTENTE__.cargados);
  assert.equal(cargados.length, contentFiles.length);
});
