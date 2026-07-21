// src/gemini-client.js
//
// Cliente para la API gratuita de Gemini (Google AI Studio) con:
//   - reintentos con backoff exponencial cuando el free tier responde 429
//   - cancelación de peticiones en curso vía AbortController
//   - un tracker de cuota en memoria (peticiones por minuto y por día)
//
// Son los mismos patrones de resiliencia que el API Resilience Wrapper
// del Post 02 de la serie, aplicados aquí a un caso real: una API externa
// con límites de free tier muy ajustados (5-15 peticiones/minuto según
// el modelo de Gemini).

const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_RETRIES = 4;
const BASE_DELAY_MS = 1000;

export class QuotaExceededError extends Error {
  constructor(message) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

// Gemini no expone cabeceras de cuota restante en el free tier, así que la
// llevamos nosotras: una ventana deslizante para el límite por minuto y un
// contador que se resetea a medianoche para el límite diario.
export class QuotaTracker {
  constructor({ rpm = 10, rpd = 250 } = {}) {
    this.rpm = rpm;
    this.rpd = rpd;
    this.requestTimestamps = [];
    this.dailyCount = 0;
    this.dailyResetAt = startOfNextDay();
  }

  _pruneWindow(now) {
    const oneMinuteAgo = now - 60_000;
    this.requestTimestamps = this.requestTimestamps.filter((t) => t > oneMinuteAgo);
    if (now >= this.dailyResetAt) {
      this.dailyCount = 0;
      this.dailyResetAt = startOfNextDay(now);
    }
  }

  canMakeRequest(now = Date.now()) {
    this._pruneWindow(now);
    return this.requestTimestamps.length < this.rpm && this.dailyCount < this.rpd;
  }

  recordRequest(now = Date.now()) {
    this._pruneWindow(now);
    this.requestTimestamps.push(now);
    this.dailyCount++;
  }

  status(now = Date.now()) {
    this._pruneWindow(now);
    return {
      remainingThisMinute: Math.max(0, this.rpm - this.requestTimestamps.length),
      remainingToday: Math.max(0, this.rpd - this.dailyCount),
      rpm: this.rpm,
      rpd: this.rpd,
    };
  }
}

function startOfNextDay(now = Date.now()) {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function backoffDelay(attempt) {
  const exponential = BASE_DELAY_MS * 2 ** attempt;
  const jitter = Math.random() * 300;
  return exponential + jitter;
}

export class GeminiClient {
  constructor({ apiKey, model = DEFAULT_MODEL, quotaTracker, fetchImpl = fetch } = {}) {
    if (!apiKey) throw new Error('Falta GEMINI_API_KEY');
    this.apiKey = apiKey;
    this.model = model;
    this.quota = quotaTracker || new QuotaTracker();
    this._fetch = fetchImpl;
  }

  // Genera contenido en streaming invocando onToken(text) por cada
  // fragmento recibido. Devuelve el texto completo al finalizar.
  async streamGenerateContent({ prompt, onToken = () => {}, signal }) {
    if (!this.quota.canMakeRequest()) {
      throw new QuotaExceededError(
        'Se ha alcanzado el límite del free tier de Gemini para este minuto o este día. Prueba de nuevo en unos segundos.'
      );
    }

    const url = `${API_BASE}/models/${this.model}:streamGenerateContent?alt=sse&key=${this.apiKey}`;
    const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }] };

    let attempt = 0;
    let response;

    while (true) {
      this.quota.recordRequest();
      response = await this._fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });

      if (response.ok) break;

      const retriable = response.status === 429 || response.status >= 500;
      if (!retriable || attempt >= MAX_RETRIES) {
        const errorBody = await safeReadText(response);
        throw new Error(`Gemini respondió ${response.status}: ${errorBody}`);
      }

      await sleep(backoffDelay(attempt));
      attempt++;
    }

    return this._consumeStream(response.body, onToken, signal);
  }

  async _consumeStream(stream, onToken, signal) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';

    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        throw new DOMException('Petición cancelada', 'AbortError');
      }

      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const text = (parsed?.candidates?.[0]?.content?.parts || [])
            .map((part) => part.text || '')
            .join('');
          if (text) {
            full += text;
            onToken(text);
          }
        } catch {
          // Fragmento SSE incompleto o no-JSON: se ignora, no es fatal.
        }
      }
    }

    return full;
  }
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '(sin cuerpo de respuesta)';
  }
}
