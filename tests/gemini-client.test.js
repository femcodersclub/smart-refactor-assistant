import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GeminiClient, QuotaTracker, QuotaExceededError } from '../src/gemini-client.js';

function sseChunk(text) {
  return `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;
}

function makeStreamFromChunks(chunks) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

test('QuotaTracker: bloquea peticiones al superar el límite por minuto', () => {
  const tracker = new QuotaTracker({ rpm: 2, rpd: 100 });
  const now = 1_000_000;
  assert.equal(tracker.canMakeRequest(now), true);
  tracker.recordRequest(now);
  tracker.recordRequest(now + 10);
  assert.equal(tracker.canMakeRequest(now + 20), false);
  // Pasado un minuto, la ventana se libera
  assert.equal(tracker.canMakeRequest(now + 61_000), true);
});

test('QuotaTracker: resetea el contador diario tras medianoche', () => {
  const tracker = new QuotaTracker({ rpm: 100, rpd: 1 });
  const now = Date.now();
  tracker.recordRequest(now);
  assert.equal(tracker.canMakeRequest(now), false);
  const tomorrow = now + 25 * 60 * 60 * 1000;
  assert.equal(tracker.canMakeRequest(tomorrow), true);
});

test('streamGenerateContent entrega tokens y devuelve el texto completo', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    body: makeStreamFromChunks([sseChunk('Hola '), sseChunk('mundo')]),
  });

  const client = new GeminiClient({ apiKey: 'test-key', fetchImpl });
  const tokens = [];
  const result = await client.streamGenerateContent({
    prompt: 'di hola',
    onToken: (t) => tokens.push(t),
  });

  assert.deepEqual(tokens, ['Hola ', 'mundo']);
  assert.equal(result, 'Hola mundo');
});

test('reintenta con backoff ante un 429 y termina en éxito', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) {
      return { ok: false, status: 429, text: async () => 'rate limited' };
    }
    return { ok: true, status: 200, body: makeStreamFromChunks([sseChunk('ok')]) };
  };

  const client = new GeminiClient({ apiKey: 'test-key', fetchImpl });
  const result = await client.streamGenerateContent({ prompt: 'x', onToken: () => {} });

  assert.equal(calls, 2);
  assert.equal(result, 'ok');
});

test('lanza QuotaExceededError sin llamar a fetch si ya no queda cuota', async () => {
  const quotaTracker = new QuotaTracker({ rpm: 1, rpd: 100 });
  quotaTracker.recordRequest();

  let fetchCalled = false;
  const fetchImpl = async () => {
    fetchCalled = true;
    return { ok: true, status: 200, body: makeStreamFromChunks([]) };
  };

  const client = new GeminiClient({ apiKey: 'test-key', fetchImpl, quotaTracker });

  await assert.rejects(
    () => client.streamGenerateContent({ prompt: 'x', onToken: () => {} }),
    QuotaExceededError
  );
  assert.equal(fetchCalled, false);
});

test('respeta la cancelación vía AbortController', async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    body: makeStreamFromChunks([sseChunk('nunca se debería leer')]),
  });

  const client = new GeminiClient({ apiKey: 'test-key', fetchImpl });
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => client.streamGenerateContent({ prompt: 'x', onToken: () => {}, signal: controller.signal }),
    (err) => err.name === 'AbortError'
  );
});
