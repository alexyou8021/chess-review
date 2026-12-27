import { Chess } from './chess.js';
import { analyse, clearQueue } from './engine.js';
import { KINDS, rate, win, show, isMate, key } from './review.js';
import { split, read } from './pgn.js';
import { ask, testKey, sans } from './chat.js';

const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const badge = k => `<span class="bdg" style="background:var(--${k})">${KINDS[k][1]}</span>`;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cgr-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('cgr-' + k, JSON.stringify(v)); return true; } catch { return false; } } };
let book = new Map(), games = [], sample = false, me = store.get('me', ''), view, cur = null, limit = 40;
let hist = [], fens = [], ply = 0, flip = false, rated = null, line = null, sel = null, busy = null, stop = false;

const save = () => { if (!sample && !store.set('games', games)) $('msg').textContent = 'This browser is out of storage, so new games and reviews will be lost when you close the page.'; };
const mine = g => { const m = me.toLowerCase(); return !m ? null : g.w.toLowerCase() === m ? 'w' : g.b.toLowerCase() === m ? 'b' : null; };
const outcome = g => { const s = mine(g); return !s || g.res === '*' ? null : g.res.startsWith('1/2') ? 'd' : (g.res === '1-0') === (s === 'w') ? 'w' : 'x'; };
const family = n => n.split(':')[0];

/* ---------- views ---------- */
const closeSheets = () => document.querySelectorAll('.sheet.open').forEach(s => s.classList.remove('open'));
const openSheet = id => { closeSheets(); $(id).classList.add('open'); $(id).scrollTop = 0; $(id).querySelector('.on')?.scrollIntoView({ block: 'center' }); graph(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheets);
// On phones the Review screen stays put: no pinch zoom, no page scroll. Sheets still scroll.
const fixed = matchMedia('(max-width:859.98px),(max-height:500.98px)'), locked = () => view === 'review' && fixed.matches;
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => { if (locked()) e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => { if (locked() && e.cancelable && (e.touches.length > 1 || !e.target.closest?.('.sheet,.say,#cm,#cs,#ci'))) e.preventDefault(); }, { passive: false });
function go(v) {
  closeSheets(); if (v !== 'review') closeChat(); view = v; document.documentElement.classList.toggle('rv', v === 'review'); for (const x of ['games', 'review', 'openings']) { $('v-' + x).hidden = x !== v; $('t-' + x).setAttribute('aria-selected', x === v); }
  if (v === 'games') drawGames(); if (v === 'openings') drawOpenings(); if (v === 'review' && cur) draw();
}
for (const x of ['games', 'review', 'openings']) $('t-' + x).onclick = () => { go(x); scrollTo(0, 0); };

$('own').onclick = () => { go('games'); scrollTo(0, 0); };

/* ---------- games list ---------- */
function drawGames() {
  const n = games.length, done = games.filter(g => g.a).length;
  $('gh').textContent = sample ? 'Three famous games to try' : n + (n === 1 ? ' game' : ' games');
  $('gs').textContent = sample ? 'These samples disappear when you add your own.' : `${done} reviewed`;
  $('clr').hidden = sample; $('me').hidden = sample; $('q').hidden = sample; $('all').hidden = !busy && done === n;
  $('all').textContent = busy ? 'Stop reviewing' : done ? 'Review the rest' : 'Review all';
  const c = {}; games.forEach(g => { c[g.w] = (c[g.w] || 0) + 1; c[g.b] = (c[g.b] || 0) + 1; });
  const names = Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 30); if (me && !names.some(x => x.toLowerCase() === me.toLowerCase())) names.unshift(me);
  $('me').innerHTML = '<option value="">You are…</option>' + names.map(x => `<option value="${esc(x)}"${x.toLowerCase() === me.toLowerCase() ? ' selected' : ''}>You are ${esc(x)}</option>`).join('');
  const q = $('q').value.toLowerCase(), hit = games.map((g, i) => [g, i]).filter(([g]) => !q || [g.w, g.b, g.ow, g.ob, g.on, g.eco].join(' ').toLowerCase().includes(q));
  $('gl').innerHTML = hit.slice(0, limit).map(([g, i]) => {
    const o = outcome(g), r = o ? { w: 'Won', x: 'Lost', d: 'Draw' }[o] : g.res.replace(/1\/2-1\/2/, '½–½').replace('-', '–');
    return `<button class="g" data-i="${i}"><span class="who">${esc(g.w)} vs ${esc(g.b)}</span><span class="res ${o || ''}">${esc(r)}</span>
<span class="o"><span>White</span><b>${esc(g.ow || 'No named opening')}</b><span>Black</span><b>${esc(g.ob || 'No named opening')}</b></span>
<span class="mute">${esc([g.date.replace(/\.+$/, ''), g.eco, Math.ceil(g.s.split(' ').length / 2) + ' moves'].filter(Boolean).join(' · '))}</span><span class="mute">${g.acc ? g.acc.map(x => x ?? '–').join(' / ') + ' accuracy' : 'Not reviewed'}</span></button>`;
  }).join('') || '<p>No games match that search.</p>';
  $('more').hidden = hit.length <= limit;
}
$('gl').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { open(games[b.dataset.i]); go('review'); scrollTo(0, 0); } };
$('more').onclick = () => { limit += 60; drawGames(); };
$('q').oninput = () => { limit = 40; drawGames(); };
$('me').onchange = e => { me = e.target.value; store.set('me', me); drawGames(); if (cur) { flip = mine(cur) === 'b'; draw(); } };
let sure = 0;
$('clr').onclick = () => { if (!sure) { $('clr').textContent = 'Tap again to remove'; sure = setTimeout(() => { sure = 0; $('clr').textContent = 'Remove all'; }, 3000); return; }
  clearTimeout(sure); sure = 0; $('clr').textContent = 'Remove all'; halt(); games = []; save(); store.set('sync', {}); store.set('acct', null); drawAccounts(); loadSample().then(() => go('games')); };

