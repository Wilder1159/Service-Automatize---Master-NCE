// ODN Asistente · 02-nombres-y-comparacion.js
// Reconoce el Device Name del FAT y compara cintillos contra puertos.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['02-nombres-y-comparacion']) return;

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeName(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  }

  function planoHeadSource(plano) {
    const raw = String(plano ?? '').trim();
    if (!raw) return '';
    const source = escapeRegExp(raw).replace(/-/g, '[-_]');
    const dash = '[-_\\u2010\\u2011\\u2013\\u2014\\u2212]'; // v3.11.0: «_» cuenta como «-» (JNTM021_F)
    const typed = `(?:${dash}[SF]|AS|BS|SR)`;
    const repeated = `(?:${dash}[SF])*`;
    if (/(?:-S|-F|AS|BS|SR)$/i.test(raw)) return `${source}${repeated}`;
    return `${source}${typed}?${repeated}`;
  }

  function significantNumber(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    if (!digits) return null;
    return digits.replace(/^0+/, '') || '0';
  }

  function deviceNameRegExp(plano) {
    const source = planoHeadSource(plano);
    if (!source) return null;
    return new RegExp(source, 'i');
  }

  // ── Coincidencia del FAT (v3.4.0) ──
  // 1) El número de FAT se compara SOLO con el que está entre paréntesis al final: (02).
  //    Antes se aceptaba cualquier número del nombre y un [01,02,02] hacía «coincidir» el FAT 2.
  // 2) Si el nombre en ODN está mal escrito, se acepta solo con ≥ 90 % de similitud entre
  //    «PLANO(NN)» de TOA y «PLANO(NN)» de ODN (los grupos [..] no cuentan) y el MISMO número.
  //    v3.11.1: y además solo si la diferencia es de formato (mismas letras y números del plano).
  const UMBRAL_SIMILITUD = 0.9;

  function levenshtein(a, b) {
    const x = String(a);
    const y = String(b);
    let previo = Array.from({ length: y.length + 1 }, (_, j) => j);
    for (let i = 1; i <= x.length; i += 1) {
      const actual = [i];
      for (let j = 1; j <= y.length; j += 1) {
        actual[j] = Math.min(previo[j] + 1, actual[j - 1] + 1, previo[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      }
      previo = actual;
    }
    return previo[y.length];
  }

  // Cabeza (plano) y número final de un Device Name: «0SMRJ008-F/FAT[01,37,01](04)» → {head:'0SMRJ008-F', num:'4'}
  function partesFat(nombre) {
    const t = normalizeName(nombre).replace(/[‐‑–—−_]/g, '-');
    const head = (t.split(/\/|\s*FAT\b|\[/)[0] || '').replace(/[^A-Z0-9-]/g, '');
    const parentesis = [...t.matchAll(/\((\d{1,3})\)/g)];
    const num = parentesis.length ? parentesis[parentesis.length - 1][1] : ((t.match(/(\d+)\D*$/) || [])[1] || '');
    return { head, num: significantNumber(num), conParentesis: parentesis.length > 0 };
  }

  // v3.11.1: «esqueleto» = solo letras y números (sin guiones, «_», puntos, espacios ni paréntesis).
  // Dos planos con el mismo esqueleto se escriben distinto pero son el MISMO plano (AQPP062_F = AQPP062-F).
  // Si cambia una letra o un número (AQPP063-F ≠ AQPP062-F), son planos distintos.
  function esqueleto(valor) {
    return normalizeName(valor).replace(/[^A-Z0-9]/g, '');
  }

  // true = el nombre de ODN difiere del plano de TOA solo en el formato (símbolos, mayúsculas, espacios).
  function soloFormato(nombre, plano) {
    const head = partesFat(nombre).head;
    return Boolean(head) && esqueleto(head) === esqueleto(plano);
  }

  // 0..1. El número debe ser igual; si no, 0.
  // v3.11.1: si solo cambia el formato, 0,99 (se acepta solo). Si cambia una letra o un número del plano,
  // el puntaje se calcula igual, pero extraerDifuso NO lo acepta solo: lo guarda como «parecido» para preguntar.
  function similitudFat(nombre, plano, nroFat) {
    const odn = partesFat(nombre);
    const wanted = significantNumber(nroFat);
    const toaHead = normalizeName(plano).replace(/[‐‑–—−_]/g, '-').replace(/[^A-Z0-9-]/g, '');
    if (!odn.head || !odn.num || !wanted || !toaHead || odn.num !== wanted) return 0;
    const k1 = `${odn.head}(${odn.num.padStart(2, '0')})`;
    const k2 = `${toaHead}(${wanted.padStart(2, '0')})`;
    if (k1 === k2) return 1;
    if (esqueleto(odn.head) === esqueleto(toaHead)) return 0.99;
    return Math.min(0.98, 1 - levenshtein(k1, k2) / Math.max(k1.length, k2.length));
  }

  // Nombres parecidos con una letra o un número distinto: no se aceptan solos; el panel pregunta «¿Es este?».
  function anotarParecido(nombre) {
    const lista = Array.isArray(ODN.parecidosFat) ? ODN.parecidosFat : (ODN.parecidosFat = []);
    const clave = normalizeName(nombre).replace(/\s+/g, '');
    if (!lista.some((n) => normalizeName(n).replace(/\s+/g, '') === clave) && lista.length < 6) lista.push(nombre);
  }

  // Posibles Device Names dentro de un texto (para la regla del 90 %).
  function nombresEnTexto(texto) {
    return [...String(texto ?? '').matchAll(/[A-Z0-9][A-Z0-9_\-‐‑–—−]{3,16}\s*\/?\s*FAT[^\s,;]*(?:,[^\s;]*)*(?:\s*[-_]?\s*EXP\b)?/gi)]
      .map((m) => m[0].replace(/\s+/g, '').replace(/[.;]+$/, ''));
  }

  // Puntaje de un nombre ya extraído: 1 si coincide por la regla estricta (plano reconocido + número exacto),
  // si no, su similitud (≥ 0,9 para aceptarse).
  function puntajeFat(nombre, plano, nroFat) {
    return extraerEstricto(String(nombre ?? '').replace(/\s+/g, ' ').trim(), plano, nroFat) ? 1 : similitudFat(nombre, plano, nroFat);
  }

  function extractDeviceName(text, plano, nroFat) {
    const trimmed = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!trimmed) return null;
    // Nombre elegido por el usuario entre varios parecidos (BUSCAR_FAT con nombreExacto).
    if (ODN.nombreForzado) {
      const forzado = normalizeName(ODN.nombreForzado).replace(/\s+/g, '');
      return normalizeName(trimmed).replace(/\s+/g, '').includes(forzado) ? ODN.nombreForzado : null;
    }
    return extraerEstricto(trimmed, plano, nroFat) || extraerDifuso(trimmed, plano, nroFat);
  }

  function extraerEstricto(trimmed, plano, nroFat) {
    const wanted = significantNumber(nroFat);
    const headSource = planoHeadSource(plano);
    if (!trimmed || !wanted || !headSource) return null;

    // 1) Plano reconocido + número EXACTO entre paréntesis.
    const head = new RegExp(headSource, 'ig');
    let found = head.exec(trimmed);
    while (found) {
      const tailStart = found.index + found[0].length;
      const tail = trimmed.slice(tailStart, tailStart + 80);
      // Lo que sigue al plano debe ser «/FAT…», « FAT…» o « [..](NN)» (así «LBOL012-X/FAT…» no pasa por LBOL012).
      const token = tail.match(/^(?:[\s\/]*FAT[^\s]*|\s*[\[({][^\s]*)(?:\s+[\[({][^\s]*)?/i);
      if (token) {
        const t = token[0];
        const parentesis = [...t.matchAll(/\((\d{1,3})\)/g)];
        // Número del FAT: el ÚLTIMO entre paréntesis; si no hay paréntesis (mal escrito), el último número.
        const numero = parentesis.length ? parentesis[parentesis.length - 1] : [...t.matchAll(/\d+/g)].pop();
        const valor = numero ? (parentesis.length ? numero[1] : numero[0]) : null;
        if (valor && significantNumber(valor) === wanted) {
          let fin = numero.index + numero[0].length;
          // v3.11.0: EXP / Exp pegado, con guion o con espacio: «(103)EXP», «103EXP», «(103EXP)», «(103) Exp», «(103)-EXP».
          const exp = tail.slice(fin).match(/^\s*[)\]}]*\s*[-_]?\s*EXP\b\)?/i);
          if (exp) fin += exp[0].length;
          else while (fin < t.length && /[)\]}]/.test(t.charAt(fin))) fin += 1;
          let inicio = found.index; // incluir lo pegado delante (ej. «0SMRJ008-F»): el nombre se toma completo
          while (inicio > 0 && /[A-Z0-9]/i.test(trimmed.charAt(inicio - 1))) inicio -= 1;
          const nombre = trimmed.slice(inicio, tailStart + fin).trim();
          // v3.11.0: con «Expansión» marcada en TOA solo sirve el FAT con EXP; sin marcar, el que no lo tiene.
          if (cumpleExpansion(nombre)) return nombre;
        }
      }
      if (head.lastIndex <= found.index) head.lastIndex = found.index + 1;
      found = head.exec(trimmed);
    }

    return null;
  }

  // 2) Nombre mal escrito: ≥ 90 % de similitud y el mismo número.
  // v3.11.0: EXP en cualquier forma al final (EXP, Exp, -EXP, « EXP», «103EXP)»).
  function tieneExp(nombre) {
    return /\d\s*\)?\s*[-_]?\s*EXP\b\)?\s*$/i.test(String(nombre ?? '').trim());
  }

  // ODN.expansionBuscada: true (casilla «Expansión» marcada en TOA), false (sin marcar) o null (no se filtra).
  function cumpleExpansion(nombre) {
    if (typeof ODN.expansionBuscada !== 'boolean') return true;
    return tieneExp(nombre) === ODN.expansionBuscada;
  }

  // v3.11.1: la similitud solo corrige errores de ESCRITURA (formato). Un nombre con otra letra u otro
  // número en el plano no se toma: se anota en ODN.parecidosFat para que el usuario confirme con la foto.
  function extraerDifuso(trimmed, plano, nroFat) {
    let mejor = null;
    let mejorPuntaje = 0;
    for (const candidato of nombresEnTexto(trimmed)) {
      if (!cumpleExpansion(candidato)) continue;
      const puntaje = similitudFat(candidato, plano, nroFat);
      if (puntaje < UMBRAL_SIMILITUD) continue;
      if (!soloFormato(candidato, plano)) {
        anotarParecido(candidato);
        continue;
      }
      if (puntaje > mejorPuntaje) {
        mejor = candidato;
        mejorPuntaje = puntaje;
      }
    }
    return mejor;
  }

  function portFromLabel(label) {
    const match = String(label ?? '').match(/(\d+)\s*$/);
    if (!match) return null;
    const port = Number.parseInt(match[1], 10);
    return Number.isFinite(port) ? port : null;
  }

  function portFromCell(text) {
    const raw = String(text ?? '').trim();
    if (!raw) return null;
    if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10);
    const labeled = raw.match(/port\s*(?:no\.?|n[ºo]\.?)?\s*(\d+)/i);
    if (labeled) return Number.parseInt(labeled[1], 10);
    if (/^\d+\b/.test(raw) && raw.length <= 12) {
      return Number.parseInt(raw, 10);
    }
    return null;
  }

  function cintilloName(port, label) {
    const match = String(label ?? '').match(/Num_Cintillo_\d+/i);
    if (match) return match[0].replace(/num_cintillo_/i, 'Num_Cintillo_');
    return `Num_Cintillo_${String(port).padStart(2, '0')}`;
  }

  function namesMatch(oracleValue, ontValue) {
    const oracle = normalizeName(oracleValue);
    const ont = normalizeName(ontValue);
    if (oracle === ont) return true;
    if (oracle && ont && /^\d+$/.test(oracle) && /^\d+$/.test(ont)) {
      return String(Number.parseInt(oracle, 10)) === String(Number.parseInt(ont, 10));
    }
    return false;
  }

  function buildComparison(cintillos, tableRows) {
    const oracleByPort = new Map();
    for (const item of cintillos || []) {
      const port = Number(item?.port);
      if (!Number.isFinite(port)) continue;
      oracleByPort.set(port, item);
    }
    const ontByPort = new Map();
    for (const row of tableRows || []) {
      if (row?.port != null) ontByPort.set(row.port, row);
    }
    return [...oracleByPort.keys()].sort((a, b) => a - b).map((port) => {
      const oracle = oracleByPort.get(port);
      const ontRow = ontByPort.get(port);
      const oracleValue = oracle?.value ?? '';
      const ontValue = ontRow?.ont ?? '';
      let status = 'mismatch';
      if (!ontRow) status = 'missing';
      else if (!normalizeName(oracleValue) && !normalizeName(ontValue)) status = 'ok';
      else if (namesMatch(oracleValue, ontValue)) status = 'ok';
      return {
        port,
        label: cintilloName(port, oracle?.label),
        oracle: oracleValue,
        ont: ontValue,
        status
      };
    });
  }

  Object.assign(ODN, { tieneExp, cumpleExpansion, esqueleto, soloFormato, anotarParecido,
    UMBRAL_SIMILITUD, levenshtein, partesFat, similitudFat, puntajeFat, nombresEnTexto, escapeRegExp, normalizeName, planoHeadSource, significantNumber, deviceNameRegExp, extractDeviceName, portFromLabel, portFromCell, cintilloName, namesMatch, buildComparison });
  ODN.cargados['02-nombres-y-comparacion'] = true;
})();
