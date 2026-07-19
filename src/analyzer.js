// src/analyzer.js
//
// Orquesta las tres piezas del proyecto: el linter propio, la caché LRU y
// el cliente de Gemini. Tanto el servidor web como la CLI llaman a esta
// misma función, para no duplicar la lógica de negocio en dos sitios.

import { lintCode } from './linter.js';
import { buildPrompt } from './prompts.js';
import { buildCacheKey } from './lru-cache.js';

export async function runAnalysis({ code, mode, cache, geminiClient, onToken = () => {}, signal }) {
  const findings = lintCode(code);
  const cacheKey = buildCacheKey(code, mode);

  const cached = cache.get(cacheKey);
  if (cached !== undefined) {
    // Se emite igual por onToken para que a la interfaz le dé igual si la
    // respuesta viene de caché o de un streaming real.
    onToken(cached);
    return { findings, result: cached, fromCache: true, quota: geminiClient.quota.status() };
  }

  const result = await geminiClient.streamGenerateContent({
    prompt: buildPrompt(mode, code, findings),
    onToken,
    signal,
  });

  cache.set(cacheKey, result);
  return { findings, result, fromCache: false, quota: geminiClient.quota.status() };
}
