import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listen, dial, Guard } from '../src/main/link.js';
import { FileEngine, safeRel } from '../src/main/files.js';
import { KEYS } from '../src/main/keymap.js';

class Bus { // réseau simulé, avec messages doublés et sans ordre garanti
  online = true; subs = new Map(); log = [];
  subscribe(t, f) { this.subs.set(t, f); } unsubscribe(t) { this.subs.delete(t); }
  publish(t, o) { const s = JSON.stringify(o); this.log.push(s); setTimeout(() => this.subs.get(t)?.(JSON.parse(s)), Math.random() * 5); }
}
const host = (bus, o = {}) => listen(bus, { id: '123456789', getPassword: () => 'secret42', isAllowed: () => true, getInfo: () => ({ name: 'PC' }), onLink: l => l.onMessage(m => l.send({ echo: m })), ...o });
const call = (bus, password, timeout = 800) => dial(bus, { id: '123456789', password, info: { name: 'moi' }, timeout });

test('bon mot de passe : canal chiffré dans les deux sens', async () => {
  const bus = new Bus(); host(bus);
  const { link, info } = await call(bus, 'secret42');
  assert.equal(info.name, 'PC');
  const got = new Promise(r => link.onMessage(r));
  link.send({ hello: 'confidentiel' });
  assert.deepEqual(await got, { echo: { hello: 'confidentiel' } });
  assert.ok(!bus.log.join().includes('confidentiel') && !bus.log.join().includes('secret42'));
});
test('mauvais mot de passe refusé puis blocage', async () => {
  const bus = new Bus(), guard = new Guard(); host(bus, { guard });
  for (let i = 0; i < 5; i++) await assert.rejects(call(bus, 'faux' + i), { code: 'password' });
  await assert.rejects(call(bus, 'secret42'), { code: 'locked' });
  guard.until = 0;
  await call(bus, 'secret42');
});
test('introuvable, hors ligne, ou contrôle désactivé', async () => {
  const bus = new Bus();
  await assert.rejects(call(bus, 'x', 100), { code: 'notfound' });
  host(bus, { isAllowed: () => false });
  await assert.rejects(call(bus, 'secret42', 100), { code: 'notfound' });
  bus.online = false;
  await assert.rejects(call(bus, 'x', 100), { code: 'offline' });
});
test('chemins dangereux refusés', () => {
  for (const p of ['../a', 'a/../../b', '..\\x', '', '/']) assert.throws(() => safeRel(p));
  assert.equal(safeRel('/etc/passwd'), path.join('etc', 'passwd'));
});

async function pair(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wedo-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const v = new FileEngine('viewer', d => setImmediate(() => h.receive(d)), async () => [], dir);
  const h = new FileEngine('host', d => setImmediate(() => v.receive(d)), async () => [{ name: 'x', path: dir }], dir);
  const end = (e, id) => new Promise(r => e.on('progress', p => p.id === id && p.end && r(p)));
  await fs.mkdir(path.join(dir, 'src/sous/vide'), { recursive: true }); await fs.mkdir(path.join(dir, 'dst'));
  const big = Buffer.alloc(20e6, 'wedo!');
  await fs.writeFile(path.join(dir, 'src/gros.bin'), big); await fs.writeFile(path.join(dir, 'src/sous/é vide.txt'), '');
  return { dir, v, h, end, big };
}
test('fichiers : dossier dans les deux sens, sans écraser', async t => {
  const { dir, v, end, big } = await pair(t);
  const D = path.join(dir, 'dst');
  for (const f of [() => v.upload([path.join(dir, 'src')], D), () => v.download([path.join(dir, 'src')], D)]) assert.equal((await end(v, f())).error, null);
  for (const n of ['src', 'src (2)']) {
    assert.ok(big.equals(await fs.readFile(path.join(D, n, 'gros.bin'))));
    assert.deepEqual((await fs.readdir(path.join(D, n, 'sous'))).sort(), ['vide', 'é vide.txt']);
  }
  const l = await v.ask('list', { path: D });
  assert.deepEqual(l.entries.map(e => e.name), ['src', 'src (2)']);
  await assert.rejects(v.ask('list', { path: path.join(dir, 'rien') }), /Introuvable/);
});
test('fichiers : annulation sans reste, erreurs signalées', async t => {
  const { dir, v, end } = await pair(t); const D = path.join(dir, 'dst');
  const id = v.upload([path.join(dir, 'src/gros.bin')], D); const e = end(v, id);
  await new Promise(r => setTimeout(r, 15)); v.cancel(id);
  assert.equal((await e).error, 'annulé'); await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(await fs.readdir(D), []);
  assert.match((await end(v, v.download([path.join(dir, 'absent')], D))).error, /Introuvable/);
});
test("l'ordinateur contrôlé ne peut rien demander au visiteur", async t => {
  const { dir, v, h, end } = await pair(t); const D = path.join(dir, 'dst');
  h.upload([path.join(dir, 'src/gros.bin')], D);
  h.send(JSON.stringify({ op: 'get', id: 99, paths: [path.join(dir, 'src')] }));
  h.send(JSON.stringify({ op: 'mkdir', r: 5, path: D, name: 'pirate' }));
  await new Promise(r => setTimeout(r, 400));
  assert.deepEqual(await fs.readdir(D), []); assert.equal(v.jobs.size, 0);
});
test('table des touches complète', () => { assert.ok(KEYS.size > 105); for (const k of KEYS.values()) assert.ok(k.win > 0 && Number.isInteger(k.mac) && k.linux > 0); });
