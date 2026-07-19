// src/lru-cache.js
//
// Caché LRU (Least Recently Used) para respuestas de Gemini.
// Mismo patrón que el LRU Cache System del Post 04 de la serie: un Map
// aprovecha que en JavaScript conserva el orden de inserción de sus claves,
// así que "más antiguo" es simplemente "el primero en iterar".
//
// Por qué hace falta aquí: el tier gratuito de Gemini tiene un límite de
// peticiones por minuto muy ajustado. Si alguien analiza el mismo fragmento
// de código dos veces (algo habitual mientras se prueba la herramienta),
// no tiene sentido gastar cuota repitiendo la llamada.

import { createHash } from 'node:crypto';

export class LRUCache {
  constructor(maxSize = 50) {
    if (maxSize <= 0) throw new Error('maxSize debe ser mayor que 0');
    this.maxSize = maxSize;
    this.store = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  get(key) {
    if (!this.store.has(key)) {
      this.misses++;
      return undefined;
    }
    const value = this.store.get(key);
    // Mover al final = marcarla como la más recientemente usada
    this.store.delete(key);
    this.store.set(key, value);
    this.hits++;
    return value;
  }

  has(key) {
    return this.store.has(key);
  }

  set(key, value) {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      this.store.delete(oldestKey);
    }
    this.store.set(key, value);
  }

  clear() {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  get stats() {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatio: total === 0 ? 0 : Number((this.hits / total).toFixed(2)),
      size: this.store.size,
      maxSize: this.maxSize,
    };
  }
}

// Construye una clave estable a partir del código y el modo (analizar,
// refactorizar, generar tests, explicar). sha256 evita claves gigantes en
// memoria cuando el fragmento de código es largo.
export function buildCacheKey(code, mode) {
  return createHash('sha256').update(`${mode}::${code}`).digest('hex');
}
