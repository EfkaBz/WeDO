// Injection souris / clavier avec les fonctions natives de chaque système.
// Chaque « backend » expose : move(x,y), button(b,down,x,y,clicks), wheel(dx,dy), key(code,down,repeat).
import koffi from 'koffi';
import { screen } from 'electron';
import { KEYS } from './keymap.js';

function windows() {
  const u = koffi.load('user32.dll');
  const MI = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', data: 'int32', flags: 'uint32', time: 'uint32', extra: 'uintptr_t' });
  const KI = koffi.struct('KEYBDINPUT', { vk: 'uint16', scan: 'uint16', flags: 'uint32', time: 'uint32', extra: 'uintptr_t' });
  const U = koffi.union('INPUT_U', { mi: MI, ki: KI });
  const INPUT = koffi.struct('INPUT', { type: 'uint32', u: U });
  const SendInput = u.func('uint32 __stdcall SendInput(uint32 n, INPUT *p, int size)');
  koffi.struct('POINT', { x: 'int32', y: 'int32' });
  const CI = koffi.struct('CURSORINFO', { size: 'uint32', flags: 'uint32', cursor: 'uintptr_t', at: 'POINT' });
  const getCursor = u.func('bool __stdcall GetCursorInfo(_Inout_ CURSORINFO *ci)');
  const loadCursor = u.func('uintptr_t __stdcall LoadCursorW(uintptr_t inst, uintptr_t id)');
  const shapes = new Map(Object.entries({ 32512: 'default', 32513: 'text', 32514: 'wait', 32515: 'crosshair', 32642: 'nwse-resize', 32643: 'nesw-resize', 32644: 'ew-resize', 32645: 'ns-resize', 32646: 'move', 32648: 'not-allowed', 32649: 'pointer', 32650: 'progress', 32651: 'help' }).map(([id, css]) => [String(loadCursor(0, +id)), css]));
  const metric = u.func('int __stdcall GetSystemMetrics(int i)');
  const size = koffi.sizeof(INPUT);
  const mouse = (flags, dx = 0, dy = 0, data = 0) => SendInput(1, { type: 0, u: { mi: { dx, dy, data, flags, time: 0, extra: 0 } } }, size);
  const move = (x, y) => {
    const [vx, vy, vw, vh] = [76, 77, 78, 79].map(i => metric(i));
    mouse(0x0001 | 0x8000 | 0x4000, Math.floor(((x - vx) * 65536 + 32768) / vw), Math.floor(((y - vy) * 65536 + 32768) / vh));
  };
  const DOWN = [[0x2, 0], [0x20, 0], [0x8, 0], [0x80, 1], [0x80, 2]];
  let ax = 0, ay = 0;
  return {
    move,
    shape() {
      const ci = { size: koffi.sizeof(CI), flags: 0, cursor: 0, at: { x: 0, y: 0 } };
      if (!getCursor(ci)) return 'default';
      return ci.flags === 0 ? 'none' : shapes.get(String(ci.cursor)) || 'default'; // caché par un jeu ou une vidéo
    },
    button(b, down, x, y) { move(x, y); const [f, d] = DOWN[b]; mouse(down ? f : f << 1, 0, 0, d); },
    wheel(dx, dy) {
      ax += dx * 1.2; ay -= dy * 1.2; // 100 px = un cran (120)
      const ix = Math.trunc(ax), iy = Math.trunc(ay);
      if (iy) { mouse(0x0800, 0, 0, iy); ay -= iy; }
      if (ix) { mouse(0x1000, 0, 0, ix); ax -= ix; }
    },
    key(code, down) {
      const { win } = KEYS.get(code);
      const ki = code === 'Pause' ? { vk: 0x13, scan: 0, flags: 0 } : { vk: 0, scan: win & 0xff, flags: 0x8 | (win > 0xff ? 1 : 0) };
      SendInput(1, { type: 1, u: { ki: { ...ki, flags: ki.flags | (down ? 0 : 2), time: 0, extra: 0 } } }, size);
    },
    toNative: (d, x, y) => {
      const r = screen.dipToScreenRect(null, d.bounds);
      return [r.x + Math.min(r.width - 1, Math.floor(x * r.width)), r.y + Math.min(r.height - 1, Math.floor(y * r.height))];
    }
  };
}

