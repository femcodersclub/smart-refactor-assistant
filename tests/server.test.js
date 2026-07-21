import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';

async function withServer(run) {
  const server = createServer({ apiKey: 'test-key' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test('sirve el módulo compartido del linter en Windows y otras plataformas', async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/src/linter.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/javascript/);
    assert.match(await response.text(), /export function lintCode/);
  });
});

test('sirve la portada y el logo de FemCoders', async () => {
  await withServer(async (baseUrl) => {
    const pageResponse = await fetch(`${baseUrl}/`);
    const logoResponse = await fetch(`${baseUrl}/assets/femcoders-logo.jpg`);
    assert.equal(pageResponse.status, 200);
    assert.equal(logoResponse.status, 200);
  });
});
