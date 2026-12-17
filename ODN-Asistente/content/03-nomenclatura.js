// ODN Asistente · 03-nomenclatura.js
// Regla de nomenclatura del Device Name del FAT (Etapa 1).
//
// Formato correcto:   XXXX000-X/FAT[..](NN)
//   XXXX000  → 4 letras MAYÚSCULAS + 3 dígitos            (ej. CZSS052)
//   -X       → guion + UNA letra mayúscula                 (ej. -F, -S)
//   /FAT     → literal
//   [..]     → uno o más grupos de números con comas      (ej. [01,85,01] o [01,03,03][1,04,03])
//   (NN)     → número de FAT entre paréntesis, 2 dígitos (ej. (04); se acepta 3 si es ≥ 100)
// Ejemplos válidos: LBOL012-F/FAT[01,33,01](10) · HYHY023-S/FAT[01,03,03][1,04,03](08)
//
// Esta validación NO reemplaza a la búsqueda tolerante (extractDeviceName), que sigue
// encontrando FAT mal escritos. Sirve para AVISAR que el nombre está mal y PROPONER el correcto.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['03-nomenclatura']) return;

  const FORMATO_FAT = /^[A-Z]{4}\d{3}-[A-Z]\/FAT(?:\[\d+(?:,\d+)+\])+\((?:\d{2}|[1-9]\d{2})\)(?:EXP)?$/;
  const GUION = '[-\\u2010\\u2011\\u2013\\u2014\\u2212]';

  function limpiar(valor) {
    return String(valor ?? '').replace(/\s+/g, ' ').trim();
  }

  function numeroSignificativo(valor) {
    const digitos = String(valor ?? '').replace(/\D/g, '');
    if (!digitos) return null;
    return digitos.replace(/^0+/, '') || '0';
  }

  // Número de FAT con 2 dígitos: 4 → "04", 10 → "10", 108 → "108".
  function numeroFatConFormato(valor) {
    const n = numeroSignificativo(valor);
    if (n == null) return null;
    return n.padStart(2, '0');
  }

  // Separa un plano en base (CZSS052) y letra (F). Acepta "czss052-f", "CZSS052 - F", "CZSS052".
  function partesDelPlano(texto) {
    const t = limpiar(texto).toUpperCase();
    const base = t.match(/[A-Z]{4}\d{3}/);
    if (!base) return { base: null, letra: null };
    const resto = t.slice(base.index + base[0].length);
    const letra = resto.match(new RegExp(`^\\s*${GUION}\\s*([A-Z])(?![A-Z])`));
    return { base: base[0], letra: letra ? letra[1] : null };
  }

  // Lee las partes de un Device Name aunque esté mal escrito.
  function partesDelNombre(nombre) {
    const texto = limpiar(nombre);
    const { base, letra } = partesDelPlano(texto);
    const grupos = [];
    const reGrupo = /[[{(]\s*(\d+(?:\s*,\s*\d+)+)\s*[\]})]+/g;
    let ultimoFin = 0;
    let m = reGrupo.exec(texto);
    while (m) {
      grupos.push(`[${m[1].replace(/\s+/g, '')}]`);
      ultimoFin = m.index + m[0].length;
      m = reGrupo.exec(texto);
    }
    const cola = texto.slice(ultimoFin);
    const numeros = [...cola.matchAll(/\d+/g)];
    const numero = numeros.length ? numeros[numeros.length - 1][0] : null;
    return { base, letra, grupos, numero };
  }

  function motivosDeFormato(nombre) {
    const motivos = [];
    if (!nombre) return ['No se pudo leer el nombre del FAT.'];
    if (/[a-z]/.test(nombre)) motivos.push('Tiene letras minúsculas (todo debe ir en MAYÚSCULAS).');
    if (/\s/.test(nombre)) motivos.push('Tiene espacios (no debe tener ninguno).');
    if (!/^[A-Za-z]{4}\d{3}/.test(nombre)) motivos.push('No empieza con 4 letras + 3 dígitos (ej. CZSS052). Puede tener texto de más al inicio, como "PLANO".');
    else if (!/^[A-Za-z]{4}\d{3}-[A-Za-z]\//.test(nombre)) motivos.push('Después del plano debe ir guion + una letra + "/" (ej. CZSS052-F/).');
    if (!/\/FAT/i.test(nombre)) motivos.push('Falta "/FAT".');
    if (!/FAT(?:\[\d+(?:,\d+)+\])+/i.test(nombre)) motivos.push('Los grupos entre corchetes están mal escritos (deben ser como [01,85,01]).');
    if (!/\((?:\d{2}|[1-9]\d{2})\)(?:EXP)?$/.test(nombre)) motivos.push('Debe terminar con el número de FAT entre paréntesis y 2 dígitos (ej. (04)), y solo si es expansión, «EXP» al final (ej. (04)EXP).');
    if (!motivos.length) motivos.push('No cumple el formato XXXX000-X/FAT[..](NN) (o (NN)EXP si es expansión).');
    return motivos;
  }

  // Expansión: el nombre termina en «EXP» (ej. LBOL012-F/FAT[01,33,01](10)EXP).
  function esExpansion(nombre) {
    return /EXP$/i.test(limpiar(nombre));
  }

  // Revisa el Device Name de ODN contra la nomenclatura y contra el plano / FAT de TOA.
  // Devuelve: { nombre, valido, motivos, propuesta, difiereDeToa, textoToa }
  function revisarNombreFat(nombreOdn, planoToa, nroFatToa) {
    const nombre = limpiar(nombreOdn);
    const valido = FORMATO_FAT.test(nombre);
    const odn = partesDelNombre(nombre);
    const toa = partesDelPlano(planoToa);

    const base = toa.base || odn.base;
    const letra = toa.letra || odn.letra;
    const numero = numeroFatConFormato(nroFatToa) || numeroFatConFormato(odn.numero);
    const propuesta = base && letra && odn.grupos.length && numero
      ? `${base}-${letra}/FAT${odn.grupos.join('')}(${numero})${esExpansion(nombre) ? 'EXP' : ''}`
      : null;

    const planoOdn = odn.base ? `${odn.base}${odn.letra ? `-${odn.letra}` : ''}` : '';
    const planoToaTexto = toa.base ? `${toa.base}${toa.letra ? `-${toa.letra}` : ''}` : limpiar(planoToa).toUpperCase();
    const difierePlano = Boolean(toa.base && odn.base && (toa.base !== odn.base || (toa.letra && odn.letra && toa.letra !== odn.letra)));
    const difiereNumero = Boolean(nroFatToa && odn.numero && numeroSignificativo(nroFatToa) !== numeroSignificativo(odn.numero));
    const difiereDeToa = difierePlano || difiereNumero;

    return {
      nombre,
      valido,
      expansion: esExpansion(nombre),
      motivos: valido ? [] : motivosDeFormato(nombre),
      propuesta: valido && !difiereDeToa ? nombre : propuesta,
      difiereDeToa,
      textoToa: difiereDeToa
        ? `TOA dice plano ${planoToaTexto} y FAT ${nroFatToa}; ODN dice plano ${planoOdn || '?'} y FAT ${odn.numero || '?'}.`
        : ''
    };
  }

  Object.assign(ODN, { FORMATO_FAT, esExpansion, partesDelPlano, partesDelNombre, numeroFatConFormato, revisarNombreFat });
  ODN.cargados['03-nomenclatura'] = true;
})();
