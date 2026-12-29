// Test réel : deux WeDO sur cette machine (npm run e2e). Déplace vraiment la souris !
// Variable WEDO_EXE : tester l'exécutable construit au lieu des sources.
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
const electron = createRequire(import.meta.url)('electron');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wedo-e2e-'));
const shots = process.env.SHOTS || tmp;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
function run(name, port, args) {
  const exe = process.env.WEDO_EXE && args[0] === '.' ? process.env.WEDO_EXE : electron;
  const p = spawn(exe, [...(exe === electron ? args : args.slice(1)), ...(process.env.E2E_ARGS?.split(' ') || []), `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(tmp, name)}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stderr.on('data', d => /DevTools listening/.test(d) || process.env.VERBOSE && console.log(`[${name}] ${d}`)); p.stdout.on('data', d => console.log(`[${name}] ${d}`));
  procs.push(p); return port;
}
async function until(fn, what, ms = 25000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(200); } throw new Error('délai dépassé : ' + what + ' ' + (last?.message || '')); }
async function page(port, match) {
  const t = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes(match)), match);
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); };
  const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++n; wait.set(id, m => (m.error ? j(new Error(m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { cmd, js: async s => { const r = await cmd('Runtime.evaluate', { expression: s, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
    shot: async f => fs.writeFileSync(path.join(shots, f), Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64')) };
}
try {
  run('A', 9401, ['.']); run('B', 9402, ['.']); run('T', 9403, [path.join(import.meta.dirname, 'target.cjs')]);
  const A = await page(9401, 'home.html'), B = await page(9402, 'home.html'), T = await page(9403, 'data:');
  const me = await until(() => A.js('api.invoke("state")'), 'état');
  await until(async () => (await A.js('api.invoke("state")')).online, 'serveurs de mise en relation');
  await A.shot('accueil.png');
  assert.equal((await B.js(`api.invoke('connect',{id:'${me.id}',password:'mauvais'})`)).error, 'password');
  const t0 = Date.now();
  await B.js(`document.getElementById('id').value='${me.id}';document.getElementById('pw').value='${me.password}';document.getElementById('form').requestSubmit()`);
  const V = await page(9402, 'viewer.html');
  await until(() => V.js(`document.getElementById('cover').hidden && !!document.querySelector('video:not([hidden])')`), 'image');
  console.log('image reçue en', Date.now() - t0, 'ms');
  await V.cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
  const stats = () => V.js(`pc.getStats().then(s=>{const a=[...s.values()],v=a.filter(r=>r.type==='inbound-rtp'&&r.kind==='video').sort((x,y)=>(y.framesPerSecond||0)-(x.framesPerSecond||0))[0],p=a.find(r=>r.type==='candidate-pair'&&r.nominated);return {taille:v.frameWidth+'x'+v.frameHeight,ips:v.framesPerSecond,codec:a.find(r=>r.id===v.codecId)?.mimeType,decodeur:v.decoderImplementation,gpu:v.powerEfficientDecoder,rtt:p.currentRoundTripTime,son:a.some(r=>r.type==='inbound-rtp'&&r.kind==='audio')}})`);
  const count = await V.js(`screens.length`);
  console.log('écrans :', count);
  for (let i = count - 1; i >= 0; i--) {
    await V.js(`document.querySelectorAll('#screens button')[${i}].click()`);
    await until(() => V.js(`document.querySelectorAll('#screens button')[${i}].getAttribute('aria-pressed')==='true'`), 'écran ' + (i + 1));
    await sleep(2500); console.log('écran', i + 1, JSON.stringify(await stats()), await V.js(`document.querySelectorAll('#screens button')[${i}].title`)); await V.shot(`ecran${i + 1}.png`);
  }
  if (process.env.FPS_ONLY) { for (let i = 0; i < 5; i++) { await V.js(`document.querySelectorAll('#screens button')[1].click()`); await sleep(2500); console.log(JSON.stringify(await stats())); } throw 'fin de mesure'; }
  const pick = async (label, want) => {
    await V.js(`[...document.querySelectorAll('#screens button')].find(b=>b.textContent==='${label}').click()`);
    if (want) await until(() => V.js(`shown.map(s=>screens.find(x=>x.id===s.id).n).sort().join()==='${want}' && [...document.querySelectorAll('video:not([hidden])')].length===${want.split(',').length} && [...document.querySelectorAll('video:not([hidden])')].every(v=>v.videoWidth/v.videoHeight-v.clientWidth/v.clientHeight<.02)`), 'écrans ' + want);
  };
  if (count > 2) {
    await pick('Tous', '1,2,3'); await sleep(2500);
    console.log('tous :', JSON.stringify(await V.js(`pc.getStats().then(s=>[...s.values()].filter(r=>r.type==='inbound-rtp'&&r.kind==='video').map(r=>r.frameWidth+'x'+r.frameHeight+' '+(r.framesPerSecond||0)+' i/s'))`))); await V.shot('tous.png');
    await pick('+'); await pick('2', '1,3'); await sleep(800); await V.shot('un-et-trois.png'); await pick('+');
    await pick('2', '2'); await pick('Tous', '1,2,3'); console.log('plusieurs écrans : bon');
  }
  const H = await page(9401, 'host.html');
  const enc = () => H.js(`(async()=>{const p=[...peers.values()][0];const s=[...(await p.pc.getStats()).values()].find(r=>r.type==='outbound-rtp'&&r.kind==='video');const m=[...(await p.pc.getStats()).values()].find(r=>r.type==='media-source'&&r.kind==='video');return {source:m.framesPerSecond,enc:s.encoderImplementation,gpu:s.powerEfficientEncoder,ips:s.framesPerSecond,limite:s.qualityLimitationReason,ms:(1000*s.totalEncodeTime/s.framesEncoded).toFixed(1),t:s.frameWidth+'x'+s.frameHeight}})()`);
  console.log('encodeur', JSON.stringify(await enc()));

  // souris et clavier : l'écran 1 est affiché, la fenêtre témoin y est posée
  const g = await T.js(`({x:screenX+(outerWidth-innerWidth)/2,y:screenY+outerHeight-innerHeight-(outerWidth-innerWidth)/2})`);
  const box = await V.js('screens[0].box');
  const to = (cx, cy) => V.js(`(()=>{const r=document.querySelector('video[data-id="'+screens[0].id+'"]').getBoundingClientRect();return {x:r.left+${(g.x + cx - box.x) / box.width}*r.width,y:r.top+${(g.y + cy - box.y) / box.height}*r.height}})()`);
  const mouse = async (type, p, o = {}) => V.cmd('Input.dispatchMouseEvent', { type, ...p, ...o });
  const p = await to(150, 100);
  await mouse('mouseMoved', p); console.log('visé', JSON.stringify({ g, box, p }));
  await sleep(300);
  if (process.platform === 'linux') { try { console.log('pointeur', execSync('xdotool getmouselocation; xdotool getactivewindow getwindowname; wmctrl -lG').toString()); } catch (e) { console.log(e.message); } }
  // Premier clic : la fenêtre témoin prend le focus à WeDO (même machine), on laisse passer ce changement.
  for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, p, { button: 'left', clickCount: 1 });
  await until(() => T.js(`document.hasFocus()&&log.some(l=>l[0]==='mouseup')`), 'premier clic', 5000); await sleep(700);
  for (const n of [1, 2]) { await mouse('mousePressed', p, { button: 'left', clickCount: n }); await mouse('mouseReleased', p, { button: 'left', clickCount: n }); }
  await until(() => T.js(`document.hasFocus()&&log.some(l=>l[0]==='dblclick')`), 'double-clic dans la fenêtre témoin', 5000);
  await mouse('mouseWheel', p, { deltaX: 0, deltaY: 200 });
  assert.ok(await T.js('document.hasFocus()'));
  const press = async (code, key, vk) => { for (const type of ['rawKeyDown', 'keyUp']) await V.cmd('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: vk }); };
  await press('KeyG', 'g', 71); await V.cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'ShiftLeft', key: 'Shift' }); await press('KeyH', 'H', 72); await V.cmd('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' }); await press('ArrowLeft', 'ArrowLeft', 37); await press('Digit1', '1', 49);
  await sleep(500);
  const log = await T.js('log'); console.log('témoin', JSON.stringify(log), 'texte :', await T.js('t.value'));
  const hit = log.find(l => l[0] === 'mousedown'); assert.ok(Math.abs(hit[2] - 150) <= 3 && Math.abs(hit[3] - 100) <= 3, 'précision du clic');
  assert.match(await T.js('t.value'), /^g.H$/); assert.ok(log.some(l => l[0] === 'wheel' && l[5] > 0));

  // fichiers
  const src = path.join(tmp, 'dossier'), dst = path.join(tmp, 'recu'); fs.mkdirSync(src); fs.mkdirSync(dst);
  const data = Buffer.alloc(150e6, Buffer.from(Array.from({ length: 997 }, (_, i) => i & 255))); fs.writeFileSync(path.join(src, 'gros.bin'), data); fs.writeFileSync(path.join(src, 'été.txt'), 'ok');
  await V.js(`window.ends=[];api.on('progress',p=>p.end&&ends.push(p))`);
  for (const [i, dir] of ['up', 'down'].entries()) {
    const s = Date.now(); await V.js(`api.invoke('transfer','${dir}',[${JSON.stringify(src)}],${JSON.stringify(dst)})`);
    const e = await until(() => V.js(`ends[${i}]`), 'transfert ' + dir, 60000); assert.equal(e.error, null);
    const out = path.join(dst, i ? 'dossier (2)' : 'dossier'); assert.ok(data.equals(fs.readFileSync(path.join(out, 'gros.bin')))); assert.ok(fs.existsSync(path.join(out, 'été.txt')));
    console.log('transfert', dir, Math.round(150e3 / (Date.now() - s)), 'Mo/s');
  }
  await V.js(`document.getElementById('filesbtn').click()`); await until(() => V.js(`document.querySelectorAll('#remote .file').length>0||!!document.querySelector('#remote .empty')`), 'panneau');
  for (const s of ['local', 'remote']) await V.js(`Files.${s}.go(${JSON.stringify(dst)})`);
  await sleep(500); await V.shot('fichiers.png'); await V.js(`document.getElementById('filesbtn').click()`);

  const X = await page(9401, 'banner.html'); await X.shot('bandeau.png');
  await B.js('refresh()'); await sleep(300); await B.shot('accueil2.png');
  X.js(`document.getElementById('stop').click()`).catch(() => {}); // sans attendre : le bandeau se ferme aussitôt
  await until(() => V.js(`!document.getElementById('cover').hidden && !document.getElementById('retry').hidden`), 'arrêt par le contrôlé');
  await V.js(`document.getElementById('retry').click()`); await until(() => V.js(`document.getElementById('cover').hidden`), 'reconnexion');
  console.log('TOUT EST BON');
} catch (e) {
  console.error('ÉCHEC', e); process.exitCode = 1;
  const look = async (port, match, code) => { try { console.log(match, JSON.stringify(await Promise.race([page(port, match).then(p => p.js(code)), sleep(4000).then(() => 'pas de réponse')]))); } catch (x) { console.log(match, String(x)); } };
  if (!process.env.FPS_ONLY) await Promise.all([
    look(9402, 'viewer.html', `({message:document.getElementById('msg').textContent,etat:pc?.connectionState,ecrans:screens,montres:shown,videos:[...document.querySelectorAll('video')].map(v=>v.videoWidth+'x'+v.videoHeight)})`),
    look(9401, 'host.html', `(async()=>{const o={pairs:[...peers.values()].map(p=>({etat:p.pc.connectionState,pistes:p.slots.map(s=>s.track?.readyState+' '+s.track?.muted)}))};try{o.source=await api.invoke('source','');o.capture=(await capture('',false)).getVideoTracks()[0].getSettings()}catch(e){o.erreur=e.name+' '+e.message}return o})()`),
    look(9403, 'data:', `({journal:log,focus:document.hasFocus(),x:screenX,y:screenY,ow:outerWidth,oh:outerHeight,iw:innerWidth,ih:innerHeight})`),
    look(9401, 'home.html', `api.invoke('state').then(s=>({mac:s.mac,wayland:s.wayland,controle:s.guests}))`)
  ]);
}
finally { for (const p of procs) p.kill(); await sleep(1500); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); process.exit(); }
