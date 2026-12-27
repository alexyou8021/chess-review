// Turns engine scores into accuracy and move ratings.
import { Chess } from './chess.js';
export const KINDS = {
  brilliant: ['Brilliant', '!!'], great: ['Great', '!'], best: ['Best', '★'], excellent: ['Excellent', '✓'], good: ['Good', '·'], book: ['Book', 'B'],
  inaccuracy: ['Inaccuracy', '?!'], mistake: ['Mistake', '?'], miss: ['Miss', '✕'], blunder: ['Blunder', '??'] };
export const isMate = s => Math.abs(s) > 90000;
export const win = s => isMate(s) ? (s > 0 ? 100 : 0) : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s)) - 1);
export const show = s => isMate(s) ? 'M' + (100000 - Math.abs(s) || '') : (s > 0 ? '+' : s < 0 ? '−' : '') + (Math.abs(s) / 100).toFixed(1);
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
export const key = fen => fen.split(' ').slice(0, 4).join(' ');

// Net material the side to move can win by capturing on one square.
function see(c, sq) {
  const caps = c.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  if (!caps.length) return 0;
  const m = caps.sort((a, b) => V[a.piece] - V[b.piece])[0];
  c.move(m); const r = Math.max(0, V[m.captured] - see(c, sq)); c.undo(); return r;
}
function sacrifice(m) {
  const c = new Chess(m.after); let most = 0;
  for (const sq of new Set(c.moves({ verbose: true }).filter(x => x.captured && x.captured !== 'p').map(x => x.to))) most = Math.max(most, see(c, sq));
  return most - (m.captured ? V[m.captured] : 0) - (m.promotion ? V[m.promotion] - 1 : 0) >= 2;
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

// Which of the engine's options would earn a Brilliant rating? list: [[uci, score], ...], best first.
export function brilliancies(fen, list) {
  if (!list || list.length < 2) return []; const white = fen.split(' ')[1] === 'w', W = s => white ? win(s) : 100 - win(s), top = W(list[0][1]);
  return list.filter(([u, s]) => {
    if (top - W(s) >= 2 || W(s) < 45 || W(list[1][1]) >= 97) return false;
    try { return sacrifice(new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })); } catch { return false; }
  }).map(x => x[0]);
}

// hist: verbose moves. a: one [score, bestMove, secondScore, line] per position.
export function rate(hist, a, book) {
  const out = []; let inBook = true;
  hist.forEach((m, i) => {
    const [s0, best, second] = a[i], s1 = a[i + 1][0], side = m.color === 'w' ? 1 : -1, W = s => side > 0 ? win(s) : 100 - win(s);
    const uci = m.from + m.to + (m.promotion || ''), hit = uci === best;
    const before = W(s0), after = W(s1), loss = hit ? 0 : Math.max(0, before - after), was = out[i - 1];
    inBook &&= book.has(key(m.after));
    const gap = second == null ? 0 : before - W(second), retake = i && hist[i - 1].to === m.to && m.captured;
    let k;
    if (inBook && loss < 10) k = 'book';
    else if (loss < 2 && second != null && after >= 45 && W(second) < 97 && sacrifice(m)) k = 'brilliant';
    else if (hit) k = second != null && gap >= 12 && W(second) < 90 && !retake ? 'great' : 'best';
    else if (loss < 2) k = 'excellent';
    else if (loss < 5) k = 'good';
    else if (loss >= 10 && was && was.loss >= 10 && after >= 40) k = 'miss';
    else k = loss < 10 ? 'inaccuracy' : loss < 20 ? 'mistake' : 'blunder';
    out.push({ k, loss, acc: Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669 + (loss ? 1 : 0))) });
  });
  const ws = a.map(x => win(x[0])), n = Math.min(8, Math.max(2, Math.floor(hist.length / 10)));
  const wt = hist.map((_, i) => { const from = Math.max(0, Math.min(i + 2 - n, ws.length - n)); return Math.min(12, Math.max(.5, sd(ws.slice(from, from + n)))); });
  const acc = ['w', 'b'].map(col => {
    const ix = hist.map((m, i) => i).filter(i => hist[i].color === col); if (!ix.length) return null;
    const sum = ix.reduce((t, i) => t + wt[i], 0), wm = ix.reduce((t, i) => t + wt[i] * out[i].acc, 0) / sum;
    const hm = ix.length / ix.reduce((t, i) => t + 1 / Math.max(1, out[i].acc), 0);
    return Math.round((wm + hm) * 5) / 10;
  });
  return { moves: out, acc };
}
