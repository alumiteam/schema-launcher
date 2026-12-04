import { handleAsNodeRequest } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { createProxy } from './curseforge.mjs';

createProxy(env.SCHEMA_CURSEFORGE_API_KEY).listen(8787);

export default {
  async fetch(request) {
    const key = request.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.CLIENT_LIMIT.limit({ key });
    if (!success) return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
    return handleAsNodeRequest(8787, request);
  },
};
