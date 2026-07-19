import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache, buildCacheKey } from '../src/lru-cache.js';

test('guarda y recupera valores', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  assert.equal(cache.get('a'), 1);
});

test('get sobre clave inexistente cuenta como miss y devuelve undefined', () => {
  const cache = new LRUCache(2);
  assert.equal(cache.get('nope'), undefined);
  assert.equal(cache.stats.misses, 1);
  assert.equal(cache.stats.hits, 0);
});

test('evita la entrada menos recientemente usada al superar maxSize', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3); // debería expulsar "a"
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);
});

test('acceder a una clave la marca como reciente y evita que se expulse', () => {
  const cache = new LRUCache(2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a'); // "a" pasa a ser la más reciente
  cache.set('c', 3); // ahora debería expulsar "b", no "a"
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
});

test('stats calcula el hit ratio correctamente', () => {
  const cache = new LRUCache(5);
  cache.set('a', 1);
  cache.get('a'); // hit
  cache.get('a'); // hit
  cache.get('b'); // miss
  const stats = cache.stats;
  assert.equal(stats.hits, 2);
  assert.equal(stats.misses, 1);
  assert.equal(stats.hitRatio, 0.67);
});

test('buildCacheKey es determinista y distingue por modo', () => {
  const keyA = buildCacheKey('const x = 1;', 'analyze');
  const keyB = buildCacheKey('const x = 1;', 'analyze');
  const keyC = buildCacheKey('const x = 1;', 'refactor');
  assert.equal(keyA, keyB);
  assert.notEqual(keyA, keyC);
});

test('maxSize inválido lanza un error', () => {
  assert.throws(() => new LRUCache(0));
});
