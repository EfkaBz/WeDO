import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme, screen, desktopCapturer, clipboard, shell, systemPreferences, powerSaveBlocker } from 'electron';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as settings from './settings.js';
import { Signal } from './signal.js';
import { listen, dial } from './link.js';
import { controller, cursorShape } from './input.js';
import * as files from './files.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ui = f => path.join(root, 'src', 'ui', f);
const icon = path.join(root, 'build', 'icon.png');
const isMac = process.platform === 'darwin';
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns'); // sinon le réseau local n'est pas vu
// Contrôle à distance et non vidéo : afficher chaque image dès sa réception, l'envoyer sans la lisser.
// Sans cela, le délai mesuré passe de 65 ms à plus d'une seconde (npm run latence).
app.commandLine.appendSwitch('force-fieldtrials', 'WebRTC-ForceSendPlayoutDelay/min_ms:0,max_ms:0/WebRTC-Video-Pacing/factor:20.0,max_delay:20ms/');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('app.wedo.desktop');

let cfg, bus, home, hostWin, banner, tray, quitting = false, awake = null;
const guests = new Map();  // connexions entrantes : sid → {link, info, input, files}
const viewers = new Map(); // fenêtres de contrôle : webContents.id → {win, link, files, target}
const myName = () => os.hostname().replace(/\.local$/, '');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showHome);
  app.on('activate', showHome);
  app.on('window-all-closed', () => {}); // reste joignable depuis la zone de notification
  app.on('before-quit', () => { quitting = true; stopGuests(); });
  app.whenReady().then(start);
}

function start() {
  cfg = settings.load();
  Menu.setApplicationMenu(isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
  bus = new Signal();
  bus.on('status', online => home?.webContents.send('wedo:online', online));
  listen(bus, { id: cfg.id, getPassword: () => cfg.password, isAllowed: () => cfg.allow, onLink: addGuest, getInfo: () => ({ name: myName(), platform: process.platform, ice: turn() }) });

  tray = new Tray(nativeImage.createFromPath(path.join(root, 'build', 'tray.png')).resize({ width: isMac ? 18 : 16 }));
  tray.setToolTip('WeDO');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Ouvrir WeDO', click: showHome }, { type: 'separator' }, { label: 'Quitter', click: () => app.quit() }]));
  tray.on('click', showHome);

  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => hostWin?.webContents.send('wedo:screens', screens()));
  setInterval(syncClipboard, 500);
  setInterval(watchCursor, 40);
  if (!process.argv.includes('--hidden')) showHome();
}

