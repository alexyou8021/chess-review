// Packs a reviewed game into a link. Everything is in the part after #, which browsers never send to a server.
// Moves are stored as their place in the sorted list of legal moves, one byte each.
import { Chess } from './chess.js';
import { rate, isMate } from './review.js';
import { read } from './pgn.js';

const VERSION = 1, NONE = -32768, uci = m => m.from + m.to + (m.promotion || '');
const legal = c => c.moves({ verbose: true }).map(uci).sort();
const pack = s => s == null ? NONE : isMate(s) ? Math.sign(s) * (32000 - (100000 - Math.abs(s))) : Math.max(-20000, Math.min(20000, s));
const unpack = v => v === NONE ? null : Math.abs(v) > 31000 ? Math.sign(v) * (100000 - (32000 - Math.abs(v))) : v;

export function encode(g, hist, book, ply, side) {
  const head = new TextEncoder().encode(JSON.stringify([g.w, g.b, g.we || '', g.be || '', g.res, g.date, g.link || '', g.fen || ''])), out = [VERSION, side === 'b' ? 1 : 0, ply >> 8, ply & 255, head.length >> 8, head.length & 255, ...head, hist.length >> 8, hist.length & 255];
  const put = s => { const v = pack(s) & 65535; out.push(v >> 8, v & 255); }, rated = rate(hist, g.a, book).moves, c = new Chess(g.fen);
  g.a.forEach(([s, best, second, pv], i) => {
    put(s); put(second); const k = rated[i]?.k, line = best ? (pv || best).split(' ').slice(0, ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(k) ? 6 : 1) : [], t = new Chess(c.fen()), ix = [];
    for (const u of line) { const n = legal(t).indexOf(u); if (n < 0) break; ix.push(n); t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
    out.push(ix.length, ...ix); if (hist[i]) { out.push(legal(c).indexOf(uci(hist[i]))); c.move(hist[i].san); }
  });
  let b = ''; for (const x of out) b += String.fromCharCode(x); return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decode(text, book) {
  const d = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); let p = 0;
  const byte = () => { if (p >= d.length) throw Error('link cut short'); return d[p++]; }, two = () => byte() << 8 | byte(), score = () => { const v = two(); return unpack(v > 32767 ? v - 65536 : v); };
  if (byte() !== VERSION) throw Error('unknown version'); const pov = byte() ? 'b' : 'w', ply = two(), len = two(), [w, b, we, be, res, date, link, fen] = JSON.parse(new TextDecoder().decode(d.slice(p, p += len))).map(String), n = two();
  const c = new Chess(fen || undefined), sans = [], a = [], play = (t, i) => { const u = legal(t)[i]; if (!u) throw Error('bad move'); return [u, t.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san]; };
  for (let i = 0; i <= n; i++) {
    const s = score(), second = score(), t = new Chess(c.fen()), pv = []; if (s == null) throw Error('bad score'); for (let k = byte(); k > 0; k--) pv.push(play(t, byte())[0]);
    a.push([s, pv[0] || '', second, pv.join(' ')]); if (i < n) sans.push(play(c, byte())[1]);
  }
  const g = read({ h: { White: w, Black: b, WhiteElo: we, BlackElo: be, Result: res, Date: date, Link: link, ...(fen ? { FEN: fen } : {}) }, t: sans.join(' ') }, book); if (!g) throw Error('bad game');
  return Object.assign(g, { a, shared: true, pov, ply });
}
