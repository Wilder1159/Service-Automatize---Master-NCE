/**
 * ODN Asistente · Limpieza ODN · Apps Script (v3.8.0)
 *
 * Se pega en la hoja «LIMPIEZA ODN» → Extensiones → Apps Script, y se implementa como
 * «Aplicación web» (Ejecutar como: Yo · Quién tiene acceso: Cualquier persona).
 * La extensión le habla con POST (JSON) y una clave secreta.
 *
 * Acciones:
 *   hojas     → lista de hojas que tienen la columna Device_SN.
 *   contar    → { libres, mias } filas por limpiar y filas reservadas al asesor.
 *   reservar  → reserva hasta n filas escribiendo el nombre del asesor en ASESOR.
 *               Primero devuelve las que ya estaban reservadas a su nombre.
 *   escribir  → TERMINADO (Device_Name) u OBSERVADO (OBSERVACIONES) + ASESOR + ESTADO + FECHA.
 *   liberar   → PENDIENTE: borra el ASESOR y deja la fila como estaba.
 *
 * Filas que se toman: TIPO = PRIORIZAR o INSTALACIONES, ASESOR vacío y ESTADO vacío o PENDIENTE.
 * Las columnas se buscan por su encabezado (no importa el orden). La columna F (foto) no se toca.
 */

// Cambia esta clave por una tuya y escribe la MISMA en el panel de Limpieza de la extensión.
const CLAVE_SECRETA = 'CAMBIA-ESTA-CLAVE';

const TIPOS_VALIDOS = ['PRIORIZAR', 'INSTALACIONES'];
const ESTADOS_LIBRES = ['', 'PENDIENTE'];
const COLUMNAS = {
  deviceName: 'DEVICENAME',
  sn: 'DEVICESN',
  tipo: 'TIPO',
  asesor: 'ASESOR',
  estado: 'ESTADO',
  observaciones: 'OBSERVACIONES',
  fecha: 'FECHA'
};

function doGet() {
  return salida({ ok: true, mensaje: 'Limpieza ODN activo. Usa la extensión para trabajar.' });
}

function doPost(e) {
  let p;
  try {
    p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return salida({ ok: false, error: 'Pedido no válido (no es JSON).' });
  }
  if (!p.clave || p.clave !== CLAVE_SECRETA) return salida({ ok: false, codigo: 'clave', error: 'Clave incorrecta.' });
  try {
    switch (p.accion) {
      case 'hojas': return salida(hojas());
      case 'contar': return salida(contar(p));
      case 'reservar': return salida(conBloqueo(() => reservar(p)));
      case 'escribir': return salida(conBloqueo(() => escribir(p)));
      case 'liberar': return salida(conBloqueo(() => liberar(p)));
      default: return salida({ ok: false, error: `Acción desconocida: ${p.accion}` });
    }
  } catch (err) {
    return salida({ ok: false, error: String((err && err.message) || err) });
  }
}

function salida(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

// Un asesor a la vez escribe en la hoja (evita que dos tomen la misma fila).
function conBloqueo(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'La hoja está ocupada por otro asesor. Intenta en unos segundos.' };
  try {
    const r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    lock.releaseLock();
  }
}

function compacto(v) {
  return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function texto(v) {
  return String(v == null ? '' : v).trim();
}

function mismoAsesor(a, b) {
  return compacto(a) !== '' && compacto(a) === compacto(b);
}

// Lee la hoja y ubica los encabezados (en una de las primeras 10 filas).
function leerHoja(nombre) {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = libro.getSheetByName(nombre);
  if (!hoja) throw new Error(`No existe la hoja «${nombre}».`);
  const valores = hoja.getDataRange().getValues();
  for (let f = 0; f < Math.min(10, valores.length); f += 1) {
    const enc = valores[f].map(compacto);
    if (!enc.includes(COLUMNAS.sn)) continue;
    const col = {};
    const faltan = [];
    Object.keys(COLUMNAS).forEach((k) => {
      const i = enc.indexOf(COLUMNAS[k]);
      if (i < 0) faltan.push(COLUMNAS[k]); else col[k] = i;
    });
    if (faltan.length) throw new Error(`En «${nombre}» faltan las columnas: ${faltan.join(', ')}.`);
    return { hoja, valores, filaEnc: f, col };
  }
  throw new Error(`En «${nombre}» no encontré el encabezado Device_SN.`);
}

function hojas() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  const todas = libro.getSheets().map((h) => h.getName());
  const conSn = todas.filter((n) => {
    try { leerHoja(n); return true; } catch (e) { return false; }
  });
  return { ok: true, hojas: conSn.length ? conSn : todas };
}

function esLibre(fila, col) {
  return TIPOS_VALIDOS.includes(compacto(fila[col.tipo]))
    && texto(fila[col.asesor]) === ''
    && ESTADOS_LIBRES.includes(compacto(fila[col.estado]))
    && texto(fila[col.sn]) !== '';
}

