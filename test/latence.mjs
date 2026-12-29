// Mesure le délai complet : clic envoyé → injecté → fenêtre redessinée → capturée → encodée → affichée.
import path from 'node:path';
import { sleep, run, until, page, finish } from './lib.mjs';
// Sous Windows : quelle fenêtre est sous le pointeur, et laquelle est active ?
let under = () => '';
if (process.platform === 'win32') {
  const { default: koffi } = await import('koffi'); const u = koffi.load('user32.dll'); koffi.struct('PT', { x: 'int32', y: 'int32' });
  const pos = u.func('bool __stdcall GetCursorPos(_Out_ PT *p)'), at = u.func('void * __stdcall WindowFromPoint(PT p)'), top = u.func('void * __stdcall GetAncestor(void *w, uint32 f)'), fg = u.func('void * __stdcall GetForegroundWindow()'), text = u.func('int __stdcall GetWindowTextW(void *w, _Out_ uint16 *s, int n)');
  u.func('bool __stdcall SetProcessDpiAwarenessContext(intptr_t c)')(-4);
  const name = w => { const b = new Uint16Array(80); const n = w ? text(w, b, 80) : 0; return String.fromCharCode(...b.slice(0, n)); };
  under = () => { const p = {}; pos(p); return `pointeur ${p.x},${p.y} sur « ${name(top(at(p), 2))} », active « ${name(fg())} »`; };
}
const med = a => a.sort((x, y) => x - y)[a.length >> 1];
try {
  const extra = process.env.FT ? ['--force-fieldtrials=' + process.env.FT] : [];
  run('A', 9401, ['.', ...extra]); run('B', 9402, ['.', ...extra]); run('T', 9403, [path.join(import.meta.dirname, 'target.cjs')]);
  const A = await page(9401, 'home.html'), B = await page(9402, 'home.html'), T = await page(9403, 'data:');
  const me = await until(() => A.js('api.invoke("state")'), 'état');
  await T.js(`document.body.innerHTML='<div id=c style="position:fixed;inset:0;background:#000"></div>';window.t=[];addEventListener('mousedown',()=>{t.push(Date.now());c.style.background=c.style.background.includes('255')?'rgb(0, 0, 0)':'rgb(255, 255, 255)'})`);
  await until(async () => !(await B.js(`api.invoke('connect',{id:'${me.id}',password:'${me.password}'})`)).error, 'connexion');
  const V = await page(9402, 'viewer.html');
  await until(() => V.js(`document.getElementById('cover').hidden && shown.length>0`), 'image');
  await V.js(`window.pick=l=>[...document.querySelectorAll('#screens button')].find(b=>b.textContent===l).click()`);
  const H = await page(9401, 'host.html');
  const g = await T.js(`({x:screenX+outerWidth/2,y:screenY+outerHeight/2+20})`);
  await V.js(`window.probe=async(g)=>{
    const s=screens.find(s=>g.x>=s.box.x&&g.x<s.box.x+s.box.width&&g.y>=s.box.y&&g.y<s.box.y+s.box.height);
    const x=(g.x-s.box.x)/s.box.width,y=(g.y-s.box.y)/s.box.height,v=document.querySelector('video[data-id="'+s.id+'"]');
    const cv=new OffscreenCanvas(1,1),q=cv.getContext('2d',{willReadFrequently:true});
    const lum=()=>{q.drawImage(v,(x+.03)*v.videoWidth,(y+.03)*v.videoHeight,1,1,0,0,1,1);return q.getImageData(0,0,1,1).data[0]};
    const out=[];
    for(let i=0;i<14;i++){
      const before=lum()>128,t=performance.now(),d=Date.now();
      say({t:'b',n:++seq,b:0,d:1,s:s.id,x,y});say({t:'b',n:++seq,b:0,d:0,s:s.id,x,y});
      const total=await new Promise(r=>{const f=()=>{if((lum()>128)!==before)return r(performance.now()-t);if(performance.now()-t>1000)return r(null);v.requestVideoFrameCallback(f)};v.requestVideoFrameCallback(f)});
      out.push({total,d});await new Promise(r=>setTimeout(r,150+Math.random()*120));
    }return out}`);
  const recv = () => V.js(`pc.getStats().then(s=>[...s.values()].filter(r=>r.type==='inbound-rtp'&&r.kind==='video').map(r=>({n:r.jitterBufferEmittedCount,j:r.jitterBufferDelay,dec:r.totalDecodeTime,nd:r.framesDecoded,p:r.totalProcessingDelay,drop:r.framesDropped})))`);
  const send = () => H.js(`(async()=>{const p=[...peers.values()][0];return [...(await p.pc.getStats()).values()].filter(r=>r.type==='outbound-rtp'&&r.kind==='video').map(r=>({n:r.framesEncoded,e:r.totalEncodeTime,s:r.totalPacketSendDelay,ps:r.packetsSent,b:r.bytesSent,impl:r.encoderImplementation}))})()`);
  for (const [name, btn] of [['écran 1 seul', '1'], ['tous les écrans', 'Tous']]) {
    await V.js(`pick('${btn}')`); await sleep(2500);
    const r0 = await recv(), s0 = await send(), t0 = Date.now();
    const n0 = await T.js('t.length'), run1 = V.js(`probe(${JSON.stringify(g)})`); await sleep(700); console.log('visé', JSON.stringify(g), under());
    const o = await run1, hits = (await T.js('t')).slice(n0);
    const bwe = await H.js(`(async()=>[...(await [...peers.values()][0].pc.getStats()).values()].find(r=>r.type==='candidate-pair'&&r.nominated)?.availableOutgoingBitrate/1e6)()`);
    const r1 = await recv(), s1 = await send(), sec = (Date.now() - t0) / 1000;
    console.log(`\n${name} : TOTAL médian ${Math.round(med(o.map(x => x.total ?? 1000)))} ms, max ${Math.round(Math.max(...o.map(x => x.total ?? 1000)))} ms ; clic → fenêtre ${med(hits.map((h, i) => h - o[i]?.d))} ms ; débit estimé ${bwe?.toFixed(1)} Mbit/s`);
    s1.forEach((s, i) => { const z = s0[i] || {}, r = r1[i] || {}, y = r0[i] || {}, f = (a, b, c, d) => (1000 * (a - (b || 0)) / Math.max(1, c - (d || 0))).toFixed(1);
      console.log(`  piste ${i} : ${((s.n - (z.n || 0)) / sec).toFixed(0)} i/s, encodage ${f(s.e, z.e, s.n, z.n)} ms, attente envoi ${f(s.s, z.s, s.ps, z.ps)} ms, tampon ${f(r.j, y.j, r.n, y.n)} ms, décodage ${f(r.dec, y.dec, r.nd, y.nd)} ms, ${((s.b - (z.b || 0)) * 8e-6 / sec).toFixed(1)} Mbit/s, ${s.impl}`); });
  }
} catch (e) { console.error('ÉCHEC', e); process.exitCode = 1; } finally { await finish(); }
