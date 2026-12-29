// Fenêtre invisible de l'ordinateur contrôlé : capture l'écran et l'envoie en direct.
const peers = new Map();

async function capture(displayId, withAudio) {
  const id = await api.invoke('source', displayId);
  // 120 demandés : à 60, la capture tombe à une image sur deux (décalage avec l'écran). L'encodeur limite à 60.
  const video = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 7680, maxHeight: 4320, maxFrameRate: 120 } };
  if (withAudio && api.platform === 'win32') try { // le son n'est disponible que sous Windows
    return await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video });
  } catch { /* pas de sortie audio */ }
  return navigator.mediaDevices.getUserMedia({ audio: false, video });
}

const MODES = {
  fluide: { hint: 'motion', fps: 60, keep: 'maintain-framerate', rate: 30e6 },
  net: { hint: 'detail', fps: 30, keep: 'maintain-resolution', rate: 40e6 }
};

api.on('peer', async (sid, { ice, screens, platform, name }) => {
  const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: 'max-bundle' });
  const p = { sid, pc, screens, mode: 'fluide', slots: [], early: [], switching: Promise.resolve() };
  peers.set(sid, p);
  pc.onicecandidate = e => e.candidate && api.send('host-signal', sid, { t: 'ice', c: e.candidate.toJSON() });
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected' && !p.up) { p.up = true; api.send('host-up', sid); }
    if (pc.connectionState === 'failed') api.send('host-down', sid);
  };

  p.ctl = pc.createDataChannel('ctl');
  p.move = pc.createDataChannel('move', { ordered: false, maxRetransmits: 0 });
  p.files = pc.createDataChannel('files', { priority: 'low' });
  p.files.binaryType = 'arraybuffer';
  p.ctl.onopen = () => sendScreens(p);
  p.ctl.onclose = () => peers.has(sid) && api.send('host-down', sid);
  p.ctl.onmessage = e => control(p, JSON.parse(e.data));
  p.move.onmessage = e => api.send('host-input', sid, JSON.parse(e.data));
  p.files.onmessage = e => api.send('host-files', sid, typeof e.data === 'string' ? e.data : new Uint8Array(e.data));

  try {
    const id = mainOf(screens);
    const stream = await capture(id, true);
    if (!peers.has(sid)) return stream.getTracks().forEach(t => t.stop());
    addSlot(p, id, stream.getVideoTracks()[0]);
    p.audio = stream.getAudioTracks()[0];
    if (p.audio) pc.addTransceiver(p.audio, { direction: 'sendonly' });
  } catch (e) {
    api.send('host-signal', sid, { t: 'error', why: 'capture', detail: String(e.message) });
    return;
  }
  await pc.setLocalDescription(await pc.createOffer());
  api.send('host-signal', sid, { t: 'sdp', d: pc.localDescription.toJSON() });
});

const mainOf = list => (list.find(s => s.main) || list[0]).id;

// Un « slot » = une piste vidéo. Il est réutilisé quand on change d'écran.
function addSlot(p, id, track) {
  const tx = p.pc.addTransceiver(track, { direction: 'sendonly' });
  preferCodecs(tx);
  p.slots.push({ id, track, tx });
}

function preferCodecs(tx) { // H.264 passe par la carte graphique
  const caps = RTCRtpSender.getCapabilities('video')?.codecs || [];
  const rank = c => (/h264/i.test(c.mimeType) ? 0 : /vp8/i.test(c.mimeType) ? 1 : 2);
  try { tx.setCodecPreferences([...caps].sort((a, b) => rank(a) - rank(b))); } catch { /* ordre par défaut */ }
}

async function tune(p) {
  const m = MODES[p.mode];
  for (const { track, tx: { sender } } of p.slots) {
    if (!track) continue;
    track.contentHint = m.hint;
    const params = sender.getParameters();
    if (!params.encodings?.length) continue;
    params.degradationPreference = m.keep;
    Object.assign(params.encodings[0], { maxBitrate: m.rate, maxFramerate: m.fps, priority: 'high', networkPriority: 'high' });
    await sender.setParameters(params).catch(e => console.warn(e));
  }
}

