// ODN Asistente · 05-odn-arbol.js
// ODN: nodo del plano en el árbol, Device Name, pestañas SUB BOX / END BOX y miga Passive Device.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['05-odn-arbol']) return;
  const { cellText, clickElement, elementLabel, extractDeviceName, findBest, isVisible, normalizeName, queryDeep, subtreeSize, waitFor } = ODN;

  function findPlanoNode(root, plano) {
    const wanted = normalizeName(plano);
    if (!wanted) return null;
    for (const el of queryDeep(root, 'span.ev_tree_text')) {
      if (!isVisible(el)) continue;
      const txt = normalizeName(el.getAttribute('title') || el.textContent);
      if (txt === wanted || (txt.startsWith(wanted) && txt.length <= wanted.length + 16)) {
        return { element: el, text: txt };
      }
    }
    return findBest(
      root,
      '[role="treeitem"], [role="option"], .el-tree-node__label, .ant-tree-title, .tree-node, li, a, span, div',
      (text) => {
        const normalized = normalizeName(text);
        if (!normalized || normalized.length > 80) return false;
        if (normalized === wanted) return text;
        if (
          normalized.startsWith(wanted)
          && normalized.length <= wanted.length + 16
          && !/FAT\s*\[/i.test(text)
        ) {
          return text;
        }
        return false;
      }
    );
  }

  // Elemento visible con el Device Name del FAT. Prefiere el nombre exacto (similitud 1).
  // Si solo hay nombres «parecidos» (≥ 90 %) y son VARIOS distintos, no elige: deja la lista en
  // ODN.candidatosFat para que el usuario escoja (v3.4.0).
  function findDeviceElement(root, plano, nroFat) {
    const similitud = ODN.puntajeFat || (() => 1);
    const porNombre = new Map();
    const hallados = [];
    for (const element of queryDeep(root, 'td, [role="gridcell"], [role="cell"], [role="row"], a, span, div, li')) {
      if (!isVisible(element)) continue;
      if (element.closest?.('#odn-floating-assistant-host')) continue;
      const label = elementLabel(element);
      const pieces = [label, element.getAttribute?.('title') || '', element.getAttribute?.('aria-label') || ''];
      const role = element.getAttribute?.('role') || '';
      if (element.tagName === 'TD' || element.tagName === 'TR' || /gridcell|cell|row/.test(role)) {
        const inner = cellText(element);
        if (inner && inner.length <= 800) pieces.push(inner);
      }
      let name = null;
      for (const piece of pieces) {
        if (!piece || piece.length > 800) continue;
        name = extractDeviceName(piece, plano, nroFat);
        if (name) break;
      }
      if (!name) continue;
      hallados.push({ element, name, label });
    }
    // Solo los elementos más internos: un contenedor junta el texto de varios hijos y «inventa» nombres.
    const internos = hallados.filter((h) => !hallados.some((o) => o !== h && h.element.contains(o.element)));
    for (const { element, name, label } of internos) {
      const clave = String(name).toUpperCase().replace(/\s+/g, '');
      const length = (label || name).length;
      const size = subtreeSize(element);
      const previo = porNombre.get(clave);
      if (!previo || length < previo.length || (length === previo.length && size < previo.size)) {
        porNombre.set(clave, { element, text: name, length, size, puntaje: ODN.nombreForzado ? 1 : similitud(name, plano, nroFat) });
      }
    }
    const lista = [...porNombre.values()].sort((x, y) => y.puntaje - x.puntaje || x.length - y.length || x.size - y.size);
    if (!lista.length) return null;
    const exactos = lista.filter((x) => x.puntaje >= 0.999);
    // Varios nombres distintos que sirven (dos exactos, o ninguno exacto y varios parecidos): elige el usuario.
    const dudosos = exactos.length ? exactos : lista;
    if (dudosos.length > 1 && !ODN.nombreForzado) {
      ODN.candidatosFat = dudosos.map((x) => x.text);
      return null;
    }
    const best = exactos[0] || lista[0];
    return { element: best.element, text: best.text, similitud: best.puntaje };
  }

  function compactLabel(value) {
    return normalizeName(value).replace(/[^A-Z0-9]/g, '');
  }

  // Soporta etiquetas tipo "SUB BOX", "SUB BOX (3)", "END BOX(2)", "SUBBOX"
  function isCategoryLabel(text, name) {
    const cleaned = normalizeName(text).replace(/\s*\(\s*\d+\s*\)\s*$/, '').trim();
    const got = compactLabel(cleaned);
    const wanted = compactLabel(name);
    if (!wanted || !got) return false;
    if (got === wanted) return true;
    if (new RegExp(`^${wanted}\\d*$`).test(got)) return true;
    return false;
  }

  function isCategoryTab(element, text, name) {
    if (!isCategoryLabel(text, name)) return false;
    if (element.getAttribute?.('role') === 'tab') return true;
    if (element.closest?.('[role="tablist"], .el-tabs, .ant-tabs, .devui-tabs, [class*="tab-item"], [class*="tabs__item"], [class*="tabs-tab"], .ev_tab, [class*="tab"]')) return true;
    const className = `${element.className || ''} ${element.parentElement?.className || ''}`;
    if (/\btabs?\b|tabs__item|tabs-tab|tab-item|ev_tab/i.test(className)) return true;
    const parentText = compactLabel(cellText(element.parentElement));
    if (!parentText || parentText.length > 220) return false;
    const kinds = ['SUBBOX', 'ENDBOX', 'HUBBOX', 'SPLITTER', 'ODF', 'FDT', 'ATB'];
    if (kinds.filter((kind) => parentText.includes(kind)).length >= 1 && parentText.length <= 160) return true;
    return false;
  }

  function findCategoryTab(root, name) {
    return findBest(
      root,
      '[role="tab"], .el-tabs__item, .ant-tabs-tab, .devui-tab, button, a, li, span, div',
      (text, element) => (isCategoryTab(element, text, name) ? text : false)
    );
  }


    function categoryControl(element) {
    if (!element) return null;
    const semantic = element.closest?.('[role="tab"], .el-tabs__item, .ant-tabs-tab, .devui-tab, li, button, a');
    if (semantic) return semantic;
    const parent = element.parentElement;
    if (parent && isCategoryLabel(elementLabel(parent), elementLabel(element))) return parent;
    return element;
  }

  function clickCategory(tab) {
    const el = tab?.element || (tab?.nodeType === 1 ? tab : null);
    if (!el) return false;
    const control = categoryControl(el);
    if (!control) return false;
    control.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    clickElement(control);
    if (control !== el) clickElement(el);
    control.click?.();
    if (control !== el) el.click?.();
    return true;
  }


  function findPassiveDeviceLabel(root) {
    const exact = findBest(root, 'a, button, span, li, div, label', (text) => {
      const name = normalizeName(text);
      if (!name || name.length > 28) return false;
      return /^PASSIVE DEVICE\s*[>\/›»|]*$/.test(name) ? text : false;
    });
    if (exact) return exact;
    return findBest(root, 'a, button, span, li, div, label', (text) => {
      const name = normalizeName(text);
      if (!name || name.length > 90) return false;
      return /^PASSIVE DEVICE\s*[>\/›»|]\s*\S*\d{4,}/.test(name) ? text : false;
    });
  }

  function passiveCrumbShowsDevice(element) {
    let node = element;
    for (let depth = 0; depth < 6 && node; depth += 1) {
      const full = normalizeName(cellText(node));
      if (full.includes('PASSIVE DEVICE') && full.length <= 180 && /\d{6,}/.test(full)) return true;
      const parent = node.parentElement;
      if (parent) {
        const kids = [...parent.children];
        const index = kids.indexOf(node);
        const after = kids.slice(Math.max(index, 0) + 1).map((item) => cellText(item)).join(' ');
        if (/\d{6,}/.test(after) && normalizeName(cellText(node)).includes('PASSIVE DEVICE')) return true;
      }
      node = node.parentElement;
    }
    return false;
  }

  function openedFatPassiveLink(root) {
    if (findCategoryTab(root, 'SUB BOX') || findCategoryTab(root, 'END BOX')) return null;
    const link = findPassiveDeviceLabel(root);
    if (!link) return null;
    if (passiveCrumbShowsDevice(link.element)) return link;
    if (/^PASSIVE DEVICE\s*[>\/›»|]\s*\S*\d{4,}/.test(normalizeName(link.text))) return link;
    return null;
  }

  async function returnToPassiveDevice(root, timeoutMs, intervalMs) {
    const link = openedFatPassiveLink(root);
    if (!link) return false;
    const control = link.element.closest?.('a, button, [role="link"]') || link.element;
    clickElement(control);
    if (control !== link.element) clickElement(link.element);
    control.click?.();
    await waitFor(
      () => !openedFatPassiveLink(root) || findCategoryTab(root, 'SUB BOX') || findCategoryTab(root, 'END BOX'),
      Math.min(timeoutMs, 3500),
      intervalMs
    );
    return true;
  }

    async function returnToPassiveDevice(root, timeoutMs, intervalMs) {
    const link = openedFatPassiveLink(root);
    if (!link) return false;
    const control = link.element.closest?.('a, button, [role="link"]') || link.element;
    clickElement(control);
    if (control !== link.element) clickElement(link.element);
    control.click?.();
    await waitFor(
      () => !openedFatPassiveLink(root) || findCategoryTab(root, 'SUB BOX') || findCategoryTab(root, 'END BOX'),
      Math.min(timeoutMs, 3500),
      intervalMs
    );
    return true;
  }

  // Sube al nodo raíz «region» del árbol izquierdo para que Filter busque en toda la red (no solo dentro de un plano).
  function findRootRegionNode(root) {
    for (const el of queryDeep(root, 'span.ev_tree_text')) {
      if (!isVisible(el)) continue;
      const txt = normalizeName(el.getAttribute('title') || el.textContent);
      if (txt === 'REGION') return { element: el, text: txt };
    }
    return findBest(
      root,
      '[role="treeitem"], [role="option"], .el-tree-node__label, .ant-tree-title, .tree-node, li, a, span, div',
      (text) => (normalizeName(text) === 'REGION' ? text : false)
    );
  }

  async function selectRootRegion(root, timeoutMs = 2000, intervalMs = 80) {
    const node = findRootRegionNode(root);
    if (!node?.element) return false;
    const item = node.element.closest?.('li, [role="treeitem"], .ev_tree_node') || node.element.parentElement;
    // Si ya está seleccionado «region», no hace falta volver a pulsar.
    if (/selected|active|checked|cur/i.test(`${node.element.className || ''} ${item?.className || ''}`)) return true;
    const firmaAntes = [...queryDeep(root, 'tr, [role="row"]')]
      .filter((f) => !f.closest('#odn-floating-assistant-host, #odn-limpieza-host, .ev_Dialog') && isVisible(f))
      .slice(0, 5).map((f) => f.textContent || '').join('|');
    node.element.scrollIntoView?.({ block: 'nearest' });
    clickElement(node.element);
    node.element.click?.();
    await waitFor(() => {
      const firmaAhora = [...queryDeep(root, 'tr, [role="row"]')]
        .filter((f) => !f.closest('#odn-floating-assistant-host, #odn-limpieza-host, .ev_Dialog') && isVisible(f))
        .slice(0, 5).map((f) => f.textContent || '').join('|');
      return firmaAhora && firmaAhora !== firmaAntes ? true : null;
    }, Math.min(timeoutMs, 1500), intervalMs);
    return true;
  }

  Object.assign(ODN, { findPlanoNode, findRootRegionNode, selectRootRegion, findDeviceElement, compactLabel, isCategoryLabel, isCategoryTab, findCategoryTab, categoryControl, clickCategory, findPassiveDeviceLabel, passiveCrumbShowsDevice, openedFatPassiveLink, returnToPassiveDevice });
  ODN.cargados['05-odn-arbol'] = true;
})();

