// Transfert de fichiers. Le même moteur tourne des deux côtés ; le canal ne fait que transporter
// des messages JSON (chaînes) et des morceaux binaires [n° de transfert sur 4 octets][données].
// Seul le côté « host » répond aux demandes : l'ordinateur contrôlé ne peut jamais
// parcourir ni remplir le disque de celui qui le contrôle.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';

const CHUNK = 64 * 1024;
const WINDOW = 6 * 1024 * 1024; // octets envoyés mais pas encore écrits en face

export async function places(dirs = {}) {
  const out = [];
  for (const [name, p] of Object.entries(dirs)) if (await fs.stat(p).catch(() => null)) out.push({ name, path: p });
  if (process.platform === 'win32') {
    const found = await Promise.all([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(async l => {
      const p = l + ':\\';
      const ok = await Promise.race([fs.access(p).then(() => true, () => false), new Promise(r => setTimeout(r, 1500, false))]);
      return ok && { name: `Disque ${l}:`, path: p, drive: true };
    }));
    out.push(...found.filter(Boolean));
  } else out.push({ name: 'Racine /', path: '/', drive: true });
  return out;
}

export async function list(dir) {
  dir = path.resolve(dir || os.homedir());
  const items = await fs.readdir(dir, { withFileTypes: true });
  const entries = (await Promise.all(items.map(async d => {
    const st = await fs.stat(path.join(dir, d.name)).catch(() => null);
    if (!st || !(st.isFile() || st.isDirectory())) return null;
    return { name: d.name, path: path.join(dir, d.name), dir: st.isDirectory(), size: st.isFile() ? st.size : 0, time: st.mtimeMs };
  }))).filter(Boolean);
  entries.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const parent = path.dirname(dir);
  return { path: dir, parent: parent === dir ? null : parent, entries };
}

export async function mkdir(dir, name) {
  const p = path.join(path.resolve(dir), safeRel(name));
  await fs.mkdir(p);
  return p;
}

// Chemin relatif reçu de l'autre machine → chemin sûr ici (jamais hors du dossier choisi).
export function safeRel(rel) {
  const parts = String(rel).split(/[\\/]/).filter(p => p && p !== '.');
  if (!parts.length || parts.includes('..')) throw new Error('Nom de fichier refusé');
  return path.join(...parts.map(p => {
    if (process.platform !== 'win32') return p.replaceAll('\0', '_');
    p = p.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_');
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p) ? '_' + p : p;
  }));
}

async function freeName(p) {
  const { dir, name, ext } = path.parse(p);
  for (let i = 2, q = p; ; q = path.join(dir, `${name} (${i++})${ext}`)) {
    if (!await fs.lstat(q).catch(() => null)) return q;
  }
}

async function walk(root) {
  const out = [];
  const visit = async (p, rel) => {
    const st = rel === path.basename(p) ? await fs.stat(p) : await fs.lstat(p);
    if (st.isDirectory()) {
      out.push({ rel, dir: true, size: 0 });
      for (const n of await fs.readdir(p)) await visit(path.join(p, n), rel + '/' + n);
    } else if (st.isFile()) out.push({ p, rel, size: st.size });
  };
  await visit(root, path.basename(root) || 'disque');
  return out;
}

export class FileEngine extends EventEmitter {
  constructor(role, send, getPlaces, downloads) {
    super();
    Object.assign(this, { role, send, getPlaces, downloads });
    this.jobs = new Map();
    this.asks = new Map();
    this.next = 1;
    this.chain = Promise.resolve();
  }

