// ODN Asistente · 06-odn-paginacion.js
// ODN: selector de registros por página (100) y botón de página siguiente.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['06-odn-paginacion']) return;
  const { cellText, clickElement, elementLabel, isCategoryLabel, isVisible, normalizeName, queryDeep, subtreeSize, waitFor } = ODN;

  function exactPageSize(text) {
    const raw = String(text ?? '').trim();
    if (!raw || raw.length > 18 || /%/.test(raw)) return null;
    const name = normalizeName(raw).replace(/\s+/g, '');
    const match = name.match(/^(10|20|50|100)(?!\d)/);
    if (!match) return null;
    const rest = name.slice(match[1].length);
    if (rest && !/^[^0-9]{0,8}$/.test(rest)) return null;
    return match[1];
  }

  function menuHasPageSizes(menu) {
    const sizes = new Set();
    for (const item of menu.querySelectorAll('li, [role="option"], option, button, span, div, a')) {
      const size = exactPageSize(elementLabel(item));
      if (size) sizes.add(size);
    }
    return sizes.has('10') && sizes.has('100');
  }

  function visiblePageSizes(element) {
    const sizes = new Set();
    for (const item of element.querySelectorAll('li, [role="option"], option, button, span, div, a, input')) {
      if (!isVisible(item)) continue;
      const size = exactPageSize(item.matches?.('input, textarea') ? (item.value || elementLabel(item)) : elementLabel(item));
      if (size) sizes.add(size);
    }
    return sizes;
  }

  function pageSizeMenu(element) {
    let node = element.parentElement;
    for (let depth = 0; depth < 4 && node; depth += 1) {
      const sizes = visiblePageSizes(node);
      const text = normalizeName(cellText(node));
      if (sizes.has('10') && sizes.has('100') && text.length <= 80) return node;
      node = node.parentElement;
    }
    return null;
  }

  function insidePageSizeMenu(element) {
    let node = element.parentElement;
    for (let depth = 0; depth < 5 && node; depth += 1) {
      if (visiblePageSizes(node).size > 1) return true;
      node = node.parentElement;
    }
    return false;
  }

  function looksLikePageIndex(element) {
    const parent = element.parentElement;
    if (!parent) return false;
    const numbers = [...parent.children]
      .map((child) => normalizeName(elementLabel(child)))
      .filter((text) => /^\d+$/.test(text));
    return numbers.includes('1') && numbers.includes('2');
  }

  function pageSizeSignal(element) {
    const className = `${element.className || ''} ${element.parentElement?.className || ''}`;
    let score = 0;
    if (/pagination|pager|pagesize|page-size|page_size|\bsizes\b/i.test(className)) score += 5;
    if (/select|combobox/i.test(className) || element.getAttribute?.('role') === 'combobox') score += 4;
    if (element.closest?.('.el-pagination, .ant-pagination, .devui-pagination, .tiny-pagination, [class*="pagination"], [class*="pager"], [class*="page-size"], [class*="pagesize"]')) score += 3;
    if (element.tagName === 'INPUT' || element.tagName === 'SELECT') score += 2;
    let node = element;
    for (let depth = 0; depth < 6 && node; depth += 1) {
      const text = normalizeName(cellText(node));
      if (text.length > 180) break;
      if (/TOTAL|RECORDS|REGISTROS/.test(text)) {
        score += 5;
        break;
      }
      node = node.parentElement;
    }
    if (subtreeSize(element) <= 3) score += 1;
    return score;
  }

  function findPageSizeTrigger(root) {
    const select = queryDeep(root, 'select').find((element) => {
      if (!isVisible(element)) return false;
      const values = [...element.options].map((option) => exactPageSize(option.value || option.textContent));
      return values.includes('10') && values.includes('100');
    });
    if (select) return { kind: 'select', element: select };

    let best = null;
    for (const element of queryDeep(root, 'input, button, span, div, a, li')) {
      if (!isVisible(element) || insidePageSizeMenu(element) || looksLikePageIndex(element)) continue;
      const label = element.matches?.('input, textarea') ? (element.value || elementLabel(element)) : elementLabel(element);
      const size = exactPageSize(label);
      if (!size) continue;
      const ownSizes = new Set();
      const own = exactPageSize(elementLabel(element));
      if (own) ownSizes.add(own);
      for (const item of element.querySelectorAll('span, div, li, button, a')) {
        const nested = exactPageSize(elementLabel(item));
        if (nested) ownSizes.add(nested);
      }
      if (ownSizes.size > 1) continue;
      const score = pageSizeSignal(element);
      if (score < 3) continue;
      const subtree = subtreeSize(element);
      if (best && (score < best.score || (score === best.score && subtree >= best.subtree))) continue;
      best = { kind: 'custom', element, subtree, score };
    }
    return best;
  }

  function findPageSizeOption(root, size) {
    for (const option of queryDeep(root, 'li, [role="option"], button, span, div, a, option')) {
      if (!isVisible(option)) continue;
      if (exactPageSize(elementLabel(option)) !== String(size)) continue;
      const menu = pageSizeMenu(option);
      if (!menu || !isVisible(menu) || !menuHasPageSizes(menu)) continue;
      return option;
    }
    return null;
  }

  function pageSizeOpener(element) {
    const semantic = element.closest?.('[role="combobox"], .el-select, .ant-select, .devui-select, .tiny-select, .el-pagination__sizes, [class*="page-size"], [class*="pagesize"]');
    if (semantic && !insidePageSizeMenu(semantic)) return semantic;
    let node = element.parentElement;
    for (let depth = 0; depth < 3 && node; depth += 1) {
      const className = String(node.className || '');
      if (/select|sizes|pagination/i.test(className) && !insidePageSizeMenu(node) && cellText(node).length <= 24) return node;
      node = node.parentElement;
    }
    return element;
  }

  function readPageSize(trigger) {
    if (!trigger) return null;
    if (trigger.kind === 'select') return exactPageSize(trigger.element.value);
    return exactPageSize(trigger.element.value || elementLabel(trigger.element));
  }

  function chooseSelectSize(select, size) {
    const option = [...select.options].find((item) => exactPageSize(item.value) === String(size) || exactPageSize(item.textContent) === String(size));
    if (!option) return false;
    const view = select.ownerDocument.defaultView;
    const setter = Object.getOwnPropertyDescriptor(view.HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(select, option.value);
    else select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return exactPageSize(select.value) === String(size);
  }

  async function ensurePageSize(root, size, timeoutMs, intervalMs) {
    const trigger = findPageSizeTrigger(root);
    if (!trigger || readPageSize(trigger) === String(size)) return readPageSize(trigger) === String(size);
    if (trigger.kind === 'select') return chooseSelectSize(trigger.element, size);
    const opener = pageSizeOpener(trigger.element);
    clickElement(opener);
    if (opener !== trigger.element) clickElement(trigger.element);
    opener.click?.();
    const option = await waitFor(() => findPageSizeOption(root, size), Math.min(timeoutMs, 600), intervalMs);
    if (!option) return false;
    const control = option.closest?.('li, [role="option"], button, div, span, a, option') || option;
    clickElement(control);
    control.click?.();
    await waitFor(() => readPageSize(findPageSizeTrigger(root)) === String(size), Math.min(timeoutMs, 500), intervalMs);
    return readPageSize(findPageSizeTrigger(root)) === String(size);
  }

  function findNextPage(root) {
    const controls = queryDeep(root, 'button, a, li, span, div');
    for (const control of controls) {
      if (!isVisible(control)) continue;
      if (control.hasAttribute('disabled') || control.getAttribute('aria-disabled') === 'true') continue;
      const className = typeof control.className === 'string' ? control.className : '';
      if (/locked|disabled|is-disabled/i.test(className)) continue;
      const label = normalizeName(control.getAttribute('aria-label') || control.getAttribute('title') || elementLabel(control));
      if (isCategoryLabel(label, 'SUB BOX') || isCategoryLabel(label, 'END BOX') || isCategoryLabel(label, 'HUB BOX')) continue;
      if (/btn-next|pagination-next|ant-pagination-next|ev_paging_right_arrow/i.test(className)) return control;
      if (label === 'NEXT' || label === 'NEXT PAGE' || label === 'SIGUIENTE' || label === '下一页') return control;
    }
    return null;
  }

  Object.assign(ODN, { exactPageSize, menuHasPageSizes, visiblePageSizes, pageSizeMenu, insidePageSizeMenu, looksLikePageIndex, pageSizeSignal, findPageSizeTrigger, findPageSizeOption, pageSizeOpener, readPageSize, chooseSelectSize, ensurePageSize, findNextPage });
  ODN.cargados['06-odn-paginacion'] = true;
})();
