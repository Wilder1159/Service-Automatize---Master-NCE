// ODN Asistente · 04-dom.js
// Utilidades para recorrer la página (iframes, shadow DOM), escribir en campos y hacer clic.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['04-dom']) return;

  function deepNodes(root) {
    const nodes = [];
    const seen = new Set();
    function visit(node) {
      if (!node || seen.has(node)) return;
      const isRoot = node.nodeType === 9 || node.nodeType === 11;
      if (!isRoot) return;
      seen.add(node);
      nodes.push(node);
      let elements = [];
      try {
        elements = node.querySelectorAll('*');
      } catch {
        return;
      }
      for (const element of elements) {
        if (element.shadowRoot) visit(element.shadowRoot);
        const tag = element.tagName;
        if (tag !== 'IFRAME' && tag !== 'FRAME') continue;
        try {
          if (element.contentDocument) visit(element.contentDocument);
        } catch {
          // Frame de distinto origen; se comunica vía postMessage.
        }
      }
    }
    if (root?.nodeType === 9 || root?.nodeType === 11) visit(root);
    else if (root?.ownerDocument) visit(root.ownerDocument);
    return nodes;
  }

  function queryDeep(root, selector) {
    const found = [];
    for (const node of deepNodes(root)) {
      try {
        found.push(...node.querySelectorAll(selector));
      } catch {
        // Selector no soportado en este nodo.
      }
    }
    return found;
  }

  function isVisible(element) {
    if (!element || element.nodeType !== 1 || !element.isConnected) return false;
    if (element.closest('[hidden], [aria-hidden="true"]')) return false;
    const view = element.ownerDocument?.defaultView;
    if (!view?.getComputedStyle) return true;
    const style = view.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    return true;
  }

  function fieldHint(element) {
    const className = typeof element.className === 'string' ? element.className : '';
    const labelText = element.labels ? [...element.labels].map((label) => label.textContent || '').join(' ') : '';
    return [
      element.getAttribute?.('placeholder'),
      element.getAttribute?.('aria-label'),
      element.getAttribute?.('title'),
      element.getAttribute?.('name'),
      element.id,
      className,
      labelText
    ].join(' ').toLowerCase();
  }

  function scoreSearchInput(element) {
    if (!element || element.nodeType !== 1) return -1;
    const tag = element.tagName;
    const editable = element.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA';
    if (!editable) return -1;
    if (element === element.ownerDocument.body || element === element.ownerDocument.documentElement) return -1;
    if (element.hasAttribute?.('data-label')) return -1;
    const type = String(element.getAttribute?.('type') || 'text').toLowerCase();
    if (['hidden', 'password', 'checkbox', 'radio', 'file', 'button', 'submit', 'reset', 'image', 'number', 'date', 'time'].includes(type)) {
      return -1;
    }
    if (!isVisible(element)) return -1;
    const hint = fieldHint(element);
    let score = 0;
    if (/search|buscar|filtro|filter|query|keyword|consulta/.test(hint)) score += 6;
    if (/device|dispositivo|equipment|nombre|name|plano|ne\b/.test(hint)) score += 5;
    if (type === 'search') score += 4;
    if (/eview-search|ti3-search|ti-search|devui-search|searchbox|search-input|search-box|odn-search/.test(hint)) score += 6;
    if (element.closest?.('[role="search"], header, .toolbar, .search, .search-bar, .topo-search')) score += 2;
    if (inputSitsByTree(element)) score += 8;
    return score;
  }

  function inputSitsByTree(element) {
    const scopes = [element.parentElement, element.parentElement?.parentElement];
    for (const scope of scopes) {
      if (!scope || scope === element.ownerDocument.body || scope === element.ownerDocument.documentElement) continue;
      try {
        if (scope.querySelector('[role="tree"], .el-tree, .ant-tree, .ev_tree')) return true;
      } catch {
        // Contenedor sin soporte para selectores.
      }
    }
    return false;
  }

  function findSearchInput(root) {
    const directCandidates = queryDeep(
      root,
      '#ev_search_10004_searchInput, input.ev_searchInput.search-input-box, input.ev_searchInput, input[id*="searchInput"]'
    );
    const direct = directCandidates.find(isVisible);
    if (direct) return direct;

    const candidates = queryDeep(root, 'input, textarea, [contenteditable="true"]');
    let best = null;
    let bestScore = 0;
    const plainInputs = [];
    for (const candidate of candidates) {
      const score = scoreSearchInput(candidate);
      if (score < 0) continue;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
      if (score === 0 && (candidate.tagName === 'INPUT' || candidate.tagName === 'TEXTAREA')) {
        plainInputs.push(candidate);
      }
    }
    if (best) return best;
    return plainInputs.length === 1 ? plainInputs[0] : null;
  }

  function setNativeValue(element, value) {
    const view = element.ownerDocument.defaultView;
    const prototype = element.tagName === 'TEXTAREA'
      ? view.HTMLTextAreaElement.prototype
      : view.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
  }

  function dispatchKey(element, type, key) {
    const view = element.ownerDocument.defaultView;
    element.dispatchEvent(new view.KeyboardEvent(type, {
      key,
      code: key === 'Enter' ? 'Enter' : `Key${key.toUpperCase()}`,
      keyCode: key === 'Enter' ? 13 : key.toUpperCase().charCodeAt(0),
      which: key === 'Enter' ? 13 : key.toUpperCase().charCodeAt(0),
      bubbles: true,
      cancelable: true
    }));
  }

  function readControlValue(element) {
    if (element.isContentEditable) return String(element.textContent || '').replace(/\s+/g, ' ').trim();
    return String(element.value || '').trim();
  }

  function setInputValue(element, value) {
    element.focus?.();
    if (element.isContentEditable) {
      element.textContent = value;
    } else {
      setNativeValue(element, '');
      setNativeValue(element, value);
    }
    const view = element.ownerDocument.defaultView;
    const InputCtor = view.InputEvent || view.Event;
    element.dispatchEvent(new InputCtor('input', {
      bubbles: true,
      cancelable: true,
      data: value,
      inputType: 'insertText'
    }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    if (readControlValue(element) !== value) {
      try {
        element.focus?.();
        element.select?.();
        element.ownerDocument.execCommand('selectAll', false, null);
        element.ownerDocument.execCommand('insertText', false, value);
      } catch {
        // execCommand no disponible en este documento.
      }
    }
    for (const type of ['keydown', 'keypress', 'keyup']) dispatchKey(element, type, 'Enter');
    return readControlValue(element) === value;
  }

  function clickElement(element) {
    if (!element) return false;
    const view = element.ownerDocument.defaultView;
    const eventInit = { bubbles: true, cancelable: true, view };
    for (const [name, type] of [['PointerEvent', 'pointerdown'], ['MouseEvent', 'mousedown'], ['PointerEvent', 'pointerup'], ['MouseEvent', 'mouseup'], ['MouseEvent', 'click']]) {
      const Ctor = view[name];
      if (!Ctor) continue;
      element.dispatchEvent(new Ctor(type, eventInit));
    }
    return true;
  }

  function clickSearchButton(input) {
    const scope = input.closest?.('form, [role="search"], header, .toolbar, .search, .search-bar, .search-box') || input.parentElement;
    if (!scope?.querySelectorAll) return false;
    const buttons = scope.querySelectorAll('button, [role="button"], a, .search-btn, .icon-search');
    for (const button of buttons) {
      if (button === input || !isVisible(button)) continue;
      const hint = fieldHint(button) + ' ' + String(button.textContent || '').toLowerCase();
      if (/search|buscar|query|consultar|go/.test(hint)) {
        clickElement(button);
        return true;
      }
    }
    return false;
  }

  function ownText(element) {
    let text = '';
    for (const node of element.childNodes) {
      if (node.nodeType === 3) text += node.textContent || '';
    }
    const direct = text.replace(/\s+/g, ' ').trim();
    if (direct) return direct;
    if (element.children?.length === 0) return String(element.textContent || '').replace(/\s+/g, ' ').trim();
    return '';
  }

  function elementLabel(element) {
    if (!element || element.nodeType !== 1) return '';
    if (element.matches?.('input, textarea')) return readControlValue(element);
    const own = ownText(element);
    if (own) return own;
    const full = String(element.textContent || '').replace(/\s+/g, ' ').trim();
    return full.length <= 100 ? full : '';
  }

  function subtreeSize(element) {
    try {
      return element.querySelectorAll('*').length;
    } catch {
      return 9999;
    }
  }

  function findBest(root, selector, accept) {
    let best = null;
    let bestTextLength = Infinity;
    let bestSubtree = Infinity;
    for (const element of queryDeep(root, selector)) {
      if (!isVisible(element)) continue;
      const text = elementLabel(element);
      if (!text) continue;
      const accepted = accept(text, element);
      if (!accepted) continue;
      const size = subtreeSize(element);
      const better = text.length < bestTextLength || (text.length === bestTextLength && size < bestSubtree);
      if (!better) continue;
      best = { element, text: accepted === true ? text : accepted };
      bestTextLength = text.length;
      bestSubtree = size;
    }
    return best;
  }

  function cellText(cell) {
    return String(cell?.innerText || cell?.textContent || '').replace(/\s+/g, ' ').trim();
  }

  Object.assign(ODN, { deepNodes, queryDeep, isVisible, fieldHint, scoreSearchInput, inputSitsByTree, findSearchInput, setNativeValue, dispatchKey, readControlValue, setInputValue, clickElement, clickSearchButton, ownText, elementLabel, subtreeSize, findBest, cellText });
  ODN.cargados['04-dom'] = true;
})();
