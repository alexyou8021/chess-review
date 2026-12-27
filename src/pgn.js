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
export const finer = (old, now) => old?.[2].startsWith(now[2]) ? old : now;
const START = new Chess().fen();
export function read({ h, t }, book) {
  if (h.Variant && !/^(standard|from position|chess)$/i.test(h.Variant)) return null;
  let s = t.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' '), p;
  do { p = s; s = s.replace(/\([^()]*\)/g, ' '); } while (p !== s);
  const end = /(1-0|0-1|1\/2-1\/2|\*)\s*$/.exec(s.trim())?.[1];
  const toks = s.replace(/(^|\s)(1-0|0-1|1\/2-1\/2|\*)(?=\s|$)/g, ' ').replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ').split(/\s+/).filter(x => x && !/^[!?.…]+$/.test(x));
  const c = new Chess(h.FEN || START), sans = [], own = { w: null, b: null }; let last = null;
  // Play moves only while the game is near known theory: replaying whole games made big imports slow.
  let off = 0;
  for (const x of toks) {
    const t = x.replace(/[!?]+$/, '').replace(/0-0-0/, 'O-O-O').replace(/0-0/, 'O-O');
    if (h.FEN || off > 8 || sans.length >= 40) { if (!/^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?$/.test(t)) return null; sans.push(t); continue; }
    let m; try { m = c.move(t); } catch { return null; }
    sans.push(m.san); const o = book.get(key(m.after)); off = o ? 0 : off + 1;
    if (o?.[1]) { own[m.color] = finer(own[m.color], o); last = finer(last, o); }
  }
  if (!sans.length) return null;
  const res = h.Result && h.Result !== '*' ? h.Result : end || '*';
  const g = { w: h.White || 'White', b: h.Black || 'Black', we: h.WhiteElo, be: h.BlackElo, res, date: (h.UTCDate || h.Date || '').replace(/\?/g, ''), time: h.UTCTime || h.StartTime || '', tc: h.TimeControl, link: h.Link || h.Site || '',
    s: sans.join(' '), eco: last?.[1] || h.ECO || '', on: last?.[2] || '', ow: own.w?.[2] || '', ob: own.b?.[2] || '' };
  if (h.FEN && h.FEN !== START) g.fen = h.FEN;
  if (h.EndDate && /\d/.test(h.EndDate)) g.end = h.EndDate + ' ' + (h.EndTime || '').slice(0, 8);
  g.term = h.Termination || '';
  const clk = [...t.matchAll(/\[%clk (\d+):(\d+):(\d+)/g)].map(m => m[1] * 3600 + m[2] * 60 + +m[3]); if (clk.length === sans.length && !/^1\//.test(g.tc || '')) g.clk = clk.join(',');
  g.id = [g.w, g.b, g.date, g.time, g.s].join('|');
  return g;
}
