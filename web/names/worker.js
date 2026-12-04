// Cloudflare Worker between the website and the HenrikDev API: keeps the API key (secret HENRIK_KEY) out of the page.
// POST ["<puuid>", ...] -> {"<puuid>": "Name#TAG" or null when there is no such account}. Accounts that failed are left out.
const API = 'https://api.henrikdev.xyz/valorant/v1/by-puuid/account/';
const PUUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX = 12;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin !== env.SITE) return new Response('Forbidden', { status: 403 });
    const reply = (status, body) => Response.json(body, { status, headers: { 'Access-Control-Allow-Origin': origin } });
    if (request.method !== 'POST') return reply(405, { error: 'POST only' });

    const ids = await request.json().catch(() => null);
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX || !ids.every((id) => PUUID.test(id))) return reply(400, { error: 'bad ids' });

    const names = {};
    let failed = 0;
    await Promise.all([...new Set(ids)].map(async (id) => {
      try {
        const res = await fetch(API + id, { headers: { Authorization: env.HENRIK_KEY } });
        if (res.status === 404) { names[id] = null; return; }
        if (!res.ok) throw new Error(`HenrikDev ${res.status}`);
        const { data } = await res.json();
        names[id] = data?.name ? `${data.name}#${data.tag}` : null;
      } catch (err) { failed++; console.error(err.message); }
    }));
    return failed && !Object.keys(names).length ? reply(502, { error: 'lookup failed' }) : reply(200, names);
  },
};
