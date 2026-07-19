// src/linter.js
//
// Linter heurístico de anti-patterns en JavaScript.
//
// Esto NO es un parser AST completo (como ESLint, que usa Espree por debajo).
// Es un análisis basado en texto y conteo de llaves, deliberadamente simple:
// suficiente para detectar los anti-patterns más comunes en un fragmento de
// código sin depender de ninguna librería externa. Tiene limitaciones
// conocidas (por ejemplo, no distingue params "shadowed" por funciones
// anidadas con el mismo nombre) que se documentan en el README.

export const RULES = {
  NO_VAR: 'no-var',
  LOOSE_EQUALITY: 'loose-equality',
  NESTED_CALLBACKS: 'nested-callbacks',
  PARAM_MUTATION: 'param-mutation',
  LONG_FUNCTION: 'long-function',
};

const NESTED_CALLBACK_THRESHOLD = 3;
const LONG_FUNCTION_THRESHOLD = 40;
const MUTATING_ARRAY_METHODS = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse'];

export function lintCode(code) {
  const masked = maskStringsAndComments(code);
  const findings = [
    ...detectVar(code),
    ...detectLooseEquality(code),
    ...detectNestedCallbacks(masked, code),
    ...detectParamMutation(masked, code),
    ...detectLongFunctions(masked, code),
  ];
  return findings.sort((a, b) => a.line - b.line);
}

// Sustituye el contenido de strings y comentarios por espacios, conservando
// saltos de línea y longitud total. Así el resto de detectores puede buscar
// palabras clave y llaves sin confundir código real con literales de texto.
export function maskStringsAndComments(code) {
  let result = '';
  let state = 'code';

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'lineComment'; result += '  '; i++; continue; }
      if (ch === '/' && next === '*') { state = 'blockComment'; result += '  '; i++; continue; }
      if (ch === "'") { state = 'single'; result += ' '; continue; }
      if (ch === '"') { state = 'double'; result += ' '; continue; }
      if (ch === '`') { state = 'template'; result += ' '; continue; }
      result += ch;
      continue;
    }

    if (state === 'lineComment') {
      if (ch === '\n') { state = 'code'; result += '\n'; continue; }
      result += ' ';
      continue;
    }

    if (state === 'blockComment') {
      if (ch === '*' && next === '/') { state = 'code'; result += '  '; i++; continue; }
      result += ch === '\n' ? '\n' : ' ';
      continue;
    }

    // single, double o template string
    const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
    if (ch === '\\') { result += '  '; i++; continue; }
    if (ch === quote) { state = 'code'; result += ' '; continue; }
    result += ch === '\n' ? '\n' : ' ';
  }

  return result;
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectVar(code) {
  const findings = [];
  const pattern = /(^|[^a-zA-Z0-9_$.])var\s+[a-zA-Z_$]/g;
  const masked = maskStringsAndComments(code);
  let match;
  while ((match = pattern.exec(masked)) !== null) {
    findings.push({
      rule: RULES.NO_VAR,
      line: lineAt(code, match.index),
      severity: 'warning',
      message: 'Usa let o const en lugar de var: var tiene scope de función y hoisting que puede causar bugs sutiles.',
    });
  }
  return findings;
}

function detectLooseEquality(code) {
  const findings = [];
  const masked = maskStringsAndComments(code);
  const pattern = /([^=!<>]|^)(==|!=)(?!=)/g;
  let match;
  while ((match = pattern.exec(masked)) !== null) {
    findings.push({
      rule: RULES.LOOSE_EQUALITY,
      line: lineAt(code, match.index + match[1].length),
      severity: 'warning',
      message: 'Usa === o !== en lugar de == o !=: evita coerciones de tipo inesperadas.',
    });
  }
  return findings;
}

