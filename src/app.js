import { Chess } from './chess.js';
import { analyse, clearQueue } from './engine.js';
import { KINDS, rate, brilliancies, win, show, isMate, key } from './review.js';
import { split, read, finer } from './pgn.js';
import { note } from './notes.js';
import { summarize, totals, result, REASONS, VERSION as SUM } from './recap.js';
import { ask, testKey, sans } from './chat.js';
import { encode, decode } from './share.js';
import { connect, finish, disconnect, popularity } from './people.js';

const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const badge = k => `<span class="bdg" style="background:var(--${k})">${KINDS[k][1]}</span>`;
const PAGE = 10, NODES = 100000; // positions Stockfish searches for each move of a review
let full = '';
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('cgr-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('cgr-' + k, JSON.stringify(v)); return true; } catch { return false; } } };
// all: every saved game. games: the ones on show, for the current player (or the samples).
let book = new Map(), all = [], games = [], sample = false, view, cur = null, limit = PAGE;
let started = false, hist = [], fens = [], ply = 0, flip = false, rated = null, line = null, sel = null, retry = null, practice = null, busy = null, stop = false;

const save = () => { if (!store.set('games', all)) $('gs').textContent = full = 'This browser is out of storage, so new games and reviews will be lost when you close the page.'; };
// You are the current player: one saved username at a time. g.own lists the accounts a game belongs to.
let player = store.get('acct');
const idOf = a => a.site + ':' + a.u.toLowerCase();
const side = (g, u) => !u ? null : g.w.toLowerCase() === u.toLowerCase() ? 'w' : g.b.toLowerCase() === u.toLowerCase() ? 'b' : null;
const mine = g => sample || !player ? null : side(g, player.u);
const outcome = g => { const s = mine(g); return !s || g.res === '*' ? null : g.res.startsWith('1/2') ? 'd' : (g.res === '1-0') === (s === 'w') ? 'w' : 'x'; };
const family = n => n.split(/[:,]/)[0];

/* ---------- views ---------- */
const closeSheets = () => { document.querySelectorAll('.sheet.open').forEach(s => s.classList.remove('open')); if ($('chat').hidden) document.documentElement.classList.remove('chatting'); };
const openSheet = id => { closeSheets(); $(id).classList.add('open'); $(id).scrollTop = 0; $(id).querySelector('.on')?.scrollIntoView({ block: 'center' }); graph(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheets);
// On phones the Review screen stays put: no pinch zoom, no page scroll. Sheets still scroll.
const fixed = matchMedia('(max-width:859.98px),(max-height:500.98px)'), locked = () => view === 'review' && fixed.matches;
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => { if (locked()) e.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', e => { if (locked() && e.cancelable && (e.touches.length > 1 || !e.target.closest?.('.sheet,.say,#cm,#cs,#ci'))) e.preventDefault(); }, { passive: false });
function go(v) {
  if (v === 'review' && !cur) v = 'games'; closeSheets(); if (v !== 'review') closeChat(); view = v; document.documentElement.classList.toggle('rv', v === 'review'); for (const x of ['games', 'review', 'openings', 'recap']) { $('v-' + x).hidden = x !== v; $('t-' + x).setAttribute('aria-selected', x === v); }
  if (v === 'games') drawGames(); if (v === 'openings') drawOpenings(); if (v === 'recap') drawRecap(); if (v === 'review' && cur) draw();
}
for (const x of ['games', 'review', 'openings', 'recap']) $('t-' + x).onclick = () => { go(x); scrollTo(0, 0); };

$('own').onclick = () => { go('games'); scrollTo(0, 0); };

/* ---------- games list ---------- */
// Correspondence games can run for weeks, so games are ordered and dated by when they ended.
const when = g => g.end || `${g.date} ${g.time}`, newest = (a, b) => when(b).localeCompare(when(a));
const pace = tc => { const d = /^1\/(\d+)$/.exec(tc || ''); return d ? (n => n === 1 ? '1 day a move' : n + ' days a move')(Math.round(d[1] / 86400)) : ''; };
// Games still being played: listed only. Engine help during a game breaks chess.com's fair play rules, so there is no review.
function drawLive() {
  const list = sample || !player ? [] : (store.get('live', {})[idOf(player)] || []).filter(x => [x.w, x.b, x.on].join(' ').toLowerCase().includes($('q').value.toLowerCase())).sort((a, b) => (b.turn === mine(b)) - (a.turn === mine(a)));
  $('lv').innerHTML = !list.length ? '' : `<h3>In progress</h3><p class="mute">You can review these once they end.</p>` + list.slice(0, liveAll ? undefined : 3).map(x => `<a class="g" href="${esc(x.link)}" target="_blank" rel="noopener"><span class="who">${esc(x.w)} vs ${esc(x.b)}</span><span class="res ${x.turn === mine(x) ? 'go2' : ''}">${x.turn === mine(x) ? 'Your move' : 'Their move'}</span><span class="mute" style="grid-column:1/-1">${esc([x.on, pace(x.tc)].filter(Boolean).join(' · '))}</span></a>`).join('') + (list.length > 3 ? `<button id="lm" style="width:100%">${liveAll ? 'Show fewer' : `Show all ${list.length} in progress`}</button>` : '');
}
let liveAll = false; $('lv').onclick = e => { if (e.target.id === 'lm') { liveAll = !liveAll; drawLive(); } };
function row([g, i]) {
  const o = outcome(g), r = o ? { w: 'Won', x: 'Lost', d: 'Draw' }[o] : g.res.replace(/1\/2-1\/2/, '½–½').replace('-', '–');
  return `<button class="g" data-i="${i}"><span class="who">${esc(g.w)} vs ${esc(g.b)}</span><span class="res ${o || ''}">${esc(r)}</span>
<span class="o"><span>White</span><b>${esc(g.ow || 'No named opening')}</b><span>Black</span><b>${esc(g.ob || 'No named opening')}</b></span>
<span class="mute">${esc([when(g).slice(0, 10).trim().replace(/\.+$/, ''), pace(g.tc), g.eco, Math.ceil(g.s.split(' ').length / 2) + ' moves'].filter(Boolean).join(' · '))}</span><span class="mute">${g.acc ? g.acc.map(x => x ?? '–').join(' / ') + ' accuracy' : 'Not reviewed'}</span></button>`;
}
function drawGames() {
  const n = games.length, done = games.filter(g => g.a).length;
  $('gh').textContent = sample ? 'Three famous games to try' : n + (n === 1 ? ' game' : ' games');
  $('gs').textContent = sample ? 'These samples disappear when you add your own.' : full || `${done} reviewed`;
  $('q').hidden = sample; 
  const q = $('q').value.toLowerCase(), hit = games.map((g, i) => [g, i]).filter(([g]) => !q || [g.w, g.b, g.ow, g.ob, g.on, g.eco].join(' ').toLowerCase().includes(q));
  drawLive();
  $('gl').innerHTML = hit.slice(0, limit).map(row).join('') || `<p>${q ? 'No games match that search.' : 'No games yet for this player.'}</p>`;
  $('more').hidden = hit.length <= limit; $('so').hidden = sample || !player || !!q || hit.length > limit || !store.get('sync', {})[idOf(player)]?.more;
}
$('gl').onclick = $('ol').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { open(games[b.dataset.i]); go('review'); scrollTo(0, 0); } };
$('more').onclick = () => { limit += PAGE; drawGames(); };
$('q').oninput = () => { limit = PAGE; drawGames(); };
async function add(text, id) {
  await ready; const parts = split(text), have = new Map(all.map(g => [g.id, g])), fresh = []; let n = 0, dated = false;
  for (let i = 0; i < parts.length; i++) {
    if (i % 30 === 29) await new Promise(r => setTimeout(r));
    let g = null; try { g = read(parts[i], book); } catch { }
    if (!g) continue; let old = have.get(g.id);
    if (!old && (old = all.find(x => x.pasted && x.s === g.s && x.w.toLowerCase() === g.w.toLowerCase() && x.b.toLowerCase() === g.b.toLowerCase()))) { // the official copy of a game you pasted earlier
      have.delete(old.id); Object.assign(old, g, { own: old.own, a: old.a, acc: old.acc }); delete old.pasted; have.set(old.id, old); dated = true;
    }
    if (old) { if (!('term' in old) || (g.end && !old.end)) { old.end ||= g.end; old.term = g.term; if (g.clk) old.clk = g.clk; dated = true; } if (!old.own.includes(id)) { old.own.push(id); n++; } continue; }
    g.own = [id]; have.set(g.id, g); fresh.push(g); n++;
  }
  if (n || dated) { all = fresh.concat(all).sort(newest); save(); showPlayer(); }
  return n;
}
// Put the current player's games on screen, or the samples if no one is saved.
function showPlayer() {
  if (!player) { limit = PAGE; return loadSample().then(() => { picked = null; go('games'); }); }
  sample = false; games = all.filter(g => g.own.includes(idOf(player)));
  if (!games.includes(cur) && !cur?.shared) { if (busy) halt(); closeChat(); cur = null; if (games.length) open(games[0]); if (view === 'review') go('games'); }
  if (view === 'games') drawGames(); if (view === 'openings') drawOpenings(); if (view === 'recap') drawRecap();
}
function usePlayer(a) {
  const changed = !player || idOf(player) !== idOf(a); if (changed) { stopBatch(); limit = PAGE; picked = null; $('q').value = ''; }
  player = a; const list = accounts(); store.set('accts', list.some(x => same(x, a)) ? list : [...list, a]); store.set('acct', a);
  $('ss').value = a.site; $('su').value = a.u; drawAccounts(); if (changed) showPlayer();
}
function forget(a) {
  const id = idOf(a), rest = accounts().filter(x => !same(x, a)), st = store.get('sync', {}); delete st[id]; store.set('sync', st); const lv = store.get('live', {}); delete lv[id]; store.set('live', lv); store.set('accts', rest);
  all.forEach(g => { g.own = g.own.filter(x => x !== id); }); all = all.filter(g => g.own.length); save(); $('sm').textContent = '';
  if (!same(a, player)) return drawAccounts();
  if (busy) halt(); player = null; cur = null; store.set('acct', null); if (rest.length) usePlayer(rest[0]); else { $('su').value = ''; drawAccounts(); showPlayer(); }
}

/* ---------- automatic import (standalone copy only: claude.ai pages can't reach other sites) ---------- */
let syncing = false, again = false, lastSync = 0;
async function get(url, headers) {
  let r; try { r = await fetch(url, { headers, cache: 'no-cache' }); } catch { throw Error('Could not reach the chess site. Check your connection and try again.'); }
  if (r.status === 404) throw Object.assign(Error('No player with that username was found.'), { none: true });
  if (r.status === 429) throw Error('The chess site is busy. Wait a minute and try again.');
  if (!r.ok) throw Error(`The chess site answered with an error (${r.status}).`);
  return r;
}
// chess.com's delivery network can hand out a copy of the current month that is minutes old, hiding a game just finished.
// A time in the address asks for the current one; it changes every 15 seconds, so quick repeats still share an answer.
const fresh = m => { const d = new Date(); return m === `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}` ? '?t=' + Math.floor(d / 15000) : ''; };
// After you open the app, come back to it or tap Get, keep looking for a game you just finished:
// every 20 seconds for up to 10 minutes, only while the app is on screen, stopping as soon as one arrives.
let watch = 0, watchEnd = 0;
function startWatch() { watchEnd = Date.now() + 6e5; clearTimeout(watch); watch = setTimeout(look, 2e4); }
async function look() {
  if (!player || document.hidden || Date.now() > watchEnd) { if ($('sm').textContent.startsWith('Watching')) $('sm').textContent = upToDate(); return; }
  const who = player, id = idOf(who); let n = 0;
  if (!syncing) try {
    if (who.site === 'chess') {
      const d = new Date(), m = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`, seen = new Set(all.filter(g => g.own.includes(id)).map(g => g.link));
      const g = (await (await get(`https://api.chess.com/pub/player/${encodeURIComponent(who.u.toLowerCase())}/games/${m}${fresh(m)}`)).json()).games;
      n = await add(g.filter(x => x.pgn && x.rules === 'chess' && !seen.has(/\[Link "([^"]+)"\]/.exec(x.pgn)?.[1])).map(x => x.pgn).join('\n\n'), id);
    } else n = await add(await (await get(`https://lichess.org/api/games/user/${encodeURIComponent(who.u)}?max=5`, { Accept: 'application/x-chess-pgn' })).text(), id);
  } catch (e) { console.warn('watching', e); }
  if (player && idOf(player) === id) { $('sm').className = ''; if (n) { $('sm').textContent = `Added ${n} new ${n === 1 ? 'game' : 'games'}.`; return; } }
  watch = setTimeout(look, 2e4);
}
function upToDate() { // how old is the newest game we have?
  const t = Date.parse((games[0]?.end || '').replace(/^(\d+)\.(\d+)\.(\d+) /, '$1-$2-$3T') + 'Z'), m = Math.round((Date.now() - t) / 6e4);
  return 'You’re up to date.' + (m >= 0 && m < 1440 ? ` Latest game ended ${m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' hr ago'}.` : '');
}
async function sync(older) {
  const u = $('su').value.trim(), site = $('ss').value; if (!u) return; if (syncing) { again = !older; return; }
  const known = accounts().find(a => same(a, { site, u })), who = known || { site, u }, id = idOf(who), st = store.get('sync', {})[id] || {}, say = (t, bad) => { $('sm').textContent = t; $('sm').className = bad ? 'err' : ''; };
  syncing = true; $('sb').disabled = $('so').disabled = true; let n = 0, failed = false; if (older) $('so').textContent = 'Loading older games…'; if (known) usePlayer(known);
  try {
    say('Checking for new games…');
    if (site === 'chess') {
      const base = `https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}/games/`; let want;
      if (st.to && !older) { // Known player: go straight to the months since the last check instead of asking for the list first.
        want = []; const now = new Date(), end = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`; let [y, m] = (st.v === 3 ? st.to : st.from || st.to).split('/').map(Number);
        for (let k = ''; want.length < 24 && (k = `${y}/${String(m).padStart(2, '0')}`) <= end; m === 12 ? (y++, m = 1) : m++) want.push(k); if (!want.length) want.push(st.to);
      } else {
        const months = (await (await get(base + 'archives')).json()).archives.map(x => x.split('/').slice(-2).join('/')).filter(x => /^\d{4}\/\d\d$/.test(x)).sort();
        want = older ? months.filter(m => m < st.from).slice(-3) : months.slice(-3); st.more = months.some(m => m < (want[0] || st.from));
      }
      if (!known) usePlayer(who);
      const seen = new Set(all.filter(g => g.end && 'term' in g && g.own.includes(id)).map(g => g.link)); // no need to read these again
      for (const m of [...want].reverse()) { // one at a time: chess.com turns away parallel requests
        if (!older) say(`Loading ${m.replace('/', '-')}…`); let g; try { g = (await (await get(base + m + fresh(m))).json()).games; } catch (e) { if (e.none && st.to) continue; throw e; }
        n += await add(g.filter(x => x.pgn && x.rules === 'chess' && !seen.has(/\[Link "([^"]+)"\]/.exec(x.pgn)?.[1])).map(x => x.pgn).join('\n\n'), id);
      }
      try { // games still being played
        const cur = (await (await get(base.slice(0, -1) + '?t=' + Math.floor(Date.now() / 15000))).json()).games, name = x => decodeURIComponent(String(x).split('/').pop());
        const live = cur.filter(x => /^https:\/\/(www\.)?chess\.com\//.test(x.url)).sort((a, b) => (a.move_by || 9e12) - (b.move_by || 9e12)).map(x => { const p = split(x.pgn || '')[0]; let g = null; try { g = p && x.rules === 'chess' ? read(p, book) : null; } catch { }
          return { w: g?.w || name(x.white), b: g?.b || name(x.black), on: g?.on || (x.rules === 'chess' ? '' : x.rules), tc: x.time_control, link: x.url, turn: x.turn === 'black' ? 'b' : 'w' }; });
        store.set('live', { ...store.get('live', {}), [id]: live });
      } catch (e) { console.warn('ongoing games', e); }
      st.v = 3;
      if (want.length) { st.from = [st.from, ...want].filter(Boolean).sort()[0]; st.to = [st.to, ...want].filter(Boolean).sort().at(-1); }
    } else {
      const q = new URLSearchParams({ max: 200, clocks: true }), t0 = Date.now(); if (older && st.first) q.set('until', st.first - 1); else if (st.last) { q.set('since', st.last); q.set('max', 1000); }
      const t = await (await get(`https://lichess.org/api/games/user/${encodeURIComponent(u)}?${q}`, { Accept: 'application/x-chess-pgn' })).text(); if (!known) usePlayer(who); n = await add(t, id);
      const d = split(t).map(g => Date.parse(`${(g.h.UTCDate || '').replace(/\./g, '-')}T${g.h.UTCTime || '00:00:00'}Z`)).filter(Boolean);
      if (d.length) st.first = Math.min(st.first || Infinity, ...d); if (!older) st.last = t0 - 6 * 36e5; if (older || !('more' in st)) st.more = d.length >= 200;
    }
    if (accounts().some(a => same(a, who))) store.set('sync', { ...store.get('sync', {}), [id]: st }); lastSync = Date.now();
    say(n ? `Added ${n} new ${n === 1 ? 'game' : 'games'}.` : older ? 'No older games found.' : 'Watching for new games. ' + upToDate().replace(/^You’re up to date\. ?/, '')); if (!older) startWatch();
  } catch (e) { failed = true; say(e.message, true); }
  $('so').textContent = older && failed ? 'Couldn’t load older games. Try again' : 'Load older games'; if (older && n) limit += PAGE;
  syncing = false; $('sb').disabled = $('so').disabled = false; if (view === 'games') drawGames();
  if (again) { again = false; sync(); }
}
const same = (a, b) => a && b && a.site === b.site && a.u.toLowerCase() === b.u.toLowerCase();
const accounts = () => store.get('accts', []);
let asking = null;
function drawAccounts() {
  const list = accounts(); $('sr').hidden = !list.length;
  $('sl').innerHTML = list.map((a, i) => `<span class="chip${same(a, player) ? ' on' : ''}"><button data-use="${i}" aria-pressed="${!!same(a, player)}">${esc(a.u)}${list.some(x => x !== a && x.u.toLowerCase() === a.u.toLowerCase()) ? ` · ${a.site === 'chess' ? 'Chess.com' : 'Lichess'}` : ''}</button><button data-del="${i}" aria-label="Remove ${esc(a.u)} and their games">${same(a, asking) ? 'Remove?' : '✕'}</button></span>`).join('');
  const on = $('sl').querySelector('.on'); if (on) $('sl').scrollLeft = on.offsetLeft - $('sl').offsetLeft - 20;
}
$('sl').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const a = accounts()[b.dataset.use ?? b.dataset.del];
  if (b.dataset.use) { asking = null; usePlayer(a); sync(); return; }
  if (same(a, asking)) { asking = null; return forget(a); } asking = a; drawAccounts(); setTimeout(() => { if (asking === a) { asking = null; drawAccounts(); } }, 3000);
};
function autoStart(quiet) {
  drawAccounts(); $('c-ai').hidden = false;
  $('auto').hidden = false; const a = player; if (a) usePlayer(a);
  $('sb').onclick = () => sync(); $('so').onclick = () => sync(true); $('su').onkeydown = e => { if (e.key === 'Enter') sync(); };
  if (a && !quiet) sync(); document.addEventListener('visibilitychange', () => { if (!document.hidden && player && Date.now() - lastSync > 1e4) { usePlayer(player); sync(); } });
}

/* ---------- openings ---------- */
let picked = null, shown = PAGE; // picked: { side: 'w' or 'b', name } while one opening's games are listed
function drawOpenings() {
  const known = !sample && games.some(mine), sets = [['w', known ? 'When you play White' : 'Played by White', g => g.ow], ['b', known ? 'When you play Black' : 'Played by Black', g => g.ob]];
  const group = ([side, , name]) => { const m = {}; games.forEach((g, i) => { if (known && mine(g) !== side) return; const r = m[family(name(g) || 'No named opening')] ??= { list: [], w: 0, d: 0, x: 0 }; r.list.push([g, i]); const o = outcome(g); if (o) r[o]++; }); return m; };
  const count = n => `${n} ${n === 1 ? 'game' : 'games'}`, record = r => `${r.w} won, ${r.d} drawn, ${r.x} lost`;
  const set = picked && sets.find(s => s[0] === picked.side), one = set && group(set)[picked.name]; if (!one) picked = null;
  $('ok').hidden = !one; $('ot').hidden = !!one; $('ol').hidden = !one; $('om').hidden = !one || one.list.length <= shown;
  if (one) {
    $('oh').textContent = picked.name; $('os').textContent = [set[1], count(one.list.length), known && one.w + one.d + one.x ? record(one) : ''].filter(Boolean).join(' · ');
    $('ol').innerHTML = one.list.slice(0, shown).map(row).join(''); return;
  }
  $('oh').textContent = known ? 'Your openings' : 'Openings in these games';
  $('os').textContent = known ? 'Tap an opening to see its games. Green is won, grey is drawn, red is lost.' : sample ? 'From the sample games. Add yours to see your own.' : '';
  $('ot').innerHTML = sets.map(s => `<div><h3>${s[1]}</h3>${Object.entries(group(s)).sort((a, b) => b[1].list.length - a[1].list.length).map(([k, r]) => { const c = r.w + r.d + r.x;
    return `<button class="ob" data-side="${s[0]}" data-name="${esc(k)}"><p><b>${esc(k)}</b><span>${count(r.list.length)}</span></p>${known && c ? `<div class="stk"><i style="width:${r.w / c * 100}%;background:#3a7d36"></i><i style="width:${r.d / c * 100}%;background:#8b93ac"></i><i style="width:${r.x / c * 100}%;background:#b3222c"></i></div><span class="mute">${record(r)}</span>` : ''}</button>`; }).join('') || '<p class="mute">None yet.</p>'}</div>`).join('');
}
let listTop = 0;
$('ot').onclick = e => { const b = e.target.closest('[data-name]'); if (!b) return; listTop = scrollY; picked = { side: b.dataset.side, name: b.dataset.name }; shown = PAGE; drawOpenings(); scrollTo(0, 0); };
$('ok').onclick = () => { picked = null; drawOpenings(); scrollTo(0, listTop); };
$('om').onclick = () => { shown += PAGE; drawOpenings(); };

/* ---------- review screen ---------- */
function history(g) { const c = new Chess(g.fen); return g.s.split(' ').map(s => c.move(s)); }
function open(g, at) {
  cur = g; hist = history(g); fens = [hist[0].before, ...hist.map(m => m.after)]; rated = g.a ? rate(hist, g.a, book) : null;
  ply = Math.min(at ?? 0, hist.length); line = sel = retry = null; flip = (mine(g) || g.pov) === 'b'; if (started && !g.shared && location.hash.startsWith('#r=')) window.history.replaceState(null, '', location.pathname + location.search); if (view === 'review') draw();
}
const position = () => retry ? retry.after || fens[retry.p - 1] : line ? line.fens[line.i] : fens[ply];
const scoreNow = () => retry ? (retry.after ? retry.score : cur.a[retry.p - 1][0]) : line ? line.sc[line.i] : cur.a?.[ply]?.[0];
const uciSan = (fen, uci) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; } };

const shaft = (u, color, stop, turned = flip) => { const xy = s => { let x = 'abcdefgh'.indexOf(s[0]), y = 8 - s[1]; if (turned) { x = 7 - x; y = 7 - y; } return [x + .5, y + .5]; }, [x, y] = xy(u), [tx, ty] = xy(u.slice(2)), d = Math.hypot(tx - x, ty - y), a = (tx - x) / d, e = (ty - y) / d, X = tx - a * stop, Y = ty - e * stop, bx = X - a * .36, by = Y - e * .36;
  return `<g opacity=".85" fill="${color}" stroke="${color}"><path d="M${x + a * .1} ${y + e * .1}L${bx} ${by}" stroke-width=".15"/><path stroke="none" d="M${X} ${Y}L${bx - e * .22} ${by + a * .22}L${bx + e * .22} ${by - a * .22}Z"/></g>`; };
// Brilliant moves available before move p, for the side you play. Remembered, as checking for a sound sacrifice takes a moment.
const gems = new Map();
function brilliantAt(p) {
  const m = p && hist[p - 1], list = m && cur.a?.[p - 1]?.[4], me = mine(cur) || (cur.shared ? cur.pov : null); if (!list || (me && m.color !== me) || book.has(key(m.after))) return [];
  if (!gems.has(m.before)) gems.set(m.before, brilliancies(m.before, list)); return gems.get(m.before);
}
function board() {
  const c = new Chess(position()), b = c.board(), last = retry ? retry.move || hist[retry.p - 2] : line ? line.mv[line.i - 1] || (line.at ? hist[line.at - 1] : null) : hist[ply - 1], k = !line && !retry && ply && rated?.moves[ply - 1].k;
  const dots = sel ? new Set(c.moves({ square: sel, verbose: true }).map(m => m.to)) : new Set(); let h = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const R = flip ? 7 - r : r, F = flip ? 7 - f : f, sq = 'abcdefgh'[F] + (8 - R), p = b[R][F], on = last && (sq === last.from || sq === last.to);
    h += `<div data-s="${sq}" class="${(R + F) % 2 ? 'd' : 'l'}${on ? ' hl' : ''}${sq === sel ? ' sel' : ''}${retry?.hint && !retry.after && sq === cur.a[retry.p - 1][1].slice(0, 2) ? ' hint' : ''}${dots.has(sq) ? ' dot' : ''}">${p ? `<span class="p ${p.color}${p.type}"></span>` : ''}${f === 0 ? `<small class="rk">${8 - R}</small>` : ''}${r === 7 ? `<small class="fl">${'abcdefgh'[F]}</small>` : ''}${k && sq === last.to ? badge(k) : ''}</div>`;
  }
  // Gold: the move just played, from where the piece stood. Green: the best move.
  const u = line ? line.best[line.i] : k && ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(k) ? cur.a[ply - 1][1] : null;
  // Blue: a brilliant move, whether you found it or missed it.
  const gem = line || retry ? [] : brilliantAt(ply), lastU = last && last.from + last.to + (last.promotion || ''), found = k === 'brilliant';
  const arrow = u || last ? `<svg viewBox="0 0 8 8">${last ? shaft(last.from + last.to, found ? '#0a57ff' : '#e08a00', .2) : ''}${u && !gem.includes(u) ? shaft(u, '#1f9d55', 0) : ''}${gem.filter(x => x !== lastU).map(x => shaft(x, '#0a57ff', 0)).join('')}</svg>` : '';
  $('bd').innerHTML = h + arrow;
}
// The opening after move p, while the game is still in known positions. The last named position counts, so moves
// between two named ones keep their opening. Returns { eco, name, at } or null.
function openingAt(p) {
  let o = null, at = 0; for (let i = 0; i < p; i++) { const x = book.get(key(hist[i].after)); if (!x) return null; if (x[1]) { const f = finer(o, x); if (f !== o) { o = f; at = i + 1; } } }
  return o && { eco: o[1], name: o[2], at };
}
function openingCard(o, num, san, badgeHtml, evals, extra) {
  const variation = o.name.includes(':'), idea = note(o.name);
  return `${badgeHtml}<div><p class="nm"><button data-a="opening">About</button><b>${num}${esc(san)}</b> ${esc(o.name)}</p>${idea ? `<p class="${variation ? 'x' : ''}">${esc(idea)}</p>` : ''}${evals}</div>${extra}`;
}
function aboutOpening() {
  const o = openingAt(ply); if (!o) return; const cut = o.name.indexOf(': ');
  $('on').textContent = cut < 0 ? o.name : o.name.slice(0, cut); $('ov').textContent = cut < 0 ? '' : o.name.slice(cut + 2); $('ov').hidden = cut < 0; $('ox').textContent = note(o.name) || 'No notes for this opening yet.';
  $('om2').textContent = `${o.eco} · ${hist.slice(0, o.at).map((m, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + m.san).join(' ')}`; $('sh-op').classList.add('open');
}
function coach() {
  if (retry) return retryCard();
  if (line) {
    const s = line.sc[line.i], b = line.best[line.i], m = b && uciSan(position(), b);
    return `<div><b>${line.i ? esc(line.mv.slice(0, line.i).map(x => x.san).join(' ')) : 'Trying other moves'}</b><p>${s == null ? 'Checking this position…' : `Evaluation ${show(s)}.${m ? ` Best here is ${esc(m.san)}.` : ''}`} Tap a piece to try a move.</p><button data-a="back">Back to game</button></div>`;
  }
  if (!ply && cur.shared) return `<div><b>${esc(cur.w)} vs ${esc(cur.b)}</b><p>Someone shared this review with you. Tap ▶\uFE0E to step through it, or Moves to see every move.</p></div>`;
  if (!ply) return `<div><b>${esc(cur.w)} vs ${esc(cur.b)}</b><p>${rated ? 'Tap ▶\uFE0E to step through the game, or Moves to see every move and its rating.' : 'Tap Review game to rate every move. You can also tap pieces to try your own moves.'}</p></div>`;
  const m = hist[ply - 1], num = Math.ceil(ply / 2) + (m.color === 'w' ? '. ' : '… '), o = openingAt(ply);
  if (!rated) return o ? openingCard(o, num, m.san, '', '', '') : `<div><b>${num}${esc(m.san)}</b><p>Not reviewed yet.</p></div>`;
  const { k } = rated.moves[ply - 1], [s0, best, , pv] = cur.a[ply - 1], s1 = cur.a[ply][0], side = m.color === 'w' ? 1 : -1, bm = best && uciSan(m.before, best); let t;
  if (k === 'book' && o) return openingCard(o, num, m.san, badge(k), `<p class="mute">Evaluation ${show(s0)} → ${show(s1)}</p>`, choices(ply - 1));
  if (k === 'book') t = 'A known opening move.';
  else if (/#/.test(m.san)) t = 'Checkmate.';
  else if (k === 'brilliant') t = 'A sacrifice that works.';
  else if (k === 'great') t = 'The only move that keeps the position.';
  else if (k === 'best') t = 'The engine’s first choice.';
  else {
    const missed = brilliantAt(ply).filter(u => u !== m.from + m.to + (m.promotion || ''))[0], bad = !['excellent', 'good'].includes(k), rep = cur.a[ply][1] && uciSan(m.after, cur.a[ply][1]); t = '';
    if (isMate(s0) && s0 * side > 0 && !(isMate(s1) && s1 * side > 0)) t = `This misses mate in ${100000 - Math.abs(s0)}. `;
    else if (isMate(s1) && s1 * side < 0 && !(isMate(s0) && s0 * side < 0)) t = `This allows mate in ${100000 - Math.abs(s1)}, starting with ${esc(rep?.san)}. `;
    else if (k === 'miss') t = 'You had a chance here and let it go. '; else if (bad && rep) t = `The strongest reply is ${esc(rep.san)}. `;
    if (missed) t = `You missed a brilliant move: ${esc(uciSan(m.before, missed)?.san)}. `; else if (bm && !bad) t += `${esc(bm.san)} was slightly better.`; else if (!t) t = `${esc(bm?.san || '')} was better.`;
  }
  return `${badge(k)}<div><b>${num}${esc(m.san)} · ${KINDS[k][0]}</b><p>${t}</p>${ply > 1 && !book.has(key(m.after)) && openingAt(ply - 1) ? '<p class="x">First move outside known openings.</p>' : ''}<p class="mute">Evaluation ${show(s0)} → ${show(s1)}</p>${canRetry(ply) ? '<button data-a="retry">Retry</button>' : bm && !['book', 'best', 'great', 'brilliant'].includes(k) ? '<button data-a="best">Best line</button>' : ''}</div>${choices(ply - 1)}`;
}
/* the engine's top three moves, and how often people play them */
const pct = x => x >= .01 ? Math.round(x * 100) + '%' : x ? '<1%' : '0%', brief = s => isMate(s) || Math.abs(s) < 1000 ? show(s) : show(s).replace(/\.\d$/, ''), working = new Set();
function choices(i) {
  const m = hist[i], me = mine(cur) || (cur.shared ? cur.pov : null); if (!cur.a || (me && m.color !== me)) return '';
  const list = cur.a[i][4], fen = fens[i], pop = cur.a[i][5]; if (!list) { findChoices(cur, i, fen); return '<div class="opt"><button disabled><span>…</span><small>Finding options</small></button></div>'; }
  const token = store.get('litoken', ''), played = m.from + m.to + (m.promotion || ''), seen = u => !token ? '' : !pop ? (filling.has(cur.id) ? ' · …' : '') : pop.total ? ' · ' + pct(pop.share[u] || 0) : '';
  if (token && !pop) fillPopular(cur);
  const gem = brilliantAt(i + 1), cell = (u, s) => { const x = uciSan(fen, u); return x ? `<button data-opt="${u}" class="${u === played ? 'me' : ''}${gem.includes(u) ? ' br' : ''}" aria-label="${esc(x.san)}${u === played ? ', the move played' : ''}${gem.includes(u) ? ', brilliant' : ''}"><span>${esc(x.san)}${gem.includes(u) ? '!!' : ''}</span><small>${brief(s)}${seen(u)}</small></button>` : ''; };
  let h = list.map(([u, s]) => cell(u, s)).join(''); if (!list.some(([u]) => u === played)) h += cell(played, cur.a[i + 1][0]);
  if (!token) h += '<button data-a="people"><span>Played</span><small>Show %</small></button>'; else if (pop && !pop.total) h += '<button disabled><span>New</span><small>No games yet</small></button>';
  return `<div class="opt">${h}</div>`;
}
// Games reviewed before this feature have no list of options, so find it when the move is opened.
async function findChoices(g, i, fen) {
  const id = g.id + i; if (working.has(id)) return; working.add(id);
  try { const r = await score(fen, NODES, true); if (g.a) { g.a[i][4] = r[4]; save(); } } catch { return; } finally { working.delete(id); } if (cur === g && !line && view === 'review' && ply === i + 1) draw();
}
// Look up the whole game at once: only your moves, and only until the game leaves the positions people have played.
// put(i, data) stores one answer as it arrives.
async function popularGame(h, me, have, put) {
  for (let i = 0; i < h.length; i++) {
    if ((me && h[i].color !== me) || have(i)) continue;
    const r = await popularity(h[i].before, store); if (!r) return; // signed out, or asked to slow down: the rest is filled in later
    put(i, r); if (!r.total) { for (let k = i + 1; k < h.length; k++) if (!have(k)) put(k, { total: 0, share: {} }); return; }
  }
}
const filling = new Set(), whose = g => side(g, player?.u) && !sample ? mine(g) : g.shared ? g.pov : null;
async function fillPopular(g) {
  if (!store.get('litoken', '') || !g.a || filling.has(g.id)) return; filling.add(g.id); const a = g.a;
  const redraw = () => { if (cur === g && !line && view === 'review') draw(); };
  try { await popularGame(history(g), whose(g), i => a[i][5], (i, d) => { a[i][5] = d; if (cur === g && ply === i + 1) redraw(); }); save(); }
  catch (e) { console.warn('popularity', e); if (e.auth) redraw(); } finally { filling.delete(g.id); }
}
const returnTo = () => ({ id: cur?.id, ply, hash: cur?.shared ? location.hash : '' });
$('lc').onclick = () => connect(store, returnTo()).catch(() => { $('le').textContent = 'Could not open Lichess from this page.'; });
$('ld').onclick = () => { disconnect(store); closeSheets(); draw(); };
async function lichessReturn() {
  const r = await finish(store); if (!r) return; if (r.back?.hash) window.history.replaceState(null, '', location.pathname + r.back.hash);
  const g = games.find(x => x.id === r.back?.id); if (g) { open(g, r.back.ply); go('review'); } if (!r.ok) { $('le').textContent = 'Lichess sign-in didn’t finish. Try again.'; $('sh-pop').classList.add('open'); }
}

function graph() {
  const s = $('gr'), a = cur.a, W = s.clientWidth || 300, H = 110; s.style.display = a ? 'block' : 'none'; if (!a) return;
  const x = i => i / Math.max(1, a.length - 1) * W, y = i => H - win(a[i][0]) / 100 * H; s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  s.innerHTML = `<path fill="#fff" d="M0 ${H}${a.map((_, i) => `L${x(i)} ${y(i)}`).join('')}L${W} ${H}Z"/><path d="M0 ${H / 2}H${W}" stroke="#8b93ac" stroke-dasharray="3 4"/>` +
    rated.moves.map((m, i) => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.k) ? `<circle cx="${Math.min(W - 5, Math.max(5, x(i + 1)))}" cy="${Math.min(H - 6, Math.max(6, y(i + 1)))}" r="4.5" fill="var(--${m.k})" stroke="#fff"/>` : '').join('') + `<path d="M${x(ply)} 0V${H}" stroke="#ffb800" stroke-width="2"/>`;
}
function draw() {
  const g = cur, pl = c => [(c === 'w' ? g.w : g.b), (c === 'w' ? g.we : g.be)], ac = rated?.acc || [];
  board(); $('smp').hidden = !sample || !!cur.shared; chatTitle();
  for (const [id, c] of [['top', flip ? 'w' : 'b'], ['bot', flip ? 'b' : 'w']]) { const [n, e] = pl(c), v = ac[c === 'w' ? 0 : 1]; $('p' + id).textContent = n + (e ? ` (${e})` : ''); $('a' + id).textContent = v != null ? `${v} accuracy` : ''; }
  const s = scoreNow(), end = new Chess(position()), pct = s == null ? 50 : win(s); $('bar').className = flip ? 'f' : ''; $('bar').firstChild.style.height = pct + '%';
  const lab = $('bar').lastChild, wh = (s ?? 0) >= 0; lab.textContent = s == null ? '' : end.isCheckmate() ? '#' : isMate(s) ? show(s) : (Math.abs(s) / 100).toFixed(Math.abs(s) >= 1000 ? 0 : 1); lab.style.cssText = `${wh !== flip ? 'bottom' : 'top'}:0;color:${wh ? '#0f1a3d' : '#fff'}`;
  $('say').innerHTML = coach();
  $('rev').classList.toggle('un', !g.a); $('c-share').disabled = !rated; $('runbox').hidden = (!!busy && !(batch && !batch.hold)) || !!g.a;
  $('op').innerHTML = `<div><span>White played</span><b>${esc(g.ow || 'No named opening')}</b></div><div><span>Black played</span><b>${esc(g.ob || 'No named opening')}</b></div>`;
  graph();
  const off = hist[0].color === 'b' ? 1 : 0; let h = '';
  hist.forEach((m, i) => { if ((i + off) % 2 === 0 || !i) h += `<span class="n">${(i + off >> 1) + 1}.</span>` + (off && !i ? '<span></span>' : ''); const k = rated?.moves[i].k; h += `<button data-p="${i + 1}" class="${i + 1 === ply && !line ? 'on' : ''}">${k && !['good', 'excellent', 'best'].includes(k) ? badge(k) : ''}${esc(m.san)}</button>`; });
  $('mv').innerHTML = h; const on = $('mv').querySelector('.on'); $('mv').scrollTop = on ? on.offsetTop - 120 : 0;
  $('acc').innerHTML = !rated ? '<tr><td>Review this game to see accuracy.</td></tr>' : `<tr class="big"><th>Accuracy</th><td>${ac[0] ?? '–'}</td><td>${ac[1] ?? '–'}</td></tr><tr><th></th><td>White</td><td>Black</td></tr>` + Object.keys(KINDS).map(k => `<tr><th>${badge(k)}${KINDS[k][0]}</th>${['w', 'b'].map(c => { const n = rated.moves.filter((m, i) => m.k === k && hist[i].color === c).length; return `<td><button data-k="${k}" data-c="${c}" ${n ? '' : 'disabled'} aria-label="${n} ${KINDS[k][0]}">${n}</button></td>`; }).join('')}</tr>`).join('');
  const url = /^https:\/\/(www\.)?(chess\.com|lichess\.org)\/\S+$/.test(g.link) ? ` · <a href="${esc(g.link)}" target="_blank" rel="noopener">Original game</a>` : '';
  $('ld').hidden = !store.get('litoken', '');
  $('meta').innerHTML = esc([when(g).slice(0, 10).trim().replace(/\.+$/, ''), g.eco, g.res].filter(Boolean).join(' · ')) + url + (rated ? '<br>Accuracy uses Lichess’s published formula, so it won’t match chess.com exactly.' : '');
}
function to(p) { if (!$('sh-moves').classList.contains('open')) closeSheets(); if (!hist.length) return; line = sel = retry = null; ply = Math.max(0, Math.min(hist.length, p)); draw(); }
const step = d => { if (retry) return to(d > 0 ? retry.p : retry.p - 1); if (line) { const i = line.i + d; if (i < 0) return to(line.at); if (i <= line.mv.length) { line.i = i; sel = null; probe(); draw(); } } else to(ply + d); };
$('c-prev').onclick = () => step(-1); $('c-next').onclick = () => step(1); $('c-flip').onclick = () => { flip = !flip; draw(); };
$('c-moves').onclick = () => { closeChat(); closeSheets(); $('sh-moves').classList.add('open'); document.documentElement.classList.add('chatting'); placeMoves(); draw(); };
$('m-prev').onclick = () => step(-1); $('m-next').onclick = () => step(1);
function placeMoves() {
  const m = $('sh-moves'), side = innerWidth > innerHeight; if (!m.classList.contains('open') || !fixed.matches) { m.style.top = m.style.left = ''; return; }
  m.style.top = (side ? 0 : document.querySelector('.bx').getBoundingClientRect().bottom + 4) + 'px'; m.style.left = side ? '46%' : ''; }
addEventListener('resize', placeMoves); $('c-acc').onclick = () => openSheet('sh-acc');
addEventListener('keydown', e => { if (view !== 'review' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.key === 'Escape') { closeSheets(); return closeChat(); } const f = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), Home: () => to(0), End: () => to(hist.length), f: () => { flip = !flip; draw(); } }[e.key]; if (f) { e.preventDefault(); f(); } });
$('mv').onclick = e => { const b = e.target.closest('[data-p]'); if (b) to(+b.dataset.p); };
$('acc').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const ks = rated.moves.map((m, i) => m.k === b.dataset.k && hist[i].color === b.dataset.c ? i + 1 : 0).filter(Boolean); if (ks.length) to(ks.find(p => p > ply) ?? ks[0]); };
$('gr').onclick = e => { const r = $('gr').getBoundingClientRect(); to(Math.round((e.clientX - r.left) / r.width * hist.length)); };

