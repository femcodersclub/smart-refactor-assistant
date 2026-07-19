// public/app.js
//
// Frontend vanilla JS. Dos cosas interesantes de esta implementación:
//
// 1. Reutiliza src/linter.js TAL CUAL desde el navegador (mismo módulo que
//    usa el backend para construir el prompt). Cero duplicación de reglas.
// 2. El feedback del linter se dispara con un debounce simple mientras
//    escribes, para no relanzar el análisis en cada tecla.

import { lintCode } from '/src/linter.js';

const codeInput = document.getElementById('code-input');
const lintFeedback = document.getElementById('lint-feedback');
const modeButtons = document.querySelectorAll('.mode-btn');
const runBtn = document.getElementById('run-btn');
const cancelBtn = document.getElementById('cancel-btn');
const output = document.getElementById('output');
const quotaBar = document.getElementById('quota-bar');

let currentMode = 'analyze';
let abortController = null;

function debounce(fn, delayMs) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delayMs);
  };
}

function renderLintFeedback(findings) {
  if (findings.length === 0) {
    lintFeedback.innerHTML = '<p class="lint-empty">Sin anti-patterns evidentes detectados por el linter propio.</p>';
    return;
  }
  lintFeedback.innerHTML = findings
    .map((f) => `<div class="lint-item">Línea ${f.line} · ${f.message}</div>`)
    .join('');
}

const runLintPreview = debounce(() => {
  const findings = lintCode(codeInput.value);
  renderLintFeedback(findings);
}, 400);

codeInput.addEventListener('input', runLintPreview);

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeButtons.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentMode = btn.dataset.mode;
  });
});

async function refreshQuota() {
  try {
    const res = await fetch('/api/quota');
    const data = await res.json();
    renderQuota(data.quota, data.cache);
  } catch {
    quotaBar.textContent = 'Cuota: no disponible (¿está el servidor corriendo?)';
  }
}

function renderQuota(quota, cache) {
  if (!quota) return;
  quotaBar.textContent =
    `Cuota Gemini: ${quota.remainingThisMinute}/${quota.rpm} este minuto · ` +
    `${quota.remainingToday}/${quota.rpd} hoy · ` +
    `Caché: ${cache.hits} aciertos / ${cache.misses} fallos`;
}

runBtn.addEventListener('click', async () => {
  const code = codeInput.value.trim();
  if (!code) return;

  output.textContent = '';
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
      output.textContent = `Error: ${errorData.error || response.statusText}`;
      return;
    }

    await consumeNdjsonStream(response.body);
  } catch (err) {
    if (err.name === 'AbortError') {
      output.textContent += '\n\n[Cancelado por la usuaria]';
    } else {
      output.textContent = `Error de red: ${err.message}`;
    }
  } finally {
    runBtn.disabled = false;
    cancelBtn.disabled = true;
    abortController = null;
  }
});

cancelBtn.addEventListener('click', () => {
  abortController?.abort();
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
      const event = JSON.parse(line);
      handleStreamEvent(event);
    }
  }
}

function handleStreamEvent(event) {
  if (event.type === 'token') {
    output.textContent += event.text;
  } else if (event.type === 'done') {
    renderLintFeedback(event.findings);
    renderQuota(event.quota, { hits: '—', misses: '—' });
    refreshQuota();
    if (event.fromCache) {
      output.textContent += '\n\n[Respuesta servida desde caché — no ha consumido cuota de Gemini]';
    }
  } else if (event.type === 'error') {
    output.textContent += `\n\n[Error: ${event.message}]`;
  }
}

refreshQuota();
