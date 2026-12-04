import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createProxy } from './curseforge.mjs';

test('only forwards launcher catalog routes to CurseForge', async t => {
  const calls = [];
  const server = createProxy('server-test-key', async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: [] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const path of ['mods/search?gameId=432&pageSize=50', 'mods/123', 'mods/123/description', 'mods/123/files', 'mods/123/files/9']) {
    const response = await fetch(base + '/v1/' + path, { headers: { authorization: 'caller', 'x-api-key': 'caller' } });
    assert.deepEqual(await response.json(), { data: [] });
    const { url, options } = calls.at(-1);
    assert.equal(url.href, 'https://api.curseforge.com/v1/' + path);
    assert.equal(options.headers.authorization, undefined);
    assert.equal(options.headers['x-api-key'], 'server-test-key');
    assert.equal(options.redirect, 'manual');
    assert.equal(response.headers.has('x-api-key'), false);
  }
  const post = body => fetch(base + '/v1/fingerprints/432', { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await post({ fingerprints: [0, 4294967295] })).status, 200);
  assert.equal((await post({ fingerprints: [-1] })).status, 400);
  for (const path of ['other', 'mods/search?gameId=1', 'mods/123?url=https://example.com', 'mods/123/files?pageSize=100']) {
    assert.equal((await fetch(base + '/v1/' + path)).status, 404);
  }
  assert.equal(calls.length, 6);
});