function esMia(fila, col, asesor) {
  return mismoAsesor(fila[col.asesor], asesor)
    && ESTADOS_LIBRES.includes(compacto(fila[col.estado]))
    && texto(fila[col.sn]) !== '';
}

function contar(p) {
  const d = leerHoja(p.hoja);
  let libres = 0;
  let mias = 0;
  for (let f = d.filaEnc + 1; f < d.valores.length; f += 1) {
    if (esLibre(d.valores[f], d.col)) libres += 1;
    else if (p.asesor && esMia(d.valores[f], d.col, p.asesor)) mias += 1;
  }
  return { ok: true, libres, mias };
}

function datoFila(d, f) {
  const fila = d.valores[f];
  return { fila: f + 1, sn: texto(fila[d.col.sn]), deviceName: texto(fila[d.col.deviceName]), tipo: texto(fila[d.col.tipo]), estado: texto(fila[d.col.estado]) };
}

function reservar(p) {
  if (!texto(p.asesor)) return { ok: false, error: 'Falta el nombre del asesor.' };
  const d = leerHoja(p.hoja);
  const n = Math.max(1, Math.min(20, Number(p.n) || 5));
  const excluir = (p.excluir || []).map(Number);
  const filas = [];
  // 1) Las que ya estaban reservadas a su nombre.
  for (let f = d.filaEnc + 1; f < d.valores.length && filas.length < n; f += 1) {
    if (excluir.includes(f + 1)) continue;
    if (esMia(d.valores[f], d.col, p.asesor)) filas.push(datoFila(d, f));
  }
  // 2) Filas libres: se reservan escribiendo el nombre en ASESOR.
  for (let f = d.filaEnc + 1; f < d.valores.length && filas.length < n; f += 1) {
    if (excluir.includes(f + 1)) continue;
    if (!esLibre(d.valores[f], d.col)) continue;
    d.hoja.getRange(f + 1, d.col.asesor + 1).setValue(p.asesor);
    d.valores[f][d.col.asesor] = p.asesor;
    filas.push(datoFila(d, f));
  }
  return { ok: true, filas };
}

// Ubica la fila: el número que mandó la extensión, comprobando que tenga el mismo Device_SN.
// Si alguien ordenó la hoja, se busca el SN (solo si aparece una vez).
function ubicarFila(d, p) {
  const indice = Number(p.fila) - 1;
  const sn = texto(p.sn);
  if (!sn) return indice > d.filaEnc && indice < d.valores.length ? indice : -1;
  if (indice > d.filaEnc && indice < d.valores.length && texto(d.valores[indice][d.col.sn]) === sn) return indice;
  const iguales = [];
  for (let f = d.filaEnc + 1; f < d.valores.length; f += 1) if (texto(d.valores[f][d.col.sn]) === sn) iguales.push(f);
  return iguales.length === 1 ? iguales[0] : -1;
}

function fechaHoy() {
  const zona = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  return Utilities.formatDate(new Date(), zona, 'dd/MM/yyyy');
}

function escribir(p) {
  const estado = compacto(p.estado);
  if (!['TERMINADO', 'OBSERVADO'].includes(estado)) return { ok: false, error: `Estado no válido: ${p.estado}` };
  if (!texto(p.asesor)) return { ok: false, error: 'Falta el nombre del asesor.' };
  const d = leerHoja(p.hoja);
  const f = ubicarFila(d, p);
  if (f < 0) return { ok: false, error: `No encontré la fila ${p.fila} con SN ${p.sn} (¿se movió o se borró?).` };
  const actual = texto(d.valores[f][d.col.asesor]);
  if (actual && !mismoAsesor(actual, p.asesor)) return { ok: false, codigo: 'ocupada', error: `La fila ${f + 1} ya la tomó ${actual}.` };
  const celda = (c) => d.hoja.getRange(f + 1, c + 1);
  celda(d.col.asesor).setValue(p.asesor);
  if (estado === 'TERMINADO') celda(d.col.deviceName).setValue(texto(p.deviceName));
  if (estado === 'OBSERVADO') celda(d.col.observaciones).setValue(texto(p.observaciones));
  celda(d.col.estado).setValue(estado);
  celda(d.col.fecha).setNumberFormat('@').setValue(fechaHoy());
  return { ok: true, fila: f + 1 };
}

function liberar(p) {
  const d = leerHoja(p.hoja);
  const f = ubicarFila(d, p);
  if (f < 0) return { ok: false, error: `No encontré la fila ${p.fila} con SN ${p.sn}.` };
  const fila = d.valores[f];
  if (!mismoAsesor(fila[d.col.asesor], p.asesor)) return { ok: true, sinCambio: true };
  if (['TERMINADO', 'OBSERVADO'].includes(compacto(fila[d.col.estado]))) return { ok: true, sinCambio: true };
  d.hoja.getRange(f + 1, d.col.asesor + 1).setValue('');
  return { ok: true, fila: f + 1 };
}
