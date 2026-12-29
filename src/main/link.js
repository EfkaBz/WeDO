// Poignée de main entre le visiteur (viewer) et l'ordinateur contrôlé (host),
// puis canal chiffré servant uniquement à négocier la connexion WebRTC directe.
import { randomBytes } from 'node:crypto';
import * as pake from './pake.js';
import { hostTopic, sessionTopic } from './signal.js';

const SID = /^[0-9a-f]{32}$/;

export class Guard { // limite les essais de mot de passe
  fails = 0; until = 0;
  get locked() { return Date.now() < this.until; }
  fail() { if (++this.fails >= 5) this.until = Date.now() + Math.min(30000 * 2 ** (this.fails - 5), 900000); }
  ok() { this.fails = 0; this.until = 0; }
}

export function listen(bus, { id, getPassword, isAllowed, getInfo, onLink, guard = new Guard() }) {
  const pending = new Map();
  const links = new Map();
  const topic = hostTopic(id);
  bus.subscribe(topic, msg => {
    const { t, sid } = msg;
    if (typeof sid !== 'string' || !SID.test(sid)) return;
    const reply = o => bus.publish(sessionTopic(sid), o);

    if (t === 'hello') {
      if (!isAllowed()) return;
      if (guard.locked) return reply({ t: 'no', why: 'locked' });
      const old = pending.get(sid);
      if (old) return old.viewerY === msg.Y && reply({ t: 'hello2', Y: old.Y });
      if (links.has(sid) || pending.size >= 50 || typeof msg.Y !== 'string') return;
      const p = pake.start(id, getPassword(), sid);
      const keys = pake.finish(p.x, msg.Y, sid, msg.Y, p.Y);
      pending.set(sid, { Y: p.Y, viewerY: msg.Y, keys });
      setTimeout(() => pending.delete(sid), 30000).unref?.();
      return reply({ t: 'hello2', Y: p.Y });
    }
    if (t === 'auth') {
      const p = pending.get(sid);
      if (!p) return;
      pending.delete(sid);
      if (guard.locked) return reply({ t: 'no', why: 'locked' });
      if (!pake.checkTag(p.keys, 'viewer', msg.tag)) {
        guard.fail();
        return reply({ t: 'no', why: 'password' });
      }
      guard.ok();
      const info = pake.open(p.keys.v2h, msg.d);
      const link = makeLink(sid, o => reply({ t: 'x', d: pake.seal(p.keys.h2v, o) }), () => links.delete(sid));
      links.set(sid, { link, keys: p.keys });
      onLink(link, info);
      return reply({ t: 'ok', tag: pake.tag(p.keys, 'host'), d: pake.seal(p.keys.h2v, getInfo()) });
    }
    if (t === 'x') {
      const l = links.get(sid);
      if (l) l.link.receive(pake.open(l.keys.v2h, msg.d));
    }
  });
  return () => bus.unsubscribe(topic);
}

export function dial(bus, { id, password, info, timeout = 12000 }) {
  return new Promise((resolve, reject) => {
    const sid = randomBytes(16).toString('hex');
    const mine = pake.start(id, password, sid);
    const send = o => bus.publish(hostTopic(id), { ...o, sid });
    let keys, link, heard = false;
    const fail = code => { stop(); bus.unsubscribe(sessionTopic(sid)); reject(Object.assign(new Error(code), { code })); };
    const stop = () => { clearInterval(retry); clearTimeout(timer); };
    const hello = () => { if (!keys) send({ t: 'hello', Y: mine.Y }); };
    const retry = setInterval(hello, 2000);
    const timer = setTimeout(() => fail(heard ? 'lost' : bus.online ? 'notfound' : 'offline'), timeout);

    bus.subscribe(sessionTopic(sid), msg => {
      heard = true;
      if (msg.t === 'hello2' && !keys) {
        keys = pake.finish(mine.x, msg.Y, sid, mine.Y, msg.Y);
        send({ t: 'auth', tag: pake.tag(keys, 'viewer'), d: pake.seal(keys.v2h, info) });
      } else if (msg.t === 'no' && !link) {
        fail(msg.why === 'locked' ? 'locked' : 'password');
      } else if (msg.t === 'ok' && keys && !link) {
        if (!pake.checkTag(keys, 'host', msg.tag)) return fail('password');
        stop();
        link = makeLink(sid, o => send({ t: 'x', d: pake.seal(keys.v2h, o) }), () => bus.unsubscribe(sessionTopic(sid)));
        resolve({ link, info: pake.open(keys.h2v, msg.d) });
      } else if (msg.t === 'x' && link) {
        link.receive(pake.open(keys.h2v, msg.d));
      }
    });
    hello();
  });
}

// Les messages reçus avant que quelqu'un écoute sont gardés en attente.
function makeLink(sid, send, onClose) {
  let handler = null;
  const queue = [];
  return {
    sid, send,
    receive(o) { handler ? handler(o) : queue.push(o); },
    onMessage(fn) { handler = fn; while (queue.length) fn(queue.shift()); },
    close: onClose
  };
}
