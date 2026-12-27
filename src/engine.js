// Runs Stockfish in web workers. Scores come back from White's point of view;
// a mate in n is stored as +/-(100000 - n).
const CDN = 'https://cdn.jsdelivr.net/npm/stockfish@19.0.2/bin/stockfish-19-asm.js';
let files;
const load = () => files ??= Promise.all([
  fetch('stockfish.js').then(r => { if (!r.ok) throw Error('engine'); return r.text(); }),
  fetch('stockfish.wasm').then(r => { if (!r.ok) throw Error('engine'); return r.arrayBuffer(); })]);

function boot(url, wasm) {
  return new Promise((ok, no) => {
    const w = new Worker(url), t = setTimeout(() => fail(Error('engine timed out')), 25000);
    const fail = e => { clearTimeout(t); w.terminate(); no(e); };
    w.onerror = e => { e.preventDefault?.(); fail(Error(e.message || 'engine failed')); };
    w.onmessage = e => { if (e.data === 'uciok') { clearTimeout(t); w.onerror = null; ok(w); } };
    if (wasm) w.postMessage({ wasmBytes: wasm });
    w.postMessage('uci');
  });
}
const blob = s => URL.createObjectURL(new Blob([s], { type: 'text/javascript' }));

async function make() {
  try {
    const [js, wasm] = await load();
    // Hand the wasm bytes to the worker, since a blob worker can't fetch by relative path.
    const pre = `const _w=new Promise(r=>addEventListener('message',e=>{if(e.data&&e.data.wasmBytes){e.stopImmediatePropagation();r(e.data.wasmBytes)}}));
self.fetch=()=>_w.then(b=>new Response(b,{headers:{'Content-Type':'application/wasm'}}));\n`;
    return { w: await boot(blob(pre + js), wasm), slow: 1 };
  } catch (e) {
    console.warn('WebAssembly engine unavailable, using the slower one', e);
    return { w: await boot(blob(`importScripts(${JSON.stringify(CDN)})`)), slow: .3 };
  }
}

const queue = [], pool = [];
const size = (navigator.hardwareConcurrency || 2) >= 6 ? 2 : 1;
let starting = 0, lastErr;

// Lines from an unfinished round can repeat a move or be out of order, so use the deepest round that has every line.
function finished(depths, black) {
  const rounds = depths.filter(Boolean).map(r => r.filter(Boolean)).filter(r => new Set(r.map(l => l.pv[0])).size === r.length), most = Math.max(0, ...rounds.map(r => r.length));
  const best = rounds.filter(r => r.length === most).at(-1) || []; return black ? best.sort((a, b) => a.s - b.s) : best.sort((a, b) => b.s - a.s);
}
function run(e, job) {
  e.busy = true;
  const depths = [], black = job.fen.split(' ')[1] === 'b';
  e.w.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    if (data.startsWith('info') && data.includes(' pv ')) {
      const k = +(/multipv (\d+)/.exec(data)?.[1] || 1) - 1, d = +/ depth (\d+)/.exec(data)?.[1] || 0, m = /score (cp|mate) (-?\d+)/.exec(data);
      if (!m || /upperbound|lowerbound/.test(data)) return;
      let s = +m[2]; if (m[1] === 'mate') s = s > 0 ? 100000 - s : -100000 - s;
      (depths[d] ??= [])[k] ??= { s: black ? -s : s, pv: data.split(' pv ')[1].trim().split(' ') };
    } else if (data.startsWith('bestmove')) { e.busy = false; job.ok(finished(depths, black)); pump(); }
  };
  e.w.postMessage('position fen ' + job.fen);
  e.w.postMessage('go nodes ' + Math.round(job.nodes * e.slow));
}
function pump() {
  for (const e of pool) if (!e.busy && queue.length) run(e, queue.shift());
  if (queue.length && pool.length + starting < size) {
    starting++;
    make().then(e => {
      starting--; e.w.postMessage('setoption name MultiPV value 3'); e.w.postMessage('setoption name Hash value 16');
      pool.push(e); pump();
    }, err => { starting--; lastErr = err; if (!pool.length && !starting) queue.splice(0).forEach(j => j.no(err)); });
    if (queue.length > 1) pump();
  }
}
export const analyse = (fen, nodes, first) => new Promise((ok, no) => { queue[first ? 'unshift' : 'push']({ fen, nodes, ok, no }); pump(); });
export const clearQueue = () => queue.splice(0).forEach(j => j.no(Error('stopped')));