/* retry a move: find something better before seeing the answer */
const myMove = p => { const m = hist[p - 1], me = mine(cur) || (cur.shared ? cur.pov : null); return m && (!me || m.color === me); };
const canRetry = p => !!cur.a?.[p - 1]?.[1] && myMove(p) && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(rated?.moves[p - 1].k);
const chance = (p, s) => hist[p - 1].color === 'w' ? win(s) : 100 - win(s);
function startRetry(p, queue = null) { closeSheets(); closeChat(); line = sel = null; ply = p; practice = queue; retry = { p, tries: 0, text: '' }; draw(); }
function nextRetry() {
  if (practice) { const q = practice, n = q.i + 1; if (n >= q.list.length) { to(retry.p); practice = null; return go('recap'); } q.i = n; const { g, ply: p } = q.list[n]; open(g, p); go('review'); return startRetry(p, q); }
  const n = hist.findIndex((m, i) => i >= retry.p && canRetry(i + 1)); if (n >= 0) startRetry(n + 1); else to(retry.p);
}
async function tryMove(m) {
  const r = retry, a = cur.a[r.p - 1], u = m.from + m.to + (m.promotion || ''), played = hist[r.p - 1], top = chance(r.p, a[0]); let reply = null;
  const right = (s, text) => { Object.assign(r, { after: m.after, move: m, score: s, done: true, text }); draw(); };
  if (u === played.from + played.to + (played.promotion || '')) { r.text = `${esc(m.san)} is the move you played. Look for something else.`; return draw(); }
  let s = u === a[1] ? a[0] : a[4]?.find(x => x[0] === u)?.[1];
  if (s == null) {
    r.busy = true; r.text = `Checking ${esc(m.san)}…`; draw(); try { const x = await score(m.after, NODES, true); s = x[0]; reply = x[1]; } catch { r.text = 'The engine could not check that move.'; }
    r.busy = false; if (retry !== r) return; if (s == null) return draw();
  }
  const loss = top - chance(r.p, s);
  if (u === a[1]) return right(s, r.tries || r.hint ? 'That’s the best move.' : 'Best move, first try!');
  if (loss < 5) return right(s, `That works too. The engine’s first choice was ${esc(uciSan(fens[r.p - 1], a[1])?.san)}.`);
  r.tries++; const back = reply && uciSan(m.after, reply); r.text = loss < 10 ? `${esc(m.san)} is close, but there’s better.` : `Not ${esc(m.san)}.${back ? ` ${esc(back.san)} is a strong reply.` : ''} Try again.`; draw();
}
function retryCard() {
  const r = retry, m = hist[r.p - 1], num = Math.ceil(r.p / 2) + (m.color === 'w' ? '. ' : '… '), more = practice ? practice.i + 1 < practice.list.length : hist.some((x, i) => i >= r.p && canRetry(i + 1));
  const btn = (a, t) => `<button data-a="${a}"><span>${t}</span></button>`;
  return `<div><b>${r.done ? 'Solved' : practice ? `Practice ${practice.i + 1} of ${practice.list.length}` : 'Find a better move'}</b><p>${r.text || `You played ${num}${esc(m.san)}. What’s better?`}</p></div><div class="opt">${r.done ? btn('answer', 'See options') + btn('nextup', more ? 'Next one' : practice ? 'Finish' : 'Done') : btn('hint', r.hint ? 'Move this one' : 'Hint') + btn('answer', 'Show answer') + btn('nextup', more ? 'Skip' : 'Stop')}</div>`;
}

