// ODN Asistente · 07-odn-puertos.js
// ODN: lectura de la tabla Port No / ONT Name, con su propia paginación.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['07-odn-puertos']) return;
  const { cellText, chooseSelectSize, clickElement, elementLabel, isVisible, normalizeName, portFromCell, queryDeep, waitFor } = ODN;

  function portColumnIndex(headers) {
    return headers.findIndex((header) => /^PORT\s*NO\.?$|^PORT$|^PUERTO$/.test(normalizeName(header)));
  }

  function ontColumnIndex(headers) {
    return headers.findIndex((header) => /^ONT(\s+CONNECTION)?\s*NAME$|^ONT$|^NOMBRE\s+ONT$/.test(normalizeName(header)));
  }

  function parsePortRows(headers, rows) {
    const portIndex = portColumnIndex(headers);
    const ontIndex = ontColumnIndex(headers);
    if (portIndex < 0 || ontIndex < 0) return null;
    const parsed = [];
    for (const row of rows) {
      if (row.querySelector?.('th, [role="columnheader"]')) continue;
      const cells = [...row.querySelectorAll('td, [role="gridcell"], [role="cell"]')];
      const source = cells.length ? cells : [...row.children];
      if (source.length <= Math.max(portIndex, ontIndex)) continue;
      const portText = cellText(source[portIndex]);
      const port = portFromCell(portText);
      if (port == null) continue;
      parsed.push({ port, portText, ont: cellText(source[ontIndex]) });
    }
    return parsed;
  }

  function readPortTotal(widget) {
    const text = widget?.querySelector?.('.ev_paging_count')?.textContent || '';
    const match = String(text).match(/total\s+records:\s*(\d+)/i);
    return match ? Number(match[1]) : null;
  }

  function portSections(root) {
    const found = [];
    for (const widget of queryDeep(root, '.ev_table')) {
      if (!isVisible(widget)) continue;
      const head = widget.querySelector('.ev_table_head table, .ev_table_head');
      const body = widget.querySelector('.ev_table_content table, .ev_table_content');
      if (!head || !body || head === body) continue;
      const headers = [...head.querySelectorAll('th, [role="columnheader"]')].map(cellText);
      const rows = [...body.querySelectorAll('tbody tr, tr')];
      const parsed = parsePortRows(headers, rows);
      if (!parsed) continue;
      found.push({ headers, rows: parsed, widget, total: readPortTotal(widget) });
    }
    const tables = queryDeep(root, 'table, [role="grid"], [role="table"]');
    for (const table of tables) {
      if (!isVisible(table) || table.closest('.ev_table_head, .ev_table_content')) continue;
      const parts = tableParts(table);
      if (!parts) continue;
      const parsed = parsePortRows(parts.headers, parts.rows);
      if (!parsed) continue;
      const widget = table.closest('.ev_table') || table;
      found.push({ headers: parts.headers, rows: parsed, widget, total: readPortTotal(widget) });
    }
    return found;
  }

  function tableParts(table) {
    const headerCells = [...table.querySelectorAll('th, [role="columnheader"]')];
    let headers = headerCells.map(cellText);
    let rows = [...table.querySelectorAll('tbody tr, [role="row"]')].filter((row) => row.closest('table, [role="grid"], [role="table"]') === table);
    if (headers.length === 0) {
      const allRows = [...table.querySelectorAll('tr, [role="row"]')].filter((row) => row.closest('table, [role="grid"], [role="table"]') === table);
      if (allRows.length === 0) return null;
      headers = [...allRows[0].children].map(cellText);
      rows = allRows.slice(1);
    }
    return { headers, rows };
  }

  function findPortTable(root) {
    return portSections(root).find((section) => section.rows.length > 0) || null;
  }

  function findPortSection(root) {
    return portSections(root)[0] || null;
  }

  function exactPortSize(text) {
    const raw = String(text ?? '').trim();
    return /^(5|10|20|50|100)$/.test(raw) ? raw : null;
  }

  function portPager(widget) {
    return widget?.querySelector?.('.ev_paging, .ev_table_paging') || null;
  }

  function readPortPageSize(widget) {
    const pager = portPager(widget);
    if (!pager) return null;
    const select = [...pager.querySelectorAll('select')].find(isVisible);
    if (select) return exactPortSize(select.value) || exactPortSize(select.options?.[select.selectedIndex]?.textContent);
    const control = [...pager.querySelectorAll('.ev_select, .select_in_paging')].find((element) => isVisible(element) && !element.closest('.ev_paging_page'));
    if (!control) return null;
    return exactPortSize(control.getAttribute('title') || control.getAttribute('value') || elementLabel(control));
  }

  function findPortPageSizeTrigger(widget) {
    const pager = portPager(widget);
    if (!pager) return null;
    const select = [...pager.querySelectorAll('select')].find(isVisible);
    if (select) return select;
    return [...pager.querySelectorAll('.ev_select, span, div')].find((element) => {
      if (!isVisible(element) || element.closest('.ev_paging_page')) return false;
      const label = element.getAttribute('title') || element.getAttribute('value') || elementLabel(element);
      return Boolean(exactPortSize(label));
    }) || null;
  }

  function findPortSizeOption(root, size) {
    for (const option of queryDeep(root, 'li, [role="option"], div, span, a, option')) {
      if (!isVisible(option) || option.closest('.ev_paging_page') || option.matches('.ev_select, .select_in_paging')) continue;
      const label = (elementLabel(option) || option.getAttribute('title') || '').trim();
      if (label !== String(size)) continue;
      const menu = option.parentElement;
      if (!menu) continue;
      const labels = [...menu.children].map((child) => (elementLabel(child) || child.getAttribute?.('title') || '').trim());
      if (!labels.includes('5') || !labels.includes('10')) continue;
      if (labels.includes('50') || labels.includes('100')) continue;
      return option;
    }
    return null;
  }

  async function ensurePortPageSize(widget, size, timeoutMs, intervalMs) {
    if (!widget || readPortPageSize(widget) === String(size)) return readPortPageSize(widget) === String(size);
    const control = findPortPageSizeTrigger(widget);
    if (!control) return false;
    if (control.tagName === 'SELECT') return chooseSelectSize(control, size);
    clickElement(control);
    control.click?.();
    const option = await waitFor(
      () => findPortSizeOption(widget.ownerDocument || widget, size),
      Math.min(timeoutMs, 700),
      intervalMs
    );
    if (!option) return false;
    clickElement(option);
    option.click?.();
    const applied = await waitFor(() => {
      const current = findPortTable(widget.ownerDocument || widget);
      return readPortPageSize(current?.widget || widget) === String(size) ? true : null;
    }, Math.min(timeoutMs, 700), intervalMs);
    return Boolean(applied);
  }

  function findPortPagerNext(widget) {
    if (!widget?.querySelectorAll) return null;
    const controls = [...widget.querySelectorAll('.ev_paging_arrow_boarder, [aria-label]')];
    for (const control of controls) {
      if (!isVisible(control)) continue;
      const className = String(control.className || '');
      if (/locked|disabled/i.test(className)) continue;
      if (control.getAttribute('aria-disabled') === 'true' || control.hasAttribute('disabled')) continue;
      const label = control.getAttribute('aria-label') || '';
      if (/下一页|NEXT|SIGUIENTE/i.test(label)) return control;
    }
    const arrow = [...widget.querySelectorAll('.ev_paging_right_arrow')].find(isVisible);
    const board = arrow?.closest('.ev_paging_arrow_boarder');
    if (board && isVisible(board) && !/locked|disabled/i.test(String(board.className || ''))) return board;
    return null;
  }

  function describeBadCintillos(rows) {
    const bad = (rows || []).filter((row) => row?.status && row.status !== 'ok');
    const lines = bad.map((row) => {
      const name = `Cintillo ${String(row.port).padStart(2, '0')}`;
      if (row.status === 'missing') return `${name} no aparece en el puerto ${row.port}.`;
      const oracle = String(row.oracle || '').trim() || 'vacío';
      const ont = String(row.ont || '').trim() || 'vacío';
      return `${name} está mal: Oracle «${oracle}», puerto ${row.port} «${ont}».`;
    });
    if (lines.length <= 4) return lines.join('\n');
    return `${lines.slice(0, 4).join('\n')}\nY ${lines.length - 4} más.`;
  }

  async function collectPortRows(root, timeoutMs = 2500, intervalMs = 120) {
    const merged = new Map();
    let current = findPortTable(root);
    if (current?.widget) {
      await ensurePortPageSize(current.widget, 10, timeoutMs, intervalMs);
      current = findPortTable(root) || current;
    }
    for (let page = 0; page < 12 && current; page += 1) {
      for (const row of current.rows) merged.set(row.port, row);
      const next = findPortPagerNext(current.widget);
      if (!next) break;
      const signature = current.rows.map((row) => `${row.port}:${row.ont}`).join('|');
      clickElement(next);
      const changed = await waitFor(() => {
        const nextTable = findPortTable(root);
        if (!nextTable) return null;
        const sign = nextTable.rows.map((row) => `${row.port}:${row.ont}`).join('|');
        return sign && sign !== signature ? nextTable : null;
      }, Math.min(timeoutMs, 2200), intervalMs);
      if (!changed) break;
      current = changed;
    }
    return [...merged.values()].sort((a, b) => a.port - b.port);
  }

  Object.assign(ODN, { portColumnIndex, ontColumnIndex, parsePortRows, readPortTotal, portSections, tableParts, findPortTable, findPortSection, exactPortSize, portPager, readPortPageSize, findPortPageSizeTrigger, findPortSizeOption, ensurePortPageSize, findPortPagerNext, describeBadCintillos, collectPortRows });
  ODN.cargados['07-odn-puertos'] = true;
})();