async function add(text, auto) {
  await ready; const parts = split(text), have = new Set(sample ? [] : games.map(g => g.id)), fresh = []; let bad = 0, dup = 0;
  for (let i = 0; i < parts.length; i++) {
    if (i % 15 === 14) { $('msg').textContent = `Reading game ${i + 1} of ${parts.length}…`; await new Promise(r => setTimeout(r)); }
    let g = null; try { g = read(parts[i], book); } catch { }
    if (!g) bad++; else if (have.has(g.id)) dup++; else { have.add(g.id); fresh.push(g); }
  }
  const tail = (dup ? ` ${dup} already here.` : '') + (bad ? ` ${bad} could not be read (variants such as Chess960 are not supported).` : '');
  if (auto && !fresh.length) return 0;
  $('msg').className = fresh.length || dup ? '' : 'err';
  if (!fresh.length) { $('msg').textContent = dup ? 'Nothing new.' + tail : 'No chess games found in that text. Copy the whole PGN, including the moves.'; return; }
  if (sample) { halt(); games = []; sample = false; }
  games = fresh.concat(games).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  if (!me) { const c = {}; games.forEach(g => { c[g.w] = (c[g.w] || 0) + 1; c[g.b] = (c[g.b] || 0) + 1; }); const u = $('user').value.trim(), top = Object.entries(c).sort((a, b) => b[1] - a[1]);
    me = top.find(x => x[0].toLowerCase() === u.toLowerCase())?.[0] || (top[0][1] > 1 && top[0][1] > (top[1]?.[1] || 0) ? top[0][0] : ''); store.set('me', me); }
  $('msg').textContent = `Added ${fresh.length} ${fresh.length === 1 ? 'game' : 'games'}.` + tail; $('pgn').value = ''; $('get').open = false;
  save(); if (auto) { if (!cur || !games.includes(cur)) { open(games[0]); if (view === 'review') go('games'); } if (view === 'games') drawGames(); if (view === 'openings') drawOpenings(); return fresh.length; }
  open(fresh.length === 1 ? fresh[0] : games[0]); limit = 40; drawGames(); $('gh').scrollIntoView({ block: 'start' });
}
$('add').onclick = () => add($('pgn').value);
$('pick').onclick = () => $('file').click();
$('file').onchange = async e => { const t = await Promise.all([...e.target.files].map(f => f.text())); e.target.value = ''; if (t.length) add(t.join('\n\n')); };
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', async e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f.length) { go('games'); add((await Promise.all(f.map(x => x.text()))).join('\n\n')); } });
const now = new Date(); $('mon').value = store.get('mon', '') || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; $('user').value = store.get('user', '');
function links() {
  const u = encodeURIComponent($('user').value.trim()), m = /^(\d{4})-(\d\d)$/.exec($('mon').value); store.set('user', $('user').value.trim());
  const set = (a, ok, h) => { a.style.opacity = ok ? 1 : .45; ok ? a.href = h : a.removeAttribute('href'); };
  set($('dlc'), u && m, `https://api.chess.com/pub/player/${u.toLowerCase()}/games/${m?.[1]}/${m?.[2]}/pgn`); set($('dll'), u, `https://lichess.org/api/games/user/${u}?max=100`);
}
$('user').oninput = $('mon').oninput = links; links();

