// Mise en relation par Internet uniquement (réseau local coupé), avec un identifiant au hasard.
import dgram from 'node:dgram';
import { randomInt } from 'node:crypto';
dgram.Socket.prototype.send = function (...a) { a.at(-1)?.(); };
const { Signal } = await import('../src/main/signal.js'); const { listen, dial } = await import('../src/main/link.js');
const id = String(randomInt(1e8, 1e9)), a = new Signal(), b = new Signal();
listen(a, { id, getPassword: () => 'test-wedo', isAllowed: () => true, getInfo: () => ({ name: 'x' }), onLink() {} });
await new Promise(r => setTimeout(r, 5000));
console.log('serveurs joints :', a.clients.map(c => c.options.hostname + ' ' + c.connected).join(', '));
const t = Date.now();
await dial(b, { id, password: 'test-wedo', info: {} }).then(() => console.log('relié par Internet en', Date.now() - t, 'ms'), e => { console.log('ÉCHEC', e.code); process.exitCode = 1; });
a.close(); b.close(); process.exit();
