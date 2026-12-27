// Reads one or many games of PGN text and names the openings.
import { Chess } from './chess.js';
import { key } from './review.js';
export function split(text) {
  const games = []; let cur = null, body = false;
  for (const l of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const t = /^\s*\[(\w+)\s+"(.*)"\]\s*$/.exec(l);
    if (t) { if (!cur || body) { games.push(cur = { h: {}, t: '' }); body = false; } cur.h[t[1]] = t[2].replace(/\\"/g, '"'); }
    else if (l.trim()) { if (!cur) games.push(cur = { h: {}, t: '' }); body = true; cur.t += l + '\n'; }
  }
  return games;
}
// Later names win, unless they only repeat the start of a more exact one.
const finer = (old, now) => old?.[2].startsWith(now[2]) ? old : now;
const START = new Chess().fen();
export function read({ h, t }, book) {
  if (h.Variant && !/^(standard|from position|chess)$/i.test(h.Variant)) return null;
  let s = t.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' '), p;
  do { p = s; s = s.replace(/\([^()]*\)/g, ' '); } while (p !== s);
  const end = /(1-0|0-1|1\/2-1\/2|\*)\s*$/.exec(s.trim())?.[1];
  const toks = s.replace(/(^|\s)(1-0|0-1|1\/2-1\/2|\*)(?=\s|$)/g, ' ').replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ').split(/\s+/).filter(x => x && !/^[!?.…]+$/.test(x));
  const c = new Chess(h.FEN || START), sans = [], own = { w: null, b: null }; let last = null;
  for (const x of toks) {
    let m; try { m = c.move(x.replace(/[!?]+$/, '').replace(/0/g, 'O').replace(/=O/, '=0')); } catch { return null; }
    sans.push(m.san);
    if (!h.FEN && sans.length <= 40) { const o = book.get(key(m.after)); if (o?.[1]) { own[m.color] = finer(own[m.color], o); last = finer(last, o); } }
  }
  if (!sans.length) return null;
  const res = h.Result && h.Result !== '*' ? h.Result : end || '*';
  const g = { w: h.White || 'White', b: h.Black || 'Black', we: h.WhiteElo, be: h.BlackElo, res, date: (h.UTCDate || h.Date || '').replace(/\?/g, ''), time: h.UTCTime || h.StartTime || '', tc: h.TimeControl, link: h.Link || h.Site || '',
    s: sans.join(' '), eco: last?.[1] || h.ECO || '', on: last?.[2] || '', ow: own.w?.[2] || '', ob: own.b?.[2] || '' };
  if (h.FEN && h.FEN !== START) g.fen = h.FEN;
  g.id = [g.w, g.b, g.date, g.time, g.s].join('|');
  return g;
}
