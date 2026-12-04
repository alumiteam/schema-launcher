import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const upstream = 'https://api.curseforge.com';
const searchParams = new Set(['gameId', 'classId', 'sortField', 'sortOrder', 'index', 'pageSize', 'searchFilter', 'gameVersion', 'modLoaderType']);
const fileParams = new Set(['pageSize', 'gameVersion', 'modLoaderType']);
const maxResponse = 16 * 1024 * 1024;

function route(method, raw) {
  if (!raw.startsWith('/v1/') || raw.length > 2048) return;
  const url = new URL(raw, upstream);
  if (url.origin !== upstream) return;
  const path = url.pathname;
  if (method === 'POST' && path === '/v1/fingerprints/432' && !url.search) return url;
  if (method !== 'GET') return;
  const search = path === '/v1/mods/search';
  if (!search && !/^\/v1\/mods\/\d+(?:\/description|\/files(?:\/\d+)?)?$/.test(path)) return;
  const params = url.searchParams;
  const allowed = search ? searchParams : path.endsWith('/files') ? fileParams : new Set();
  for (const [name, value] of params) {
    if (!allowed.has(name) || params.getAll(name).length !== 1 || value.length > 512) return;
  }
  if (search && params.get('gameId') !== '432') return;
  if (params.has('pageSize') && !/^(?:[1-9]|[1-4]\d|50)$/.test(params.get('pageSize'))) return;
  return url;
}

async function fingerprints(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2048) return;
    chunks.push(chunk);
  }
  try {
    const ids = JSON.parse(Buffer.concat(chunks)).fingerprints;
    if (Array.isArray(ids) && ids.length > 0 && ids.length <= 64 &&
        ids.every(id => Number.isInteger(id) && id >= 0 && id <= 0xffffffff)) {
      return JSON.stringify({ fingerprints: ids });
    }
  } catch { /* Invalid JSON. */ }
}

export function createProxy(key, request = fetch) {
  if (!key || /[^\x21-\x7e]/.test(key)) throw new Error('Set SCHEMA_CURSEFORGE_API_KEY on the server');
  let active = 0;
  let remaining = 120;
  let reset = Date.now() + 60_000;
  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    const fail = status => { res.writeHead(status); res.end(); };
    const url = route(req.method, req.url);
    if (!url) return fail(404);
    if (Date.now() >= reset) { remaining = 120; reset = Date.now() + 60_000; }
    if (active >= 8 || remaining === 0) return fail(429);
    remaining--;
    active++;
    try {
      const body = req.method === 'POST' ? await fingerprints(req) : undefined;
      if (req.method === 'POST' && !body) return fail(400);
      const response = await request(url, {
        method: req.method, redirect: 'manual', signal: AbortSignal.timeout(15_000),
        headers: { 'x-api-key': key, accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
        body,
      });
      if (!response.ok) {
        await response.body?.cancel();
        return fail(response.status === 429 || response.status === 404 ? response.status : 502);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > maxResponse) return fail(502);
        chunks.push(chunk);
      }
      res.writeHead(200, { 'content-type': 'application/json', 'x-content-type-options': 'nosniff' });
      res.end(Buffer.concat(chunks));
    } catch { fail(502); } finally { active--; }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createProxy(process.env.SCHEMA_CURSEFORGE_API_KEY)
    .listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1');
}
