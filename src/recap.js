// Turns reviewed games into a recap: why games were won or lost, how each part of the game went, tactics and strategy.
import { win } from './review.js';
export const VERSION = 1;
const V = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const at = (fen, sq) => { let f = 0; for (const c of fen.split('/')[8 - sq[1]].split(' ')[0]) { if (/\d/.test(c)) f += +c; else { if (f === sq.charCodeAt(0) - 97) return c; f++; } if (f > sq.charCodeAt(0) - 97) return ''; } return ''; };
const pieces = fen => (fen.split(' ')[0].match(/[nbrq]/gi) || []).length;
const forcing = (fen, uci) => !!uci && (!!at(fen, uci.slice(2, 4)) || !!uci[4]); // a capture or a promotion

// Early game: up to move 12, or until pieces start to come off. Late game: six or fewer pieces besides kings and pawns.
export function phases(hist) {
  let early = hist.length, late = hist.length;
  for (let i = 0; i < hist.length; i++) { const n = pieces(hist[i].after); if (early === hist.length && (i >= 24 || n <= 10)) early = i; if (n <= 6) { late = i; break; } }
  return [Math.min(early, late), late];
}
/* A tactical test is a moment where one move is much better than the rest, or where a mistake lets the other side win
   something by force. Everything quiet counts as strategy. */
export function summarize(g, hist, rated) {
  const [e, l] = phases(hist), blank = () => ({ ph: [[0, 0], [0, 0], [0, 0]], tac: [0, 0], str: [0, 0], n: {} }), s = { w: blank(), b: blank() }, errs = [];
  hist.forEach((m, i) => {
    const x = s[m.color], r = rated[i], a = g.a[i], W = v => m.color === 'w' ? win(v) : 100 - win(v), p = x.ph[i < e ? 0 : i < l ? 1 : 2];
    x.n[r.k] = (x.n[r.k] || 0) + 1; p[0] += r.acc; p[1]++;
    if (r.loss >= 10) errs.push([i + 1, Math.round(r.loss)]);
    if (r.k === 'book') return;
    const retake = i && hist[i - 1].to === m.to && m.captured, only = a[2] == null, gap = only ? 0 : W(a[0]) - W(a[2]), test = gap >= 10 && !retake;
    const slip = r.loss >= 10 && (forcing(m.after, g.a[i + 1][1]) || forcing(m.before, a[1]));
    if (test || slip) { x.tac[1]++; if (r.loss < 5) x.tac[0]++; }
    else if (!only && !retake && !forcing(m.before, a[1])) { x.str[0] += r.acc; x.str[1]++; }
  });
  for (const c of ['w', 'b']) { s[c].ph = s[c].ph.map(([t, n]) => [Math.round(t), n]); s[c].str[0] = Math.round(s[c].str[0]); }
  return { v: VERSION, e, l, w: s.w, b: s.b, errs };
}

export const result = (g, me) => g.res.startsWith('1/2') ? 'd' : (g.res === '1-0') === (me === 'w') ? 'w' : 'x';
export const REASONS = {
  time: ['Ran out of time', 'x'], left: ['Left the game', 'x'], threw: ['Let a winning position slip', 'x'], behind: ['Fell behind early', 'x'], blunder: ['One costly mistake', 'x'], endx: ['Lost the endgame', 'x'], outplayed: ['Slowly outplayed', 'x'],
  clock: ['Won on the clock', 'w'], quit: ['Opponent left', 'w'], comeback: ['Came back from a lost position', 'w'], ahead: ['Got ahead early', 'w'], punished: ['Punished a mistake', 'w'], endw: ['Won the endgame', 'w'], steady: ['Steadily outplayed them', 'w'],
  slipped: ['Let a win slip to a draw', 'd'], saved: ['Saved a lost position', 'd'], even: ['Stayed level', 'd'] };