// Encuentra todas las funciones (declaradas, anónimas y arrow con paréntesis)
// devolviendo, para cada una: dónde empiezan los parámetros, dónde abre su
// cuerpo ({) y si esa función se pasa como argumento directo de una llamada
// (es decir, si es un callback).
function findFunctionDefinitions(masked) {
  const defs = [];
  const functionPattern = /function\s*([a-zA-Z_$][\w$]*)?\s*\(([^)]*)\)\s*\{/g;
  const arrowPattern = /\(([^()]*)\)\s*=>\s*\{/g;

  let match;
  while ((match = functionPattern.exec(masked)) !== null) {
    defs.push({
      params: match[2],
      braceIndex: match.index + match[0].length - 1,
      startIndex: match.index,
    });
  }
  while ((match = arrowPattern.exec(masked)) !== null) {
    defs.push({
      params: match[1],
      braceIndex: match.index + match[0].length - 1,
      startIndex: match.index,
    });
  }

  // ¿es un callback? -> el carácter no-blanco anterior al inicio de la
  // definición es "(" o "," (es decir, la función es un argumento).
  for (const def of defs) {
    let i = def.startIndex - 1;
    while (i >= 0 && /\s/.test(masked[i])) i--;
    def.isCallback = i >= 0 && (masked[i] === '(' || masked[i] === ',');
  }

  return defs.sort((a, b) => a.braceIndex - b.braceIndex);
}

function findMatchingBrace(masked, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < masked.length; i++) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return masked.length - 1;
}

function detectNestedCallbacks(masked, code) {
  const findings = [];
  const callbackBraces = new Set(
    findFunctionDefinitions(masked).filter((d) => d.isCallback).map((d) => d.braceIndex)
  );

  let depth = 0;
  const stack = [];
  const reportedLines = new Set();

  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '{') {
      const isCallback = callbackBraces.has(i);
      stack.push(isCallback);
      if (isCallback) {
        depth++;
        const line = lineAt(code, i);
        if (depth >= NESTED_CALLBACK_THRESHOLD && !reportedLines.has(line)) {
          findings.push({
            rule: RULES.NESTED_CALLBACKS,
            line,
            severity: 'warning',
            message: `Callback anidado a ${depth} niveles de profundidad: considera usar Promises o async/await para aplanar el flujo.`,
          });
          reportedLines.add(line);
        }
      }
    } else if (ch === '}') {
      const wasCallback = stack.pop();
      if (wasCallback) depth--;
    }
  }

  return findings;
}

function detectParamMutation(masked, code) {
  const findings = [];
  const defs = findFunctionDefinitions(masked);

  for (const def of defs) {
    const paramNames = def.params
      .split(',')
      .map((p) => p.trim().split(/[=:]/)[0].trim())
      .filter((p) => /^[a-zA-Z_$][\w$]*$/.test(p));

    const bodyStart = def.braceIndex;
    const bodyEnd = findMatchingBrace(masked, bodyStart);
    const body = masked.slice(bodyStart + 1, bodyEnd);

    for (const name of paramNames) {
      const escaped = escapeRegExp(name);
      const mutationPattern = new RegExp(
        `\\b${escaped}\\b\\s*(?:=(?!=)|\\.(?:${MUTATING_ARRAY_METHODS.join('|')})\\s*\\(|\\[[^\\]]*\\]\\s*=(?!=)|\\.[a-zA-Z_$][\\w$]*\\s*=(?!=))`
      );
      const match = mutationPattern.exec(body);
      if (match) {
        findings.push({
          rule: RULES.PARAM_MUTATION,
          line: lineAt(code, bodyStart + 1 + match.index),
          severity: 'warning',
          message: `El parámetro "${name}" se reasigna o muta dentro de la función: prefiere devolver un valor nuevo en lugar de modificar el argumento recibido.`,
        });
      }
    }
  }

  return findings;
}

function detectLongFunctions(masked, code) {
  const findings = [];
  const defs = findFunctionDefinitions(masked);

  for (const def of defs) {
    const bodyEnd = findMatchingBrace(masked, def.braceIndex);
    const lineCount = code.slice(def.braceIndex, bodyEnd).split('\n').length - 1;
    if (lineCount > LONG_FUNCTION_THRESHOLD) {
      findings.push({
        rule: RULES.LONG_FUNCTION,
        line: lineAt(code, def.startIndex),
        severity: 'info',
        message: `Esta función tiene ${lineCount} líneas: considera dividirla en funciones más pequeñas con una responsabilidad cada una.`,
      });
    }
  }

  return findings;
}
