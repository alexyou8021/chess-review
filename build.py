import subprocess,json,base64,re
js=subprocess.run(['npx','--yes','esbuild','src/app.js','--bundle','--format=esm','--charset=utf8'],capture_output=True,text=True,check=True).stdout
h=open('src/index.html').read()
h=re.sub(r'<meta name="claude:search"[^>]*>\n','',h)
h=h.replace('<link rel="stylesheet" href="pieces.css">','<style>'+open('src/pieces.css').read()+'</style>')
E={n:open('src/'+n).read() for n in('openings.json','samples.json','stockfish.js')}
E['stockfish.wasm']=base64.b64encode(open('src/stockfish.wasm','rb').read()).decode()
esc=lambda s:s.replace('</','<\\/').replace('<!--','<\\!--')
shim='window.STANDALONE=true;{const E='+esc(json.dumps(E,ensure_ascii=False))+""";const real=window.fetch.bind(window);
window.fetch=(u,o)=>{if(!(u in E))return real(u,o);const v=E[u];return Promise.resolve(new Response(u.endsWith('.wasm')?Uint8Array.from(atob(v),c=>c.charCodeAt(0)):v))}}"""
assert '</script' not in js
h=h.replace('<script type="module" src="app.js"></script>','<!-- Includes Stockfish.js 19 (GPLv3), https://github.com/nmrugg/stockfish.js -->\n<script>'+shim+'</script>\n<script type="module">'+js+'</script>')
open('index.html','w').write(h);print(len(h))
