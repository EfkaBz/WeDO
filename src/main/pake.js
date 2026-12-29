// CPace (échange de clés authentifié par mot de passe) sur ristretto255.
// Le serveur de mise en relation est public : il ne voit que des points aléatoires et ne peut
// tester un mot de passe qu'en ligne, une tentative à la fois (limitée côté hôte).
import { ristretto255, ristretto255_hasher } from '@noble/curves/ed25519.js';
import { hkdfSync, createHmac, timingSafeEqual, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const Point = ristretto255.Point;

export function start(id, password, sid) {
  const seed = Buffer.from(JSON.stringify(['wedo-cpace-1', id, password, sid]));
  const G = ristretto255_hasher.hashToCurve(seed, { DST: 'wedo-cpace-ristretto255' });
  const x = Point.Fn.create(BigInt('0x' + randomBytes(48).toString('hex')) % (Point.Fn.ORDER - 1n) + 1n);
  return { x, Y: Buffer.from(G.multiply(x).toBytes()).toString('base64') };
}

export function finish(x, theirY, sid, viewerY, hostY) {
  const P = Point.fromBytes(new Uint8Array(Buffer.from(theirY, 'base64')));
  if (P.equals(Point.ZERO)) throw new Error('point invalide');
  const K = P.multiply(x).toBytes();
  const okm = Buffer.from(hkdfSync('sha512', K, sid, `wedo|${viewerY}|${hostY}`, 96));
  return { v2h: okm.subarray(0, 32), h2v: okm.subarray(32, 64), confirm: okm.subarray(64) };
}

export const tag = (keys, who) => createHmac('sha256', keys.confirm).update(who).digest('base64');

export function checkTag(keys, who, given) {
  const a = Buffer.from(tag(keys, who), 'base64');
  const b = Buffer.from(String(given), 'base64');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function seal(key, obj) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(JSON.stringify(obj)), c.final(), c.getAuthTag()]).toString('base64');
}

export function open(key, data) {
  const b = Buffer.from(String(data), 'base64');
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString());
}