/* sharing */
$('c-share').onclick = async () => {
  const at = line ? line.at : ply, url = location.href.split('#')[0] + '#r=' + encode(cur, hist, book, at, flip ? 'b' : 'w'), title = `${cur.w} vs ${cur.b}: chess review`, done = t => { $('c-share').textContent = t; setTimeout(() => { $('c-share').textContent = 'Share'; }, 2000); };
  if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); done('Copied'); } catch { prompt('Copy this link:', url); }
};
function openShared() {
  if (!location.hash.startsWith('#r=')) return false;
  try { const g = decode(location.hash.slice(3), book); open(g, g.ply); go('review'); return true; } catch (e) { console.warn(e); window.history.replaceState(null, '', location.pathname + location.search); return 'bad'; }
}
const badLink = () => { go('games'); $('sm').className = 'err'; $('sm').textContent = 'That review link is broken or was cut short. Ask for it again.'; };
addEventListener('hashchange', async () => { await ready; if (openShared() === 'bad') badLink(); });

/* trying other moves */
function startLine(at) { line = { at, fens: [fens[at]], mv: [], sc: [cur.a?.[at]?.[0]], best: [cur.a?.[at]?.[1]], i: 0 }; }
function push(m) { const i = line.i; line.fens.length = i + 1; line.mv.length = i; line.sc.length = i + 1; line.best.length = i + 1; line.fens.push(m.after); line.mv.push(m); line.i++; }
async function probe() {
  const l = line, i = l.i, fen = l.fens[i]; if (l.sc[i] != null) return;
  try { const r = await score(fen, 200000, true); if (l.fens[i] === fen) { l.sc[i] = r[0]; l.best[i] = r[1]; if (line === l && view === 'review') draw(); } } catch { if (line === l) $('say').insertAdjacentHTML('beforeend', '<p class="err">The engine could not start here.</p>'); }
}
$('say').onclick = e => {
  const b = e.target.closest('button'), a = b?.dataset.a; if (a === 'back') to(line.at);
  if (a === 'retry') startRetry(ply); if (a === 'hint') { retry.hint = true; draw(); } if (a === 'answer') to(retry.p); if (a === 'nextup') nextRetry();
  if (a === 'opening') aboutOpening();
  if (a === 'people') { $('le').textContent = ''; $('sh-pop').classList.add('open'); }
  if (b?.dataset.opt) { const p = ply - 1, m = uciSan(fens[p], b.dataset.opt); if (m) { startLine(p); push(m); if (b.dataset.opt === cur.a[p][1]) for (const u of cur.a[p][3].split(' ').slice(1)) { const x = uciSan(line.fens[line.i], u); if (!x) break; push(x); } line.i = 1; line.at = ply; probe(); draw(); } }
  if (a === 'best') { const p = ply - 1, pv = cur.a[p][3].split(' '); startLine(p); for (const u of pv) { const m = uciSan(line.fens[line.i], u); if (!m) break; push(m); } line.i = Math.min(1, line.mv.length); line.at = ply; probe(); draw(); }
};
$('bd').onclick = e => {
  const s = e.target.closest('[data-s]')?.dataset.s; if (!s || retry?.after || retry?.busy) return; const c = new Chess(position()), p = c.get(s);
  if (sel && sel !== s) { const m = c.moves({ square: sel, verbose: true }).filter(x => x.to === s); if (m.length) { sel = null; if (retry) return tryMove(m.find(x => x.promotion === 'q') || m[0]); if (!line) startLine(ply); push(m.find(x => x.promotion === 'q') || m[0]); probe(); return draw(); } }
  sel = p && p.color === c.turn() && sel !== s ? s : null; board();
};