  // ---- demandes du visiteur ----
  ask(op, args = {}) {
    const r = this.next++;
    this.#json({ op, r, ...args });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.asks.delete(r); reject(new Error("L'ordinateur distant ne répond pas")); }, 20000);
      this.asks.set(r, { resolve, reject, timer });
    });
  }
  upload(paths, remoteDir) { const id = this.next++; this.#sendAll(id, paths, remoteDir); return id; }
  download(paths, localDir) {
    const id = this.next++;
    this.jobs.set(id, this.#receiver(id, localDir));
    this.#json({ op: 'get', id, paths });
    return id;
  }
  cancel(id) { this.#json({ op: 'cancel', id }); this.#finish(id, 'annulé'); }

  // ---- réception ----
  receive(data) { // strictement dans l'ordre d'arrivée
    this.chain = this.chain.then(() => (typeof data === 'string' ? this.#message(JSON.parse(data)) : this.#chunk(Buffer.from(data))))
      .catch(e => console.error('fichiers', e.message));
  }

  async #message(m) {
    const job = this.jobs.get(m.id);
    switch (m.op) {
      case 'reply': {
        const a = this.asks.get(m.r);
        if (!a) return;
        this.asks.delete(m.r); clearTimeout(a.timer);
        return m.error ? a.reject(new Error(m.error)) : a.resolve(m.value);
      }
      case 'ack': if (job?.out) { job.acked = m.n; job.wake?.(); this.#progress(job); } return;
      case 'cancel': return this.#finish(m.id, m.error || 'annulé');
      case 'done': return this.#finish(m.id, null);
    }
    if (this.role === 'host') {
      const answer = fn => { // sans bloquer les transferts en cours
        fn().then(value => this.#json({ op: 'reply', r: m.r, value }), e => this.#json({ op: 'reply', r: m.r, error: explain(e) }));
      };
      if (m.op === 'list') return answer(() => list(m.path));
      if (m.op === 'places') return answer(this.getPlaces);
      if (m.op === 'mkdir') return answer(() => mkdir(m.path, m.name));
      if (m.op === 'get' && !job) return void this.#sendAll(m.id, m.paths, null);
      if (m.op === 'begin' && !job) this.jobs.set(m.id, this.#receiver(m.id, m.dir || this.downloads));
    }
    const rx = this.jobs.get(m.id);
    if (!rx || rx.out) return;
    try {
      if (m.op === 'begin') { rx.name = m.name; rx.total = m.total; this.#progress(rx); }
      else if (m.op === 'dir') await fs.mkdir(this.#target(rx, m.rel, await this.#top(rx, m.rel)), { recursive: true });
      else if (m.op === 'file') await this.#openFile(rx, m);
      else if (m.op === 'eof') await this.#closeFile(rx);
      else if (m.op === 'end') { this.#json({ op: 'done', id: m.id }); await this.#finish(m.id, null); }
    } catch (e) { this.#abort(m.id, e); }
  }

  // Le premier élément du chemin est renommé si un fichier du même nom existe déjà.
  async #top(rx, rel) {
    const top = safeRel(rel).split(path.sep)[0];
    if (!rx.tops.has(top)) rx.tops.set(top, path.basename(await freeName(path.join(rx.dir, top))));
    return rx.tops.get(top);
  }
  #target(rx, rel, top) { return path.join(rx.dir, top, ...safeRel(rel).split(path.sep).slice(1)); }

  async #openFile(rx, m) {
    rx.path = this.#target(rx, m.rel, await this.#top(rx, m.rel));
    rx.tmp = rx.path + '.wedo-part';
    rx.time = m.time;
    rx.fh = await fs.open(rx.tmp, 'w');
  }
  async #chunk(buf) {
    const id = buf.readUInt32BE(0);
    const rx = this.jobs.get(id);
    if (!rx?.fh || rx.out) return;
    try {
      const body = buf.subarray(4);
      for (let o = 0; o < body.length;) o += (await rx.fh.write(body, o)).bytesWritten;
      rx.done += body.length;
      if (rx.done - rx.acked >= 512 * 1024) { rx.acked = rx.done; this.#json({ op: 'ack', id, n: rx.done }); }
      this.#progress(rx);
    } catch (e) { this.#abort(id, e); }
  }
  async #closeFile(rx) {
    if (!rx.fh) return;
    await rx.fh.close(); rx.fh = null;
    if (rx.time) await fs.utimes(rx.tmp, new Date(), new Date(rx.time)).catch(() => {});
    await fs.rename(rx.tmp, rx.path);
  }

  #receiver(id, dir) {
    return { id, dir: path.resolve(dir), dirn: this.role === 'host' ? 'up' : 'down', name: '', total: 0, done: 0, acked: 0, tops: new Map() };
  }

  // ---- envoi ----
  async #sendAll(id, paths, remoteDir) {
    const job = { id, out: true, name: '', total: 0, done: 0, acked: 0, dirn: this.role === 'host' ? 'down' : 'up' };
    this.jobs.set(id, job);
    job.name = paths.length === 1 ? path.basename(paths[0]) || paths[0] : `${paths.length} éléments`;
    this.#progress(job);
    try {
      const all = (await Promise.all(paths.map(walk))).flat();
      job.total = all.reduce((s, f) => s + f.size, 0);
      this.#json({ op: 'begin', id, dir: remoteDir, name: job.name, total: job.total });
      const buf = Buffer.alloc(4 + CHUNK);
      buf.writeUInt32BE(id, 0);
      for (const f of all) {
        if (job.stop) return;
        if (f.dir) { this.#json({ op: 'dir', id, rel: f.rel }); continue; }
        const fh = await fs.open(f.p, 'r');
        try {
          this.#json({ op: 'file', id, rel: f.rel, time: (await fh.stat()).mtimeMs });
          for (;;) {
            while (!job.stop && job.done - job.acked >= WINDOW) await new Promise(r => { job.wake = r; });
            if (job.stop) return;
            const { bytesRead } = await fh.read(buf, 4, CHUNK, null);
            if (!bytesRead) break;
            job.done += bytesRead;
            this.send(Buffer.from(buf.subarray(0, 4 + bytesRead)));
          }
        } finally { await fh.close(); }
        this.#json({ op: 'eof', id });
      }
      this.#json({ op: 'end', id }); // terminé quand l'autre côté répond « done »
    } catch (e) { this.#abort(id, e); }
  }

  #json(o) { this.send(JSON.stringify(o)); }
  #progress(job, force) {
    const now = Date.now();
    if (!force && now - (job.last || 0) < 120) return;
    job.last = now;
    this.emit('progress', { id: job.id, name: job.name, dir: job.dirn, total: job.total, done: job.out ? job.acked : job.done });
  }
  #abort(id, e) { const error = explain(e); this.#json({ op: 'cancel', id, error }); return this.#finish(id, error); }
  async #finish(id, error) {
    const job = this.jobs.get(id);
    if (!job) return;
    this.jobs.delete(id);
    job.stop = true; job.wake?.();
    if (job.fh) { await job.fh.close().catch(() => {}); await fs.rm(job.tmp, { force: true }).catch(() => {}); }
    this.emit('progress', { id, name: job.name, dir: job.dirn, total: job.total, done: error ? job.done : job.total, end: true, error });
  }
  async close() {
    await Promise.all([...this.jobs.keys()].map(id => this.#finish(id, 'connexion interrompue')));
    for (const a of this.asks.values()) { clearTimeout(a.timer); a.reject(new Error('Connexion interrompue')); }
    this.asks.clear();
  }
}

function explain(e) {
  return { EACCES: 'Accès refusé', EPERM: 'Accès refusé', ENOENT: 'Introuvable', ENOSPC: 'Disque plein', EEXIST: 'Existe déjà', EBUSY: 'Fichier utilisé par un autre programme', ENOTDIR: "Ce n'est pas un dossier" }[e.code] || e.message;
}
