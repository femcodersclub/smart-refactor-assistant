// src/prompts.js
//
// Construcción de prompts para cada modo. Separar esto del cliente de
// Gemini hace que el "prompting efectivo para código" (uno de los puntos
// del Post 10) sea algo que se puede leer, revisar y mejorar de forma
// aislada, sin tocar la lógica de red.

export const MODES = {
  ANALYZE: 'analyze',
  REFACTOR: 'refactor',
  TESTS: 'tests',
  EXPLAIN: 'explain',
};

function findingsSummary(findings) {
  if (findings.length === 0) return 'El linter propio no ha detectado anti-patterns evidentes.';
  return findings
    .map((f) => `- Línea ${f.line} (${f.rule}): ${f.message}`)
    .join('\n');
}

export function buildPrompt(mode, code, findings = []) {
  const findingsBlock = findingsSummary(findings);

  switch (mode) {
    case MODES.ANALYZE:
      return `Eres una ingeniera senior de JavaScript revisando código de otra desarrolladora.
Responde en español, con un tono directo y profesional, sin frases de relleno.

Un linter propio ya ha detectado esto en el código:
${findingsBlock}

Código a analizar:
\`\`\`javascript
${code}
\`\`\`

Da un análisis breve (máximo 200 palabras) que incluya: calidad general, riesgos reales
(no hipotéticos) y, si aplica, matices sobre los hallazgos del linter que un análisis
puramente sintáctico no puede ver (por ejemplo, si una mutación de parámetro es
intencional o un bug real).`;

    case MODES.REFACTOR:
      return `Eres una ingeniera senior de JavaScript. Responde en español.

Hallazgos del linter propio:
${findingsBlock}

Código a refactorizar:
\`\`\`javascript
${code}
\`\`\`

Devuelve el código refactorizado en un bloque de código JavaScript, seguido de una
lista breve (máximo 5 puntos) explicando qué cambiaste y por qué. No cambies el
comportamiento observable del código, solo su calidad.`;

    case MODES.TESTS:
      return `Eres una ingeniera senior de JavaScript escribiendo tests. Responde en español
para las explicaciones, pero el código de test debe estar en inglés (nombres de
variables, describe/it) siguiendo el estándar profesional.

Código a testear:
\`\`\`javascript
${code}
\`\`\`

Genera tests unitarios usando node:test y node:assert (sin frameworks externos como
Jest o Mocha). Cubre el caso principal, al menos un caso límite y un caso de error.
Devuelve solo el bloque de código de los tests.`;

    case MODES.EXPLAIN:
      return `Eres una ingeniera senior de JavaScript explicando código a una colega.
Responde en español, con un tono cercano pero técnico, sin infantilizar.

Código a explicar:
\`\`\`javascript
${code}
\`\`\`

Explica qué hace este código y por qué está escrito así, en un máximo de 250
palabras. Si hay alguna decisión de diseño no evidente (por ejemplo, por qué se
usa un WeakMap en lugar de un Map, o por qué se debounca una función), destácala.`;

    default:
      throw new Error(`Modo desconocido: ${mode}`);
  }
}
