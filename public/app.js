import { lintCode } from './src/linter.js';

const IS_GITHUB_PAGES = window.location.hostname.endsWith('github.io');

const codeInput = document.getElementById('code-input');
const modeButtons = document.querySelectorAll('.mode-btn');
const runBtn = document.getElementById('run-btn');
const cancelBtn = document.getElementById('cancel-btn');
const copyBtn = document.getElementById('copy-btn');
const sampleBtn = document.getElementById('sample-btn');
const output = document.getElementById('output');
const quotaBar = document.getElementById('quota-bar');
const resultPanel = document.querySelector('.result-panel');
const resultFindings = document.getElementById('result-findings');

const SAMPLE_CODE = `function calculateTotal(items, discount) {
  var total = 0;

  items.forEach((item) => {
    total += item.price * item.quantity;
  });

  if (discount == true) {
    total = total * 0.9;
  }

  return total;
}`;

let currentMode = 'analyze';
let abortController = null;

function renderLintFeedback(findings) {
  resultFindings.classList.add('visible');
  if (findings.length === 0) {
    resultFindings.innerHTML = '<h3>Revisión local</h3><p class="lint-empty">✓ Sin anti-patterns evidentes.</p>';
    return;
  }
  resultFindings.innerHTML = '<h3>Hallazgos del linter local</h3>' + findings
    .map((finding) => `<p>Línea ${finding.line} · ${finding.message}</p>`)
    .join('');
}

sampleBtn.addEventListener('click', () => {
  codeInput.value = SAMPLE_CODE;
  codeInput.focus();
});

modeButtons.forEach((button) => {
  button.addEventListener('click', () => {
    modeButtons.forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    currentMode = button.dataset.mode;
  });
});

async function refreshQuota() {
  if (IS_GITHUB_PAGES) {
    quotaBar.textContent = 'Demo estática · el linter local está disponible · Gemini requiere el servidor Node';
    return;
  }

  try {
    const response = await fetch('/api/quota');
    const data = await response.json();
    renderQuota(data.quota, data.cache);
  } catch {
    quotaBar.textContent = 'Gemini no disponible · comprueba que el servidor esté activo';
  }
}

function renderQuota(quota, cache) {
  if (!quota) return;
  quotaBar.textContent =
    `Gemini disponible · ${quota.remainingThisMinute}/${quota.rpm} solicitudes este minuto · ` +
    `${quota.remainingToday}/${quota.rpd} hoy · Caché ${cache.hits}/${cache.misses}`;
}

function showOutput() {
  resultPanel.classList.add('has-output');
  copyBtn.disabled = false;
}

runBtn.addEventListener('click', async () => {
  const code = codeInput.value.trim();
  if (!code) {
    codeInput.focus();
    codeInput.setCustomValidity('Pega o carga un fragmento de código para empezar.');
    codeInput.reportValidity();
    codeInput.addEventListener('input', () => codeInput.setCustomValidity(''), { once: true });
    return;
  }

  const findings = lintCode(code);
  renderLintFeedback(findings);

  if (IS_GITHUB_PAGES) {
    output.textContent = findings.length
      ? 'Análisis local completado. Para usar Gemini, ejecuta el proyecto con npm start.'
      : 'No se detectaron anti-patterns evidentes. Para usar Gemini, ejecuta el proyecto con npm start.';
    showOutput();
    return;
  }

  output.textContent = 'Preparando revisión con Gemini…\n\n';
  showOutput();
  runBtn.disabled = true;
  cancelBtn.disabled = false;
  abortController = new AbortController();

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, mode: currentMode }),
      signal: abortController.signal,
    });

    if (!response.ok || !response.body) {
      const errorData = await response.json().catch(() => ({}));
      output.textContent = `No se pudo completar la revisión: ${errorData.error || response.statusText}`;
      return;
    }

    output.textContent = '';
    await consumeNdjsonStream(response.body);
  } catch (error) {
    if (error.name === 'AbortError') {
      output.textContent += '\n\n[Revisión cancelada]';
    } else {
      output.textContent = `Error de conexión: ${error.message}`;
    }
  } finally {
    runBtn.disabled = false;
    cancelBtn.disabled = true;
    abortController = null;
  }
});

cancelBtn.addEventListener('click', () => abortController?.abort());

copyBtn.addEventListener('click', async () => {
  if (!output.textContent) return;
  await navigator.clipboard.writeText(output.textContent);
  const previousLabel = copyBtn.textContent;
  copyBtn.textContent = 'Copiado ✓';
  setTimeout(() => { copyBtn.textContent = previousLabel; }, 1600);
});

async function consumeNdjsonStream(stream) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      if (!line.trim()) continue;
      handleStreamEvent(JSON.parse(line));
    }
  }
}

function handleStreamEvent(event) {
  if (event.type === 'token') {
    output.textContent += event.text;
    output.scrollTop = output.scrollHeight;
  } else if (event.type === 'done') {
    renderLintFeedback(event.findings);
    refreshQuota();
    if (event.fromCache) output.textContent += '\n\n[Respuesta recuperada de la caché · no consumió cuota]';
  } else if (event.type === 'error') {
    output.textContent += `\n\n[Error: ${event.message}]`;
  }
}

refreshQuota();