function mac() {
  const cg = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices');
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
  koffi.struct('CGPoint', { x: 'double', y: 'double' });
  const newMouse = cg.func('void *CGEventCreateMouseEvent(void *src, uint32 type, CGPoint p, uint32 button)');
  const newKey = cg.func('void *CGEventCreateKeyboardEvent(void *src, uint16 key, bool down)');
  const newWheel = cg.func('void *CGEventCreateScrollWheelEvent2(void *src, uint32 unit, uint32 count, int32 w1, int32 w2, int32 w3)');
  const setInt = cg.func('void CGEventSetIntegerValueField(void *e, uint32 field, int64 v)');
  const getFlags = cg.func('uint64 CGEventGetFlags(void *e)');
  const setFlags = cg.func('void CGEventSetFlags(void *e, uint64 f)');
  const post = cg.func('void CGEventPost(uint32 tap, void *e)');
  const release = cf.func('void CFRelease(void *o)');
  const MODS = { ShiftLeft: 0x20002, ShiftRight: 0x20004, ControlLeft: 0x40001, ControlRight: 0x42000, AltLeft: 0x80020, AltRight: 0x80040, MetaLeft: 0x100008, MetaRight: 0x100010 };
  const held = new Set();
  const flags = () => [...held].reduce((f, k) => f | MODS[k], 0);
  let btn = -1;
  const fire = (e, extra = 0n) => { setFlags(e, BigInt(flags()) | extra); post(0, e); release(e); };
  const TYPES = [[1, 2, 6], [25, 26, 27], [3, 4, 7]];
  const types = b => TYPES[b] || TYPES[1];
  const cgBtn = b => [0, 2, 1, 3, 4][b];
  let ax = 0, ay = 0;
  return {
    move(x, y) { fire(newMouse(null, btn < 0 ? 5 : types(btn)[2], { x, y }, btn < 0 ? 0 : cgBtn(btn))); },
    button(b, down, x, y, clicks) {
      const e = newMouse(null, types(b)[down ? 0 : 1], { x, y }, cgBtn(b));
      setInt(e, 1, clicks);
      btn = down ? b : -1;
      fire(e);
    },
    wheel(dx, dy) {
      ax -= dx; ay -= dy;
      const ix = Math.trunc(ax), iy = Math.trunc(ay);
      if (ix || iy) fire(newWheel(null, 0, 2, iy, ix, 0));
      ax -= ix; ay -= iy;
    },
    key(code, down, repeat) {
      const k = KEYS.get(code).mac;
      if (k < 0) return;
      if (MODS[code]) down ? held.add(code) : held.delete(code);
      const e = newKey(null, k, down);
      if (repeat) setInt(e, 8, 1);
      fire(e, BigInt(getFlags(e)) & 0xa00000n); // garde les drapeaux Fn / pavé numérique
    },
    toNative: ({ bounds: b }, x, y) => [b.x + Math.min(b.width - 1, x * b.width), b.y + Math.min(b.height - 1, y * b.height)]
  };
}