function makeWindow(file, opts) {
  const win = new BrowserWindow({
    icon, show: false, ...opts,
    webPreferences: { preload: path.join(root, 'src', 'preload.cjs'), backgroundThrottling: false, spellcheck: false, ...opts.webPreferences }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(ui(file));
  return win;
}
const titleBar = height => ({ titleBarStyle: 'hidden', ...(isMac ? { trafficLightPosition: { x: 14, y: height / 2 - 7 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#8b9694', height } }) });

function showHome() {
  if (!app.isReady() || !cfg) return;
  if (home) { if (home.isMinimized()) home.restore(); home.show(); home.focus(); return; }
  home = makeWindow('home.html', { width: 860, height: 560, minWidth: 740, minHeight: 500, title: 'WeDO', backgroundColor: nativeTheme.shouldUseDarkColors ? '#161b1b' : '#f4f6f5', ...titleBar(40) });
  home.once('ready-to-show', () => home.show());
  home.on('closed', () => { home = null; });
}

// ---------- Cet ordinateur est contrôlé ----------
function screens() {
  const main = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays()
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y) // 1, 2, 3 de gauche à droite
    .map((d, i) => ({ id: String(d.id), n: i + 1, box: d.bounds, w: Math.round(d.bounds.width * d.scaleFactor), h: Math.round(d.bounds.height * d.scaleFactor), main: d.id === main }));
}

const turn = () => (cfg.turn?.urls ? [cfg.turn] : []);
const cleanIce = list => (Array.isArray(list) ? list : []).slice(0, 4)
  .filter(s => /^turns?:[\w.:\-?=[\]]+$/.test(s?.urls)).map(s => ({ urls: s.urls, username: String(s.username || ''), credential: String(s.credential || '') }));

function placesHere() {
  const p = n => { try { return app.getPath(n); } catch { return ''; } };
  return files.places({ Bureau: p('desktop'), Documents: p('documents'), Téléchargements: p('downloads'), 'Dossier personnel': p('home') });
}

function addGuest(link, info) {
  const g = { link, name: String(info?.name || 'Un ordinateur').slice(0, 60), input: controller((info?.platform === 'darwin') !== isMac) };
  g.files = new files.FileEngine('host', d => hostWin?.webContents.send('wedo:files', link.sid, d), placesHere, app.getPath('downloads'));
  guests.set(link.sid, g);
  link.onMessage(m => {
    if (m.t === 'bye') return dropGuest(link.sid);
    if (m.t === 'ready') return withHost(w => { cursor = null; w.webContents.send('wedo:peer', link.sid, { ice: [...STUN, ...turn(), ...cleanIce(info?.ice)], screens: screens(), platform: process.platform, name: myName() }); });
    hostWin?.webContents.send('wedo:signal', link.sid, m);
  });
  setTimeout(() => { if (!g.up) dropGuest(link.sid); }, 45000);
  awake ??= powerSaveBlocker.start('prevent-display-sleep');
}

function withHost(fn) {
  if (hostWin && !hostWin.webContents.isLoading()) return fn(hostWin);
  hostWin ??= makeWindow('host.html', { width: 300, height: 200, skipTaskbar: true });
  hostWin.webContents.once('did-finish-load', () => fn(hostWin));
}

function dropGuest(sid) {
  const g = guests.get(sid);
  if (!g) return;
  guests.delete(sid);
  g.input.releaseAll();
  g.files.close();
  g.link.send({ t: 'bye' });
  g.link.close();
  hostWin?.webContents.send('wedo:drop', sid);
  updateBanner();
  if (!guests.size) {
    if (awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
    const w = hostWin; hostWin = null;
    setTimeout(() => w && !w.isDestroyed() && w.destroy(), 500);
  }
}
// Le visiteur voit son propre curseur, sans retard : on lui envoie seulement la forme à lui donner.
let cursor = null;
function watchCursor() {
  if (!hostWin || !guests.size) { cursor = null; return; }
  const shape = cursorShape();
  if (shape !== cursor) hostWin.webContents.send('wedo:cursor', cursor = shape);
}
const stopGuests = () => { for (const sid of [...guests.keys()]) dropGuest(sid); };

function updateBanner() {
  const names = [...guests.values()].filter(g => g.up).map(g => g.name);
  home?.webContents.send('wedo:guests', names);
  if (!names.length) { banner?.destroy(); banner = null; return; }
  if (banner) return banner.webContents.send('wedo:guests', names);
  const a = screen.getPrimaryDisplay().workArea;
  const w = 420, h = 60;
  banner = makeWindow('banner.html', { width: w, height: h, x: a.x + a.width - w - 12, y: a.y + a.height - h - 12, frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false, hasShadow: false });
  banner.setAlwaysOnTop(true, 'screen-saver');
  banner.webContents.once('did-finish-load', () => { banner?.webContents.send('wedo:guests', names); banner?.showInactive(); });
}

const on = (ch, fn) => ipcMain.on('wedo:' + ch, fn);
const handle = (ch, fn) => ipcMain.handle('wedo:' + ch, fn);
const fromHost = fn => (e, sid, ...a) => { const g = hostWin?.webContents === e.sender && guests.get(sid); if (g) fn(g, ...a); };

handle('source', async (_e, displayId) => {
  const list = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  return (list.find(s => s.display_id === displayId) || list[screens().findIndex(s => s.id === displayId)] || list[0])?.id;
});
on('host-signal', fromHost((g, m) => g.link.send(m)));
on('host-up', fromHost(g => { g.up = true; g.clip = clipboard.readText(); updateBanner(); }));
on('host-down', fromHost(g => dropGuest(g.link.sid)));
on('host-input', fromHost((g, m) => g.input.handle(m)));
on('host-files', fromHost((g, d) => g.files.receive(d)));
on('host-clip', fromHost((g, text) => putClip(g, text)));
on('stop-guests', stopGuests);

// ---------- Presse-papiers (texte) ----------
const CLIP_MAX = 60000;
function putClip(side, text) {
  if (typeof text !== 'string' || text.length > CLIP_MAX) return;
  side.clip = text;
  clipboard.writeText(text);
}
function syncClipboard() {
  const sides = [
    ...[...guests.values()].filter(g => g.up && hostWin).map(g => [g, t => hostWin.webContents.send('wedo:clip', g.link.sid, t)]),
    ...[...viewers.values()].filter(v => v.up && v.win.isFocused()).map(v => [v, t => v.win.webContents.send('wedo:clip', t)])
  ];
  if (!sides.length) return;
  const text = clipboard.readText();
  for (const [side, send] of sides) {
    if (!text || text === side.clip) continue;
    side.clip = text;
    if (text.length <= CLIP_MAX) send(text);
  }
}

// ---------- Cet ordinateur en contrôle un autre ----------
async function connect(target) {
  const { link, info } = await dial(bus, { ...target, info: { name: myName(), platform: process.platform, ice: turn() } });
  return { link, info: { name: String(info?.name || target.id).slice(0, 60), platform: String(info?.platform), ice: cleanIce(info?.ice) } };
}

handle('connect', async (_e, { id, password, remember }) => {
  id = String(id).replace(/\D/g, '');
  const known = cfg.recents.find(r => r.id === id);
  password = String(password || '').trim() || known?.password || '';
  if (id.length !== 9) return { error: 'id' };
  if (id === cfg.id) return { error: 'self' };
  if (!password) return { error: 'nopassword' };
  try {
    const { link, info } = await connect({ id, password });
    cfg.recents = [{ id, name: info.name, platform: info.platform, password: remember ? password : '' }, ...cfg.recents.filter(r => r.id !== id)].slice(0, 12);
    settings.save();
    openViewer({ id, password }, link, info);
    return { ok: true };
  } catch (e) {
    if (e.code === 'password' && known) { known.password = ''; settings.save(); }
    return { error: e.code || 'lost' };
  }
});

function openViewer(target, link, info) {
  const win = makeWindow('viewer.html', { width: 1280, height: 800, minWidth: 720, minHeight: 420, title: `${info.name} - WeDO`, backgroundColor: '#0c0f0f', ...titleBar(44) });
  const wc = win.webContents, key = wc.id;
  const v = { win, target };
  viewers.set(key, v);
  attach(v, link);
  v.info = info;
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.on('blur', () => wc.send('wedo:blur'));
  win.on('page-title-updated', e => e.preventDefault());
  win.on('close', () => { v.link.send({ t: 'bye' }); v.files.close(); });
  win.on('closed', () => { v.link.close(); viewers.delete(key); if (!quitting) home?.webContents.send('wedo:refresh'); });
}
function attach(v, link) {
  v.link = link;
  v.up = false;
  v.files = new files.FileEngine('viewer', d => { if (!v.win.isDestroyed()) v.win.webContents.send('wedo:files', d); }, placesHere, app.getPath('downloads'));
  v.files.on('progress', p => { if (!v.win.isDestroyed()) v.win.webContents.send('wedo:progress', p); });
}

const viewer = fn => (e, ...a) => { const v = viewers.get(e.sender.id); if (v) return fn(v, ...a); };
handle('viewer-start', viewer(v => { // la page est prête à négocier
  v.link.onMessage(m => { if (!v.win.isDestroyed()) v.win.webContents.send('wedo:signal', m); });
  v.link.send({ t: 'ready' });
  return { name: v.info.name, platform: v.info.platform, ice: [...STUN, ...turn(), ...v.info.ice] };
}));
handle('viewer-retry', viewer(async v => {
  v.link.send({ t: 'bye' }); v.link.close(); await v.files.close();
  v.up = false;
  try {
    const { link, info } = await connect(v.target);
    if (v.win.isDestroyed()) { link.send({ t: 'bye' }); link.close(); return {}; }
    attach(v, link); v.info = info;
    return { ok: true };
  } catch (e) { return { error: e.code || 'lost' }; }
}));
on('viewer-signal', viewer((v, m) => v.link.send(m)));
on('viewer-up', viewer(v => { v.up = true; v.clip = clipboard.readText(); }));
on('viewer-clip', viewer((v, t) => putClip(v, t)));
on('viewer-files', viewer((v, d) => v.files.receive(d)));
on('viewer-close', viewer(v => v.win.close()));

handle('fs', viewer(async (v, side, op, a = {}) => {
  try {
    if (side === 'remote') return { value: await v.files.ask(op, a) };
    if (op === 'places') return { value: await placesHere() };
    if (op === 'mkdir') return { value: await files.mkdir(a.path, a.name) };
    return { value: await files.list(a.path) };
  } catch (e) { return { error: e.message }; }
}));
handle('transfer', viewer((v, dir, paths, dest) => (dir === 'up' ? v.files.upload(paths, dest) : v.files.download(paths, dest))));
on('transfer-cancel', viewer((v, id) => v.files.cancel(id)));

// ---------- Fenêtre d'accueil ----------
const autostartFile = () => path.join(app.getPath('appData'), 'autostart', 'wedo.desktop');
const exe = () => process.env.PORTABLE_EXECUTABLE_FILE || process.env.APPIMAGE || process.execPath;
function getAutostart() {
  if (process.platform === 'linux') return fs.existsSync(autostartFile());
  return app.getLoginItemSettings({ path: exe(), args: ['--hidden'] }).openAtLogin;
}
function setAutostart(yes) {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: yes, path: exe(), args: ['--hidden'] });
  if (!yes) return fs.rmSync(autostartFile(), { force: true });
  fs.mkdirSync(path.dirname(autostartFile()), { recursive: true });
  fs.writeFileSync(autostartFile(), `[Desktop Entry]\nType=Application\nName=WeDO\nExec="${exe()}" --hidden\n`);
}

handle('state', () => ({
  id: cfg.id, password: cfg.password, name: myName(), allow: cfg.allow, autostart: getAutostart(), online: bus.online, turn: cfg.turn, version: app.getVersion(),
  recents: cfg.recents.map(({ id, name, platform, password }) => ({ id, name, platform, saved: !!password })),
  guests: [...guests.values()].filter(g => g.up).map(g => g.name),
  wayland: process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland',
  mac: isMac && { screen: systemPreferences.getMediaAccessStatus('screen') === 'granted', control: systemPreferences.isTrustedAccessibilityClient(false) }
}));
handle('set', (_e, k, v) => {
  if (k === 'password') { v = v === null ? settings.newPassword() : String(v).trim(); if (v.length < 6) return { error: 'short' }; cfg.password = v; }
  else if (k === 'allow') { cfg.allow = !!v; if (!v) stopGuests(); }
  else if (k === 'autostart') setAutostart(!!v);
  else if (k === 'turn') {
    const ok = v?.urls ? cleanIce([v]) : [];
    if (v?.urls && !ok.length) return { error: 'turn' };
    cfg.turn = ok[0] || null;
  } else if (k === 'forget') cfg.recents = cfg.recents.filter(r => r.id !== v);
  settings.save();
  return { ok: true };
});
on('copy', (_e, t) => clipboard.writeText(String(t)));
on('mac-permission', (_e, which) => {
  if (which === 'control') systemPreferences.isTrustedAccessibilityClient(true);
  else {
    desktopCapturer.getSources({ types: ['screen'] }).catch(() => {});
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  }
});
