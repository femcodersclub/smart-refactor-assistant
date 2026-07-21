// src/server.js
//
// Servidor Node.js con el módulo nativo http (sin Express ni ninguna otra
// dependencia). Hace dos cosas: sirve el frontend estático de public/ y
// expone /api/analyze como proxy hacia Gemini, para que la clave de API
// nunca llegue al navegador.
//
// El streaming hacia el cliente usa NDJSON (una línea JSON por chunk) en
// vez de SSE "de verdad": es más simple de parsear en el navegador con
// fetch + ReadableStream y no necesitamos reconexión automática ni los
// demás extras que ofrece EventSource.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GeminiClient, QuotaTracker } from './gemini-client.js';
import { LRUCache } from './lru-cache.js';
import { runAnalysis } from './analyzer.js';
import { MODES } from './prompts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

export function createServer({ apiKey, cache = new LRUCache(50), quotaTracker = new QuotaTracker() } = {}) {
  const geminiClient = new GeminiClient({ apiKey, quotaTracker });

  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/api/analyze') {
        await handleAnalyze(req, res, { cache, geminiClient });
        return;
      }
      if (req.method === 'GET' && req.url === '/api/quota') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ quota: quotaTracker.status(), cache: cache.stats }));
        return;
      }
      await serveStatic(req, res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Error interno del servidor' }));
    }
  });
}

async function handleAnalyze(req, res, { cache, geminiClient }) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'JSON inválido en el cuerpo de la petición' }));
    return;
  }

  const { code, mode } = body;

  if (typeof code !== 'string' || !code.trim()) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Falta el campo "code"' }));
    return;
  }
  if (!Object.values(MODES).includes(mode)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Modo inválido: ${mode}` }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache',
  });

  const controller = new AbortController();
  req.on('aborted', () => controller.abort());

  try {
    const { findings, fromCache, quota } = await runAnalysis({
      code,
      mode,
      cache,
      geminiClient,
      signal: controller.signal,
      onToken: (text) => res.write(JSON.stringify({ type: 'token', text }) + '\n'),
    });
    res.write(JSON.stringify({ type: 'done', findings, fromCache, quota }) + '\n');
  } catch (err) {
    res.write(JSON.stringify({ type: 'error', message: err.message, name: err.name }) + '\n');
  } finally {
    res.end();
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(req, res) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const urlPath = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const safePath = path.posix.normalize(urlPath);

  if (safePath === '..' || safePath.startsWith('../')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Acceso denegado');
    return;
  }

  // El frontend importa src/linter.js directamente como módulo ES para
  // tener feedback instantáneo del linter sin ir al servidor. El mismo
  // archivo se reutiliza en el backend para construir el prompt de Gemini:
  // una sola fuente de verdad para las reglas de linting.
  const baseDir = safePath.startsWith('src/') ? ROOT_DIR : PUBLIC_DIR;
  const filePath = path.join(baseDir, safePath);

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
  }
}

// Solo arranca el servidor si este archivo se ejecuta directamente
// (node src/server.js), no cuando otro módulo lo importa para tests.
const isMainModule = process.argv[1]
  && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isMainModule) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error(
      'Falta la variable de entorno GEMINI_API_KEY.\n' +
      'Consigue una clave gratuita en https://aistudio.google.com/apikey y expórtala:\n' +
      '  export GEMINI_API_KEY="tu-clave"'
    );
    process.exit(1);
  }

  const quotaTracker = new QuotaTracker({
    rpm: Number(process.env.GEMINI_RPM_LIMIT) || 10,
    rpd: Number(process.env.GEMINI_RPD_LIMIT) || 250,
  });
  const cache = new LRUCache(Number(process.env.CACHE_SIZE) || 50);
  const port = Number(process.env.PORT) || 3000;

  createServer({ apiKey, cache, quotaTracker }).listen(port, () => {
    console.log(`smart-refactor-assistant escuchando en http://localhost:${port}`);
  });
}
