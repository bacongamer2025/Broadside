// Things on the water besides boats: mines, smoke screens, sharks and waterspouts.
import * as THREE from 'three';
import { SKIES } from './sea.js';
import { clamp, smooth, dampAng } from './util.js';

export const MINES = 3, MINE_T = 22, SMOKE_T = 24, SCREEN_T = 6;
const MINE = { r: 6.5, hull: 260, dmg: 150, name: 'Mine' }, CLOUD = 9, SHARK_T = 15, REACH = 46;
const R = a => (Math.random() - 0.5) * 2 * a;

export class Extras {
  constructor(g) { this.g = g; this.mines = new Map(); this.clouds = []; this.sharks = new Map(); this.n = 0; this.told = -99; this.tmp = []; }
  // ---------- what a driver can do ----------
  stock(b) { b.mines ??= 2; b.mineT ??= 0; b.smokeT ??= 0; return b; }
  helm(p, b, i, dt) { // p steers b from this computer
    this.stock(b); p.turbo = !!i.turbo; if (i.mine) this.drop(p, b); if (i.smoke && b.smokeT <= 0) { b.smokeT = SMOKE_T; const m = { t: 'smoke', b: b.id }; this.g.h.send(m); this.puff(m); }
  }
  puff(m) { const b = this.g.boats.get(m.b); if (!b) return; if (!b.remote) b.smoke = SCREEN_T; this.g.h.sound('hiss', b.com, 1); }
  drop(p, b) {
    if (b.mines < 1 || this.g.over) return; const w = b.toWorld([0, 0, -b.def.L / 2 - 1.1]); if (this.g.world.height(w[0], w[2]) > -0.6) return; b.mines--; const m = { t: 'mine', i: `${this.g.me}:${this.n++}`, by: p.id, x: w[0], z: w[2] }; this.g.h.send(m); this.lay(m);
  }
  lay(m) {
    if (!this.geo) { const s = new THREE.SphereGeometry(0.52, 18, 12).toNonIndexed(), L = [s], v = new THREE.Vector3(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0); for (const y of [-0.5, 0.15, 0.7]) for (let a = 0; a < 5; a++) { const c = new THREE.CylinderGeometry(0.045, 0.065, 0.2, 7).toNonIndexed(), r = Math.sqrt(1 - y * y), t = a * 1.2566 + y; v.set(Math.sin(t) * r, y, Math.cos(t) * r); c.applyQuaternion(q.setFromUnitVectors(up, v)); c.translate(v.x * 0.58, v.y * 0.58, v.z * 0.58); L.push(c); } this.geo = join(L); this.mat = new THREE.MeshStandardMaterial({ color: 0x23282b, roughness: 0.55, metalness: 0.6 }); this.lamp = new THREE.SphereGeometry(0.1, 10, 8); }
    const b = new THREE.Mesh(this.geo, this.mat), l = new THREE.Mesh(this.lamp, new THREE.MeshBasicMaterial({ color: 0xff2211, toneMapped: false })), o = new THREE.Group(); b.castShadow = true; l.position.y = 0.6; o.add(b, l); this.g.scene.add(o); this.mines.set(m.i, { id: m.i, by: m.by, x: m.x, z: m.z, t: 0, o, l }); this.g.fx.splash(m.x, m.z, 0.7); this.g.h.sound('splash', [m.x, 0, m.z], 0.5);
    if (this.mines.size > 40) this.clear(this.mines.keys().next().value);
  }
  clear(id) { const m = this.mines.get(id); if (!m) return; this.g.scene.remove(m.o); m.l.material.dispose(); this.mines.delete(id); }
  // a shot that passes through a mine sets it off
  shot(o, d, max) { let b = null; for (const m of this.mines.values()) { const c = [m.x - o[0], m.o.position.y - o[1], m.z - o[2]], t = c[0] * d[0] + c[1] * d[1] + c[2] * d[2]; if (t < 0 || t > max) continue; const r = (c[0] - d[0] * t) ** 2 + (c[1] - d[1] * t) ** 2 + (c[2] - d[2] * t) ** 2; if (r < 0.5) { max = t; b = { t, id: m.id }; } } return b; }
  blow(id, by) { const m = { t: 'boom', i: id, by }; this.g.h.send(m); this.boom(m); }
  boom(m) { // every computer hurts what is its own
    const q = this.mines.get(m.i), g = this.g; if (!q) return; const at = [q.x, q.o.position.y, q.z], by = g.players.get(m.by || q.by); this.clear(m.i); g.fx.explode(at, MINE.r, true); g.h.sound('bigboom', at, 0.8);
    for (const b of g.boats.values()) { if (b.dead || b.remote || (by && by.captain === b.captain) || g.mates(by, g.players.get(b.captain))) continue; const l = b.toLocal(at), D = b.def, r = Math.hypot(Math.max(0, Math.abs(l[0]) - D.B / 2), Math.max(0, Math.abs(l[2]) - D.L / 2)); if (r > MINE.r * 0.7) continue; const k = 1 - r / MINE.r; b.hit([clamp(l[0], -D.B / 2, D.B / 2), -D.draft * 0.4, clamp(l[2], -D.L / 2, D.L / 2)], norm([b.com[0] - at[0], 1.4, b.com[2] - at[2]]), MINE.hull * k * (by?.bot ? 0.6 : 1), 1.5 * k, by?.id); const m2 = { t: 'mined', q: by?.id }; g.h.send(m2); this.scored(m2); }
    for (const p of g.players.values()) { if (!p.alive || !p.local || (p !== by && g.mates(by, p))) continue; const w = g.worldPos(p), r = Math.hypot(w[0] - at[0], w[1] + 0.5 - at[1], w[2] - at[2]); if (r < MINE.r) g.damage(p, MINE.dmg * (1 - r / MINE.r) * (p.seat ? 0.4 : 1), by?.id, norm([w[0] - at[0], 0.5, w[2] - at[2]]), MINE.name); }
  }
  scored(m) { const p = this.g.players.get(m.q); if (!p || p.owner !== this.g.me) return; this.g.mark(p, 'boat'); if (!p.bot) { this.g.h.earn?.(p, 60, 'mined'); this.g.h.local?.(p, 'Your mine hit a boat'); } }
  // can a and b see each other through the smoke?
  hidden(a, b) { const dx = b[0] - a[0], dz = b[2] - a[2], L = dx * dx + dz * dz || 1; for (const c of this.clouds) { const t = clamp(((c.x - a[0]) * dx + (c.z - a[2]) * dz) / L, 0, 1), r = 3.5 + Math.min(4, c.t * 1.2); if ((a[0] + dx * t - c.x) ** 2 + (a[2] + dz * t - c.z) ** 2 < r * r) return true; } return false; }

