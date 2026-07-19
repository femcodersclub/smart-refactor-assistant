import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintCode, RULES } from '../src/linter.js';

function rulesFound(code) {
  return lintCode(code).map((f) => f.rule);
}

test('detecta var y no let/const', () => {
  assert.ok(rulesFound('var x = 1;').includes(RULES.NO_VAR));
  assert.ok(!rulesFound('let x = 1;\nconst y = 2;').includes(RULES.NO_VAR));
});

test('detecta == y != pero no === ni !==', () => {
  assert.ok(rulesFound('if (a == b) {}').includes(RULES.LOOSE_EQUALITY));
  assert.ok(rulesFound('if (a != b) {}').includes(RULES.LOOSE_EQUALITY));
  assert.ok(!rulesFound('if (a === b) {}').includes(RULES.LOOSE_EQUALITY));
  assert.ok(!rulesFound('if (a !== b) {}').includes(RULES.LOOSE_EQUALITY));
});

test('ignora var y == dentro de strings y comentarios', () => {
  const code = [
    '// var esto es un comentario, no código real',
    'const msg = "compara con == dentro de un string";',
    'const tpl = `otro var falso aquí`;',
    'const real = 1;',
  ].join('\n');
  assert.deepEqual(rulesFound(code), []);
});

test('detecta callbacks anidados a 3+ niveles (function clásica)', () => {
  const code = `
    readFile('a.txt', function (err, data) {
      process(data, function (err2, result) {
        save(result, function (err3) {
          console.log('done');
        });
      });
    });
  `;
  assert.ok(rulesFound(code).includes(RULES.NESTED_CALLBACKS));
});

test('detecta callbacks anidados a 3+ niveles (arrow functions)', () => {
  const code = `
    readFile('a.txt', (err, data) => {
      process(data, (err2, result) => {
        save(result, (err3) => {
          console.log('done');
        });
      });
    });
  `;
  assert.ok(rulesFound(code).includes(RULES.NESTED_CALLBACKS));
});

test('no marca callbacks anidados cuando solo hay 2 niveles', () => {
  const code = `
    readFile('a.txt', (err, data) => {
      process(data, (err2, result) => {
        console.log(result);
      });
    });
  `;
  assert.ok(!rulesFound(code).includes(RULES.NESTED_CALLBACKS));
});

test('detecta mutación de parámetro por reasignación', () => {
  const code = `
    function normalize(order) {
      order = { ...order, total: 0 };
      return order;
    }
  `;
  assert.ok(rulesFound(code).includes(RULES.PARAM_MUTATION));
});

test('detecta mutación de parámetro por método mutante', () => {
  const code = `
    function addItem(items, item) {
      items.push(item);
      return items;
    }
  `;
  assert.ok(rulesFound(code).includes(RULES.PARAM_MUTATION));
});

test('no marca mutación cuando la función es pura', () => {
  const code = `
    function addItem(items, item) {
      return [...items, item];
    }
  `;
  assert.ok(!rulesFound(code).includes(RULES.PARAM_MUTATION));
});

test('detecta funciones demasiado largas', () => {
  const bodyLines = Array.from({ length: 45 }, (_, i) => `  console.log(${i});`).join('\n');
  const code = `function longFn() {\n${bodyLines}\n}`;
  assert.ok(rulesFound(code).includes(RULES.LONG_FUNCTION));
});

test('no marca funciones cortas como largas', () => {
  const code = `function shortFn() {\n  return 1;\n}`;
  assert.ok(!rulesFound(code).includes(RULES.LONG_FUNCTION));
});
