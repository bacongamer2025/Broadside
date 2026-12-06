// Online play. The Mac app runs a small server: the game's files on one port and a relay on the next, so
// friends only need a link. Positions go out 20 times a second and may be dropped; shots and hits may not.
import { NF } from './boat.js';
export const VER = 3; // goes up whenever old and new versions can no longer play together
export const PORTS = { http: 8792, ws: 8793 };
// a game code is the host's internet address written short: seven characters, no I, O, 0 or 1 to mix up
const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function gameCode(ip) { const p = String(ip).split('.').map(Number); if (p.length !== 4 || p.some(n => !(n >= 0 && n < 256 && Number.isInteger(n)))) return ''; let n = ((p[0] * 256 + p[1]) * 256 + p[2]) * 256 + p[3], s = ''; for (let i = 0; i < 7; i++) { s = AB[n % 32] + s; n = Math.floor(n / 32); } return s.slice(0, 4) + '-' + s.slice(4); }
export function fromCode(c) { const s = String(c).toUpperCase().replace(/[\s-]/g, ''); if (s.length !== 7 || /[^A-Z2-9]/.test(s) || [...s].some(ch => !AB.includes(ch))) return null; let n = 0; for (const ch of s) n = n * 32 + AB.indexOf(ch); if (n >= 2 ** 32) return null; return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
const enc = new TextEncoder(), dec = new TextDecoder();

export class Net {
  // h: { game() , toast, onWorld(msg), onChange(), world() -> settings the host shares }
  constructor(h) { this.h = h; this.ws = null; this.id = 0; this.metas = new Map(); this.status = 'offline'; this.sendT = 0; this.metaT = 0; this.seen = new Map(); this.nodeT = new Map(); }
  get on() { return !!this.ws && this.ws.readyState === 1 && this.id > 0; }
  get me() { return this.on ? this.id : 0; }
  get isHost() { if (!this.on) return true; for (const k of this.metas.keys()) if (k < this.id) return false; return true; }
  connect(url) {
    this.close(); this.status = 'connecting'; this.h.onChange(); let ws; try { ws = typeof url === 'string' ? new WebSocket(url) : url; } catch { this.status = 'failed'; this.h.onChange(); return; } this.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onmessage = e => { if (this.ws === ws) this.recv(e.data); }; ws.onclose = () => { if (this.ws !== ws) return; const was = this.id > 0; this.ws = null; this.id = 0; this.status = was ? 'lost' : 'failed'; this.metas.clear(); this.h.onLost?.(was); this.h.onChange(); };
  }
  close() { const w = this.ws; this.ws = null; this.id = 0; this.metas.clear(); this.status = 'offline'; w?.close(); }
  send(m) { if (this.on && this.playing) this.ws.send(JSON.stringify(m)); }
  recv(d) {
    if (typeof d !== 'string') return this.state(d); let m; try { m = JSON.parse(d); } catch { return; } const g = this.h.game();
    switch (m.t) {
      case 'welcome': this.id = m.id; this.status = 'online'; this.metaT = 9; this.h.onWelcome?.(); this.h.onChange(); break;
      case 'hello': this.metaT = 9; break;
      case 'leave': { const x = this.metas.get(m.id); this.metas.delete(m.id); if (g) for (const p of [...g.players.values()]) if (p.owner === m.id) { if (!p.bot) this.h.toast(`${p.name} left`); g.removePlayer(p.id); } if (g) for (const b of [...g.boats.values()]) if (b.owner === m.id) g.removeBoat(b.id); if (x) this.h.onChange(); break; }
      case 'meta': { const fresh = !this.metas.has(m.id); this.metas.set(m.id, m); if (fresh && m.v !== VER) this.h.toast((m.v || 0) < VER ? 'A friend has an older version of Broadside. Give them the new one' : 'A friend has a newer version of Broadside than you'); if (g && this.playing) this.apply(m, fresh); if (g && fresh) for (const b of g.boats.values()) if (!b.remote && b.holes.length) b.holeS = -1; if (m.world && m.id < this.id) this.h.onWorld(m.world); if (fresh || m.ps.length !== (this.lastN || 0)) { this.lastN = m.ps.length; this.h.onChange(); } break; }
      default: if (g && this.playing) g.onEvent(m);
    }
  }
  // make the local picture match what another computer says it has
  apply(m, fresh) {
    const g = this.h.game(), have = new Set(m.ps.map(p => p.i)), boats = new Set(m.bs.map(b => b.i));
    for (const p of m.ps) { let q = g.players.get(p.i); if (!q) { q = g.addPlayer(p.i, { name: p.n, color: p.c, captain: p.cap, type: p.ty, gen: p.g }); if (!q.bot && !q.cargo) this.h.toast(`${p.n} joined`); } q.name = p.n; q.captain = p.cap; q.type = p.ty; q.gen = p.g; if (q.color !== p.c) { q.color = p.c; q.sailor.view.setColor(p.c); } }
    for (const p of [...g.players.values()]) if (p.owner === m.id && !have.has(p.id)) g.removePlayer(p.id);
    for (const b of m.bs) { const q = g.boats.get(b.i) || g.addBoat(b.i, b.ty, b.c); if (b.cap !== undefined && !(g.time - q.capT < 2.5)) q.captain = b.cap; if (b.k) [q.boost, q.armor, q.punch] = b.k; } for (const b of [...g.boats.values()]) if (b.owner === m.id && !boats.has(b.id)) g.removeBoat(b.id);
  }
  syncAll() { for (const m of this.metas.values()) this.apply(m); this.metaT = 9; }
  meta() { this.metaT = 9; }
  update(dt) {
    if (!this.on) return; const g = this.h.game(); this.metaT += dt; this.sendT += dt;
    if (this.metaT > 1.5) { this.metaT = 0; const L = g && this.playing ? [...g.players.values()].filter(p => p.local) : []; this.ws.send(JSON.stringify({ t: 'meta', v: VER, id: this.id, ps: L.map(p => ({ i: p.id, n: p.name, c: p.color, cap: p.captain, ty: p.type, g: p.gen })), bs: g && this.playing ? [...g.boats.values()].filter(b => !b.remote).map(b => ({ i: b.id, ty: b.key, c: b.paint, cap: b.captain, k: [b.boost, b.armor, b.punch] })) : [], world: this.isHost && this.playing ? this.h.world() : undefined })); }
    if (!g || !this.playing || this.sendT < 0.05) return; this.sendT = Math.min(this.sendT - 0.05, 0.05);
    const L = []; for (const p of g.players.values()) if (p.local) L.push(g.packPlayer(p)); const u = enc.encode(JSON.stringify(L)), o = new Uint8Array(u.length + 4); new Float32Array(o.buffer, 0, 1)[0] = 2; o.set(u, 4); this.ws.send(o);
    for (const b of g.boats.values()) { if (b.remote || b.gone) continue; const [k, gen] = b.id.split('#'), [n, s] = k.split(':'), { f, s: nodes } = b.pack(), t = this.nodeT.get(b.id) || { t: 0, d: -1 }; t.t++; const shape = b.soft > 0 || t.t % 20 === 1 || b.body.damage - t.d > 0.02; if (shape) t.d = b.body.damage; this.nodeT.set(b.id, t); const head = new Float32Array(5 + f.length); head.set([1, +n, +s, +gen, shape ? 1 : 0]); head.set(f, 5); const buf = new Uint8Array(head.byteLength + (shape ? nodes.byteLength : 0)); buf.set(new Uint8Array(head.buffer)); if (shape) buf.set(new Uint8Array(nodes.buffer), head.byteLength); this.ws.send(buf); }
  }
  state(d) {
    const g = this.h.game(); if (!g || !this.playing) return; const k = new Float32Array(d, 0, 1)[0];
    if (k === 2) { let L; try { L = JSON.parse(dec.decode(new Uint8Array(d, 4))); } catch { return; } for (const m of L) g.unpackPlayer(m); return; } if (k !== 1) return;
    const h = new Float32Array(d, 0, NF + 5), b = g.boats.get(`${h[1]}:${h[2]}#${h[3]}`); if (!b || !b.remote) return; const n = b.body.n * 3; if (h[4] && d.byteLength >= NF * 4 + 20 + n * 2) b.netShape = new Int16Array(d.slice(NF * 4 + 20)); b.unpack(h.subarray(5), b.netShape || (b.netShape = new Int16Array(n)));
  }
}
