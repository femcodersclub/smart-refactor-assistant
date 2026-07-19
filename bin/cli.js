#!/usr/bin/env node
// bin/cli.js
//
// Modo CLI: analiza un archivo real de tu proyecto, no solo código pegado
// en una textarea. Usa el mismo pipeline (linter + caché + Gemini) que el
// servidor web, importado directamente — nada se duplica.

import { readFile } from 'node:fs/promises';
import { GeminiClient, QuotaTracker } from '../src/gemini-client.js';
import { LRUCache } from '../src/lru-cache.js';
import { runAnalysis } from '../src/analyzer.js';
import { MODES } from '../src/prompts.js';

function parseArgs(argv) {
  const [filePath, ...rest] = argv;
  let mode = MODES.ANALYZE;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--mode' && rest[i + 1]) {
      mode = rest[i + 1];
      i++;
    }
  }
  return { filePath, mode };
}

async function main() {
  const { filePath, mode } = parseArgs(process.argv.slice(2));

  if (!filePath) {
    console.error('Uso: node bin/cli.js <archivo.js> [--mode analyze|refactor|tests|explain]');
    process.exit(1);
  }

  if (!Object.values(MODES).includes(mode)) {
    console.error(`Modo inválido: ${mode}. Usa uno de: ${Object.values(MODES).join(', ')}`);
    process.exit(1);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('Falta la variable de entorno GEMINI_API_KEY. Consulta el README para conseguir una clave gratuita.');
    process.exit(1);
  }

  const code = await readFile(filePath, 'utf-8');
  const cache = new LRUCache(20);
  const quotaTracker = new QuotaTracker({
    rpm: Number(process.env.GEMINI_RPM_LIMIT) || 10,
    rpd: Number(process.env.GEMINI_RPD_LIMIT) || 250,
  });
  const geminiClient = new GeminiClient({ apiKey, quotaTracker });

  console.log(`Analizando ${filePath} en modo "${mode}"...\n`);

  const { findings, quota } = await runAnalysis({
    code,
    mode,
    cache,
    geminiClient,
    onToken: (text) => process.stdout.write(text),
  });

  console.log('\n\n--- Hallazgos del linter propio ---');
  if (findings.length === 0) {
    console.log('Ninguno.');
  } else {
    findings.forEach((f) => console.log(`Línea ${f.line} [${f.rule}]: ${f.message}`));
  }

  console.log(
    `\nCuota restante: ${quota.remainingThisMinute}/${quota.rpm} este minuto, ` +
    `${quota.remainingToday}/${quota.rpd} hoy.`
  );
}

main().catch((err) => {
  console.error(`\nError: ${err.message}`);
  process.exit(1);
});
