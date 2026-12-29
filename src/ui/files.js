// Panneau de fichiers à deux volets : cet ordinateur à gauche, l'ordinateur distant à droite.
const mk = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const size = n => { for (const u of ['o', 'Ko', 'Mo', 'Go']) { if (n < 1024) return `${n < 10 && u !== 'o' ? n.toFixed(1).replace('.', ',') : Math.round(n)} ${u}`; n /= 1024; } return `${n.toFixed(1).replace('.', ',')} To`; };

class Pane {
  constructor(root, side, title, onChange) {
    this.side = side; this.selected = new Set(); this.onChange = onChange;
    this.places = mk('select', { ariaLabel: 'Emplacement' });
    this.up = mk('button', { textContent: '↑', title: 'Dossier parent' });
    this.add = mk('button', { textContent: 'Nouveau dossier' });
    this.path = mk('input', { spellcheck: false, ariaLabel: 'Chemin' });
    this.list = mk('div', { className: 'list', tabIndex: 0 });
    root.append(mk('header', {}, mk('b', { textContent: title }), this.places, this.add), mk('div', { className: 'path' }, this.up, this.path), this.list);
    this.places.onchange = () => this.go(this.places.value);
    this.up.onclick = () => this.parent && this.go(this.parent);
    this.path.onkeydown = e => { if (e.key === 'Enter') this.go(this.path.value); };
    this.add.onclick = () => this.newFolder();
  }
  async init() {
    const { value, error } = await api.invoke('fs', this.side, 'places');
    if (error) return this.fail(error);
    this.places.replaceChildren(mk('option', { value: '', textContent: 'Aller à…', disabled: true }), ...value.map(p => mk('option', { value: p.path, textContent: p.name })));
    await this.go((value.find(p => p.name === 'Téléchargements') || value[0])?.path);
  }
  fail(text) { this.list.replaceChildren(mk('p', { className: 'empty', textContent: text })); }
  async go(dir) {
    const turn = this.turn = (this.turn || 0) + 1;
    const { value, error } = await api.invoke('fs', this.side, 'list', { path: dir });
    if (turn !== this.turn) return;
    if (error) { this.path.value = this.dir || dir || ''; this.fail(error); return; }
    this.dir = value.path; this.parent = value.parent; this.path.value = value.path;
    this.up.disabled = !value.parent;
    this.places.value = [...this.places.options].some(o => o.value === value.path) ? value.path : '';
    this.selected.clear(); this.anchor = -1; this.onChange();
    this.entries = value.entries;
    this.list.replaceChildren(...value.entries.map((f, i) => {
      const row = mk('div', { className: 'file' + (f.dir ? ' dir' : '') }, mk('span', { textContent: f.name, title: f.name }), mk('small', { textContent: f.dir ? 'Dossier' : size(f.size) }));
      row.onclick = e => this.pick(i, e);
      row.ondblclick = () => (f.dir ? this.go(f.path) : this.onOpen(f));
      return row;
    }));
    if (!value.entries.length) this.fail('Dossier vide');
    this.list.scrollTop = 0;
  }
  pick(i, e) {
    const p = this.entries[i].path;
    if (e.shiftKey && this.anchor >= 0) { this.selected.clear(); for (let k = Math.min(i, this.anchor); k <= Math.max(i, this.anchor); k++) this.selected.add(this.entries[k].path); }
    else if (e.ctrlKey || e.metaKey) { this.selected.has(p) ? this.selected.delete(p) : this.selected.add(p); this.anchor = i; }
    else { this.selected.clear(); this.selected.add(p); this.anchor = i; }
    [...this.list.children].forEach((r, k) => r.classList.toggle('sel', this.selected.has(this.entries[k].path)));
    this.onChange();
  }
  newFolder() {
    const input = mk('input', { className: 'newdir', placeholder: 'Nom du dossier' });
    this.list.prepend(input); input.focus();
    let done = false;
    const end = async save => {
      if (done) return; done = true;
      const name = input.value.trim(); input.remove();
      if (!save || !name) return;
      const { error } = await api.invoke('fs', this.side, 'mkdir', { path: this.dir, name });
      error ? this.fail(error) : this.go(this.dir);
    };
    input.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
    input.onblur = () => end(false);
  }
}

const Files = {
  init() {
    const refresh = () => { document.getElementById('send').disabled = !this.local.selected.size || !this.remote.dir; document.getElementById('recv').disabled = !this.remote.selected.size || !this.local.dir; };
    this.local = new Pane(document.getElementById('local'), 'local', 'Cet ordinateur', refresh);
    this.remote = new Pane(document.getElementById('remote'), 'remote', 'Ordinateur distant', refresh);
    this.local.onOpen = f => api.invoke('transfer', 'up', [f.path], this.remote.dir);
    this.remote.onOpen = f => api.invoke('transfer', 'down', [f.path], this.local.dir);
    document.getElementById('send').onclick = () => api.invoke('transfer', 'up', [...this.local.selected], this.remote.dir);
    document.getElementById('recv').onclick = () => api.invoke('transfer', 'down', [...this.remote.selected], this.local.dir);
    refresh();
  },
  open() { if (!this.local.dir) this.local.init(); if (!this.remote.dir) this.remote.init(); }
};

const jobs = new Map();
api.on('progress', p => {
  let j = jobs.get(p.id);
  if (!j) {
    j = { row: mk('div', { className: 'job' }), text: mk('span'), bar: mk('progress', { max: 1 }), stop: mk('button', { textContent: 'Annuler' }), t: Date.now() };
    j.stop.onclick = () => (j.over ? j.row.remove() : api.send('transfer-cancel', p.id));
    j.row.append(j.text, j.stop, j.bar); document.getElementById('jobs').append(j.row); jobs.set(p.id, j);
  }
  const verb = p.dir === 'up' ? 'Envoi' : 'Réception';
  j.bar.value = p.total ? p.done / p.total : p.end ? 1 : 0;
  if (!p.end) {
    const s = (Date.now() - j.t) / 1000;
    j.text.textContent = `${verb} de ${p.name || '…'} : ${size(p.done)} sur ${size(p.total)}${s > 1 ? `, ${size(p.done / s)}/s` : ''}`;
    return;
  }
  j.over = true; j.stop.textContent = 'Fermer'; jobs.delete(p.id);
  j.text.textContent = p.error ? `${verb} de ${p.name} : ${p.error}` : `${p.name} ${p.dir === 'up' ? 'envoyé' : 'reçu'} (${size(p.total)})`;
  j.row.classList.toggle('bad', !!p.error);
  if (!p.error) setTimeout(() => j.row.remove(), 6000);
  const pane = p.dir === 'up' ? Files.remote : Files.local;
  if (pane.dir && !document.getElementById('panel').hidden) pane.go(pane.dir);
});
Files.init();