/* ---------- automatic import (standalone copy only: claude.ai pages can't reach other sites) ---------- */
let syncing = false, lastSync = 0;
async function get(url, headers) {
  let r; try { r = await fetch(url, { headers }); } catch { throw Error('Could not reach the chess site. Check your connection and try again.'); }
  if (r.status === 404) throw Error('No player with that username was found.');
  if (r.status === 429) throw Error('The chess site is busy. Wait a minute and try again.');
  if (!r.ok) throw Error(`The chess site answered with an error (${r.status}).`);
  return r;
}
async function sync(older) {
  const u = $('su').value.trim(), site = $('ss').value; if (!u || syncing) return;
  const id = site + ':' + u.toLowerCase(), all = store.get('sync', {}), st = all[id] || {}, say = (t, bad) => { $('sm').textContent = t; $('sm').className = bad ? 'err' : ''; };
  syncing = true; $('sb').disabled = $('so').disabled = true; let n = 0; const was = me;
  if (me.toLowerCase() !== u.toLowerCase()) me = u;
  try {
    say('Checking for new games…');
    if (site === 'chess') {
      const base = `https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}/games/`, months = (await (await get(base + 'archives')).json()).archives.map(x => x.split('/').slice(-2).join('/')).filter(x => /^\d{4}\/\d\d$/.test(x)).sort();
      const want = older ? months.filter(m => m < st.from).slice(-3) : st.to ? months.filter(m => m >= st.to) : months.slice(-3);
      for (const m of want.reverse()) {
        say(`Loading ${m.replace('/', '-')}…`); const g = (await (await get(base + m)).json()).games.filter(x => x.pgn && x.rules === 'chess');
        n += await add(g.map(x => x.pgn).join('\n\n'), true) || 0;
      }
      if (want.length) { st.from = [st.from, ...want].filter(Boolean).sort()[0]; st.to = [st.to, ...want].filter(Boolean).sort().at(-1); }
      st.more = months.some(m => m < st.from);
    } else {
      const q = new URLSearchParams({ max: 200 }), t0 = Date.now(); if (older && st.first) q.set('until', st.first - 1); else if (st.last) { q.set('since', st.last); q.set('max', 1000); }
      const t = await (await get(`https://lichess.org/api/games/user/${encodeURIComponent(u)}?${q}`, { Accept: 'application/x-chess-pgn' })).text(); n = await add(t, true) || 0;
      const d = split(t).map(g => Date.parse(`${(g.h.UTCDate || '').replace(/\./g, '-')}T${g.h.UTCTime || '00:00:00'}Z`)).filter(Boolean);
      if (d.length) st.first = Math.min(st.first || Infinity, ...d); if (!older) st.last = t0 - 6 * 36e5; if (older || !('more' in st)) st.more = d.length >= 200;
    }
    all[id] = st; store.set('sync', all); store.set('me', me); remember(site, u); lastSync = Date.now(); $('msg').textContent = '';
    say(n ? `Added ${n} new ${n === 1 ? 'game' : 'games'}.` : older ? 'No older games found.' : 'You’re up to date.');
  } catch (e) { me = was; say(e.message, true); }
  syncing = false; $('sb').disabled = $('so').disabled = false; $('so').hidden = !st.more; if (view === 'games') drawGames();
}
const same = (a, b) => a && b && a.site === b.site && a.u.toLowerCase() === b.u.toLowerCase();
const accounts = () => { const a = store.get('accts', []), last = store.get('acct'); return last && !a.some(x => same(x, last)) ? [last, ...a] : a; };
function remember(site, u) { const x = { site, u }; store.set('accts', [x, ...accounts().filter(a => !same(a, x))].slice(0, 8)); store.set('acct', x); drawAccounts(); }
function drawAccounts() {
  const list = accounts(), on = store.get('acct'); $('sr').hidden = !list.length;
  $('sl').innerHTML = list.map((a, i) => `<span class="chip${same(a, on) ? ' on' : ''}"><button data-use="${i}">${esc(a.u)} · ${a.site === 'chess' ? 'Chess.com' : 'Lichess'}</button><button data-del="${i}" aria-label="Forget ${esc(a.u)}">✕</button></span>`).join('');
}
$('sl').onclick = e => {
  const b = e.target.closest('button'); if (!b || syncing) return; const list = accounts(), a = list[b.dataset.use ?? b.dataset.del];
  if (b.dataset.use) { $('ss').value = a.site; $('su').value = a.u; sync(); return; }
  if (same(a, store.get('acct'))) { store.set('acct', null); $('su').value = ''; } store.set('accts', list.filter(x => x !== a)); drawAccounts();
};
function autoStart() {
  drawAccounts(); $('c-ai').hidden = false; document.querySelector('.ctl').classList.add('ai');
  $('auto').hidden = false; $('get').hidden = true; $('pgnbox').open = false; const a = store.get('acct'); if (a) { $('ss').value = a.site; $('su').value = a.u; }
  $('sb').onclick = () => sync(); $('so').onclick = () => sync(true); $('su').onkeydown = e => { if (e.key === 'Enter') sync(); };
  if (a) sync(); document.addEventListener('visibilitychange', () => { if (!document.hidden && store.get('acct') && Date.now() - lastSync > 12e4) sync(); });
}

/* ---------- openings ---------- */
function drawOpenings() {
  const known = !sample && games.some(mine), sets = known ? [['When you play White', g => mine(g) === 'w', g => g.ow], ['When you play Black', g => mine(g) === 'b', g => g.ob]] : [['Played by White', () => 1, g => g.ow], ['Played by Black', () => 1, g => g.ob]];
  $('oh').textContent = known ? 'Your openings' : 'Openings in these games';
  $('os').textContent = known ? 'Green is games you won, grey is draws, red is games you lost.' : sample ? 'From the sample games. Add yours to see your own.' : 'Choose who you are on the Games tab to see your results by opening.';
  $('ot').innerHTML = sets.map(([t, f, n]) => {
    const m = {}; games.filter(f).forEach(g => { const k = family(n(g) || 'No named opening'), r = m[k] ??= { n: 0, w: 0, d: 0, x: 0 }; r.n++; const o = outcome(g); if (o) r[o]++; });
    return `<div><h3>${t}</h3>${Object.entries(m).sort((a, b) => b[1].n - a[1].n).map(([k, r]) => { const c = r.w + r.d + r.x;
      return `<div class="ob"><p><b>${esc(k)}</b><span>${r.n} ${r.n === 1 ? 'game' : 'games'}</span></p>${known && c ? `<div class="stk"><i style="width:${r.w / c * 100}%;background:#3a7d36"></i><i style="width:${r.d / c * 100}%;background:#8b93ac"></i><i style="width:${r.x / c * 100}%;background:#b3222c"></i></div><span class="mute">${r.w} won, ${r.d} drawn, ${r.x} lost</span>` : ''}</div>`; }).join('') || '<p class="mute">None yet.</p>'}</div>`;
  }).join('');
}

