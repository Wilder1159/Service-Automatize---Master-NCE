const button = document.querySelector('#validate');
const status = document.querySelector('#status');
const result = document.querySelector('#result');

const STATUS_LABEL = {
  ok: 'Coincide',
  mismatch: 'Distinto',
  missing: 'Sin puerto',
  unexpected: 'En ODN',
  filled: 'Completado'
};

function sendMessage(message) {
  return chrome.runtime.sendMessage(message);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function render(response) {
  if (!response) {
    result.hidden = false;
    result.innerHTML = '<p class="error">La extensión no respondió.</p>';
    return;
  }
  if (!response.ok && !response.rows) {
    result.hidden = false;
    result.innerHTML = `<p class="error">${escapeHtml(response.error || 'No se pudo validar.')}</p>`;
    return;
  }
  const rows = (response.rows || []).map((row) => {
    const label = STATUS_LABEL[row.status] || row.status;
    return `<article class="row">
      <header>
        <span>Puerto ${row.port} · ${escapeHtml(row.label)}</span>
        <span class="badge ${escapeHtml(row.status)}">${label}</span>
      </header>
      <small>Oracle: ${escapeHtml(row.oracle || '—')}</small>
      <small>ONT Name: ${escapeHtml(row.ont || '—')}</small>
    </article>`;
  }).join('');
  const headline = response.verdict === 'clear'
    ? 'Todo está en orden'
    : response.verdict === 'unregistered'
      ? 'No está regularizado en el TOA'
      : response.verdict === 'filled'
        ? (response.ok ? 'Cintillos completados' : 'No pude completar los cintillos')
        : response.ok ? 'Cintillos correctos' : 'Revisar cintillos';
  result.hidden = false;
  result.innerHTML = `
    <div class="summary ${response.ok ? 'ok' : 'bad'}">
      <strong>${headline}</strong>
      <span>${escapeHtml(response.deviceName || '')}</span>
    </div>
    ${rows}
    ${response.fillNote ? `<p class="note">${escapeHtml(response.fillNote)}</p>` : ''}
    ${response.ok && response.skippedNote ? `<p class="note">${escapeHtml(response.skippedNote)}</p>` : ''}
    ${response.error && !response.ok ? `<p class="error">${escapeHtml(response.error)}</p>` : ''}
  `;
}

button.addEventListener('click', async () => {
  button.disabled = true;
  result.hidden = true;
  result.innerHTML = '';
  status.textContent = 'Leyendo Oracle y buscando el FAT en ODN…';
  try {
    const response = await sendMessage({ type: 'START_VALIDATION' });
    if (chrome.runtime.lastError) {
      status.textContent = chrome.runtime.lastError.message;
      return;
    }
    status.textContent = response?.verdict === 'clear'
      ? 'Todo está en orden'
      : response?.verdict === 'unregistered'
        ? 'No está regularizado en el TOA'
        : response?.verdict === 'filled'
          ? (response.ok ? 'Cintillos completados' : 'No pude completar los cintillos')
          : response?.ok
          ? `${response.plano} · FAT ${response.nroFat}`
          : (response?.rows?.length ? 'Revisar cintillos' : 'No se pudo validar.');
    render(response);
  } catch (error) {
    status.textContent = error?.message || 'No se pudo hablar con la extensión.';
  } finally {
    button.disabled = false;
  }
});