// Why did this game go the way it did? Returns { why, ply, from, to }: the turning point and win chances around it.
export function reason(g, me) {
  const s = g.sum, W = g.a.map(x => me === 'w' ? win(x[0]) : 100 - win(x[0])), n = W.length - 1, res = result(g, me), mover = p => (p % 2 === 1) === !/ b /.test(g.fen || '') ? 'w' : 'b';
  const before = W.slice(0, n), high = Math.max(...before.slice(8), 0), low = Math.min(...before.slice(8), 100), early = W[Math.min(s.e, n)], late = s.l < n ? W[s.l] : null, last = /#/.test(g.s.slice(-1)) ? W[n - 1] : W[n];
  const biggest = side => s.errs.filter(([p]) => mover(p) === side).map(([p, loss]) => ({ p, loss, from: Math.round(W[p - 1]), to: Math.round(W[p]) }));
  const top = list => list.sort((a, b) => b.loss - a.loss)[0], onTime = /time/i.test(g.term || ''), left = /abandon/i.test(g.term || '');
  let why, t;
  if (res === 'x') {
    t = top(biggest(me).filter(x => x.from >= 35)) || top(biggest(me));
    why = left ? 'left' : onTime && last >= 30 ? 'time' : high >= 80 ? 'threw' : early <= 30 ? 'behind' : t?.loss >= 20 ? 'blunder' : late != null && late >= 40 ? 'endx' : onTime ? 'time' : 'outplayed';
    if (why === 'threw') t = top(biggest(me).filter(x => x.from >= 60)) || t;
  } else if (res === 'w') {
    t = top(biggest(me === 'w' ? 'b' : 'w').filter(x => x.from <= 65)) || top(biggest(me === 'w' ? 'b' : 'w'));
    why = left ? 'quit' : onTime && last <= 70 ? 'clock' : low <= 20 ? 'comeback' : early >= 70 ? 'ahead' : t?.loss >= 20 ? 'punished' : late != null && late <= 60 ? 'endw' : 'steady';
  } else { why = high >= 80 ? 'slipped' : low <= 20 ? 'saved' : 'even'; t = top(biggest(why === 'saved' ? (me === 'w' ? 'b' : 'w') : me)); }
  return { why, ply: t?.p, loss: t?.loss, from: t?.from, to: t?.to };
}

// games: [g, side] pairs, all reviewed and summarized.
export function totals(list) {
  const blank = () => ({ ph: [[0, 0], [0, 0], [0, 0]], tac: [0, 0], str: [0, 0], n: {} }), me = blank(), opp = blank(), whys = {}, errors = []; let rushed = 0, clocked = 0;
  const add = (t, x) => { x.ph.forEach((p, i) => { t.ph[i][0] += p[0]; t.ph[i][1] += p[1]; }); for (const k of ['tac', 'str']) { t[k][0] += x[k][0]; t[k][1] += x[k][1]; } for (const k in x.n) t.n[k] = (t.n[k] || 0) + x.n[k]; };
  for (const [g, side] of list) {
    add(me, g.sum[side]); add(opp, g.sum[side === 'w' ? 'b' : 'w']); const r = reason(g, side); (whys[r.why] ??= []).push({ g, side, ...r });
    const clk = g.clk?.split(',').map(Number), base = +(/^\d+/.exec(g.tc || '')?.[0] || 0), first = / b /.test(g.fen || '') ? 'b' : 'w';
    for (const [p, loss] of g.sum.errs) {
      if ((p % 2 === 1 ? first : first === 'w' ? 'b' : 'w') !== side) continue;
      const W = v => side === 'w' ? win(v) : 100 - win(v); errors.push({ g, side, ply: p, loss, from: Math.round(W(g.a[p - 1][0])), to: Math.round(W(g.a[p][0])) });
      if (clk && base) { clocked++; if (clk[p - 1] <= Math.max(10, base * .1)) rushed++; }
    }
  }
  const avg = ([a, n]) => n ? Math.round(a / n) : null, view = t => ({ ph: t.ph.map(avg), moves: t.ph.map(p => p[1]), tactics: t.tac[1] ? Math.round(t.tac[0] / t.tac[1] * 100) : null, tests: t.tac, strategy: avg(t.str), n: t.n });
  return { me: view(me), opp: view(opp), whys, errors: errors.sort((a, b) => b.loss - a.loss), rushed, clocked };
}
