const $ = id => document.getElementById(id);
const view = $('view');
const videos = new Map(); // piste (mid) → élément vidéo
let screens = [], shown = [], wanted = null, multi = false;
if (api.platform === 'darwin') document.body.classList.add('mac');
let pc, ctl, move, chan, seq = 0, early = [], tries = 0, gen = 0, mode = 'fluide', statsTimer, gone = false;

async function begin() {
  const g = ++gen;
  early = []; gone = false;
  const info = await api.invoke('viewer-start');
  $('name').textContent = info.name;
  const my = pc = new RTCPeerConnection({ iceServers: info.ice, bundlePolicy: 'max-bundle' });
  my.onicecandidate = e => e.candidate && api.send('viewer-signal', { t: 'ice', c: e.candidate.toJSON() });
  my.ontrack = e => {
    e.receiver.jitterBufferTarget = 0; // latence minimale
    const stream = new MediaStream([e.track]); // son et images séparés : aucun n'attend l'autre
    if (e.track.kind === 'audio') { $('sound').srcObject = stream; return; }
    const v = document.createElement('video');
    v.autoplay = v.muted = v.playsInline = true; v.hidden = true;
    v.srcObject = stream;
    v.onresize = v.onplaying = () => { if (pc && v.videoWidth) $('cover').hidden = true; };
    videos.set(e.transceiver.mid, v); view.append(v);
    layout();
  };
  my.ondatachannel = ({ channel: c }) => {
    if (c.label === 'ctl') { ctl = c; c.onmessage = e => onControl(JSON.parse(e.data)); c.onclose = () => g === gen && lost(); say({ t: 'mode', mode }); }
    if (c.label === 'move') move = c;
    if (c.label === 'files') { chan = c; c.binaryType = 'arraybuffer'; c.onmessage = e => api.send('viewer-files', typeof e.data === 'string' ? e.data : new Uint8Array(e.data)); }
  };
  my.onconnectionstatechange = () => {
    if (g !== gen) return;
    if (my.connectionState === 'connected') { tries = 0; api.send('viewer-up'); }
    if (my.connectionState === 'failed') lost();
  };
  setTimeout(() => { if (g === gen && my.connectionState !== 'connected') lost(); }, 30000);
}

const say = o => ctl?.readyState === 'open' && ctl.send(JSON.stringify(o));

async function answerTo(offer) {
  await pc.setRemoteDescription(offer);
  const answer = await pc.createAnswer();
  answer.sdp = answer.sdp.replace(/^a=fmtp:\d+ .*profile-level-id.*$/gm, '$&;x-google-start-bitrate=8000');
  await pc.setLocalDescription(answer);
  return pc.localDescription.toJSON();
}

api.on('signal', async m => {
  if (m.t === 'sdp') {
    api.send('viewer-signal', { t: 'sdp', d: await answerTo(m.d) });
    for (const c of early.splice(0)) pc.addIceCandidate(c).catch(() => {});
  } else if (m.t === 'ice') pc?.remoteDescription ? pc.addIceCandidate(m.c).catch(() => {}) : early.push(m.c);
  else if (m.t === 'bye') { gone = true; lost(); }
  else if (m.t === 'error') { gone = true; lost("L'écran distant n'a pas pu être capturé. Sur Mac, autorisez l'enregistrement de l'écran."); }
});

async function lost(text) {
  if (!pc) return;
  gen++; pc.close(); pc = ctl = move = chan = null; shown = [];
  videos.forEach(v => v.remove()); videos.clear();
  $('ping').textContent = '';
  if (gone) return cover(text || "L'ordinateur distant a mis fin à la connexion.", true);
  if (tries++ >= 3) return cover("Connexion impossible. Si les deux ordinateurs sont sur des réseaux différents, l'un d'eux bloque peut-être les connexions directes : ajoutez un relais dans les réglages.", true);
  cover('Connexion perdue, nouvelle tentative…');
  retry();
}
async function retry() {
  const r = await api.invoke('viewer-retry');
  if (r.ok) return begin();
  if (r.error === 'password' || r.error === 'locked') return cover('Le mot de passe a changé. Fermez cette fenêtre et reconnectez-vous.', true);
  if (tries++ < 3) return setTimeout(retry, 2000);
  cover("L'ordinateur distant ne répond plus.", true);
}
function cover(text, again) { $('cover').hidden = false; $('msg').textContent = text; $('retry').hidden = !again; }
$('retry').onclick = () => { tries = 0; cover('Connexion…'); retry(); };

