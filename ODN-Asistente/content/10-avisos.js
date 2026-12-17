// ODN Asistente · 10-avisos.js
// Alerta animada que se dibuja dentro de la página.
// Módulo del content script. Los módulos se cargan en el orden de manifest.json y
// comparten funciones a través de globalThis.__ODN_ASISTENTE__.
(() => {
  const ODN = (globalThis.__ODN_ASISTENTE__ = globalThis.__ODN_ASISTENTE__ || {});
  ODN.cargados = ODN.cargados || {};
  if (ODN.cargados['10-avisos']) return;

  function payloadOf(message) {
    if (message?.payload && typeof message.payload === 'object') return message.payload;
    if (message?.data && typeof message.data === 'object') return message.data;
    return message || {};
  }

  const NOTICE_STYLE = `
    .card {
      pointer-events: auto;
      position: relative;
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 12px;
      align-items: start;
      padding: 14px 14px 16px;
      border-radius: 16px;
      background: #102a43;
      color: #f8fafc;
      font: 14px/1.4 "Segoe UI", system-ui, sans-serif;
      box-shadow: 0 18px 44px rgba(16, 42, 67, 0.32);
      overflow: hidden;
      animation: odn-enter 460ms cubic-bezier(.18,.84,.22,1);
    }
    .card.error { animation: odn-enter 460ms cubic-bezier(.18,.84,.22,1), odn-shake 560ms 240ms cubic-bezier(.2,.8,.2,1); }
    .card.leaving { animation: odn-leave 280ms ease forwards; }
    .icon {
      width: 36px;
      height: 36px;
      border-radius: 12px;
      display: grid;
      place-items: center;
    }
    .card.success .icon { background: #0f766e; animation: odn-pop 520ms cubic-bezier(.2,.8,.2,1), odn-ring 1.4s ease-out 200ms; }
    .card.warn .icon { background: #b45309; animation: odn-pop 520ms cubic-bezier(.2,.8,.2,1); }
    .card.error .icon { background: #be123c; animation: odn-pop 520ms cubic-bezier(.2,.8,.2,1); }
    .copy { min-width: 0; }
    .title { font-weight: 700; letter-spacing: -0.02em; }
    .body { margin-top: 2px; color: #d5dee8; white-space: pre-wrap; }
    .close {
      border: 0;
      background: transparent;
      color: #d5dee8;
      font: inherit;
      font-size: 18px;
      line-height: 1;
      padding: 0 2px;
      cursor: pointer;
    }
    .bar {
      position: absolute;
      left: 0;
      bottom: 0;
      height: 3px;
      width: 100%;
      transform-origin: left center;
      animation: odn-shrink 7.2s linear forwards;
    }
    .card.success .bar { background: #5eead4; }
    .card.warn .bar { background: #fbbf24; }
    .card.error .bar { background: #fb7185; }
    @keyframes odn-enter {
      from { opacity: 0; transform: translateY(-18px) scale(.96); }
      to { opacity: 1; transform: none; }
    }
    @keyframes odn-leave {
      to { opacity: 0; transform: translateY(-12px) scale(.98); }
    }
    @keyframes odn-shake {
      0%, 100% { transform: translateX(0); }
      18% { transform: translateX(-7px); }
      36% { transform: translateX(6px); }
      54% { transform: translateX(-3px); }
      72% { transform: translateX(2px); }
    }
    @keyframes odn-pop {
      0% { transform: scale(.55); }
      62% { transform: scale(1.14); }
      100% { transform: scale(1); }
    }
    @keyframes odn-ring {
      0% { box-shadow: 0 0 0 0 rgba(94, 234, 212, .55); }
      100% { box-shadow: 0 0 0 12px rgba(94, 234, 212, 0); }
    }
    @keyframes odn-shrink { to { transform: scaleX(0); } }
    @media (prefers-reduced-motion: reduce) {
      .card, .icon, .bar { animation: none; }
    }
  `;

  const NOTICE_ICON = {
    success: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 12.5 10 16.5 18 8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 8v5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1.1" fill="#fff"/><path d="M12 4 3.5 19.5h17L12 4Z" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    error: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M12 8v5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.2" r="1.05" fill="#fff"/></svg>'
  };

  function noticeForResult(result) {
    const stage = result?.stage;
    const device = result?.deviceName ? `${result.deviceName}. ` : '';
    if (stage === 'done' && result.verdict === 'filled') {
      if (result.ok) {
        const note = result.fillNote ? `\n${result.fillNote}` : '';
        return { tone: 'success', title: 'Cintillos completados', body: `${device}Copié el ODN de cada puerto a la orden.${note}` };
      }
      return { tone: 'warn', title: 'No pude completar los cintillos', body: `${device}${result.error || 'El FAT no tiene ODN para estos puertos.'}` };
    }
    if (stage === 'done' && result.verdict === 'clear') {
      return { tone: 'success', title: 'Todo está en orden', body: `${device}En el TOA no hay cintillos y en ODN no hay puertos.` };
    }
    if (stage === 'done' && result.verdict === 'unregistered') {
      return { tone: 'warn', title: 'No está regularizado en el TOA', body: `${device}${result.error || 'ODN tiene puertos y en la orden no hay cintillos.'}` };
    }
    if (stage === 'done' && result.ok) {
      const skipped = result.skippedNote ? ` ${result.skippedNote}` : '';
      const body = skipped
        ? `${device}Los cintillos con foto coinciden con los puertos.${skipped}`
        : `${device}Los cintillos coinciden con los puertos.`;
      return { tone: 'success', title: 'FAT encontrado', body };
    }
    if (stage === 'done') {
      const count = Number(result.mismatchCount) || 0;
      const title = count === 1 ? 'Cintillo incorrecto' : 'Cintillos incorrectos';
      return { tone: 'warn', title, body: `${device}${result.error || 'Hay cintillos que no coinciden. Revísalos en la orden.'}` };
    }
    if (stage === 'table') {
      return { tone: 'error', title: 'No pude leer los puertos', body: 'El FAT está, pero falta la tabla. Compáralo manualmente.' };
    }
    if (stage === 'tree' || stage === 'category' || stage === 'device' || stage === 'search') {
      return { tone: 'error', title: 'No encontré el FAT', body: 'Búscalo manualmente en SUB BOX o END BOX.' };
    }
    return null;
  }

  function pinNotice(host) {
    const root = document.documentElement || document.body;
    if (!root) return;
    if (host.parentNode !== root) root.appendChild(host);
    const pinned = {
      position: 'fixed',
      inset: '16px 16px auto auto',
      width: 'min(440px, calc(100vw - 32px))',
      height: 'auto',
      margin: '0',
      padding: '0',
      border: 'none',
      background: 'transparent',
      overflow: 'visible',
      'z-index': '2147483647',
      'pointer-events': 'none',
      'max-width': 'calc(100vw - 32px)'
    };
    for (const [name, value] of Object.entries(pinned)) host.style.setProperty(name, value, 'important');
    try {
      if (typeof host.showPopover === 'function') {
        host.popover = 'manual';
        let open = false;
        try { open = host.matches(':popover-open'); } catch { open = false; }
        if (!open) host.showPopover();
      }
    } catch {
      // Posición fija activa como respaldo.
    }
  }

  function showPageNotice(notice) {
    if (!document.documentElement && !document.body) return false;
    const title = String(notice?.title || '').trim();
    const body = String(notice?.body || '').trim();
    const tone = notice?.tone === 'success' || notice?.tone === 'warn' ? notice.tone : 'error';
    if (!title && !body) return false;

    let host = document.getElementById('odn-asistente-notice');
    if (!host) {
      host = document.createElement('div');
      host.id = 'odn-asistente-notice';
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = NOTICE_STYLE;
      shadow.append(style, document.createElement('div'));
    }
    pinNotice(host);

    const shadow = host.shadowRoot;
    const card = document.createElement('article');
    card.className = `card ${tone}`;
    card.dataset.tone = tone;

    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.innerHTML = NOTICE_ICON[tone];

    const copy = document.createElement('div');
    copy.className = 'copy';
    const heading = document.createElement('div');
    heading.className = 'title';
    heading.textContent = title;
    const detail = document.createElement('div');
    detail.className = 'body';
    detail.textContent = body;
    copy.append(heading, detail);

    const close = document.createElement('button');
    close.className = 'close';
    close.type = 'button';
    close.setAttribute('aria-label', 'Cerrar');
    close.textContent = '×';

    const bar = document.createElement('span');
    bar.className = 'bar';
    if (tone === 'warn') bar.style.animationDuration = '11s';
    card.append(icon, copy, close, bar);
    shadow.querySelector('div').replaceChildren(card);

    let timer = 0;
    let removed = false;
    const keep = setInterval(() => {
      if (removed || !card.isConnected) {
        clearInterval(keep);
        return;
      }
      pinNotice(host);
    }, 400);
    function dismiss() {
      if (removed) return;
      removed = true;
      clearTimeout(timer);
      clearInterval(keep);
      card.classList.add('leaving');
      setTimeout(() => card.remove(), 280);
    }
    function arm(ms) {
      clearTimeout(timer);
      timer = setTimeout(dismiss, ms);
    }
    close.addEventListener('click', dismiss);
    card.addEventListener('mouseenter', () => {
      clearTimeout(timer);
      bar.style.animationPlayState = 'paused';
    });
    card.addEventListener('mouseleave', () => {
      bar.style.animationPlayState = 'running';
      arm(2200);
    });
    arm(tone === 'warn' ? 11000 : 7200);
    return true;
  }

  Object.assign(ODN, { payloadOf, NOTICE_STYLE, NOTICE_ICON, noticeForResult, pinNotice, showPageNotice });
  ODN.cargados['10-avisos'] = true;
})();
