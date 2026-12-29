const $ = id => document.getElementById(id);
const pretty = id => id.replace(/(\d{3})(?=\d)/g, '$1 ');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const OS = { win32: 'Windows', darwin: 'Mac', linux: 'Linux' };
const ERR = {
  id: "L'identifiant comporte 9 chiffres.",
  self: "C'est l'identifiant de cet ordinateur. Entrez celui de l'autre.",
  nopassword: "Entrez le mot de passe affiché sur l'autre ordinateur.",
  password: 'Mot de passe incorrect.',
  locked: "Trop d'essais incorrects. Réessayez dans quelques minutes.",
  notfound: "Ordinateur introuvable. Vérifiez l'identifiant et que WeDO est ouvert sur l'autre ordinateur.",
  offline: "Pas d'accès à Internet, et l'ordinateur n'a pas répondu sur le réseau local.",
  lost: "L'autre ordinateur a cessé de répondre. Réessayez."
};
let state;

if (api.platform === 'darwin') document.body.classList.add('mac');

async function refresh() {
  state = await api.invoke('state');
  $('myid').textContent = pretty(state.id);
  $('mypw').textContent = state.password;
  $('allow').checked = state.allow;
  $('autostart').checked = state.autostart;
  $('version').textContent = 'WeDO ' + state.version;
  $('turl').value = state.turn?.urls || ''; $('tuser').value = state.turn?.username || ''; $('tpass').value = state.turn?.credential || '';
  status(); recents(); notices();
}

function status() {
  const [cls, text] = state.guests.length ? ['busy', `Contrôlé par ${state.guests.join(', ')}`]
    : !state.allow ? ['off', 'Contrôle désactivé dans les réglages']
    : state.online ? ['on', 'Prêt à recevoir une connexion'] : ['wait', 'Réseau local seulement, Internet en attente'];
  $('status').className = cls; $('status').textContent = text;
}

function recents() {
  const box = $('recents'); box.replaceChildren();
  if (!state.recents.length) return;
  box.append(el('h3', { textContent: 'Récents' }));
  for (const r of state.recents) {
    const open = el('button', { type: 'button', className: 'rec' }, el('b', { textContent: r.name }), el('span', { textContent: `${OS[r.platform] || ''}  ${pretty(r.id)}` }));
    open.onclick = () => { $('id').value = pretty(r.id); $('pw').value = ''; r.saved ? connect() : $('pw').focus(); };
    const del = el('button', { type: 'button', className: 'del', title: 'Oublier', ariaLabel: `Oublier ${r.name}`, textContent: '×' });
    del.onclick = async () => { await api.invoke('set', 'forget', r.id); refresh(); };
    box.append(el('div', { className: 'recrow' }, open, del));
  }
}

function notices() {
  const box = $('notices'); box.replaceChildren();
  const add = (text, label, fn) => box.append(el('p', { className: 'notice' }, text + ' ', ...(label ? [el('button', { className: 'link', textContent: label, onclick: fn })] : [])));
  if (state.mac && !state.mac.screen) add("Pour que ce Mac soit visible à distance, autorisez l'enregistrement de l'écran, puis relancez WeDO.", 'Autoriser', () => api.send('mac-permission', 'screen'));
  if (state.mac && !state.mac.control) add("Pour qu'il soit contrôlable, autorisez l'accessibilité.", 'Autoriser', () => api.send('mac-permission', 'control'));
  if (state.wayland) add('Cette session Linux utilise Wayland : le système demandera quel écran partager et le contrôle peut être limité. Une session X11 (Xorg) offre tout.');
}

async function connect() {
  const go = $('go');
  if (go.disabled) return;
  go.disabled = true; go.textContent = 'Connexion…'; $('err').textContent = '';
  const r = await api.invoke('connect', { id: $('id').value, password: $('pw').value, remember: $('remember').checked });
  go.disabled = false; go.textContent = 'Se connecter';
  if (r.error) { $('err').textContent = ERR[r.error] || ERR.lost; if (/password/.test(r.error)) { $('pw').focus(); $('pw').select(); } }
  else { $('id').value = ''; $('pw').value = ''; }
  refresh();
}
$('form').onsubmit = e => { e.preventDefault(); connect(); };
$('id').oninput = e => { const at = e.target.selectionStart === e.target.value.length; const v = pretty(e.target.value.replace(/\D/g, '').slice(0, 9)); if (at) e.target.value = v; };

let saidTimer;
const say = t => { $('said').textContent = t; clearTimeout(saidTimer); saidTimer = setTimeout(() => { $('said').textContent = ''; }, 2500); };
$('myid').onclick = () => { api.send('copy', state.id); say('Identifiant copié'); };
$('mypw').onclick = () => { api.send('copy', state.password); say('Mot de passe copié'); };
$('pwnew').onclick = async () => { await api.invoke('set', 'password', null); endEdit(); say('Nouveau mot de passe actif'); refresh(); };
const editing = () => !$('pwedit').hidden;
const endEdit = () => { $('pwedit').hidden = true; $('mypw').hidden = false; $('pwchange').textContent = 'Choisir'; };
async function saveEdit() {
  const r = await api.invoke('set', 'password', $('pwedit').value);
  if (r.error) return say('Au moins 6 caractères');
  endEdit(); say('Nouveau mot de passe actif'); refresh();
}
$('pwchange').onclick = () => {
  if (editing()) return saveEdit();
  $('mypw').hidden = true; $('pwedit').hidden = false; $('pwedit').value = state.password; $('pwedit').select(); $('pwchange').textContent = 'Valider';
};
$('pwedit').onkeydown = e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') endEdit(); };

$('gear').onclick = () => $('settings').showModal();
$('close').onclick = () => $('settings').close();
$('allow').onchange = async e => { await api.invoke('set', 'allow', e.target.checked); refresh(); };
$('autostart').onchange = async e => { await api.invoke('set', 'autostart', e.target.checked); refresh(); };
$('tsave').onclick = async () => {
  const r = await api.invoke('set', 'turn', { urls: $('turl').value.trim(), username: $('tuser').value.trim(), credential: $('tpass').value });
  $('terr').textContent = r.error ? "L'adresse doit commencer par turn: ou turns:" : 'Enregistré.';
};

api.on('online', v => { if (state) { state.online = v; status(); } });
api.on('guests', g => { if (state) { state.guests = g; status(); } });
api.on('refresh', refresh);
addEventListener('focus', refresh);
refresh();
