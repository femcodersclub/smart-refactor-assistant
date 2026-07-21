import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, MODES } from '../src/prompts.js';

test('el modo roadmap construye un plan priorizado con contexto del linter', () => {
  const prompt = buildPrompt(MODES.ROADMAP, 'var total = 0;', [
    { line: 1, rule: 'no-var', message: 'Usa let o const' },
  ]);

  assert.match(prompt, /plan priorizado/i);
  assert.match(prompt, /Línea 1 \(no-var\): Usa let o const/);
  assert.match(prompt, /var total = 0;/);
  assert.match(prompt, /No tocar/);
});

test('buildPrompt rechaza modos desconocidos', () => {
  assert.throws(() => buildPrompt('unknown', 'const value = 1;'), /Modo desconocido/);
});
