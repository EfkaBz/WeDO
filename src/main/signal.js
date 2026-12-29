// Mise en relation des deux ordinateurs : quelques petits messages, par Internet (serveurs MQTT
// publics, plusieurs à la fois pour la redondance) et par le réseau local (multicast UDP).
import mqtt from 'mqtt';
import dgram from 'node:dgram';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const GROUP = '239.77.68.79';
const PORT = 47877;
const PREFIX = 'wedo/1/';

export const hostTopic = id => PREFIX + 'h/' + createHash('sha256').update('wedo-id:' + id).digest('hex').slice(0, 40);
export const sessionTopic = sid => PREFIX + 's/' + sid;

export class Signal extends EventEmitter {
  constructor() {
    super();
    this.topics = new Map();
    this.seen = new Set();
    this.wasOnline = false;
    this.clients = BROKERS.map(url => {
      const c = mqtt.connect(url, { reconnectPeriod: 5000, connectTimeout: 10000, keepalive: 30, clean: true, clientId: 'w' + randomBytes(10).toString('hex') });
      c.on('connect', () => this.#status());
      c.on('close', () => this.#status());
      c.on('error', () => {});
      c.on('message', (topic, buf) => this.#receive(topic, buf.toString()));
      return c;
    });
    this.#openLan();
  }

  get online() { return this.clients.some(c => c.connected); }

  #status() {
    if (this.online !== this.wasOnline) { this.wasOnline = this.online; this.emit('status', this.online); }
  }

  #openLan() {
    const rx = this.rx = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    rx.on('error', () => {});
    rx.on('message', buf => {
      try { const { t, p } = JSON.parse(buf.toString()); this.#receive(t, p); } catch { /* paquet étranger */ }
    });
    const join = () => { for (const ip of localIps()) try { rx.addMembership(GROUP, ip); } catch { /* déjà membre */ } };
    rx.bind(PORT, () => { join(); this.joinTimer = setInterval(join, 20000); });
  }

  #sendLan(topic, payload) {
    const buf = Buffer.from(JSON.stringify({ t: topic, p: payload }));
    if (buf.length > 60000) return;
    for (const ip of localIps()) {
      const s = dgram.createSocket('udp4');
      const close = () => { try { s.close(); } catch { /* déjà fermé */ } };
      s.on('error', close);
      s.bind(0, ip, () => {
        try { s.setMulticastInterface(ip); s.setMulticastTTL(1); s.send(buf, PORT, GROUP, close); } catch { close(); }
      });
    }
  }

  #receive(topic, payload) {
    const fn = this.topics.get(topic);
    if (!fn) return;
    let msg;
    try { msg = JSON.parse(payload); } catch { return; }
    if (!msg || typeof msg.m !== 'string' || this.seen.has(msg.m)) return;
    this.seen.add(msg.m);
    if (this.seen.size > 5000) this.seen.delete(this.seen.values().next().value);
    try { fn(msg); } catch (e) { console.error('signal', e.message); }
  }

  subscribe(topic, fn) {
    this.topics.set(topic, fn);
    for (const c of this.clients) c.subscribe(topic, { qos: 1 }, () => {});
  }

  unsubscribe(topic) {
    this.topics.delete(topic);
    for (const c of this.clients) c.unsubscribe(topic, () => {});
  }

  publish(topic, obj) {
    const payload = JSON.stringify({ ...obj, m: randomBytes(9).toString('base64') });
    for (const c of this.clients) if (c.connected) c.publish(topic, payload, { qos: 1 }, () => {});
    this.#sendLan(topic, payload);
  }

  close() {
    clearInterval(this.joinTimer);
    for (const c of this.clients) c.end(true);
    try { this.rx.close(); } catch { /* déjà fermé */ }
  }
}

function localIps() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4').map(i => i.address);
}
