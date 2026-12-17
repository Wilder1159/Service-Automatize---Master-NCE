// ODN Asistente · 08-oracle-rfodn.js
// Oracle RF - ODN: lee plano, FAT, fotos y cintillos; escribe cintillos.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['08-oracle-rfodn']) return;
  const { ORACLE, isVisible, normalizeName, ownText, portFromLabel, queryDeep, readControlValue, setNativeValue } = ODN;

  function valueOf(element) {
    if (!element) return '';
    return String(element.value ?? element.getAttribute?.('value') ?? '').trim();
  }

  function isPhotoName(label) {
    return /foto|imagen|image|photo|picture|evidencia|fotografia|fotograf[ií]a|adjunto/i.test(String(label || ''));
  }

  function isDecorativeSource(src) {
    const value = String(src || '').trim();
    const path = value.split('?')[0];
    return /^data:image\/svg/i.test(value)
      || /\.svg(?:$|\?)/i.test(value)
      || /(?:^|[\\/_.-])(icon|sprite|placeholder|camera|no-?image|noimage|avatar|logo)(?:[\\/_.-]|$)/i.test(path);
  }

  function isRealPhotoSource(src) {
    const value = String(src || '').trim();
    if (!value || value === '#' || isDecorativeSource(value)) return false;
    if (/^data:image\/(?:jpe?g|png|webp|gif|heic|heif)/i.test(value)) return true;
    if (/^(https?:|blob:|\/)/i.test(value)) return true;
    if (/ofscCore|\/files\/|fileId=|thumbnail/i.test(value)) return true;
    return /\.(?:jpe?g|png|webp|gif|heic|heif)(?:$|\?)/i.test(value);
  }

  function sourceFromStyle(style) {
    const background = String(style || '').match(/url\((['"]?)(.*?)\1\)/i);
    return background ? background[2] : '';
  }

  function elementPhotoSource(element) {
    if (!element?.getAttribute) return '';
    const candidates = [
      element.getAttribute('src'),
      element.currentSrc,
      element.getAttribute('data-src'),
      element.getAttribute('data-file-url'),
      element.getAttribute('data-url')
    ];
    for (const candidate of candidates) {
      if (isRealPhotoSource(candidate)) return candidate;
    }
    const srcset = element.getAttribute('srcset') || '';
    for (const part of srcset.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (isRealPhotoSource(url)) return url;
    }
    if (String(element.tagName || '').toUpperCase() === 'A' && isRealPhotoSource(element.getAttribute('href'))) {
      return element.getAttribute('href');
    }
    const inline = sourceFromStyle(element.getAttribute('style') || '');
    if (isRealPhotoSource(inline)) return inline;
    const view = element.ownerDocument?.defaultView;
    if (view?.getComputedStyle) {
      try {
        const computed = sourceFromStyle(view.getComputedStyle(element).backgroundImage || '');
        if (isRealPhotoSource(computed)) return computed;
      } catch {
        // Sin estilo calculado disponible.
      }
    }
    return '';
  }

  function looksLikePhotoElement(element) {
    if (elementPhotoSource(element)) return true;
    const box = element.getBoundingClientRect?.();
    if (!box || box.width < 64 || box.height < 64) return false;
    const src = element.getAttribute?.('src') || element.currentSrc || sourceFromStyle(element.getAttribute?.('style') || '');
    if (!src || isDecorativeSource(src)) return false;
    const tag = String(element.tagName || '').toUpperCase();
    return tag === 'IMG' || tag === 'CANVAS' || /preview|thumb|photo|image|file|attachment|picture/i.test(String(element.className || ''));
  }

  function nodeHasPhoto(node) {
    if (!node) return false;
    const seen = new Set();
    function visit(element) {
      if (!element || element.nodeType !== 1 || seen.has(element)) return false;
      seen.add(element);
      if (looksLikePhotoElement(element)) return true;
      const shadow = element.shadowRoot;
      if (!shadow?.querySelectorAll) return false;
      for (const child of shadow.querySelectorAll('*')) {
        if (visit(child)) return true;
      }
      return false;
    }
    if (node.nodeType === 1 && visit(node)) return true;
    if (!node.querySelectorAll) return false;
    for (const element of node.querySelectorAll('*')) {
      if (visit(element)) return true;
    }
    return false;
  }

  function propertyScope(element) {
    let node = element;
    for (let depth = 0; depth < 4 && node?.parentElement; depth += 1) {
      const parent = node.parentElement;
      if (parent.querySelectorAll('[data-label]').length > 1) break;
      node = parent;
    }
    return node || element;
  }

  function photoPropertyFilled(root, port) {
    const fields = queryDeep(root, '[data-label]').filter((element) => {
      const label = element.getAttribute('data-label') || '';
      return isPhotoName(label) && portFromLabel(label) === port;
    });
    if (!fields.length) return null;
    return fields.some((field) => {
      const value = valueOf(field);
      if (value && !/^(0|false|no|null|undefined)$/i.test(value)) return true;
      const scope = propertyScope(field);
      return nodeHasPhoto(scope);
    });
  }

  function borneNumberFromText(text) {
    const match = normalizeName(text).match(/^BORNE\s+(\d+)$/);
    return match ? Number(match[1]) : null;
  }

  function borneHeadings(root) {
    return queryDeep(root, 'h1, h2, h3, h4, h5, h6, legend, label, span, div, p, strong, b, li')
      .map((element) => ({ element, port: borneNumberFromText(ownText(element)) }))
      .filter((item) => item.port != null);
  }

  function containsOtherBorne(node, port, headings) {
    return headings.some((item) => item.port !== port && node !== item.element && node.contains?.(item.element));
  }

  function borneNodes(heading, port, headings) {
    let node = heading;
    let top = heading;
    for (let depth = 0; depth < 12 && node?.parentElement; depth += 1) {
      const parent = node.parentElement;
      if (containsOtherBorne(parent, port, headings)) break;
      top = parent;
      node = parent;
    }
    const nodes = [top];
    let sibling = top.nextElementSibling;
    while (sibling) {
      if (sibling === heading) {
        sibling = sibling.nextElementSibling;
        continue;
      }
      if (containsOtherBorne(sibling, port, headings) || headings.some((item) => item.port !== port && item.element === sibling)) break;
      nodes.push(sibling);
      sibling = sibling.nextElementSibling;
    }
    return nodes;
  }

  function cintilloHasPhoto(element, port, root) {
    const headings = borneHeadings(root);
    const matches = headings.filter((item) => item.port === port);
    if (matches.some((item) => borneNodes(item.element, port, headings).some(nodeHasPhoto))) return true;
    const byProperty = photoPropertyFilled(root, port);
    if (byProperty === true) return true;
    if (matches.length > 0 || byProperty === false) return false;
    return true;
  }

  function describeFills(fills) {
    const lines = (fills || []).slice(0, 6).map((item) => `Cintillo ${String(item.port).padStart(2, '0')}: «${item.value}»`);
    if ((fills || []).length > 6) lines.push(`Y ${fills.length - 6} más.`);
    return lines.join('\n');
  }

  function writeField(element, value) {
    element.focus?.();
    setNativeValue(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    element.dispatchEvent(new Event('blur', { bubbles: true }));
    return readControlValue(element) === value;
  }

  function fillCintillos(fills, root = document) {
    const applied = [];
    for (const fill of fills || []) {
      const port = Number(fill?.port);
      const value = String(fill?.value || '').trim();
      if (!Number.isFinite(port) || !value) continue;
      const field = queryDeep(root, ORACLE.cintillos).find((element) => portFromLabel(element.getAttribute('data-label') || '') === port);
      if (!field || valueOf(field)) continue;
      if (!writeField(field, value)) continue;
      applied.push({ port, value });
    }
    return { ok: applied.length > 0, applied };
  }

  function describeOpenPorts(rows) {
    const lines = (rows || []).slice(0, 4).map((row) => {
      const ont = String(row.ont || '').trim();
      return ont ? `Puerto ${row.port}: «${ont}»` : `Puerto ${row.port}`;
    });
    if ((rows || []).length > 4) lines.push(`Y ${rows.length - 4} más.`);
    return lines.join('\n');
  }

  function describeSkipped(ports) {
    const names = [...ports].filter((port) => Number.isFinite(port)).sort((a, b) => a - b).map((port) => String(port).padStart(2, '0'));
    if (!names.length) return '';
    if (names.length === 1) return `Se omitió el borne ${names[0]} porque no tiene foto.`;
    return `Se omitieron los bornes ${names.join(', ')} porque no tienen foto.`;
  }

  function readOriginData(root = document) {
    const planoEl = queryDeep(root, ORACLE.plano).find(isVisible) || queryDeep(root, ORACLE.plano)[0] || null;
    const fatEl = queryDeep(root, ORACLE.nroFat).find(isVisible) || queryDeep(root, ORACLE.nroFat)[0] || null;
    const cintilloEls = queryDeep(root, ORACLE.cintillos);
    if (!planoEl && !fatEl && cintilloEls.length === 0) {
      return {
        ok: false,
        stage: 'oracle',
        error: 'No encontré Plano, Número FAT ni cintillos en esta pestaña de Oracle.'
      };
    }
    const read = cintilloEls.map((element) => {
      const label = element.getAttribute('data-label') || '';
      const port = portFromLabel(label);
      return { element, label, port, value: valueOf(element) };
    }).filter((item) => item.port != null);
    const skippedPorts = read.filter((item) => !cintilloHasPhoto(item.element, item.port, root)).map((item) => item.port);
    const cintillos = read
      .filter((item) => !skippedPorts.includes(item.port))
      .map(({ label, port, value }) => ({ label, port, value }))
      .sort((a, b) => a.port - b.port);
    const plano = valueOf(planoEl);
    const nroFat = valueOf(fatEl);
    if (!plano || !nroFat) {
      return {
        ok: false,
        stage: 'oracle',
        plano,
        nroFat,
        cintillos,
        error: 'Oracle no tiene plano o número FAT en RF_PLANO / RF_NroFAT.'
      };
    }
    const fillFromOdn = cintillos.length > 0 && cintillos.every((item) => !String(item.value || '').trim());
    return { ok: true, stage: 'oracle', plano, nroFat, cintillos, skippedPorts, noCintillos: cintillos.length === 0, fillFromOdn };
  }

  Object.assign(ODN, { valueOf, isPhotoName, isDecorativeSource, isRealPhotoSource, sourceFromStyle, elementPhotoSource, looksLikePhotoElement, nodeHasPhoto, propertyScope, photoPropertyFilled, borneNumberFromText, borneHeadings, containsOtherBorne, borneNodes, cintilloHasPhoto, describeFills, writeField, fillCintillos, describeOpenPorts, describeSkipped, readOriginData });
  ODN.cargados['08-oracle-rfodn'] = true;
})();
