// Ways to play besides a plain battle. The host runs the rules and tells everyone else how things stand.
import * as THREE from 'three';

export const MODES = {
  battle: { name: 'Battle' }, zone: { name: 'Hold the ring' }, waves: { name: 'Waves' }, convoy: { name: 'Convoy' }, sandbox: { name: 'Sandbox' },
};
export const HOLD = { pay: 10, every: 1.5, r: 55, stay: 60 }, WAVE_PAY = n => 100 + n * 50, STOP_PAY = 150;
const POOL = ['marlin', 'marlin', 'warden', 'dart', 'bulldog', 'hammerhead', 'leviathan'], LATE = { 6: 'titan', 8: 'olympus', 10: 'titan' }, // the big ones come late
  rnd = n => Math.floor(Math.random() * n);

export class Mode {
  constructor(g, kind) { this.g = g; this.kind = kind; this.team = kind === 'waves' || kind === 'convoy'; this.oneLife = kind === 'waves'; this.s = {}; this.list = []; this.n = 0; this.sendT = 0; this.mark = null; this.reset(); }
  reset() {
    this.s = {}; this.list = []; this.t = 0; this.n++; if (this.kind === 'waves') this.s = { n: 0, rest: 6, lives: 3, left: 0 };
    if (this.kind === 'zone') this.move(); if (this.kind === 'convoy') { const S = this.g.world.ring, k = this.n === 1 ? rnd(S.length) : this.first ?? 0; this.first = k; this.s = { i: 0, N: 3, start: k, hp: 1 }; this.aim(); }
  }
  // ---------- places ----------
  move() { const g = this.g, W = g.world, B = Math.min(W.size / 2 - 110, this.s.x === undefined ? 340 : 1e9); let best = null, bs = -1; for (let t = 0; t < 60; t++) { const x = (Math.random() * 2 - 1) * B, z = (Math.random() * 2 - 1) * B; if (!W.clear(x, z, 26)) continue; const s = Math.random() * 60 - Math.hypot(x, z) * 0.08 + (this.s.x !== undefined ? Math.min(260, Math.hypot(x - this.s.x, z - this.s.z)) - Math.max(0, Math.hypot(x - this.s.x, z - this.s.z) - 420) : 0); if (s > bs) { bs = s; best = { x, z }; } } best ||= W.spawns[rnd(W.spawns.length)]; this.s = { x: best.x, z: best.z, r: HOLD.r, t: HOLD.stay, by: '' }; this.acc = 0; }
  aim() { const S = this.g.world.ring, q = S[(this.s.start + 4 * (this.s.i + 1)) % S.length]; this.s.x = q.x; this.s.z = q.z; this.s.r = 32; }
  startAt(p) { // where a boat of this crew should come in, or null for the usual place
    const g = this.g, W = g.world; if (this.kind !== 'convoy' || p.bot) return null; const c = this.cargo(), b = c && g.boatOf(c), S = W.ring[this.s.start], at = b && !b.dead ? { x: b.com[0], z: b.com[2], yaw: b.yaw } : S; if (p.cargo) return S;
    for (const r of [26, 36, 48, 62, 80]) for (let k = 0; k < 8; k++) { const a = at.yaw + Math.PI / 2 + k * 0.785, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r; if (W.clear(x, z, 10) && ![...g.boats.values()].some(q => Math.hypot(q.com[0] - x, q.com[2] - z) < 16)) return { x, z, yaw: at.yaw }; } return null;
  }
  // a safe way through the islands for the cargo boat: the next point to steer at
  route(x, z) {
    const W = this.g.world, C = 12, N = Math.floor((W.size - 70) / C), o = -N * C / 2, s = this.s, I = v => Math.max(0, Math.min(N - 1, Math.round((v - o) / C))), P = i => [o + (i % N) * C, o + Math.floor(i / N) * C]; if (!this.open) { this.open = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) { const [a, b] = P(i); this.open[i] = W.clear(a, b, 11) ? 1 : 0; } }
    if (this.pathFor !== s.x + ',' + s.z) { // spread out from the stop once, then every place knows which way is closer
      this.pathFor = s.x + ',' + s.z; const D = this.D = new Float32Array(N * N).fill(1e9); let L = []; const g = I(s.z) * N + I(s.x); D[g] = 0; L.push(g); while (L.length) { const M = []; for (const i of L) for (let dz = -1; dz < 2; dz++) for (let dx = -1; dx < 2; dx++) { const X = i % N + dx, Z = Math.floor(i / N) + dz, j = Z * N + X, d = D[i] + Math.hypot(dx, dz); if (X < 0 || Z < 0 || X >= N || Z >= N || !this.open[j] || d >= D[j] - 1e-3) continue; D[j] = d; M.push(j); } L = M; } }
    let i = I(z) * N + I(x); for (let n = 0; n < 4; n++) { let b = i, bd = this.D[i]; for (let dz = -1; dz < 2; dz++) for (let dx = -1; dx < 2; dx++) { const X = i % N + dx, Z = Math.floor(i / N) + dz; if (X < 0 || Z < 0 || X >= N || Z >= N) continue; if (this.D[Z * N + X] < bd) { bd = this.D[Z * N + X]; b = Z * N + X; } } i = b; } const q = P(i); return this.D[i] < 1.5 || this.D[i] > 1e8 ? [s.x, s.z] : q;
  }
  cargo() { for (const p of this.g.players.values()) if (p.cargo) return p; return null; }
  // ---------- rules, on the host ----------
  say(text, pay = 0, best = 0) { const m = { t: 'note', text, pay, best }; this.g.h.send(m); this.g.onEvent(m); }
  over(title, win) { const m = { t: 'over', win: null, side: win, name: '', title }; this.g.h.send(m); this.g.finish(m); }
  step(dt) {
    const g = this.g; if (g.over || !g.h.isHost()) return; this.t += dt; const s = this.s;
    if (this.kind === 'zone') {
      s.t -= dt; const in_ = new Set(); for (const b of g.boats.values()) { if (b.dead || !b.captain || Math.hypot(b.com[0] - s.x, b.com[2] - s.z) > s.r) continue; const c = g.players.get(b.captain); if (c && g.aboard(b, p => p.captain === b.captain)) in_.add(b.captain); } const by = in_.size === 1 ? [...in_][0] : in_.size ? '!' : ''; if (by !== s.by) { s.by = by; this.acc = 0; }
      if (by && by !== '!') { this.acc += dt; if (this.acc >= HOLD.every) { this.acc -= HOLD.every; const m = { t: 'pts', p: by, n: 1 }; g.h.send(m); g.onEvent(m); } } if (s.t <= 0) { this.move(); this.say('The ring has moved'); }
    }
    if (this.kind === 'waves') this.waves(dt, s); if (this.kind === 'convoy') this.convoy(dt, s);
    this.sendT += dt; if (this.sendT > 0.4) { this.sendT = 0; g.h.send({ t: 'mode', s }); }
  }
  waves(dt, s) {
    const g = this.g; if (s.rest > 0) { s.rest -= dt; if (s.rest > 0) return; s.rest = 0; s.n++; const k = Math.min(7, 1 + Math.ceil(s.n * 0.7)), top = Math.min(POOL.length, 2 + s.n); this.list = Array.from({ length: k }, (_, i) => i === 0 ? LATE[s.n] || (s.n > 10 ? (s.n % 2 ? 'olympus' : 'titan') : POOL[top - 1]) : POOL[rnd(top)]); s.left = k; this.n++; this.t = 0; this.say(`Wave ${s.n}: ${k} boat${k > 1 ? 's' : ''}`); return; }
    let left = 0, seen = 0; for (const p of g.players.values()) if (p.bot && p.captain === p.id) { seen++; if (!p.out) left++; } s.left = seen ? left : this.list.length; if (this.t > 3 && seen && !left) { this.list = []; s.rest = 9; if (s.n % 2 === 0 && s.lives < 5) s.lives++; this.say(`Wave ${s.n} beaten`, WAVE_PAY(s.n), s.n); }
  }
  convoy(dt, s) {
    const g = this.g, c = this.cargo(), b = c && g.boatOf(c); if (!b || b.dead) { if (this.t > 3 && c?.born) this.over('The cargo boat was sunk', false); return; } s.hp = b.hp / b.def.hp; if (Math.hypot(b.com[0] - s.x, b.com[2] - s.z) > s.r) return; s.i++; if (s.i >= s.N) return this.over('The cargo got through', true); this.aim(); this.say(`Stop ${s.i} of ${s.N} reached`, STOP_PAY);
  }
  // somebody's boat went down
  lost(cap) { if (this.kind !== 'waves' || !cap || cap.bot || this.g.over || !this.g.h.isHost()) return; const s = this.s; s.lives--; if (s.lives < 0) { s.lives = 0; this.over(s.n > 1 ? `You held out for ${s.n - 1} wave${s.n > 2 ? 's' : ''}` : 'Wave 1 got you', false); } else this.say(s.lives ? `${s.lives} spare boat${s.lives > 1 ? 's' : ''} left` : 'That was the last spare boat'); }
  // ---------- what people see ----------
  label(goal) {
    const s = this.s, g = this.g; if (this.kind === 'sandbox') return 'Sandbox'; if (this.kind === 'zone') { const c = g.players.get(s.by); return `First to ${goal}.  ${s.by === '!' ? 'Ring contested' : c ? `${c.name} holds the ring` : 'Ring is empty'}.  Moves in ${Math.max(0, Math.ceil(s.t ?? 0))}`; }
    if (this.kind === 'waves') return s.rest > 0 ? `Wave ${s.n + 1} in ${Math.ceil(s.rest)}.  Spare boats: ${s.lives}` : `Wave ${s.n}: ${s.left} left.  Spare boats: ${s.lives}`; if (this.kind === 'convoy') return `Guard the cargo boat.  Stop ${Math.min(s.N, s.i + 1)} of ${s.N}.  Hull ${Math.round(s.hp * 100)}%`; return `First to ${goal}`;
  }
  get point() { return this.s.x === undefined ? null : { x: this.s.x, z: this.s.z, r: this.s.r, name: this.kind === 'zone' ? 'Ring' : 'Next stop' }; }
  tint() { const c = this.kind === 'zone' && this.g.players.get(this.s.by); return this.kind === 'convoy' ? 0x7dffa0 : this.s.by === '!' ? 0xff5a43 : c ? c.color : 0xffd27a; }
  render(dt) {
    const q = this.point, g = this.g; if (!q) { if (this.mark) this.mark.visible = false; return; }
    if (!this.mark) {
      const G = this.mark = new THREE.Group(), cyl = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true); cyl.translate(0, 0.5, 0); this.mat = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color() } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float h; void main(){ h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'uniform vec3 uC; varying float h; void main(){ gl_FragColor = vec4(uC * pow(max(1.0 - h, 0.0), 2.2) * 0.42, 1.0); }' });
      this.wall = new THREE.Mesh(cyl, this.mat); this.wall.frustumCulled = false; this.ball = new THREE.InstancedMesh(new THREE.SphereGeometry(0.75, 14, 10), this.bm = new THREE.MeshStandardMaterial({ color: 0xff6a12, roughness: 0.45, emissiveIntensity: 0.7 }), 16); this.ball.frustumCulled = false; this.ball.castShadow = true; G.add(this.wall, this.ball); g.scene.add(G); this.M = new THREE.Matrix4();
    }
    this.mark.visible = true; const c = this.tint(); this.mat.uniforms.uC.value.set(c); this.bm.emissive.set(c); this.wall.position.set(q.x, -1.5, q.z); this.wall.scale.set(q.r, 13, q.r); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, x = q.x + Math.sin(a) * q.r, z = q.z + Math.cos(a) * q.r; this.M.makeTranslation(x, Math.max(g.sea.height(x, z), g.world.height(x, z)) + 0.2, z); this.ball.setMatrixAt(i, this.M); } this.ball.instanceMatrix.needsUpdate = true;
    if (this.kind === 'convoy') this.boxes();
  }
  boxes() { // containers on the cargo boat's after deck
    const c = this.cargo(), b = c && this.g.boatOf(c); if (!b) { if (this.load) this.load.visible = false; return; } if (!this.load) { this.load = new THREE.Group(); const G = new THREE.BoxGeometry(1.25, 1.15, 1.0); [[-0.66, 0, 0xc8452e], [0.66, 0, 0x2f6fb0], [0, 1.17, 0xe0a52c]].forEach(([x, y, col]) => { const m = new THREE.Mesh(G, new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.3 })); m.position.set(x, y, 0); m.castShadow = m.receiveShadow = true; this.load.add(m); }); this.g.scene.add(this.load); } this.load.visible = true; this.load.position.set(...b.toWorld([0, b.def.deck + 0.58, -2.45])); this.load.quaternion.copy(b.quat);
  }
  dispose() { for (const G of [this.mark, this.load]) if (G) { this.g.scene.remove(G); G.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); } this.mark = this.load = null; }
}