/* ---------- review screen ---------- */
function history(g) { const c = new Chess(g.fen); return g.s.split(' ').map(s => c.move(s)); }
function open(g, at) {
  cur = g; hist = history(g); fens = [hist[0].before, ...hist.map(m => m.after)]; rated = g.a ? rate(hist, g.a, book) : null;
  ply = Math.min(at ?? 0, hist.length); line = sel = null; flip = mine(g) === 'b'; if (view === 'review') draw();
}
const position = () => line ? line.fens[line.i] : fens[ply];
const scoreNow = () => line ? line.sc[line.i] : cur.a?.[ply]?.[0];
const uciSan = (fen, uci) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; } };
function pvSans(fen, pv) { const c = new Chess(fen), o = []; try { for (const u of pv) o.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { } return o; }

function board() {
  const c = new Chess(position()), b = c.board(), last = line ? line.mv[line.i - 1] || (line.at ? hist[line.at - 1] : null) : hist[ply - 1], k = !line && ply && rated?.moves[ply - 1].k;
  const dots = sel ? new Set(c.moves({ square: sel, verbose: true }).map(m => m.to)) : new Set(); let h = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const R = flip ? 7 - r : r, F = flip ? 7 - f : f, sq = 'abcdefgh'[F] + (8 - R), p = b[R][F], on = last && (sq === last.from || sq === last.to);
    h += `<div data-s="${sq}" class="${(R + F) % 2 ? 'd' : 'l'}${on ? ' hl' : ''}${sq === sel ? ' sel' : ''}${dots.has(sq) ? ' dot' : ''}">${p ? `<span class="p ${p.color}${p.type}"></span>` : ''}${f === 0 ? `<small class="rk">${8 - R}</small>` : ''}${r === 7 ? `<small class="fl">${'abcdefgh'[F]}</small>` : ''}${k && sq === last.to ? badge(k) : ''}</div>`;
  }
  let arrow = '';
  const u = line ? line.best[line.i] : k && ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(k) ? cur.a[ply - 1][1] : null;
  if (u) { const xy = s => { let x = 'abcdefgh'.indexOf(s[0]), y = 8 - s[1]; if (flip) { x = 7 - x; y = 7 - y; } return [x + .5, y + .5]; }, [x, y] = xy(u), [X, Y] = xy(u.slice(2)), d = Math.hypot(X - x, Y - y), a = (X - x) / d, e = (Y - y) / d, bx = X - a * .4, by = Y - e * .4;
    arrow = `<svg viewBox="0 0 8 8"><g opacity=".85" fill="#1f9d55" stroke="#1f9d55"><path d="M${x + a * .3} ${y + e * .3}L${bx} ${by}" stroke-width=".17"/><path stroke="none" d="M${X} ${Y}L${bx - e * .24} ${by + a * .24}L${bx + e * .24} ${by - a * .24}Z"/></g></svg>`; }
  $('bd').innerHTML = h + arrow;
}
function coach() {
  if (line) {
    const s = line.sc[line.i], b = line.best[line.i], m = b && uciSan(position(), b);
    return `<div><b>${line.i ? esc(line.mv.slice(0, line.i).map(x => x.san).join(' ')) : 'Trying other moves'}</b><p>${s == null ? 'Checking this position…' : `Evaluation ${show(s)}.${m ? ` Best here is ${esc(m.san)}.` : ''}`} Tap a piece to try a move.</p><button data-a="back">Back to game</button></div>`;
  }
  if (!ply) return `<div><b>${esc(cur.w)} vs ${esc(cur.b)}</b><p>${rated ? 'Step through the game, or tap Key move to jump to the turning points.' : 'Tap Review game to rate every move. You can also tap pieces to try your own moves.'}</p></div>`;
  const m = hist[ply - 1], num = Math.ceil(ply / 2) + (m.color === 'w' ? '. ' : '… '), o = book.get(key(m.after));
  if (!rated) return `<div><b>${num}${esc(m.san)}</b><p>${o?.[2] ? esc(o[2]) : 'Not reviewed yet.'}</p></div>`;
  const { k } = rated.moves[ply - 1], [s0, best, , pv] = cur.a[ply - 1], s1 = cur.a[ply][0], side = m.color === 'w' ? 1 : -1, bm = best && uciSan(m.before, best); let t;
  if (k === 'book') t = o?.[2] ? esc(o[2]) + '.' : 'A known opening move.';
  else if (/#/.test(m.san)) t = 'Checkmate.';
  else if (k === 'brilliant') t = 'A sacrifice that works.';
  else if (k === 'great') t = 'The one move that keeps the position. The next best choice was clearly worse.';
  else if (k === 'best') t = 'The engine’s first choice.';
  else {
    const bad = !['excellent', 'good'].includes(k), rep = cur.a[ply][1] && uciSan(m.after, cur.a[ply][1]); t = '';
    if (isMate(s0) && s0 * side > 0 && !(isMate(s1) && s1 * side > 0)) t = `This misses mate in ${100000 - Math.abs(s0)}. `;
    else if (isMate(s1) && s1 * side < 0 && !(isMate(s0) && s0 * side < 0)) t = `This allows mate in ${100000 - Math.abs(s1)}, starting with ${esc(rep?.san)}. `;
    else if (k === 'miss') t = 'The last move gave you a chance, and this lets it go. '; else if (bad && rep) t = `The strongest reply is ${esc(rep.san)}. `;
    if (bm) t += bad ? `Better was ${esc(pvSans(m.before, pv.split(' ')).slice(0, 5).join(' '))}.` : `${esc(bm.san)} was slightly better.`;
  }
  return `${badge(k)}<div><b>${num}${esc(m.san)} · ${KINDS[k][0]}</b><p>${t}</p><p class="mute">Evaluation ${show(s0)} → ${show(s1)}</p>${bm && !['book', 'best', 'great', 'brilliant'].includes(k) ? '<button data-a="best">Best line</button>' : ''}</div>`;
}
function graph() {
  const s = $('gr'), a = cur.a, W = s.clientWidth || 300, H = 110; s.style.display = a ? 'block' : 'none'; if (!a) return;
  const x = i => i / Math.max(1, a.length - 1) * W, y = i => H - win(a[i][0]) / 100 * H; s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  s.innerHTML = `<path fill="#fff" d="M0 ${H}${a.map((_, i) => `L${x(i)} ${y(i)}`).join('')}L${W} ${H}Z"/><path d="M0 ${H / 2}H${W}" stroke="#8b93ac" stroke-dasharray="3 4"/>` +
    rated.moves.map((m, i) => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.k) ? `<circle cx="${Math.min(W - 5, Math.max(5, x(i + 1)))}" cy="${Math.min(H - 6, Math.max(6, y(i + 1)))}" r="4.5" fill="var(--${m.k})" stroke="#fff"/>` : '').join('') + `<path d="M${x(ply)} 0V${H}" stroke="#ffb800" stroke-width="2"/>`;
}
function draw() {
  const g = cur, pl = c => [(c === 'w' ? g.w : g.b), (c === 'w' ? g.we : g.be)], ac = rated?.acc || [];
  board(); $('smp').hidden = !sample; chatTitle();
  for (const [id, c] of [['top', flip ? 'w' : 'b'], ['bot', flip ? 'b' : 'w']]) { const [n, e] = pl(c), v = ac[c === 'w' ? 0 : 1]; $('p' + id).textContent = n + (e ? ` (${e})` : ''); $('a' + id).textContent = v != null ? `${v} accuracy` : ''; }
  const s = scoreNow(), end = new Chess(position()), pct = s == null ? 50 : win(s); $('bar').className = flip ? 'f' : ''; $('bar').firstChild.style.height = pct + '%';
  const lab = $('bar').lastChild, wh = (s ?? 0) >= 0; lab.textContent = s == null ? '' : end.isCheckmate() ? '#' : isMate(s) ? show(s) : (Math.abs(s) / 100).toFixed(Math.abs(s) >= 1000 ? 0 : 1); lab.style.cssText = `${wh !== flip ? 'bottom' : 'top'}:0;color:${wh ? '#0f1a3d' : '#fff'}`;
  $('say').innerHTML = coach();
  $(g.a ? 'again' : 'runhere').append($('runbox')); $('rev').classList.toggle('un', !g.a); $('c-key').disabled = !rated; $('runbox').hidden = !!busy; $('run').textContent = g.a ? 'Review again' : 'Review game';
  $('op').innerHTML = `<div><span>White played</span><b>${esc(g.ow || 'No named opening')}</b></div><div><span>Black played</span><b>${esc(g.ob || 'No named opening')}</b></div>`;
  graph();
  const off = hist[0].color === 'b' ? 1 : 0; let h = '';
  hist.forEach((m, i) => { if ((i + off) % 2 === 0 || !i) h += `<span class="n">${(i + off >> 1) + 1}.</span>` + (off && !i ? '<span></span>' : ''); const k = rated?.moves[i].k; h += `<button data-p="${i + 1}" class="${i + 1 === ply && !line ? 'on' : ''}">${k && !['good', 'excellent', 'best'].includes(k) ? badge(k) : ''}${esc(m.san)}</button>`; });
  $('mv').innerHTML = h; const on = $('mv').querySelector('.on'); $('mv').scrollTop = on ? on.offsetTop - 120 : 0;
  $('acc').innerHTML = !rated ? '<tr><td>Review this game to see accuracy.</td></tr>' : `<tr class="big"><th>Accuracy</th><td>${ac[0] ?? '–'}</td><td>${ac[1] ?? '–'}</td></tr><tr><th></th><td>White</td><td>Black</td></tr>` + Object.keys(KINDS).map(k => `<tr><th>${badge(k)}${KINDS[k][0]}</th>${['w', 'b'].map(c => { const n = rated.moves.filter((m, i) => m.k === k && hist[i].color === c).length; return `<td><button data-k="${k}" data-c="${c}" ${n ? '' : 'disabled'} aria-label="${n} ${KINDS[k][0]}">${n}</button></td>`; }).join('')}</tr>`).join('');
  const url = /^https:\/\/(www\.)?(chess\.com|lichess\.org)\/\S+$/.test(g.link) ? ` · <a href="${esc(g.link)}" target="_blank" rel="noopener">Original game</a>` : '';
  $('meta').innerHTML = esc([g.date.replace(/\.+$/, ''), g.eco, g.res].filter(Boolean).join(' · ')) + url + (rated ? '<br>Accuracy uses Lichess’s published formula, so it won’t match chess.com exactly.' : '');
}
function to(p) { closeSheets(); if (!hist.length) return; line = sel = null; ply = Math.max(0, Math.min(hist.length, p)); draw(); }
const step = d => { if (line) { const i = line.i + d; if (i < 0) return to(line.at); if (i <= line.mv.length) { line.i = i; sel = null; probe(); draw(); } } else to(ply + d); };
$('c-first').onclick = () => to(0); $('c-last').onclick = () => to(hist.length); $('c-prev').onclick = () => step(-1); $('c-next').onclick = () => step(1); $('c-flip').onclick = () => { flip = !flip; draw(); };
$('c-moves').onclick = () => openSheet('sh-moves'); $('c-acc').onclick = () => openSheet('sh-acc');
$('c-key').onclick = () => { if (!rated) return; const ks = rated.moves.map((m, i) => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.k) ? i + 1 : 0).filter(Boolean); if (ks.length) to(ks.find(p => p > ply) ?? ks[0]); };
addEventListener('keydown', e => { if (view !== 'review' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.key === 'Escape') { closeSheets(); return closeChat(); } const f = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => to(0), End: () => to(hist.length), f: () => { flip = !flip; draw(); } }[e.key]; if (f) { e.preventDefault(); f(); } });
$('mv').onclick = e => { const b = e.target.closest('[data-p]'); if (b) to(+b.dataset.p); };
$('acc').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const ks = rated.moves.map((m, i) => m.k === b.dataset.k && hist[i].color === b.dataset.c ? i + 1 : 0).filter(Boolean); if (ks.length) to(ks.find(p => p > ply) ?? ks[0]); };
$('gr').onclick = e => { const r = $('gr').getBoundingClientRect(); to(Math.round((e.clientX - r.left) / r.width * hist.length)); };

