export const MODES = {
  ANALYZE: 'analyze',
  REFACTOR: 'refactor',
  TESTS: 'tests',
  EXPLAIN: 'explain',
  ROADMAP: 'roadmap',
};

function findingsSummary(findings) {
  if (findings.length === 0) return 'El linter local no ha detectado anti-patterns evidentes.';
  return findings
    .map((finding) => `- Línea ${finding.line} (${finding.rule}): ${finding.message}`)
    .join('\n');
}

export function buildPrompt(mode, code, findings = []) {
  const findingsBlock = findingsSummary(findings);

  switch (mode) {
    case MODES.ANALYZE:
      return `Eres una ingeniera senior de JavaScript revisando código de otra desarrolladora.
Responde en español, con un tono directo y profesional, sin frases de relleno.

Un linter local ya ha detectado esto en el código:
${findingsBlock}

Código a analizar:
\`\`\`javascript
${code}
\`\`\`

Da un análisis breve (máximo 200 palabras) que incluya: calidad general, riesgos reales
(no hipotéticos) y, si aplica, matices sobre los hallazgos del linter que un análisis
puramente sintáctico no puede ver.`;

    case MODES.REFACTOR:
      return `Eres una ingeniera senior de JavaScript. Responde en español.

Hallazgos del linter local:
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
para las explicaciones, pero el código de test debe estar en inglés siguiendo el
estándar profesional.

Código a testear:
\`\`\`javascript
${code}
\`\`\`

Genera tests unitarios usando node:test y node:assert, sin frameworks externos.
Cubre el caso principal, al menos un caso límite y un caso de error. Devuelve solo
el bloque de código de los tests.`;

    case MODES.EXPLAIN:
      return `Eres una ingeniera senior de JavaScript explicando código a una colega.
Responde en español, con un tono cercano pero técnico, sin infantilizar.

Código a explicar:
\`\`\`javascript
${code}
\`\`\`

Explica qué hace este código y por qué está escrito así, en un máximo de 250 palabras.
Destaca cualquier decisión de diseño que no sea evidente.`;

    case MODES.ROADMAP:
      return `Eres una tech lead de JavaScript preparando un plan de mejora práctico.
Responde en español, con criterio técnico y sin frases genéricas.

Hallazgos del linter local:
${findingsBlock}

Código a revisar:
\`\`\`javascript
${code}
\`\`\`

Construye un plan priorizado con exactamente estas secciones:
1. Diagnóstico en una frase.
2. Ahora: hasta 3 cambios de impacto alto, indicando problema, riesgo y acción concreta.
3. Después: hasta 3 mejoras de mantenibilidad o legibilidad.
4. No tocar: decisiones que están bien y conviene conservar.
5. Siguiente paso: una tarea pequeña que pueda completarse en menos de 30 minutos.

No reescribas todo el código. Distingue claramente los errores reales de las preferencias
de estilo y no inventes requisitos que no aparecen en el fragmento.`;

    default:
      throw new Error(`Modo desconocido: ${mode}`);
  }
}
