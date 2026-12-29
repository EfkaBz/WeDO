import { app, safeStorage } from 'electron';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const file = () => path.join(app.getPath('userData'), 'wedo.json');
let data;

const enc = s => (s && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(s).toString('base64') : s);
const dec = s => {
  if (typeof s !== 'string' || !s.startsWith('enc:')) return s;
  try { return safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')); } catch { return ''; }
};

export function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; // sans caractères ambigus
  return Array.from({ length: 8 }, () => abc[randomInt(abc.length)]).join('');
}

export function load() {
  try { data = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { data = {}; }
  data = { allow: true, recents: [], turn: null, ...data };
  data.password = dec(data.password) || newPassword();
  if (data.turn) data.turn.credential = dec(data.turn.credential);
  data.recents = data.recents.map(r => ({ ...r, password: dec(r.password) }));
  if (!/^[1-9]\d{8}$/.test(data.id)) data.id = String(randomInt(100000000, 1000000000));
  save();
  return data;
}

export function save() {
  const out = {
    ...data,
    password: enc(data.password),
    turn: data.turn && { ...data.turn, credential: enc(data.turn.credential) },
    recents: data.recents.map(r => ({ ...r, password: enc(r.password) }))
  };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file() + '.tmp', JSON.stringify(out, null, 2), { mode: 0o600 });
  fs.renameSync(file() + '.tmp', file());
}