function linux() {
  const x11 = koffi.load('libX11.so.6');
  const xt = koffi.load('libXtst.so.6');
  const dpy = x11.func('void *XOpenDisplay(const char *name)')(null);
  if (!dpy) throw new Error('serveur X11 introuvable');
  const flush = x11.func('int XFlush(void *d)');
  const fMove = xt.func('int XTestFakeMotionEvent(void *d, int screen, int x, int y, unsigned long delay)');
  const fBtn = xt.func('int XTestFakeButtonEvent(void *d, unsigned int b, int down, unsigned long delay)');
  const fKey = xt.func('int XTestFakeKeyEvent(void *d, unsigned int k, int down, unsigned long delay)');
  const click = b => { fBtn(dpy, b, 1, 0); fBtn(dpy, b, 0, 0); };
  let ax = 0, ay = 0;
  return {
    move(x, y) { fMove(dpy, -1, x, y, 0); flush(dpy); },
    button(b, down, x, y) { fMove(dpy, -1, x, y, 0); fBtn(dpy, [1, 2, 3, 8, 9][b], down ? 1 : 0, 0); flush(dpy); },
    wheel(dx, dy) {
      ax += dx; ay += dy;
      for (; ay >= 100; ay -= 100) click(5);
      for (; ay <= -100; ay += 100) click(4);
      for (; ax >= 100; ax -= 100) click(7);
      for (; ax <= -100; ax += 100) click(6);
      flush(dpy);
    },
    key(code, down, repeat) { if (!repeat) { fKey(dpy, KEYS.get(code).linux + 8, down ? 1 : 0, 0); flush(dpy); } }, // X11 répète tout seul
    toNative: (d, x, y) => {
      const s = d.scaleFactor, b = d.bounds;
      const o = screen.dipToScreenPoint ? screen.dipToScreenPoint({ x: b.x, y: b.y }) : { x: b.x * s, y: b.y * s };
      const w = Math.round(b.width * s), h = Math.round(b.height * s);
      return [Math.round(o.x) + Math.min(w - 1, Math.floor(x * w)), Math.round(o.y) + Math.min(h - 1, Math.floor(y * h))];
    }
  };
}

let backend, failure;
function get() {
  if (backend || failure) return backend;
  try { backend = { win32: windows, darwin: mac, linux }[process.platform](); } catch (e) { failure = e; console.error('contrôle indisponible :', e.message); }
  return backend;
}

export const cursorShape = () => get()?.shape?.() || 'default';

// Un contrôleur par connexion : il sait ce qui est enfoncé et relâche tout à la fin.
export function controller(swapCtrlMeta) {
  const keys = new Set(), buttons = new Set();
  let lastSeq = 0, last = [0, 0], click = { t: 0, n: 0, b: -1, x: 0, y: 0 };
  const swap = c => (swapCtrlMeta ? c.replace(/^(Control|Meta)/, m => (m === 'Control' ? 'Meta' : 'Control')) : c);
  const at = m => {
    const d = screen.getAllDisplays().find(d => String(d.id) === m.s);
    const n = v => Math.min(1, Math.max(0, Number(v) || 0));
    return d ? (last = backend.toNative(d, n(m.x), n(m.y))) : null;
  };
  return {
    handle(m) {
      if (!get()) return;
      if (m.t === 'm' || m.t === 'b') {
        if (m.n <= lastSeq) { if (m.t === 'm') return; } else lastSeq = m.n; // mouvement arrivé en retard
        const p = at(m);
        if (!p) return;
        if (m.t === 'm') return void backend.move(...p);
        const b = m.b | 0;
        if (b < 0 || b > 4 || (!m.d && !buttons.has(b))) return;
        if (m.d) {
          const near = Math.hypot(p[0] - click.x, p[1] - click.y) < 5;
          click = { b, x: p[0], y: p[1], t: Date.now(), n: near && click.b === b && Date.now() - click.t < 450 ? click.n + 1 : 1 };
          buttons.add(b);
        } else buttons.delete(b);
        backend.button(b, !!m.d, ...p, click.n);
      } else if (m.t === 'w') {
        const n = v => Math.max(-3000, Math.min(3000, Number(v) || 0));
        backend.wheel(n(m.x), n(m.y));
      } else if (m.t === 'k') {
        const code = swap(String(m.c));
        if (!KEYS.has(code) || (!m.d && !keys.has(code))) return;
        m.d ? keys.add(code) : keys.delete(code);
        backend.key(code, !!m.d, !!m.r);
      } else if (m.t === 'up') this.releaseAll();
    },
    releaseAll() {
      if (!backend) return;
      for (const k of keys) backend.key(k, false, false);
      for (const b of buttons) backend.button(b, false, ...last, 1);
      keys.clear(); buttons.clear();
    }
  };
}