/* ---------- running a review ---------- */
async function score(fen, nodes, first) {
  const c = new Chess(fen); if (c.isCheckmate()) return [c.turn() === 'w' ? -100000 : 100000, '', null, '', []]; if (c.isStalemate() || c.isInsufficientMaterial()) return [0, '', null, '', []];
  const r = await analyse(fen, nodes, first); return [r[0].s, r[0].pv[0], r[1]?.s ?? null, r[0].pv.slice(0, 8).join(' '), r.slice(0, 3).map(x => [x.pv[0], x.s])];
}
function progress(t, p) { $('prog').hidden = false; $('progt').textContent = t; $('prog').querySelector('i').style.width = p * 100 + '%'; }
function halt() { stop = true; clearQueue(); }
const SCAN = 40000; // positions per move when the recap reviews many games in a row
async function review(g, nodes = NODES, tell = progress) {
  if (busy) return false; stop = false; busy = g; const h = history(g), fs = [h[0].before, ...h.map(m => m.after)], t0 = Date.now(), people = {}, quiet = tell !== progress; let d = 0, failed = '';
  if (!quiet) { $('runbox').hidden = true; tell('Starting the engine…', 0); }
  if (!quiet && store.get('litoken', '')) popularGame(h, whose(g), i => people[i], (i, x) => { people[i] = x; if (g.a) g.a[i][5] = x; }).then(() => g.a && save()).catch(e => console.warn('popularity', e));
  try {
    const a = await Promise.all(fs.map(f => score(f, nodes).then(r => { tell(`${++d} of ${fs.length} positions`, d / fs.length); return r; })));
    for (const i in people) a[i][5] = people[i];
    const r = rate(h, a, book), me = whose(g); g.a = a; g.acc = r.acc; g.sum = summarize(g, h, r.moves);
    // Keep only what the screens use, so months of reviews fit in the browser's storage.
    a.forEach((x, i) => { const bad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(r.moves[i]?.k); if (x[3]) x[3] = x[3].split(' ').slice(0, bad ? 6 : 1).join(' '); if (me && h[i] && h[i].color !== me) x[4] = null; });
    if (quiet) store.set('pace', Math.round((Date.now() - t0) / fs.length)); save(); if (cur === g) rated = r;
  } catch (e) { clearQueue(); if (!stop) { failed = 'The chess engine could not start in this browser. Try opening the page in Chrome or Safari.'; console.error(e); } }
  busy = null; if (!quiet) { $('prog').hidden = !failed; if (failed) { $('progt').textContent = failed; $('prog').querySelector('i').style.width = 0; } }
  if (view === 'games') drawGames(); if (view === 'review' && (cur === g || !quiet)) draw(); return !!g.a && !failed;
}
// Reviewing a run of games for the recap. Tapping Review game meanwhile puts that game first.
let batch = null;
const pause = ms => new Promise(r => setTimeout(r, ms));
function stopBatch() { if (batch) { batch.off = true; batch = null; halt(); } }
async function runBatch(list) {
  if (batch) return; const b = batch = { list, i: 0, part: 0 }; let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch { }
  while (!b.off && b.i < list.length) {
    if (b.hold || busy) { await pause(200); continue; }
    if (list[b.i].a) { b.i++; continue; }
    const ok = await review(list[b.i], SCAN, (t, p) => { b.part = p; drawJob(); }); b.part = 0; if (b.off) break;
    if (ok) { b.i++; if (view === 'recap') drawRecap(); } else if (!b.hold) { b.failed = true; break; }
  }
  try { lock?.release(); } catch { } if (batch === b) batch = null;
  if (view === 'recap') { await drawRecap(); if (b.failed) $('rj').insertAdjacentHTML('afterbegin', '<p class="err">The chess engine stopped. Tap the button to go on.</p>'); }
}
$('run').onclick = async () => {
  closeSheets(); const g = cur, b = batch; if (b) { b.hold = true; $('runbox').hidden = true; halt(); while (busy) await pause(50); }
  if (!g.a) await review(g); else draw(); if (b) b.hold = false;
};