// ---------- Écrans ----------
function onControl(m) {
  if (m.t === 'clip') return api.send('viewer-clip', m.text);
  if (m.t === 'bye') { gone = true; return lost(); }
  if (m.t === 'sdp') return answerTo(m.d).then(d => say({ t: 'sdp', d }));
  if (m.t === 'cur') { view.style.cursor = SHAPES.has(m.c) ? m.c : 'default'; return; }
  if (m.t !== 'screens') return;
  const first = !shown.length;
  screens = m.list; shown = m.shown;
  if (first && wanted && wanted.join() !== shown.map(s => s.id).join()) say({ t: 'show', ids: wanted }); // après une reconnexion
  buttons(); layout();
}

const SHAPES = new Set(['none', 'default', 'text', 'wait', 'crosshair', 'nwse-resize', 'nesw-resize', 'ew-resize', 'ns-resize', 'move', 'not-allowed', 'pointer', 'progress', 'help']);
function ask(ids) { release(); wanted = ids; say({ t: 'show', ids }); }

function buttons() {
  const on = new Set(shown.map(s => s.id)), all = on.size === screens.length;
  const make = (text, title, pressed, fn) => {
    const b = document.createElement('button');
    b.textContent = text; b.title = title; b.setAttribute('aria-pressed', pressed);
    b.onclick = () => { b.blur(); fn(b); };
    return b;
  };
  const list = screens.map(s => make(s.n, `Écran ${s.n} : ${s.w} × ${s.h}${s.main ? ' (principal)' : ''}`, on.has(s.id), b => {
    let ids = [s.id];
    if (multi) { ids = on.has(s.id) ? [...on].filter(i => i !== s.id) : [...on, s.id]; if (!ids.length) return; }
    b.classList.add('wait'); ask(ids);
  }));
  if (screens.length > 1) list.push(make('Tous', 'Afficher tous les écrans en même temps', all, b => { b.classList.add('wait'); ask(screens.map(s => s.id)); }));
  if (screens.length > 2) list.push(make('+', 'Choisir plusieurs écrans : activez, puis cliquez sur chaque écran à ajouter ou retirer', multi, () => { multi = !multi; buttons(); }));
  $('screens').replaceChildren(...list);
}

// Dispose les écrans affichés comme sur le bureau distant, sans les trous des écrans masqués.
function layout() {
  const items = shown.map(({ id, mid }) => ({ v: videos.get(mid), id, box: screens.find(s => s.id === id)?.box })).filter(i => i.v && i.box);
  for (const v of videos.values()) if (!items.some(i => i.v === v)) v.hidden = true;
  if (!items.length) return;
  const squeeze = (pos, len) => { // position → position sans les zones vides
    const spans = items.map(i => [i.box[pos], i.box[pos] + i.box[len]]).sort((a, b) => a[0] - b[0]);
    let end = spans[0][0], gap = end; const cuts = [];
    for (const [a, b] of spans) { if (a > end) gap += a - end; cuts.push([a, gap]); end = Math.max(end, b); }
    return { at: x => x - cuts.findLast(c => c[0] <= x)[1], size: end - gap };
  };
  const X = squeeze('x', 'width'), Y = squeeze('y', 'height');
  const k = Math.min(view.clientWidth / X.size, view.clientHeight / Y.size);
  const ox = (view.clientWidth - X.size * k) / 2, oy = (view.clientHeight - Y.size * k) / 2;
  const pad = items.length > 1 ? 1 : 0;
  for (const { v, id, box } of items) {
    v.dataset.id = id; v.hidden = false;
    Object.assign(v.style, { left: ox + X.at(box.x) * k + pad + 'px', top: oy + Y.at(box.y) * k + pad + 'px', width: box.width * k - 2 * pad + 'px', height: box.height * k - 2 * pad + 'px' });
  }
}
new ResizeObserver(layout).observe(view);

// ---------- Souris ----------
const down = new Set();
let pending = null;
const free = () => !$('panel').hidden || !$('cover').hidden || !shown.length;
let lastVideo = null;
function where(e) { // un glisser peut passer d'un écran à l'autre
  if (e.target.tagName === 'VIDEO') lastVideo = e.target;
  const r = lastVideo.getBoundingClientRect(), n = v => Math.min(1, Math.max(0, v));
  return { s: lastVideo.dataset.id, x: n((e.clientX - r.left) / r.width), y: n((e.clientY - r.top) / r.height) };
}
addEventListener('mousemove', e => {
  if (document.fullscreenElement) $('bar').classList.toggle('show', !down.size && (e.clientY <= 1 || ($('bar').classList.contains('show') && e.clientY < 56)));
  if (free() || (e.target.tagName !== 'VIDEO' && !down.size)) return;
  pending = JSON.stringify({ t: 'm', n: ++seq, ...where(e) });
  if (move?.readyState === 'open') { move.send(pending); pending = null; }
});
view.addEventListener('mousedown', e => {
  e.preventDefault();
  if (document.activeElement !== document.body) document.activeElement?.blur();
  if (free() || e.target.tagName !== 'VIDEO') return;
  down.add(e.button); say({ t: 'b', n: ++seq, b: e.button, d: 1, ...where(e) });
});
addEventListener('mouseup', e => { if (down.delete(e.button)) { e.preventDefault(); say({ t: 'b', n: ++seq, b: e.button, d: 0, ...where(e) }); } });
addEventListener('contextmenu', e => e.preventDefault());
view.addEventListener('wheel', e => {
  e.preventDefault();
  if (free()) return;
  const k = e.deltaMode === 1 ? 33.3 : e.deltaMode === 2 ? 800 : 1;
  say({ t: 'w', x: e.deltaX * k, y: e.deltaY * k });
}, { passive: false });