/* trying other moves */
function startLine(at) { line = { at, fens: [fens[at]], mv: [], sc: [cur.a?.[at]?.[0]], best: [cur.a?.[at]?.[1]], i: 0 }; }
function push(m) { const i = line.i; line.fens.length = i + 1; line.mv.length = i; line.sc.length = i + 1; line.best.length = i + 1; line.fens.push(m.after); line.mv.push(m); line.i++; }
async function probe() {
  const l = line, i = l.i, fen = l.fens[i]; if (l.sc[i] != null) return;
  try { const r = await score(fen, 200000, true); if (l.fens[i] === fen) { l.sc[i] = r[0]; l.best[i] = r[1]; if (line === l && view === 'review') draw(); } } catch { if (line === l) $('say').insertAdjacentHTML('beforeend', '<p class="err">The engine could not start here.</p>'); }
}
$('say').onclick = e => {
  const a = e.target.dataset.a; if (a === 'back') to(line.at);
  if (a === 'best') { const p = ply - 1, pv = cur.a[p][3].split(' '); startLine(p); for (const u of pv) { const m = uciSan(line.fens[line.i], u); if (!m) break; push(m); } line.i = Math.min(1, line.mv.length); line.at = ply; probe(); draw(); }
};
$('bd').onclick = e => {
  const s = e.target.closest('[data-s]')?.dataset.s; if (!s) return; const c = new Chess(position()), p = c.get(s);
  if (sel && sel !== s) { const m = c.moves({ square: sel, verbose: true }).filter(x => x.to === s); if (m.length) { sel = null; if (!line) startLine(ply); push(m.find(x => x.promotion === 'q') || m[0]); probe(); return draw(); } }
  sel = p && p.color === c.turn() && sel !== s ? s : null; board();
};

