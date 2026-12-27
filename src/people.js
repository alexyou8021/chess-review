// How often people play each move, from Lichess's opening explorer. It needs a Lichess sign-in (OAuth with PKCE):
// no permissions are requested, so the token can only read public data.
const HOST = 'https://explorer.lichess.ovh/lichess', cache = new Map(); let pauseUntil = 0;
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const here = () => location.origin + location.pathname, client = () => location.host + location.pathname;

export async function connect(store, back) {
  const verifier = rand(), state = rand(); store.set('lioauth', { verifier, state, back });
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.href = 'https://lichess.org/oauth?' + new URLSearchParams({ response_type: 'code', client_id: client(), redirect_uri: here(), code_challenge_method: 'S256', code_challenge: challenge, scope: '', state });
}
// Called on load: finishes a sign-in that is coming back from Lichess. Returns null when there is none.
export async function finish(store) {
  const q = new URLSearchParams(location.search), was = store.get('lioauth', null); if (!q.has('state') || !(q.has('code') || q.has('error'))) return null;
  window.history.replaceState(null, '', location.pathname); store.set('lioauth', null);
  if (!was || was.state !== q.get('state') || !q.has('code')) return { ok: false, back: was?.back };
  try {
    const r = await fetch('https://lichess.org/api/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), code_verifier: was.verifier, redirect_uri: here(), client_id: client() }) });
    const t = (await r.json()).access_token; if (!r.ok || !t) throw Error(r.status); store.set('litoken', t); return { ok: true, back: was.back };
  } catch (e) { console.warn('lichess sign-in', e); return { ok: false, back: was.back }; }
}
export async function disconnect(store) {
  const t = store.get('litoken', ''); store.set('litoken', ''); cache.clear(); if (t) fetch('https://lichess.org/api/token', { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }).catch(() => {});
}
// { total, share: { uci: 0..1 } }
export async function popularity(fen, store) {
  if (cache.has(fen)) return cache.get(fen); const token = store.get('litoken', ''); if (!token || Date.now() < pauseUntil) return null;
  const r = await fetch(`${HOST}?${new URLSearchParams({ variant: 'standard', fen, speeds: 'blitz,rapid,classical', moves: 40, topGames: 0, recentGames: 0 })}`, { headers: { Authorization: 'Bearer ' + token } });
  if (r.status === 429) { pauseUntil = Date.now() + 6e4; return null; }
  if (r.status === 401) { store.set('litoken', ''); throw Object.assign(Error('signed out'), { auth: true }); }
  if (!r.ok) throw Error('explorer ' + r.status);
  const j = await r.json(), n = x => x.white + x.draws + x.black, total = n(j), share = {}, fix = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };
  for (const m of j.moves) share[/^O-O/.test(m.san) ? fix[m.uci] || m.uci : m.uci] = total ? n(m) / total : 0;
  for (const u in share) share[u] = Math.round(share[u] * 1e4) / 1e4;
  const out = { total, share }; cache.set(fen, out); return out;
}