// ---------- Clavier ----------
const keys = new Map();
const key = (c, d, r) => say({ t: 'k', c, d, ...(r ? { r: 1 } : {}) });
const typing = e => free() || /^(INPUT|SELECT)$/.test(e.target.tagName);
addEventListener('keydown', e => {
  if (typing(e)) return;
  e.preventDefault(); e.stopPropagation();
  // AltGr sous Windows arrive précédé d'un faux Ctrl gauche : on l'enlève.
  if (e.code === 'AltRight' && e.key === 'AltGraph' && keys.has('ControlLeft') && e.timeStamp - keys.get('ControlLeft') < 10) { keys.delete('ControlLeft'); key('ControlLeft', 0); }
  if (!e.code) return;
  if (!keys.has(e.code)) keys.set(e.code, e.timeStamp);
  key(e.code, 1, e.repeat);
}, true);
addEventListener('keyup', e => {
  if (e.code === 'PrintScreen' && !free()) key(e.code, 1); // Windows n'annonce que le relâchement
  else if (!keys.has(e.code)) return;
  e.preventDefault();
  keys.delete(e.code); key(e.code, 0);
  if (api.platform === 'darwin' && e.code.startsWith('Meta')) release(); // macOS oublie les relâchements pendant Cmd
}, true);
function release() { keys.clear(); down.clear(); say({ t: 'up' }); }
addEventListener('blur', release);
api.on('blur', release);

// ---------- Barre ----------
$('quit').onclick = () => api.send('viewer-close');
$('mode').onclick = e => { mode = mode === 'fluide' ? 'net' : 'fluide'; $('mode').textContent = mode === 'fluide' ? 'Fluide' : 'Net'; say({ t: 'mode', mode }); e.target.blur(); };
$('full').onclick = async e => {
  e.target.blur();
  if (document.fullscreenElement) return document.exitFullscreen();
  await document.documentElement.requestFullscreen();
  navigator.keyboard?.lock?.().catch(() => {}); // Alt+Tab, touche Windows… vont à l'autre ordinateur
};
document.onfullscreenchange = () => {
  const f = !!document.fullscreenElement;
  document.body.classList.toggle('full', f);
  $('full').textContent = f ? 'Réduire' : 'Plein écran';
  $('bar').classList.toggle('show', f);
  if (f) setTimeout(() => $('bar').classList.remove('show'), 2500);
};
$('filesbtn').onclick = e => { e.target.blur(); release(); const open = $('panel').hidden; $('panel').hidden = !open; $('filesbtn').setAttribute('aria-pressed', open); if (open) Files.open(); };

// ---------- Fichiers ----------
api.on('files', d => { if (chan?.readyState === 'open') chan.send(d); });
api.on('clip', text => say({ t: 'clip', text }));
let dragTimer;
addEventListener('dragover', e => {
  e.preventDefault();
  if (!$('cover').hidden || !e.dataTransfer.types.includes('Files')) return;
  if ($('panel').hidden) $('drop').hidden = false;
  clearTimeout(dragTimer); dragTimer = setTimeout(() => { $('drop').hidden = true; }, 200);
});
addEventListener('drop', e => {
  e.preventDefault(); $('drop').hidden = true;
  const paths = [...e.dataTransfer.files].map(api.pathOf).filter(Boolean);
  if (paths.length && $('cover').hidden) api.invoke('transfer', 'up', paths, $('panel').hidden ? null : Files.remote.dir);
});

// ---------- Qualité de la liaison ----------
setInterval(async () => {
  if (pc?.connectionState !== 'connected') return;
  const s = [...(await pc.getStats()).values()];
  const pair = s.find(r => r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded');
  const fps = Math.max(0, ...s.filter(r => r.type === 'inbound-rtp' && r.kind === 'video').map(r => r.framesPerSecond || 0));
  if (pair) $('ping').textContent = `${Math.max(1, Math.round(pair.currentRoundTripTime * 1000))} ms, ${Math.round(fps)} i/s`;
}, 1000);
begin();