/* ---------- running a review ---------- */
async function score(fen, nodes, first) {
  const c = new Chess(fen); if (c.isCheckmate()) return [c.turn() === 'w' ? -100000 : 100000, '', null, '']; if (c.isStalemate() || c.isInsufficientMaterial()) return [0, '', null, ''];
  const r = await analyse(fen, nodes, first); return [r[0].s, r[0].pv[0], r[1]?.s ?? null, r[0].pv.slice(0, 8).join(' ')];
}
function progress(t, p) { $('prog').hidden = false; $('progt').textContent = t; $('prog').querySelector('i').style.width = p * 100 + '%'; }
function halt() { stop = true; clearQueue(); }
async function review(list) {
  if (busy) return; stop = false; busy = list; const nodes = +$('lvl').value; $('runbox').hidden = true; let failed = '';
  for (let n = 0; n < list.length && !stop; n++) {
    const g = list[n], h = history(g), fs = [h[0].before, ...h.map(m => m.after)], pre = list.length > 1 ? `Game ${n + 1} of ${list.length}: ` : ''; let d = 0;
    progress(pre + 'starting the engine…', 0);
    if (view === 'games') { $('all').textContent = 'Stop reviewing'; $('gs').textContent = `Reviewing game ${n + 1} of ${list.length}…`; }
    try {
      g.a = null; const a = await Promise.all(fs.map(f => score(f, nodes).then(r => { progress(`${pre}${++d} of ${fs.length} positions`, d / fs.length); return r; })));
      g.a = a; g.acc = rate(h, a, book).acc; save(); if (cur === g) { rated = rate(hist, a, book); if (view === 'review') draw(); } if (view === 'games') drawGames();
    } catch (e) { clearQueue(); if (!stop) { failed = 'The chess engine could not start in this browser. Try opening the page in Chrome or Safari.'; console.error(e); break; } }
  }
  busy = null; $('prog').hidden = !failed; if (failed) { $('progt').textContent = failed; $('prog').querySelector('i').style.width = 0; if (view === 'games') $('gs').textContent = failed; }
  else if (view === 'games') drawGames(); $('runbox').hidden = false; if (view === 'review') draw();
}
$('run').onclick = () => { closeSheets(); const g = cur; rated = null; g.a = null; draw(); review([g]); };
$('all').onclick = () => busy ? halt() : review(games.filter(g => !g.a));
$('lvl').value = store.get('lvl', '80000'); $('lvl').onchange = e => store.set('lvl', e.target.value);
/* ---------- Ask AI ---------- */
let talk = [], talkOf = null, thinking = false; const lines = [];
let big = false; const closeChat = () => { $('chat').hidden = true; big = false; document.documentElement.classList.remove('chatting'); };
const grow = on => { big = on; $('ch').textContent = on ? 'Board' : 'Expand'; $('ch').setAttribute('aria-label', on ? 'Show the board' : 'Expand chat'); placeChat(); };
// The move on the board now, whether from the game or from a line being tried.
function subject() {
  const m = line ? (line.i ? line.mv[line.i - 1] : line.at ? hist[line.at - 1] : null) : hist[ply - 1], inLine = line && line.i > 0, p = line && !line.i ? line.at : ply;
  const after = position(), before = m ? m.before : after, r = !inLine && p ? rated?.moves[p - 1] : null, o = m && book.get(key(m.after)), n = m && m.before.split(' ')[5] + (m.color === 'w' ? '. ' : '… ');
  return { san: m?.san, label: m ? n + m.san : 'the start', before, after, at: line ? line.at : ply, evalBefore: !inLine && p ? cur.a?.[p - 1] : null, evalAfter: !inLine ? cur.a?.[p] : null,
    rating: r && KINDS[r.k][0], info: { white: cur.w, black: cur.b, whiteElo: cur.we, blackElo: cur.be, result: cur.res, playerAsking: { w: 'White', b: 'Black' }[mine(cur)] || 'unknown', opening: o?.[2] || cur.on || 'none', moveBy: m ? (m.color === 'w' ? 'White' : 'Black') : null,
      rating: r ? KINDS[r.k][0] : inLine ? 'none: this move was tried in analysis, not played in the game' : 'not reviewed yet', winChanceLost: r ? Math.round(r.loss) : undefined,
      gameMovesSoFar: hist.slice(0, inLine ? line.at : p).map(x => x.san).join(' '), ...(inLine ? { triedInstead: line.mv.slice(0, line.i).map(x => x.san).join(' ') } : {}) } };
}
function chatTitle() { if ($('chat').hidden || !cur) return; const s = subject(); $('ct').textContent = s.san ? s.label + (s.rating ? ' · ' + s.rating : '') : 'Start of the game'; if (!talk.length && $('cs').hidden) drawChat(); }
function prose(t, base) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[\[\s*(before|after)\s*:\s*([^\]]+?)\s*\]\]/gi, (_, w, mv) => {
    const fen = w.toLowerCase() === 'before' ? base.before : base.after, r = sans(fen, mv.replace(/&#\d+;/g, '').replace(/\d+\.+/g, ' ').trim().split(/\s+/)); if (!r.list.length) return mv;
    lines.push({ fen, list: r.list, at: base.at, game: base.game }); return `<button data-line="${lines.length - 1}">▶\uFE0E ${esc(r.list.join(' '))}</button>`; });
  let h = '', ul = false; for (const l of t.split('\n')) { const b = /^\s*[-*•]\s+(.*)/.exec(l); if (b) { if (!ul) h += '<ul>'; ul = true; h += `<li>${inline(b[1])}</li>`; } else { if (ul) h += '</ul>'; ul = false; if (l.trim()) h += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`; } }
  return h + (ul ? '</ul>' : '');
}
function drawChat(note) {
  const s = subject(), bad = ['Inaccuracy', 'Mistake', 'Blunder', 'Miss'].includes(s.rating);
  const tips = !s.san ? ['What should I aim for in this opening?'] : [s.rating ? `Why is this ${/^[AEIOU]/.test(s.rating) ? 'an' : 'a'} ${s.rating.toLowerCase()} move?`.replace(/(inaccuracy|mistake|blunder|miss) move/, '$1') : 'Is this a good move?', bad ? 'What was better, and why?' : 'What is the idea behind it?', 'What should the plan be now?'];
  lines.length = 0;
  $('cm').innerHTML = talk.map(m => m.role === 'user' ? `<div class="m u"><small>${esc(m.about)}</small>${esc(m.text)}</div>` : `<div class="m">${prose(m.text, m.base)}</div>`).join('') +
    (note ? `<div class="m e ${note.bad ? 'err' : 'mute'}">${esc(note.text)}</div>` : '') + (thinking ? '' : `<div class="sg">${tips.map(t => `<button data-ask="${esc(t)}">${esc(t)}</button>`).join('')}</div>`);
  showLatest(); $('cb').disabled = thinking;
}
function settings(on) {
  const has = !!store.get('gkey', ''); $('cs').hidden = !on; $('cm').hidden = $('cf').hidden = on; $('cd').hidden = !has; $('ck').value = ''; $('ck').placeholder = has ? 'Key saved. Paste a new one to replace it' : 'Paste your key'; $('ce').textContent = ''; $('cq').value = store.get('gmode', 'fast'); $('cg').textContent = on && has ? 'Back' : 'Settings';
  if (!on) drawChat();
}
function openChat() { closeSheets(); if (talkOf !== cur) { talk = []; talkOf = cur; } $('chat').hidden = false; document.documentElement.classList.add('chatting'); grow(false); settings(!store.get('gkey', '')); chatTitle(); }
// On phones the chat sits under the board; with the keyboard up it fills what is left of the screen.
function placeChat() {
  const c = $('chat'), v = window.visualViewport; if (c.hidden) return; if (!fixed.matches) { c.style.top = c.style.bottom = ''; return; }
  const typing = v && v.height < innerHeight * .8, b = document.querySelector('.bx').getBoundingClientRect().bottom + 4, side = innerWidth > innerHeight;
  c.style.top = (typing ? v.offsetTop : side || big ? 0 : Math.min(b, innerHeight - 260)) + 'px'; c.style.bottom = (typing ? Math.max(0, innerHeight - v.offsetTop - v.height) : 0) + 'px'; c.style.left = side && !typing && !big ? '46%' : ''; showLatest();
}
// Start at the newest question, so a long answer is read from its first line.
const showLatest = () => { const u = [...$('cm').querySelectorAll('.m.u')].pop(); $('cm').scrollTop = u ? u.offsetTop - $('cm').offsetTop - 8 : 0; };
visualViewport?.addEventListener('resize', placeChat); visualViewport?.addEventListener('scroll', placeChat); addEventListener('resize', placeChat);
async function send(q) {
  q = q.trim().slice(0, 1000); if (!q || thinking) return; const g = cur, s = subject(), base = { before: s.before, after: s.after, at: s.at, game: g }, mineTalk = talk;
  const history = talk.map(m => ({ role: m.role, text: m.role === 'user' ? `(About ${m.about}) ${m.text}` : m.text })); talk.push({ role: 'user', text: q, about: s.label }); thinking = true; $('ci').value = '';
  const status = t => { if (talk === mineTalk) drawChat({ text: t }); }; let note;
  try { const text = await ask({ key: store.get('gkey', ''), mode: store.get('gmode', 'fast'), ctx: s, history, question: q, score, status }); mineTalk.push({ role: 'model', text, base }); }
  catch (e) { mineTalk.pop(); $('ci').value = q; note = { text: e.message, bad: true }; }
  thinking = false; if (talk === mineTalk) drawChat(note);
}
$('c-ai').onclick = openChat; $('ch').onclick = () => grow(!big); $('cx').onclick = closeChat; $('cp').onclick = () => step(-1); $('cn').onclick = () => step(1);
$('cg').onclick = () => { if ($('cs').hidden) settings(true); else if (store.get('gkey', '')) settings(false); };
$('cq').onchange = e => store.set('gmode', e.target.value); $('cd').onclick = () => { store.set('gkey', ''); settings(true); $('ce').textContent = 'Key removed.'; };
$('cv').onclick = async () => {
  const k = $('ck').value.trim(), say = (t, bad) => { $('ce').textContent = t; $('ce').className = bad ? 'err' : ''; }; if (!k) return say('Paste your key first.', true); if (/[^\x21-\x7e]/.test(k)) return say('That doesn’t look like a key. Copy it again without spaces.', true);
  $('cv').disabled = true; say('Checking the key…'); try { await testKey(k); if (store.set('gkey', k)) settings(false); else say('This browser wouldn’t save the key. Check that it isn’t in private mode or out of storage.', true); } catch (e) { say(e.message, true); } $('cv').disabled = false;
};
$('ck').onkeydown = e => { if (e.key === 'Enter') $('cv').click(); };
$('cf').onsubmit = e => { e.preventDefault(); send($('ci').value); }; $('ci').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($('ci').value); } };
$('cm').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; if (b.dataset.ask) return send(b.dataset.ask);
  const l = lines[b.dataset.line]; if (!l || l.game !== cur) return; if (big) grow(false); line = { at: l.at, fens: [l.fen], mv: [], sc: [], best: [], i: 0 }; for (const s of l.list) { const m = new Chess(line.fens[line.i]).move(s); push(m); } line.i = 1; sel = null; probe(); draw();
};

new ResizeObserver(() => cur && view === 'review' && graph()).observe($('gr'));

/* ---------- start ---------- */
async function loadSample() { sample = true; games = await fetch('samples.json').then(r => r.json()); open(games[0], 19); }
const ready = (async () => { for (const r of await fetch('openings.json').then(r => r.json())) book.set(r[0], r); })();
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ view, id: cur?.id, ply, pgn: $('pgn').value }));
async function start(d = {}) {
  await ready.catch(() => { $('msg').className = 'err'; $('msg').textContent = 'The opening list did not load. Refresh to try again.'; });
  games = store.get('games', []); if (d?.pgn) $('pgn').value = d.pgn;
  if (games.length) { open(games.find(g => g.id === d?.id) || games[0], d?.ply); go(d?.view || 'games'); } else { await loadSample(); go(d?.view || (window.STANDALONE ? 'games' : 'review')); }
}
const begin = async d => { await start(d); if (window.STANDALONE) autoStart(); };
hot?.ready ? hot.ready(begin) : begin(hot?.data ?? {});