const say = (p, o) => p.ctl?.readyState === 'open' && p.ctl.send(JSON.stringify(o));
let cursor = 'default';
const sendCursor = p => say(p, { t: 'cur', c: cursor });
api.on('cursor', c => { cursor = c; peers.forEach(sendCursor); });

const sendScreens = p => { sendCursor(p); say(p, { t: 'screens', list: p.screens, shown: p.slots.filter(s => s.track).map(s => ({ id: s.id, mid: s.tx.mid })) }); };

// Affiche exactement ces écrans (un ou plusieurs).
function show(p, ids) {
  p.switching = p.switching.then(async () => {
    const want = p.screens.map(s => s.id).filter(id => ids.includes(id));
    if (!want.length) want.push(mainOf(p.screens));
    const has = id => p.slots.some(s => s.track && s.id === id);
    const spare = p.slots.filter(s => !s.track || !want.includes(s.id));
    const before = p.slots.length;
    for (const id of want.filter(id => !has(id))) {
      const track = (await capture(id, false)).getVideoTracks()[0];
      if (!peers.has(p.sid)) return track.stop();
      const slot = spare.shift();
      if (!slot) { addSlot(p, id, track); continue; }
      await slot.tx.sender.replaceTrack(track);
      slot.track?.stop();
      Object.assign(slot, { id, track });
    }
    for (const slot of spare) if (slot.track) { await slot.tx.sender.replaceTrack(null); slot.track.stop(); slot.track = null; }
    if (p.slots.length > before) await renegotiate(p);
    await tune(p);
  }).catch(e => console.error(e)).then(() => { if (peers.has(p.sid)) sendScreens(p); });
}

async function renegotiate(p) { // par le canal direct, donc immédiat
  await p.pc.setLocalDescription(await p.pc.createOffer());
  const answer = await new Promise((ok, no) => { p.answered = ok; setTimeout(no, 8000, new Error('pas de réponse')); say(p, { t: 'sdp', d: p.pc.localDescription.toJSON() }); });
  await p.pc.setRemoteDescription(answer);
}

function control(p, m) {
  if (m.t === 'show' && Array.isArray(m.ids)) show(p, m.ids.map(String));
  else if (m.t === 'sdp') p.answered?.(m.d);
  else if (m.t === 'mode' && Object.hasOwn(MODES, m.mode)) { p.mode = m.mode; tune(p); }
  else if (m.t === 'clip') api.send('host-clip', p.sid, m.text);
  else api.send('host-input', p.sid, m);
}

api.on('signal', async (sid, m) => {
  const p = peers.get(sid);
  if (!p) return;
  if (m.t === 'sdp') {
    await p.pc.setRemoteDescription(m.d);
    for (const c of p.early.splice(0)) p.pc.addIceCandidate(c).catch(() => {});
    tune(p);
  } else if (m.t === 'ice') p.pc.remoteDescription ? p.pc.addIceCandidate(m.c).catch(() => {}) : p.early.push(m.c);
});
api.on('files', (sid, d) => { const c = peers.get(sid)?.files; if (c?.readyState === 'open') c.send(d); });
api.on('clip', (sid, text) => { const p = peers.get(sid); if (p) say(p, { t: 'clip', text }); });
api.on('screens', list => {
  for (const p of peers.values()) {
    p.screens = list;
    show(p, p.slots.map(s => s.id)); // un écran débranché disparaît de l'affichage
  }
});
api.on('drop', sid => {
  const p = peers.get(sid);
  if (!p) return;
  peers.delete(sid);
  say(p, { t: 'bye' }); // par le canal direct : arrive avant la coupure, donc pas de reconnexion automatique
  p.slots.forEach(s => s.track?.stop()); p.audio?.stop();
  setTimeout(() => p.pc.close(), 250);
});