  // ---------- one step ----------
  step(dt) {
    const g = this.g, S = g.sea;
    for (const b of g.boats.values()) {
      this.stock(b); if (b.mines < MINES) { b.mineT += dt; if (b.mineT > MINE_T) { b.mineT = 0; b.mines++; } } b.smokeT = Math.max(0, b.smokeT - dt); if (g.god && g.players.get(b.captain)?.bot === false) { b.mines = MINES; b.nitro = 1; b.smokeT = Math.min(b.smokeT, 4); }
      if (b.smoke > 0) { b.cloudT = (b.cloudT || 0) - dt; if (b.cloudT <= 0) { b.cloudT = 0.3; const w = b.toWorld([0, 0, -b.def.L / 2]); this.clouds.push({ x: w[0], z: w[2], t: 0 }); } }
    }
    for (const c of this.clouds) c.t += dt; if (this.clouds.length && this.clouds[0].t > CLOUD) this.clouds.shift();
    for (const m of [...this.mines.values()]) {
      m.t += dt; if (m.t > 110) { this.clear(m.id); continue; } if (m.t < 1.6) continue; const by = g.players.get(m.by);
      for (const b of g.boats.values()) { if (b.remote || b.dead || Math.abs(b.com[0] - m.x) + Math.abs(b.com[2] - m.z) > b.def.L + 4) continue; const c = g.players.get(b.captain); if (!b.captain || (by && (by.captain === b.captain || g.mates(by, c)))) continue; const l = b.toLocal([m.x, S.height(m.x, m.z), m.z]); if (Math.abs(l[0]) < b.def.B / 2 + 0.7 && Math.abs(l[2]) < b.def.L / 2 + 0.7 && l[1] < b.def.free + 1) { this.blow(m.id); break; } }
    }
    this.sharkStep(dt); this.spoutStep(dt);
  }
  // ---------- sharks: swim too long in deep water and one finds you ----------
  sharkStep(dt) {
    const g = this.g; for (const p of g.players.values()) {
      const deep = p.alive && p.mode === 'swim' && !p.boat && g.world.height(p.p[0], p.p[2]) < -4.5 && !p.cargo; p.swimT = deep ? (p.swimT || 0) + dt : Math.max(0, Math.min(p.swimT || 0, 20) - dt * 4); let s = this.sharks.get(p.id);
      if (!deep || p.swimT < 6) { if (s && (s.go += dt) > 4) { g.scene.remove(s.o); this.sharks.delete(p.id); } else if (s) { s.r += dt * 6; this.swim(s, p, dt); } continue; }
      if (!s) { if (this.sharks.size > 4) continue; s = { a: Math.random() * 6.28, r: 26, go: 0, o: this.fish(), bite: 0, y: -1.2, yaw: 0, x: p.p[0], z: p.p[2] }; g.scene.add(s.o); this.sharks.set(p.id, s); if (p.local && !p.bot) g.h.local?.(p, 'A shark! Get out of the water'); }
      s.go = 0; const want = p.swimT < SHARK_T ? 5 + 18 * (1 - (p.swimT - 6) / (SHARK_T - 6)) : s.bite > 0 ? 7 : 0.6; s.r += (want - s.r) * Math.min(1, dt * (want < 1 ? 1.8 : 1.2)); s.bite -= dt; this.swim(s, p, dt);
      if (p.swimT > SHARK_T && s.r < 1.5 && s.bite <= 0) { s.bite = 3.6; g.fx.splash(p.p[0], p.p[2], 1.8); g.h.sound('splash', p.p, 1); for (let i = 0; i < 2; i++) g.fx.impact([p.p[0], g.sea.height(p.p[0], p.p[2]), p.p[2]], [0, 1, 0], 'flesh'); if (p.local) g.damage(p, 34, null, [Math.sin(s.yaw), 0.3, Math.cos(s.yaw)], 'shark'); }
    }
    for (const [id, s] of this.sharks) if (!g.players.has(id)) { g.scene.remove(s.o); this.sharks.delete(id); }
  }
  swim(s, p, dt) {
    const c = p.alive ? p.p : [s.cx ?? s.x, 0, s.cz ?? s.z]; s.cx = c[0]; s.cz = c[2]; s.a += dt * clamp(7 / Math.max(s.r, 2.5), 0.25, 1.7); const x = c[0] + Math.sin(s.a) * s.r, z = c[2] + Math.cos(s.a) * s.r, vx = x - s.x, vz = z - s.z; if (vx * vx + vz * vz > 1e-6) s.yaw = dampAng(s.yaw, Math.atan2(vx, vz), 6, dt); s.x = x; s.z = z; s.t = (s.t || 0) + dt;
    const h = this.g.sea.height(x, z), y = h - (s.r < 2.4 ? 0.25 : 0.52) - smooth(16, 26, s.r) * 1.3; s.o.position.set(x, Math.max(y, this.g.world.height(x, z) + 0.4), z); s.o.rotation.set(0, s.yaw + Math.sin(s.t * 7) * 0.09, 0); s.o.userData.tail.rotation.y = Math.sin(s.t * 7 - 1) * 0.5; if (s.r < 18 && Math.random() < 0.5) this.g.sv.paint(x, z, 0.5, 0.35);
  }
  fish() {
    if (!this.fg) {
      const body = (n, L, w, hh, tip) => { const P = [], N = 10, M = 16; for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const q = (i, j) => { const u = i / N, a = j / M * 6.2832, k = Math.pow(Math.sin(Math.PI * Math.min(1, 0.02 + u * 0.98)), 0.75) * (u > 0.5 ? 1 - (u - 0.5) * tip : 1); return [Math.sin(a) * w * k, Math.cos(a) * hh * k, L * (0.5 - u)]; }, a = q(i, j), b = q(i + 1, j), c = q(i + 1, j + 1), d = q(i, j + 1); P.push(...a, ...b, ...c, ...a, ...c, ...d); } return P; }, fin = (a, b, c, t) => { const s = [t[0] / 2, t[1] / 2, t[2] / 2], P = [], A = a.map((v, i) => v + s[i]), B = b.map((v, i) => v + s[i]), A2 = a.map((v, i) => v - s[i]), B2 = b.map((v, i) => v - s[i]); P.push(...A, ...B, ...c, ...B2, ...A2, ...c, ...A, ...A2, ...c, ...B, ...c, ...B2); return P; };
      const mk = P => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g; };
      this.fg = mk([...body(0, 3.1, 0.36, 0.4, 1.1), ...fin([0, 0.34, 0.35], [0, 0.34, -0.35], [0, 1.02, -0.42], [0.07, 0, 0]), ...fin([0.2, -0.1, 0.6], [0.2, -0.1, 0.1], [1.05, -0.35, -0.2], [0, 0.06, 0]), ...fin([-0.2, -0.1, 0.6], [-0.2, -0.1, 0.1], [-1.05, -0.35, -0.2], [0, 0.06, 0])]); this.ft = mk([...fin([0, 0.1, 0.1], [0, -0.1, 0], [0, 0.75, -0.55], [0.05, 0, 0]), ...fin([0, 0.1, 0.1], [0, -0.1, 0], [0, -0.5, -0.4], [0.05, 0, 0])]); this.fm = new THREE.MeshStandardMaterial({ color: 0x4d5a63, roughness: 0.45, side: THREE.DoubleSide });
    }
    const o = new THREE.Group(), b = new THREE.Mesh(this.fg, this.fm), t = new THREE.Mesh(this.ft, this.fm); t.position.z = -1.42; o.add(b, t); o.userData.tail = t; return o;
  }
  // ---------- waterspouts: only in storms. Where one is follows from the time alone, so everybody sees the same ----------
  spoutAt() {
    const g = this.g, t = g.sea.t; if (!SKIES[g.sv.skyName]?.bolts) return null; const c = (t % 130) / 130, k = smooth(0.12, 0.2, c) * (1 - smooth(0.78, 0.88, c)); if (k <= 0) return null; const n = Math.floor(t / 130), S = Math.min(g.world.size, 1250) * 0.36, a = n * 2.4 + t * 0.017, x = Math.sin(a) * S * (0.55 + 0.4 * Math.sin(n * 1.7 + t * 0.011)), z = Math.cos(a * 1.31 + n) * S * (0.55 + 0.4 * Math.cos(n * 2.9 + t * 0.013)); return { x, z, k: k * smooth(1, 5, -g.world.height(x, z)) };
  }
  spoutStep(dt) {
    const g = this.g, s = this.spout = this.spoutAt(); if (!s || s.k < 0.05) return;
    for (const b of g.boats.values()) {
      const dx = s.x - b.com[0], dz = s.z - b.com[2], d = Math.hypot(dx, dz) || 0.1; if (d > REACH * 2.4) { continue; } for (const p of g.players.values()) if (p.local && !p.bot && p.boat === b && this.g.time - this.told > 25) { this.told = this.g.time; g.h.local?.(p, 'Waterspout! Steer away from it'); }
      if (d > REACH || b.remote || b.god || g.time < (b.letGo ?? 0)) { b.spinT = 0; continue; } const m = b.def.mass, ux = dx / d, uz = dz / d, v = b.vel, vt = v[0] * uz - v[2] * ux, vr = v[0] * ux + v[2] * uz, near = smooth(17, 8, d) * s.k, far = smooth(REACH, 14, d) * s.k, gr = Math.min(1, 4200 / m + 0.3);
      // carried round and round, pulled in, lifted, and thrown out again after a few seconds
      const at = ((2 + 7 * near) * far - vt) * (0.5 + 1.5 * near) * far * gr, ar = ((clamp((d - 4) * 0.6, -3, 8) * far - vr) * (1.5 + 2 * near) + vt * vt / Math.max(d, 3) * 1.15) * Math.sqrt(far) * gr, lift = near * gr * (b.com[1] > 8 ? 6 : 17.5 - v[1] * 2); b.body.rigidImpulse([b.com[0] + b.fwd[0] * 0.4, b.com[1] + 0.15, b.com[2] + b.fwd[2] * 0.4], (ux * ar + uz * at) * m * dt, lift * m * dt, (uz * ar - ux * at) * m * dt);
      if (near > 0.3) { b.airT = 0.5; b.spinT = (b.spinT || 0) + dt; b.hurt(b.def.hp * 0.025 * dt, null, 'spout'); if (b.spinT > 5.5) { b.letGo = g.time + 14; b.body.rigidImpulse(b.com, -ux * 7 * m, 2 * m, -uz * 7 * m); } }
    }
    for (const p of g.players.values()) if (p.local && p.alive && !p.boat) { const dx = s.x - p.p[0], dz = s.z - p.p[2], d = Math.hypot(dx, dz) || 0.1; if (d < 24) { const k = s.k * (1 - d / 24) * 22; p.v[0] += (dx / d * 0.7 + dz / d) * k * dt; p.v[2] += (dz / d * 0.7 - dx / d) * k * dt; } }
  }
  spoutMesh() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 36, true); g.translate(0, 0.5, 0); this.su = { uT: { value: 0 }, uK: { value: 0 }, uC: { value: new THREE.Color() }, uF: { value: 1 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.su, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'uniform float uT, uK; varying vec2 vU; varying float vN; varying float vD; void main(){ float y = position.y; vU = vec2(uv.x, y); float r = 1.5 + 3.2 * exp(-y * 22.0) + 1.1 * y + 17.0 * pow(y, 4.0); vec3 p = vec3(position.x * r, y * 95.0, position.z * r); p.x += sin(y * 5.0 + uT * 0.9) * 5.0 * y * (1.2 - y * 0.5); p.z += cos(y * 4.0 + uT * 0.7) * 5.0 * y * (1.2 - y * 0.5); vec4 w = modelViewMatrix * vec4(p, 1.0); vec3 n = normalize(normalMatrix * vec3(position.x, 0.0, position.z)); vN = abs(dot(n, normalize(-w.xyz))); vD = length(w.xyz); gl_Position = projectionMatrix * w; }',
      fragmentShader: 'uniform float uT, uK, uF; uniform vec3 uC; varying vec2 vU; varying float vN, vD; float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); } float n(vec2 p, float w){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); float a = mod(i.x, w), b = mod(i.x + 1.0, w); return mix(mix(h(vec2(a, i.y)), h(vec2(b, i.y)), f.x), mix(h(vec2(a, i.y + 1.0)), h(vec2(b, i.y + 1.0)), f.x), f.y); } void main(){ float x = vU.x - uT * 0.55 + vU.y * 2.2, y = vU.y; float k = n(vec2(x * 8.0, y * 14.0 - uT * 1.1), 8.0) * 0.6 + n(vec2(x * 20.0, y * 40.0 - uT * 2.0), 20.0) * 0.4; float a = uK * (0.3 + 0.75 * k) * smoothstep(0.0, 0.55, vN) * smoothstep(1.0, 0.72, y) * 0.9; gl_FragColor = vec4(uC * (0.55 + 0.8 * k), a * exp(-pow(vD / uF, 2.0) * 1.3));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
    this.sm = new THREE.Mesh(g, m); this.sm.frustumCulled = false; this.sm.renderOrder = 7; this.g.scene.add(this.sm);
  }
  render(dt) {
    const g = this.g, S = g.sea, B = Math.floor(S.t * 2.2) % 2; for (const m of this.mines.values()) { const h = S.height(m.x, m.z), e = 0.6; m.o.position.set(m.x, h - 0.1 + Math.min(0, m.t - 0.3) * 1.5, m.z); m.o.rotation.set((S.height(m.x, m.z + e) - h) * -0.9, m.x, (S.height(m.x + e, m.z) - h) * 0.9); m.l.visible = m.t < 1.6 || !!B; m.l.material.color.setRGB(m.t < 1.6 ? 1.5 : 3, m.t < 1.6 ? 1.2 : 0.15, 0.08); }
    const s = this.spout; if (s && s.k > 0.02) {
      if (!this.sm) this.spoutMesh(); this.sm.visible = true; this.sm.position.set(s.x, S.height(s.x, s.z) - 0.5, s.z); this.su.uT.value = S.t % 1000; this.su.uK.value = s.k; this.su.uF.value = g.sv.u.uFar.value; this.su.uC.value.copy(g.sv.u.uFog.value).multiplyScalar(0.8).addScalar(0.06 * g.fx.soft.u.uL.value.r + 0.01); const L = g.sv.sunLight.target.position; if (Math.hypot(L.x - s.x, L.z - s.z) < 260) { this.sp = Math.min(10, (this.sp || 0) + dt * 110 * g.fx.q * s.k); while (this.sp > 1) { this.sp--; const a = Math.random() * 6.28, r = 2 + Math.random() * 7, v = 11 - r * 0.6; g.fx.soft.add(s.x + Math.sin(a) * r, S.height(s.x, s.z), s.z + Math.cos(a) * r, Math.cos(a) * v, 3 + Math.random() * 8, -Math.sin(a) * v, RING); } g.sv.paint(s.x + R(5), s.z + R(5), 5, 0.9); }
      this.rush = (this.rush || 0) - dt; if (this.rush <= 0) { this.rush = 0.55; g.h.sound('spout', [s.x, 4, s.z], s.k); }
    } else if (this.sm) this.sm.visible = false;
  }
  reset() { for (const k of [...this.mines.keys()]) this.clear(k); this.clouds.length = 0; }
  dispose() { this.reset(); for (const s of this.sharks.values()) this.g.scene.remove(s.o); if (this.sm) { this.g.scene.remove(this.sm); this.sm.geometry.dispose(); this.sm.material.dispose(); } for (const q of [this.geo, this.mat, this.lamp, this.fg, this.ft, this.fm]) q?.dispose(); }
}
const RING = { c: [0.8, 0.86, 0.9], a: 0.5, s: 1.6, grow: 2.4, g: 3, drag: 0.7, life: 1.5, fade: 0.05 };
function norm(v) { const l = Math.hypot(...v) || 1; return v.map(q => q / l); }
function join(L) { const P = [], N = []; for (const g of L) { P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); g.dispose(); } const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return o; }
