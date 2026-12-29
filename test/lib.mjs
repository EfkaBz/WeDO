// Outils communs aux essais réels : lancer WeDO et piloter ses fenêtres.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const electron = createRequire(import.meta.url)('electron');
export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wedo-e2e-'));
export const shots = process.env.SHOTS || tmp;
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const procs = [];
export function run(name, port, args) {
  const exe = process.env.WEDO_EXE && args[0] === '.' ? process.env.WEDO_EXE : electron;
  const p = spawn(exe, [...(exe === electron ? args : args.slice(1)), ...(process.env.E2E_ARGS?.split(' ') || []), `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(tmp, name)}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stderr.on('data', d => /DevTools listening/.test(d) || process.env.VERBOSE && console.log(`[${name}] ${d}`)); p.stdout.on('data', d => console.log(`[${name}] ${d}`));
  procs.push(p); return port;
}
export async function until(fn, what, ms = 25000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await sleep(200); } throw new Error('délai dépassé : ' + what + ' ' + (last?.message || '')); }
export async function page(port, match) {
  const t = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes(match)), match);
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); };
  const cmd = (method, params = {}) => new Promise((r, j) => { const id = ++n; wait.set(id, m => (m.error ? j(new Error(m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { cmd, js: async s => { const r = await cmd('Runtime.evaluate', { expression: s, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
    shot: async f => fs.writeFileSync(path.join(shots, f), Buffer.from((await cmd('Page.captureScreenshot')).data, 'base64')) };
}
export async function finish() {
  for (const p of procs) p.kill();
  await sleep(1500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  process.exit();
}