/* ---------- recap ---------- */
let days = store.get('days', 7), whyOpen = null, troubleOpen = -1, recapRun = 0, drills = [], troubles = [];
const endMs = g => Date.parse(when(g).trim().replace(/^(\d+)\.(\d+)\.(\d+) ?/, '$1-$2-$3T').replace(/T$/, 'T00:00:00') + 'Z');
const span = () => ({ 1: 'day', 7: 'week', 30: 'month' })[days], plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const recapGames = () => sample ? [] : games.filter(g => mine(g) && g.res !== '*' && Date.now() - endMs(g) <= days * 864e5);
const kindOf = tc => { if (/^1\//.test(tc || '')) return 'daily'; const [b, i] = (tc || '').split('+').map(Number); if (!b) return ''; const t = b + 40 * (i || 0); return t < 180 ? 'bullet' : t < 600 ? 'blitz' : 'rapid'; };
const opponentOf = g => mine(g) === 'w' ? g.b : g.w;
const moveAt = (g, p) => { const c = new Chess(g.fen), s = g.s.split(' '); let m; for (let i = 0; i < p; i++) m = c.move(s[i]); return m; };
const numbered = (p, san) => Math.ceil(p / 2) + (p % 2 ? '. ' : '… ') + san, lineText = s => s.map((x, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + x).join(' ');
const GOOD = '#4caf50', EVEN = '#8b93ac', BAD = '#d9534a', record = x => `${x.w} won, ${x.d} drawn, ${x.x} lost`;
const split3 = x => `<span class="stk"><i style="width:${x.w / x.n * 100}%;background:${GOOD}"></i><i style="width:${x.d / x.n * 100}%;background:${EVEN}"></i><i style="width:${x.x / x.n * 100}%;background:${BAD}"></i></span>`;
function mini(fen, turned, arrows) {
  const b = new Chess(fen).board(); let h = ''; for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const R = turned ? 7 - r : r, F = turned ? 7 - f : f, p = b[R][F]; h += `<div class="${(R + F) % 2 ? 'd' : 'l'}">${p ? `<span class="${p.color}${p.type}"></span>` : ''}</div>`; }
  return `<div class="mini" role="img" aria-label="Chess position">${h}<svg viewBox="0 0 8 8">${arrows.map(([u, c]) => shaft(u, c, 0, turned)).join('')}</svg></div>`;
}
function drawJob() {
  if (view !== 'recap') return; const list = recapGames(), left = list.filter(g => !g.a), done = list.length - left.length, pace = store.get('pace', 0);
  if (!list.length) { $('rj').innerHTML = ''; return; }
  const secs = pace * left.reduce((t, g) => t + g.s.split(' ').length + 1, 0) / 1000, about = pace && left.length ? `about ${secs < 90 ? Math.max(10, Math.round(secs / 10) * 10) + ' seconds' : plural(Math.round(secs / 60), 'minute')}` : '';
  if (batch) { $('rj').innerHTML = `<div class="k"><p>Reviewing your games: <b>${done} of ${list.length}</b> done${about ? `, ${about} left` : ''}. Keep the app open. You can use the other tabs.</p><div class="pg" style="margin:10px 0"><i style="width:${(done + batch.part) / list.length * 100}%"></i></div><button id="rb">Stop</button></div>`; return; }
  $('rj').innerHTML = left.length ? `<div class="k"><p>${done ? `Based on ${done} of ${list.length} games so far.` : 'Your games need a quick engine review to explain the results.'}</p><button class="go" id="rb" style="width:100%;margin-top:10px">Review ${done ? 'the other ' : ''}${plural(left.length, 'game')}${about ? ` (${about})` : ''}</button></div>` : '';
}
$('rj').onclick = e => { if (e.target.id !== 'rb') return; if (batch) stopBatch(); else runBatch(recapGames().filter(g => !g.a)); drawJob(); };
document.querySelector('.per').onclick = e => { const d = +e.target.dataset.days; if (!d) return; days = d; store.set('days', d); whyOpen = null; stopBatch(); drawRecap(); };

// Openings you reach often but score badly from, over every loaded game. Lines run 2 to 6 moves deep.
function troubleLines() {
  const groups = {}; for (const g of games) { const me = mine(g); if (!me || g.fen || g.res === '*') continue; const s = g.s.split(' '); for (let n = 4; n <= 12 && n <= s.length; n += 2) { const x = groups[me + '|' + s.slice(0, n).join(' ')] ??= { me, moves: s.slice(0, n), games: [], n: 0, w: 0, d: 0, x: 0 }; x.n++; x[result(g, me)]++; x.games.push(g); } }
  const pts = x => (x.w + x.d / 2) / x.n, cost = x => (.5 - pts(x)) * x.n, out = [];
  const bad = Object.values(groups).filter(x => x.n >= 5 && pts(x) <= .42).sort((a, b) => cost(b) - cost(a) || b.moves.length - a.moves.length);
  for (const x of bad) { const k = x.moves.join(' ') + ' '; if (!out.some(y => y.me === x.me && (k.startsWith(y.moves.join(' ') + ' ') || (y.moves.join(' ') + ' ').startsWith(k)))) out.push(x); if (out.length === 3) break; }
  return out.map(x => {
    const c = new Chess(); let o = null, m; for (const s of x.moves) { m = c.move(s); const b = book.get(key(m.after)); if (b?.[1]) o = finer(o, b); }
    const slips = {}; let seen = 0; for (const g of x.games) { if (!g.sum) continue; seen++; const p = g.sum.errs.map(e => e[0]).find(p => (p % 2 === 1 ? 'w' : 'b') === x.me && p > x.moves.length - 2 && p <= 30); if (p) (slips[numbered(p, g.s.split(' ')[p - 1])] ??= []).push([g, p]); }
    const top = Object.entries(slips).sort((a, b) => b[1].length - a[1].length)[0];
    return { ...x, name: o?.[2] || 'Unnamed line', fen: m.after, last: m.from + m.to, seen, slip: top && top[1].length > 1 ? { text: top[0], count: top[1].length } : null };
  });
}
async function drawRecap() {
  const run = ++recapRun; document.querySelectorAll('.per button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === days)); drawJob();
  const list = recapGames(), done = list.filter(g => g.a), cards = [];
  for (const g of done) if (g.sum?.v !== SUM) { const h = history(g); g.sum = summarize(g, h, rate(h, g.a, book).moves); await pause(0); if (run !== recapRun) return; }
  if (!list.length) cards.push(`<div class="k hero wide"><h2>Blunder Wrapped</h2><p style="margin-top:10px">${sample ? 'Add your username on the Games tab to get your recap.' : `No finished games in the last ${span()}. Try a longer period.`}</p></div>`);
  else {
    const c = { w: 0, d: 0, x: 0, n: list.length }; list.forEach(g => c[result(g, mine(g))]++); const t = done.length ? totals(done.map(g => [g, mine(g)])) : null;
    const rating = {}; [...list].reverse().forEach(g => { const k = kindOf(g.tc), e = +(mine(g) === 'w' ? g.we : g.be); if (k && e) (rating[k] ??= []).push(e); });
    const moved = Object.entries(rating).filter(x => x[1].length > 1).map(([k, v]) => { const d = v.at(-1) - v[0]; return `${k} ${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}`; }), bl = t?.me.n.blunder || 0;
    cards.push(`<div class="k hero wide"><h2>Your ${span()} in blunders</h2>${t ? `<p class="big">${bl}</p><p>${bl === 1 ? 'blunder' : 'blunders'} in ${plural(done.length, 'reviewed game')}. Your opponents made ${t.opp.n.blunder || 0}.</p>` : ''}${split3(c)}<p>${plural(c.n, 'game')}: ${record(c)}.${moved.length ? ` Rating: ${moved.join(', ')}.` : ''}</p></div>`);
    if (t) {
      const worst = t.errors.find(x => x.from >= 30) || t.errors[0];
      if (worst) { const m = moveAt(worst.g, worst.ply); cards.push(`<div class="k red wide"><h3>Blunder of the ${span()}</h3><div class="duo">${mini(m.before, worst.side === 'b', [[m.from + m.to, '#e08a00']])}<div><p><b>${esc(numbered(worst.ply, m.san))}</b> vs ${esc(opponentOf(worst.g))}</p><p>Your winning chances fell from ${worst.from}% to ${worst.to}%.</p><button class="go" data-try="${all.indexOf(worst.g)}:${worst.ply}" style="margin-top:12px">Retry it</button></div></div></div>`); }
      const block = (side, title, color) => { const rows = Object.entries(t.whys).filter(([w]) => REASONS[w][1] === side).sort((a, b) => b[1].length - a[1].length), sum = rows.reduce((q, x) => q + x[1].length, 0);
        return sum ? `<div class="k"><h3>${title}</h3>${rows.map(([w, gs]) => `<button class="wy" data-why="${w}" aria-expanded="${whyOpen === w}"><span class="r"><b>${REASONS[w][0]} ›</b><span>${gs.length}</span></span><span class="stk"><i style="width:${gs.length / sum * 100}%;background:${color}"></i></span></button>${whyOpen === w ? gs.map(gameLine).join('') : ''}`).join('')}</div>` : ''; };
      cards.push(block('x', 'Why you lost', BAD), block('w', 'Why you won', GOOD), block('d', 'Your draws', EVEN));
      const tip = advice(t, c); if (tip) cards.push(`<div class="k hero wide"><h3>Work on this next</h3><p>${tip}</p></div>`);
      const bar = (label, v, o) => v == null ? '' : `<div class="vs"><b style="text-align:left">${label}</b><span class="stk"><i style="width:${v}%;background:var(--act)"></i></span><b>${v}</b><span class="mute">Opponents</span><span class="stk"><i style="width:${o ?? 0}%;background:${EVEN}"></i></span><span class="mute" style="text-align:right">${o ?? '–'}</span></div>`;
      cards.push(`<div class="k"><h3>Early, mid and late game</h3>${['Early', 'Mid', 'Late'].map((x, i) => bar(x, t.me.ph[i], t.opp.ph[i])).join('')}<p class="mute" style="margin-top:12px">Average move accuracy out of 100. Early is roughly the first 12 moves. Late starts when most pieces are gone.</p></div>`);
      const cmp = (v, o) => v == null || o == null ? 'Not enough moves yet' : v > o + 2 ? `Better than opponents (${o})` : v < o - 2 ? `Below opponents (${o})` : `Level with opponents (${o})`;
      cards.push(`<div class="k"><h3>Tactics and strategy</h3><div class="two2"><div><b>Tactics</b><p class="n">${t.me.tactics ?? '–'}</p><p class="mute">${cmp(t.me.tactics, t.opp.tactics)}</p></div><div><b>Strategy</b><p class="n">${t.me.strategy ?? '–'}</p><p class="mute">${cmp(t.me.strategy, t.opp.strategy)}</p></div></div><p class="mute" style="margin-top:12px">Both are out of 100. Tactics: how often you got it right when one move mattered most (${t.me.tests[0]} of ${t.me.tests[1]}). Strategy: the accuracy of your quiet moves.</p></div>`);
      if (t.clocked >= 3 && t.rushed) cards.push(`<div class="k"><h3>Time trouble</h3><p><b>${t.rushed} of ${t.clocked}</b> of your bigger mistakes came with 10% or less of your clock left.</p></div>`);
      drills = t.errors.filter(x => x.g.a[x.ply - 1][1]).slice(0, 10); if (drills.length > 1) cards.push(`<div class="k"><h3>Practice your mistakes</h3><p>Go back to your ${drills.length} biggest mistakes and find the better move.</p><button class="go" id="dr" style="width:100%;margin-top:12px">Start practice</button></div>`);
    }
    const op = side => { const m = {}; list.filter(g => mine(g) === side).forEach(g => { const x = m[family((side === 'w' ? g.ow : g.ob) || 'No named opening')] ??= { n: 0, w: 0, d: 0, x: 0 }; x.n++; x[result(g, side)]++; });
      return Object.entries(m).sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([k, x]) => `<button class="wy" data-op="${side}" data-name="${esc(k)}"><span class="r"><b>${esc(k)} ›</b><span>${x.n}</span></span>${split3(x)}<span class="mute">${record(x)}</span></button>`).join(''); };
    for (const [side, title] of [['w', 'Openings as White'], ['b', 'Openings as Black']]) { const h = op(side); if (h) cards.push(`<div class="k"><h3>${title}</h3>${h}</div>`); }
  }
  troubles = sample ? [] : troubleLines(); const mineAll = sample ? 0 : games.filter(g => mine(g)).length;
  if (troubles.length) cards.push(`<div class="k wide"><h3>Trouble lines</h3><p class="mute">Lines you reach often but score badly from, over all ${mineAll} loaded games.</p>${troubles.map((x, i) => `<button class="wy" data-line="${i}" aria-expanded="${troubleOpen === i}"><span class="r"><b>${esc(x.name)} ›</b><span>${Math.round((x.w + x.d / 2) / x.n * 100)}%</span></span>${split3(x)}<span class="mute">As ${x.me === 'w' ? 'White' : 'Black'}: ${record(x)}</span></button>${troubleOpen === i ? troubleDetail(x) : ''}`).join('')}</div>`);
  $('rc').innerHTML = cards.join('');
}
function troubleDetail(x) {
  const how = x.slip ? `You often slip with <b>${esc(x.slip.text)}</b> (${x.slip.count} of ${x.seen} reviewed games).` : x.seen ? `No repeated mistake in the ${plural(x.seen, 'reviewed game')} so far.` : 'Review some of these games to see where it goes wrong.', idea = note(x.name);
  const seen = x.games.find(g => g.a?.[x.moves.length]?.[1]), e = seen?.a[x.moves.length], turn = x.moves.length % 2 ? 'b' : 'w', best = e && uciSan(x.fen, e[1])?.san;
  const verdict = e ? `The engine rates this position ${show(e[0])}${best && turn === x.me ? ` and would play <b>${esc(best)}</b> next` : ''}. ` : '';
  return `<div class="duo" style="margin:6px 0 10px">${mini(x.fen, x.me === 'b', [[x.last, '#e08a00']])}<div><p><b>${esc(lineText(x.moves))}</b></p><p>${verdict}${how}</p></div></div>${idea ? `<p class="mute">${esc(idea)}</p>` : ''}${x.games.filter(g => result(g, x.me) === 'x').slice(0, 5).map(g => `<button class="gm" data-go="${all.indexOf(g)}:${x.moves.length}"><b>Lost to ${esc(opponentOf(g))}</b> <span class="mute">${esc(when(g).slice(5, 10).replace('.', '/'))}</span></button>`).join('')}`;
}
function gameLine(x) {
  const m = x.ply && moveAt(x.g, x.ply), own = m && m.color === x.side;
  return `<button class="gm" data-go="${all.indexOf(x.g)}:${x.ply || 0}"><b>vs ${esc(opponentOf(x.g))}</b> <span class="mute">${esc(when(x.g).slice(5, 10).replace('.', '/'))}</span><br>${esc(m ? `${own ? 'Your' : 'Their'} ${numbered(x.ply, m.san)} took you from ${x.from}% to ${x.to}%.` : 'No single turning point.')}</button>`;
}
function advice(t, c) {
  const top = Object.entries(t.whys).filter(([w]) => REASONS[w][1] === 'x').sort((a, b) => b[1].length - a[1].length)[0];
  if (!top || top[1].length < 2) { const gap = t.me.ph.map((v, i) => [v == null || t.opp.ph[i] == null || t.me.moves[i] < 20 ? 0 : v - t.opp.ph[i], i]).sort((a, b) => a[0] - b[0])[0]; return gap[0] < -2 ? `Your ${['early', 'mid', 'late'][gap[1]]} game. It’s where opponents outplay you most.` : ''; }
  return { time: 'Your clock. Play faster in simple positions and save time for the hard ones.', left: 'Finishing your games. Leaving was your most common way to lose.', threw: 'Winning won games. When you’re ahead, slow down, check what your opponent threatens, and trade pieces.', behind: 'Your openings. You’re often worse before the real fight starts, so learn your main lines a little deeper.',
    blunder: 'Safety checks. Before each move, look at every check and capture your opponent could answer with.', endx: 'Endgames. You reach them in decent shape but lose them, so practice king activity and passed pawns.', outplayed: 'Making plans. You lose ground slowly rather than blundering, so find your worst-placed piece and improve it.' }[top[0]];
}
$('rc').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const at = v => { const [i, p] = v.split(':').map(Number); return { g: all[i], ply: p }; };
  if (b.dataset.why) { whyOpen = whyOpen === b.dataset.why ? null : b.dataset.why; return drawRecap(); }
  if (b.dataset.line) { troubleOpen = troubleOpen === +b.dataset.line ? -1 : +b.dataset.line; return drawRecap(); }
  if (b.dataset.go) { const x = at(b.dataset.go); open(x.g, x.ply); go('review'); scrollTo(0, 0); }
  if (b.dataset.try) { const x = at(b.dataset.try); open(x.g, x.ply); go('review'); startRetry(x.ply); }
  if (b.id === 'dr') { const q = { list: drills, i: 0 }; open(q.list[0].g, q.list[0].ply); go('review'); startRetry(q.list[0].ply, q); }
  if (b.dataset.op) { picked = { side: b.dataset.op, name: b.dataset.name }; shown = PAGE; go('openings'); scrollTo(0, 0); }
};
/* ---------- Ask AI ---------- */
let talk = [], talkOf = null, thinking = false; const lines = [];
let big = false; const closeChat = () => { $('chat').hidden = true; big = false; document.documentElement.classList.remove('chatting'); };
const grow = on => { big = on; $('ch').textContent = on ? 'Board' : 'Expand'; $('ch').setAttribute('aria-label', on ? 'Show the board' : 'Expand chat'); placeChat(); };
// The move on the board now, whether from the game or from a line being tried.
function subject() {
  const m = line ? (line.i ? line.mv[line.i - 1] : line.at ? hist[line.at - 1] : null) : hist[ply - 1], inLine = line && line.i > 0, p = line && !line.i ? line.at : ply;
  const after = position(), before = m ? m.before : after, r = !inLine && p ? rated?.moves[p - 1] : null, o = m && book.get(key(m.after)), n = m && m.before.split(' ')[5] + (m.color === 'w' ? '. ' : '… ');
  return { san: m?.san, label: m ? n + m.san : 'the start', before, after, at: line ? line.at : ply, evalBefore: !inLine && p ? cur.a?.[p - 1] : null, evalAfter: !inLine ? cur.a?.[p] : null,
    rating: r && KINDS[r.k][0], info: { white: cur.w, black: cur.b, whiteElo: cur.we, blackElo: cur.be, result: cur.res, playerAsking: { w: 'White', b: 'Black' }[mine(cur)] || 'unknown', opening: o?.[2] || cur.on || 'none', openingIdea: note(o?.[2] || cur.on || '') || undefined, moveBy: m ? (m.color === 'w' ? 'White' : 'Black') : null,
      rating: r ? KINDS[r.k][0] : inLine ? 'none: this move was tried in analysis, not played in the game' : 'not reviewed yet', winChanceLost: r ? Math.round(r.loss) : undefined,
      ...(!inLine && p && cur.a?.[p - 1][4]?.length ? { engineTopMovesInstead: cur.a[p - 1][4].map(([u, s]) => ({ move: uciSan(before, u)?.san, evaluation: show(s).replace('−', '-'), ...(cur.a[p - 1][5]?.total ? { playedByPeople: pct(cur.a[p - 1][5].share[u] || 0) } : {}) })) } : {}),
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
  const has = !!store.get('gkey', ''); $('cs').hidden = !on; $('cm').hidden = $('cf').hidden = on; $('cd').hidden = !has; $('ck').value = ''; $('ck').placeholder = has ? 'Key saved. Paste a new one to replace it' : 'Paste your key'; $('ce').textContent = ''; $('cg').textContent = on && has ? 'Back' : 'Settings';
  if (!on) drawChat();
}
function openChat() { if (retry) to(retry.p); closeSheets(); if (talkOf !== cur) { talk = []; talkOf = cur; } $('chat').hidden = false; document.documentElement.classList.add('chatting'); grow(false); settings(!store.get('gkey', '')); chatTitle(); }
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
  try { const text = await ask({ key: store.get('gkey', ''), ctx: s, history, question: q, score, status }); mineTalk.push({ role: 'model', text, base }); }
  catch (e) { mineTalk.pop(); $('ci').value = q; note = { text: e.message, bad: true }; }
  thinking = false; if (talk === mineTalk) drawChat(note);
}
$('c-ai').onclick = openChat; $('ch').onclick = () => grow(!big); $('cx').onclick = closeChat; $('cp').onclick = () => step(-1); $('cn').onclick = () => step(1);
$('cg').onclick = () => { if ($('cs').hidden) settings(true); else if (store.get('gkey', '')) settings(false); };
$('cd').onclick = () => { store.set('gkey', ''); settings(true); $('ce').textContent = 'Key removed.'; };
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
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ view, id: cur?.id, ply }));
// Earlier versions kept one mixed list; work out which account each game belongs to.
function migrate() {
  all.sort(newest);
  const list = accounts(); if (player && !list.some(a => same(a, player))) list.unshift(player); let changed = false;
  for (const g of all) {
    if (g.own?.length) continue; changed = true; const site = /lichess/.test(g.link) ? 'lichess' : 'chess';
    let hit = list.filter(a => side(g, a.u) && a.site === site); if (!hit.length) hit = list.filter(a => side(g, a.u));
    if (!hit.length) { const u = [g.u, store.get('me', '')].find(x => side(g, x)); if (u) { list.push({ site, u }); hit = [list.at(-1)]; } else hit = [player || list[0] || { site, u: g.w }]; }
    if (!list.includes(hit[0])) list.push(hit[0]); g.own = hit.map(idOf); delete g.u;
  }
  store.set('accts', list); if (!player && list.length) { player = list[0]; store.set('acct', player); } if (changed) save();
}
async function start(d = {}) {
  await ready.catch(() => { $('sm').className = 'err'; $('sm').textContent = 'The opening list did not load. Refresh to try again.'; });
  all = store.get('games', []); migrate();
  if (player && all.length) { games = all.filter(g => g.own.includes(idOf(player))); if (games.length) open(games.find(g => g.id === d?.id) || games[0], d?.ply); go(cur ? d?.view || 'games' : 'games'); }
  else { await loadSample(); go(d?.view || 'games'); }
}
const begin = async d => { await start(d); await lichessReturn(); const got = openShared(); started = true; if (window.STANDALONE) autoStart(got === 'bad'); if (got === 'bad') badLink(); };
hot?.ready ? hot.ready(begin) : begin(hot?.data ?? {});
