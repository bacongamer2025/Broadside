// Works out where every joint is, every frame: walking feet, hands that really hold the gun, wheel or
// turret grips, reloads, recoil, swimming, climbing, and a ragdoll. Everything is solved in the sailor's
// own space (feet at the origin, +z forward, +x left).
import * as THREE from 'three';
import { B, DIM as D, BIND, basis, SailorMesh } from './character.js';
import { HandGun, WEAPONS } from './guns.js';
import { clamp, lerp, smooth, damp, dampAng, angDiff } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), E = new THREE.Euler();
const UP = V(0, 1, 0), FW = V(0, 0, 1), qt = Q(), qt2 = Q(), a1 = V(), a2 = V(), a3 = V();
const eul = (x, y, z, o = Q()) => o.setFromEuler(E.set(x, y, z, 'YXZ'));
const bump = (a, b, c, d, t) => smooth(a, b, t) * (1 - smooth(c, d, t));

// two-bone reach: returns the middle joint; `end` is pulled in if it is out of reach
function reach(a, end, l1, l2, pole, mid) {
  const d = a1.copy(end).sub(a); let L = d.length(); const max = (l1 + l2) * 0.998; if (L > max) { end.copy(a).addScaledVector(d, max / L); L = max; } if (L < 0.06) L = 0.06; d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = a2.copy(pole).addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-6) p.set(d.z, 0, -d.x); p.normalize(); return mid.copy(a).addScaledVector(d, x).addScaledVector(p, h);
}

export class Sailor {
  constructor(scene, color, seed = 0) {
    this.view = new SailorMesh(scene, color, seed); this.root = this.view.group; this.guns = WEAPONS.map((_, i) => { const g = new HandGun(i); g.group.visible = false; this.root.add(g.group); return g; });
    this.t = Math.random() * 9; this.ph = 0; this.mv = [0, 0]; this.crouch = 0; this.air = 0; this.swim = 0; this.lean = [0, 0]; this.weapon = 0; this.shown = 0; this.sw = 1; this.recoil = 0; this.kickY = 0; this.reload = -1; this.swing = 9; this.ads = 0; this.hit = 0; this.low = 0; this.mode = 'foot'; this.w = {}; this.flinch = [0, 0]; this.pump = 9; this.bodyYaw = 0; this.hipY = 0;
    const j = this.j = {}; for (const k of ['hips', 'belly', 'chest', 'head', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR', 'hpL', 'hpR', 'knL', 'knR', 'anL', 'anR']) j[k] = V(); this.qHips = Q(); this.qBelly = Q(); this.qChest = Q(); this.qHead = Q(); this.hd = { L: { d: V(0, -1, 0), p: V(-1, 0, 0), c: 0.3, t: 0.2 }, R: { d: V(0, -1, 0), p: V(1, 0, 0), c: 0.3, t: 0.2 } }; this.ft = { L: { p: 0, y: 0.1 }, R: { p: 0, y: -0.1 } }; this.rag = null; this.muzzle = V(); this.muzzleDir = V(0, 0, 1);
  }
  fire(k = 1) { this.recoil = Math.min(1.6, this.recoil + k); this.kickY = (Math.random() - 0.5) * k; if (WEAPONS[this.weapon].id === 'shotgun') this.pump = 0; }
  // s: { mode, vx, vz (local m/s), crouch, air, pitch, twist, weapon, reload 0..1 or -1, ads, hands: {L,R,n}, acc:[x,z], moving }
  update(s, dt) {
    if (this.rag) { this.ragStep(dt, s); return; }
    const j = this.j, T = (this.t += dt); this.mode = s.mode; dt = Math.min(dt, 0.05);
    // ---- weapon swap: lower, change, raise ----
    const want = s.weapon; if (want !== this.weapon) { this.sw = Math.max(0, this.sw - dt * 5.5); if (this.sw <= 0) { this.weapon = want; } } else this.sw = Math.min(1, this.sw + dt * 4.5);
    this.recoil = damp(this.recoil, 0, 13, dt); this.pump += dt; this.swing += dt; this.hit = damp(this.hit, 0, 7, dt); this.ads = damp(this.ads, s.ads ? 1 : 0, 12, dt); this.crouch = damp(this.crouch, s.crouch ? 1 : 0, 10, dt); this.air = damp(this.air, s.air ? 1 : 0, 12, dt); this.mv[0] = damp(this.mv[0], s.vx || 0, 11, dt); this.mv[1] = damp(this.mv[1], s.vz || 0, 11, dt);
    const ax = s.acc || [0, 0]; this.lean[0] = damp(this.lean[0], clamp(ax[0] * 0.02, -0.22, 0.22), 4, dt); this.lean[1] = damp(this.lean[1], clamp(ax[1] * 0.02, -0.22, 0.22), 4, dt);
    const sp = Math.hypot(this.mv[0], this.mv[1]), run = smooth(0.2, 4.6, sp), walk = smooth(0.05, 0.8, sp); this.ph += dt * (walk * 3.2 + sp * 1.55); const sprint = s.sprint && sp > 3.5; this.low = damp(this.low, sprint ? 1 : 0, 8, dt);
    const handled = s.mode === 'helm' || s.mode === 'gun', inWater = s.mode === 'swim', sit = s.mode === 'sit', climb = s.mode === 'climb'; this.swim = damp(this.swim, inWater ? 1 : 0, 6, dt);
    const W = WEAPONS[this.weapon], armed = !handled && !inWater && !climb && !sit;
    // legs point where we walk, the chest where we aim
    let face = 0; if (sp > 0.3 && !handled) { face = Math.atan2(this.mv[0], this.mv[1]); if (Math.abs(face) > 1.75) face = angDiff(face + Math.PI, 0); face = clamp(face, -0.95, 0.95); } else if (armed && !W.melee) face = -0.38; this.bodyYaw = dampAng(this.bodyYaw, face, 9, dt);
    const back = this.mv[1] < -0.3 ? -1 : 1, pitch = clamp(s.pitch || 0, -1.3, 1.3);

    // ---------- hips and legs ----------
    let hy = D.hip - 0.016 - this.crouch * 0.33 - walk * 0.02 - run * 0.03 + Math.abs(Math.sin(this.ph)) * 0.035 * walk - (handled ? 0.035 : 0) + Math.sin(T * 1.7) * 0.004, hx = Math.sin(this.ph) * 0.014 * walk - this.lean[0] * 0.5, hz = -this.lean[1] * 0.5 - this.crouch * 0.04, hp = run * 0.14 * back + this.crouch * 0.25 + (this.low * 0.12);
    if (sit) { hy = s.seatY ?? 0.5; hz = -0.12; hp = -0.06; }
    if (inWater) { const fast = smooth(0.3, 2.2, sp); hy = lerp(0.62, 0.95, fast) - 0.2 + Math.sin(T * 2.2) * 0.04; hp = lerp(0.2, 1.12, fast); hz = -0.25 * fast; this.bodyYaw = damp(this.bodyYaw, Math.atan2(this.mv[0], Math.max(0.2, this.mv[1])) * fast, 5, dt); }
    if (climb) { hy = 0.9 + Math.sin(T * 7) * 0.03; hz = -0.22; hp = 0.12; }
    j.hips.set(hx, hy, hz); eul(hp * 0.6, this.bodyYaw, -this.lean[0] * 0.5 + Math.sin(this.ph) * 0.05 * walk, this.qHips);
    const lY = this.bodyYaw, cy = Math.cos(lY), sy = Math.sin(lY);
    for (const [S, sd] of [['L', 1], ['R', -1]]) {
      const hipP = j['hp' + S].set(sd * D.hipW, -0.03, 0).applyQuaternion(this.qHips).add(j.hips), an = j['an' + S], f = this.ft[S]; let pole = a3.set(sy + sd * 0.12, 0, cy);
      if (inWater) { const k = Math.sin(T * 8 + (sd > 0 ? 0 : Math.PI)), fast = smooth(0.3, 2.2, sp), e = eul(hp * 0.75 + k * 0.28 - (1 - fast) * 0.25, lY, 0, qt); an.set(sd * 0.03, -0.78 + Math.abs(k) * 0.05 * (1 - fast), 0).applyQuaternion(e).add(hipP); f.p = 1.0 * fast + 0.5; f.y = lY; }
      else if (sit) { an.set(sd * 0.14, D.ankle + (s.footY || 0), 0.32); f.p = 0; f.y = sd * 0.12; }
      else if (climb) { const k = Math.sin(T * 7 + (sd > 0 ? 0 : Math.PI)); an.set(sd * 0.13, 0.22 + k * 0.17, 0.02); f.p = 0.2; f.y = 0; pole.set(sd * 0.5, 0.2, 1); }
      else {
        // stance: foot slides back under the body; swing: it lifts and reaches ahead
        const p = this.ph + (sd > 0 ? 0 : Math.PI), c = Math.cos(p), sn = Math.sin(p), len = Math.min(0.46, 0.1 + sp * 0.085) * walk, dirx = sp > 0.05 ? this.mv[0] / sp : 0, dirz = sp > 0.05 ? this.mv[1] / sp : 1, lift = Math.max(0, sn) * (0.07 + run * 0.17) * walk, st = -c * len;
        const wide = lerp(handled ? 0.17 : 0.115, 0.085, walk) + this.crouch * 0.05, stag = (1 - walk) * (handled ? 0.1 : armed ? 0.13 : 0.03) * sd, bx = sd * wide, bz = stag + (handled ? -0.04 : 0);
        an.set(bx * cy + bz * sy + dirx * st, D.ankle + lift, -bx * sy + bz * cy + dirz * st); f.p = walk * (sn > 0 ? -0.1 - c * 0.5 : Math.max(0, -c * -0.0 + (c > 0.0 ? 0 : -c)) * 0.75 * smooth(0.2, 1, -c * back)) * (back) + lift * 0.9; f.y = lY + sd * 0.16 * (1 - walk);
        if (this.air > 0.02) { const k = this.air; an.lerp(a1.set(sd * 0.13 + j.hips.x, hy - 0.62 + (sd > 0 ? 0.16 : 0), sd > 0 ? 0.16 : -0.2), k * 0.85); f.p = lerp(f.p, 0.5, k); }
      }
      reach(hipP, an, D.thigh, D.shin, a3.copy(pole), j['kn' + S]);
    }

    // ---------- spine, head ----------
    const tw = armed && !W.melee ? -0.5 + this.ads * -0.12 + this.low * 0.35 : 0, sway = Math.sin(this.ph) * 0.09 * walk;
    let cp = hp * 0.7 - pitch * (armed ? 0.5 : 0.15) + (armed && !W.melee ? 0.07 : 0) - this.hit * 0.25, cw = (armed ? tw : 0) - sway, cr = -this.lean[0];
    if (s.mode === 'gun') cp = 0.1 - pitch * 0.25; if (s.mode === 'helm') cp = 0.05; if (inWater) { cp = hp * 0.95; cw = Math.sin(T * 4.2) * 0.3 * smooth(0.3, 2.2, sp); } if (climb) cp = 0.1; if (sit) cp = -0.05;
    if (W.melee && armed) { const k = this.swing * 1.7; cw += bump(0, 0.15, 0.15, 0.6, k) * -0.5 + bump(0.12, 0.35, 0.4, 0.9, k) * 0.75; cp += bump(0.12, 0.35, 0.45, 0.9, k) * 0.2; }
    cr += this.flinch[0] * this.hit; eul(cp, cw, cr, this.qChest); this.qBelly.slerpQuaternions(this.qHips, this.qChest, 0.5);
    j.belly.set(0, D.belly, 0).applyQuaternion(this.qHips).add(j.hips); j.chest.set(0, D.chest, 0).applyQuaternion(this.qBelly).add(j.belly); j.head.set(0, D.neck, 0.005).applyQuaternion(this.qChest).add(j.chest);
    const hPitch = inWater ? hp * 0.25 : -pitch * 0.85 + 0.03, ck = armed && W.id !== 'launcher' && !W.melee ? this.ads * (1 - this.low) : 0; eul(hPitch + ck * 0.1, (s.look || 0), ck * 0.22, this.qHead); // cheek on the stock
    j.shL.set(D.shX, D.shY, -0.01).applyQuaternion(this.qChest).add(j.chest); j.shR.set(-D.shX, D.shY, -0.01).applyQuaternion(this.qChest).add(j.chest);

    // ---------- arms ----------
    this.guns.forEach((g, i) => { g.group.visible = armed && i === this.weapon && !s.hideGun; });
    if (armed) this.holdGun(s, dt, pitch, W); else if (handled && s.hands) this.holdHandles(s); else if (inWater) this.stroke(T, sp, hp); else if (climb) this.climbArms(T); else this.rest(sit, sp);
    this.finish();
  }
  // hand with its palm on point P, fingers along d, palm facing n
  put(S, P, d, n, curl, thumb) { const h = this.hd[S]; h.d.copy(d).normalize(); h.p.copy(n).addScaledVector(h.d, -n.dot(h.d)).normalize(); h.c = curl; h.t = thumb; this.j['wr' + S].copy(P).addScaledVector(h.d, -0.068).addScaledVector(h.p, -0.03); }
  arm(S, pole) { const j = this.j, h = this.hd[S], w = j['wr' + S].clone(); reach(j['sh' + S], w, D.upper, D.fore, pole, j['el' + S]); j['wr' + S].copy(w); }
  holdGun(s, dt, pitch, W) {
    const g = this.guns[this.weapon], A = g.a, j = this.j, T = this.t, rel = s.reload ?? -1, m = g.m; let q = Q(), o = V();
    if (W.melee) {
      const k = this.swing * 1.7, up = bump(0, 0.15, 0.16, 0.34, k), hit = bump(0.14, 0.32, 0.42, 0.95, k), hand = V(-0.2 - up * 0.08 + hit * 0.2, 0.06 + up * 0.36 - hit * 0.1, 0.3 - up * 0.2 + hit * 0.2).applyAxisAngle(UP, 0).add(V(j.chest.x, j.chest.y - 0.04 + Math.sin(T * 1.7) * 0.004, j.chest.z)); hand.y += Math.sin(this.ph) * 0.03; const swi = lerp(0, -0.9, up) + hit * 1.5 - pitch * hit; eul(0.35 + swi, 0, -0.1, q); g.group.quaternion.copy(q); g.group.position.copy(hand); this.put('R', hand, V(0.35, 0, 0.94).applyQuaternion(q), V(0.94, 0, -0.35).applyQuaternion(q), 1, 0.8); this.arm('R', V(-0.6, -0.7, -0.4)); const lp = V(0.27 - hit * 0.05, -0.32 + Math.sin(this.ph) * 0.02, 0.14 + Math.sin(this.ph) * 0.16 * smooth(0, 3, Math.abs(this.mv[1]))).add(j.chest); this.put('L', lp, V(-0.1, -0.7, 0.6), V(-1, -0.1, 0), 0.5, 0.4); this.arm('L', V(0.5, -0.2, -1)); this.muzzle.set(...A.muzzle).applyQuaternion(q).add(g.group.position); return;
    }
    // the stock sits in the shoulder; everything else follows the aim
    const low = this.low * (rel >= 0 ? 0 : 1), down = (1 - this.sw), eye = j.head.clone().add(V(0, 0.122, 0.085).applyQuaternion(this.qHead)), k = this.recoil, rt = rel >= 0 ? bump(0, 0.12, 0.86, 1, rel) : 0;
    eul(-pitch - k * 0.05 + low * 0.55 + down * 0.95 + rt * (W.rocket ? -0.5 : W.shell ? -0.12 : -0.22), k * this.kickY * 0.04 + low * 0.95 + (W.rocket ? 0 : rt * 0.22), (W.rocket ? 0 : rt * -0.32) + low * 0.1, q);
    const sho = V(W.rocket ? -0.02 : 0.055, W.rocket ? 0.055 : -0.012, W.rocket ? 0.02 : 0.085).applyQuaternion(this.qChest).add(j.shR); if (W.rocket) sho.y += 0.0; const st = V(...A.stock).applyQuaternion(q); o.copy(sho).sub(st);
    if (!W.rocket) { const si = V(...A.sight).applyQuaternion(q), al = eye.clone().add(V(0, -0.0, 0.07).applyQuaternion(q)).add(V(0.008, 0, 0).applyQuaternion(q)).sub(si), kk = (0.35 + this.ads * 0.65) * (1 - low) * (1 - rt) * (1 - down), lat = al.sub(o), f = V(0, 0, 1).applyQuaternion(q); lat.addScaledVector(f, -lat.dot(f) * 0.6); o.addScaledVector(lat, kk); } // bring the sight up to the eye
    o.y += Math.sin(T * 1.7) * 0.003 - Math.abs(Math.cos(this.ph)) * 0.012 * smooth(0.3, 4, Math.hypot(...this.mv)) - low * 0.1 - down * 0.2; o.addScaledVector(V(0, 0, 1).applyQuaternion(q), -k * (W.rocket ? 0.05 : 0.035)); if (low) o.add(V(0.02 * low, 0, 0.05 * low));
    if (W.rocket && rt) o.add(V(0, -0.1 * rt, 0.06 * rt));
    g.group.quaternion.copy(q); g.group.position.copy(o); const P = p => V(...p).applyQuaternion(q).add(o), R = (x, y, z) => V(x, y, z).applyQuaternion(q);
    this.put('R', P(A.grip), R(0.22, 0.2, 0.95), R(1, 0, -0.2), 0.92, 0.75); if (k > 0.5) this.hd.R.c = 1; this.arm('R', V(-0.85 + low * 0.3, -0.75, -0.35));
    // ---- left hand: fore grip, or busy reloading ----
    const under = W.rocket || W.pistol ? { d: R(-0.25, 0.15, 0.95), n: R(-1, 0, -0.2), c: 0.92 } : { d: R(-0.62, 0.2, 0.72), n: R(0.15, 1, -0.1), c: 0.72 }; let tgt = P(A.fore), d = under.d, n = under.n, c = under.c, pole = V(0.5, -1, -0.15), belt = V(0.16, 0.06, 0.15).applyQuaternion(this.qHips).add(j.hips);
    if (m.bolt) m.bolt.position.set(0, 0, 0); if (W.pistol) c = 0.95; if (m.pump) m.pump.position.set(...m.pumpAt); if (m.shell) m.shell.visible = false;
    const toBody = p => p.clone().sub(o).applyQuaternion(q.clone().invert());
    if (rel >= 0 && m.mag) { // pull the magazine, drop it, take a new one from the belt, seat it, work the bolt
      const well = P(A.well), out = P([0.02, -0.26, 0.1]); let mg = null; const h = rel; m.mag.visible = true; d = R(-0.35, 0.75, 0.55); n = R(-0.9, -0.2, 0.2); c = 0.75;
      if (h < 0.14) tgt = P(A.fore).lerp(well, smooth(0, 0.14, h)); else if (h < 0.28) { tgt = well.clone().lerp(out, smooth(0.14, 0.28, h)); mg = tgt; } else if (h < 0.42) { tgt = out.clone().lerp(belt, smooth(0.28, 0.42, h)); m.mag.visible = false; } else if (h < 0.6) { tgt = belt.clone().lerp(out, smooth(0.45, 0.6, h)); mg = tgt; } else if (h < 0.7) { tgt = out.clone().lerp(well, smooth(0.6, 0.69, h)); mg = tgt; } else if (h < 0.82) { const bo = P([-0.045, 0.08, 0.03]), pl = P([-0.045, 0.08, -0.03]); tgt = h < 0.76 ? well.clone().lerp(bo, smooth(0.7, 0.755, h)) : bo.clone().lerp(pl, bump(0.76, 0.79, 0.8, 0.82, h)); d = R(-0.95, 0.25, 0.1); n = R(0, -0.3, -1); c = 0.6; m.bolt.position.z = -0.05 * bump(0.76, 0.79, 0.8, 0.82, h); } else { tgt = P([-0.045, 0.08, 0.03]).lerp(P(A.fore), smooth(0.83, 0.97, h)); d = under.d; n = under.n; }
      if (mg) { const l = toBody(mg); m.mag.position.set(l.x - 0.0, l.y + 0.07, l.z - 0.005); } else m.mag.position.set(...m.magAt);
    } else if (m.mag) { m.mag.visible = true; m.mag.position.set(...m.magAt); if (k > 0.4) m.bolt.position.z = -0.03; }
    if (rel >= 0 && W.shell) { // one shell at a time from the pouch
      const w = P(A.well); tgt = rel < 0.4 ? P(A.fore).lerp(belt, smooth(0, 0.36, rel)) : rel < 0.85 ? belt.clone().lerp(w, smooth(0.42, 0.78, rel)) : w.clone().lerp(P(A.fore), 0); if (rel > 0.38 && rel < 0.84) { m.shell.visible = true; const l = toBody(tgt); m.shell.position.set(l.x, l.y + 0.012, l.z + 0.03); } d = R(-0.5, 0.45, 0.7); n = R(-0.5, 0.8, 0); c = 0.6;
    } else if (m.pump && this.pump > 0.16 && this.pump < 0.62) { const p = bump(0.16, 0.34, 0.38, 0.6, this.pump) * 0.095; m.pump.position.z -= p; tgt = P([A.fore[0], A.fore[1], A.fore[2] - p]); }
    if (m.rocket) { // fetch a rocket from the back and slide it into the tube
      m.rocket.position.set(...m.rocketAt); m.rocket.quaternion.identity(); m.rocket.visible = !!s.ammo || (rel > 0.3);
      if (rel >= 0) { const bk = V(0.16, 0.1, -0.1).applyQuaternion(this.qChest).add(j.chest), front = P([0, 0.12, 0.85]), inn = P([0, 0.12, 0.58]); if (rel < 0.28) { tgt = P(A.fore).lerp(bk, smooth(0, 0.26, rel)); m.rocket.visible = false; } else if (rel < 0.85) { const u = smooth(0.3, 0.6, rel), v = smooth(0.62, 0.84, rel); tgt = bk.clone().lerp(front, u).lerp(inn, v); tgt.addScaledVector(V(0.5, 0.3, 0), Math.sin(u * Math.PI) * 0.3); const l = toBody(tgt); m.rocket.position.set(l.x, l.y, l.z - 0.06); } else tgt = inn.lerp(P(A.fore), smooth(0.85, 0.98, rel)); d = R(-0.85, 0.3, 0.3); n = R(-0.2, -0.2, -1); c = 0.65; pole = V(1, -0.4, 0.2); }
    }
    this.put('L', tgt, d, n, c, 0.5); this.arm('L', pole); this.muzzle.set(...A.muzzle).applyQuaternion(q).add(o); this.muzzleDir.set(0, 0, 1).applyQuaternion(q);
  }
  // steering wheel or turret grips: s.hands = { L:{p,d,n}, R:{…} } in body space
  holdHandles(s) { for (const S of ['L', 'R']) { const h = s.hands[S], sd = S === 'L' ? 1 : -1; this.put(S, h.p, h.d, h.n, 0.95, 0.8); this.arm(S, V(sd * 0.75, -0.8, -0.3)); } }
  rest(sit, sp) { for (const S of ['L', 'R']) { const sd = S === 'L' ? 1 : -1, j = this.j, sw = Math.sin(this.ph + (sd > 0 ? Math.PI : 0)) * 0.3 * smooth(0, 3, sp), p = sit ? V(sd * 0.13, 0.12, 0.36).add(j.hips) : V(sd * 0.27, -0.36, 0.06 + sw).add(j.chest); this.put(S, p, sit ? V(0, -0.15, 1) : V(0, -0.95, 0.3), sit ? V(0, -1, 0) : V(-sd, 0, 0), 0.35, 0.3); this.arm(S, V(sd * 0.5, -0.2, -1)); } }
  stroke(T, sp, hp) { const f = smooth(0.3, 2.2, sp); for (const S of ['L', 'R']) { const sd = S === 'L' ? 1 : -1, a = T * 4.2 + (sd > 0 ? 0 : Math.PI), j = this.j, cr = V(sd * (0.24 + 0.1 * Math.max(0, Math.sin(a))), Math.sin(a) * 0.34, 0.12 + Math.cos(a) * 0.42), tr = V(sd * (0.42 + Math.sin(T * 3) * 0.12), -0.12 + Math.cos(T * 3) * 0.05, 0.3 - Math.sin(T * 3) * 0.1), p = tr.lerp(cr, f).add(j['sh' + S]); this.put(S, p, p.clone().sub(j['sh' + S]), V(0, -1, -0.3), 0.15, 0.1); this.arm(S, V(sd * 0.7, 0.6 * f - 0.2, -0.5)); } }
  climbArms(T) { for (const S of ['L', 'R']) { const sd = S === 'L' ? 1 : -1, k = Math.sin(T * 7 + (sd > 0 ? Math.PI : 0)), p = V(sd * 0.2, 0.42 + k * 0.17, 0.3).add(this.j.chest); this.put(S, p, V(0, 0.3, 0.9), V(0, -1, 0.1), 0.85, 0.5); this.arm(S, V(sd * 0.8, -0.8, 0)); } }

  // ---------- joints to bones ----------
  finish() {
    const b = this.view.bones, j = this.j, set = (i, p, q) => { b[i].position.copy(p); b[i].quaternion.copy(q); }, d = V(), side = V(), q = Q();
    set(B.hips, j.hips, this.qHips); set(B.belly, j.belly, this.qBelly); set(B.chest, j.chest, this.qChest); set(B.head, j.head, this.qHead);
    for (const S of ['L', 'R']) {
      const o = S === 'L' ? 0 : 1, sh = j['sh' + S], el = j['el' + S], wr = j['wr' + S], h = this.hd[S]; // bend plane gives the twist
      d.copy(el).sub(sh); const f = V().copy(wr).sub(el), mid = V().copy(wr).add(sh).multiplyScalar(0.5); side.copy(el).sub(mid); if (side.lengthSq() < 1e-4) side.set(0, -0.3, -1).applyQuaternion(this.qChest); set(B.armL + o, sh, basis(d, side, q));
      // the forearm turns halfway towards the hand
      const hb = V().copy(h.p).cross(h.d).multiplyScalar(S === 'L' ? 1 : -1), s2 = V().copy(side).normalize(); s2.lerp(hb, 0.0); set(B.foreL + o, el, basis(f, s2, q)); set(B.handL + o, wr, basis(h.d, h.p, q));
      const dir = V().copy(h.d), pn = V().copy(h.p), kn = V().copy(wr).addScaledVector(dir, D.palm), a = h.c * 1.25, fd = V().copy(dir).multiplyScalar(Math.cos(a)).addScaledVector(pn, Math.sin(a)), fp = V().copy(pn).multiplyScalar(Math.cos(a)).addScaledVector(dir, -Math.sin(a)); set(B.fa_L + o, kn, basis(fd, fp, q)); const k2 = V().copy(kn).addScaledVector(fd, 0.04), a3_ = a + h.c * 1.5, f2 = V().copy(dir).multiplyScalar(Math.cos(a3_)).addScaledVector(pn, Math.sin(a3_)), p2 = V().copy(pn).multiplyScalar(Math.cos(a3_)).addScaledVector(dir, -Math.sin(a3_)); set(B.fb_L + o, k2, basis(f2, p2, q));
      const z = V().crossVectors(pn, dir).multiplyScalar(S === 'L' ? -1 : 1).normalize(), zz = V().crossVectors(pn, dir).normalize(); // thumb side: forward in the bind pose for both hands
      const bindZ = S === 'L' ? V(0, 0, 1) : V(0, 0, 1), bq = V(0, 0, 1).applyQuaternion(BIND.q[B.handL + o]); const ts = bq.dot(bindZ) > 0 ? 1 : -1; const th = V(0, 0, 1).applyQuaternion(basis(dir, pn, q)).multiplyScalar(ts); const td = V().copy(dir).multiplyScalar(0.72 - h.t * 0.15).addScaledVector(th, 0.75 - h.t * 0.55).addScaledVector(pn, h.t * 0.75); set(B.thL + o, V().copy(wr).addScaledVector(dir, 0.03).addScaledVector(th, 0.024), basis(td, pn, q));
      const hp = j['hp' + S], kne = j['kn' + S], an = j['an' + S], ft = this.ft[S]; d.copy(kne).sub(hp); f.copy(an).sub(kne); mid.copy(hp).add(an).multiplyScalar(0.5); side.copy(kne).sub(mid); const fq = eul(ft.p, ft.y, 0, qt2), ff = V(0, 0, 1).applyQuaternion(fq); if (side.length() < 0.06) side.lerp(V(0, 0, 0.3).applyQuaternion(this.qHips), 1 - side.length() / 0.06); set(B.legL + o, hp, basis(d, side, q)); set(B.shinL + o, kne, basis(f, side.lerp(ff, 0.3), q)); set(B.footL + o, an, basis(V(0, -1, 0).applyQuaternion(fq), ff, q));
    }
  }
  // a mounted gun, the wheel… → grips in body space
  static wheelHands(o, root, spin) { // o: wheel group in the world
    const inv = root.matrixWorld.clone().invert(), m = inv.multiply(o.matrixWorld), r = o.r, n = V(0, 0, 1).transformDirection(m), out = {}; if (n.z < 0) n.negate();
    for (const [S, sd] of [['L', 1], ['R', -1]]) { let a = clamp(spin, -0.75, 0.75) + sd * 1.15; const p = V(Math.sin(a) * r, Math.cos(a) * r, 0), c = V(-Math.sin(a), -Math.cos(a), 0).transformDirection(m); out[S] = { p: p.applyMatrix4(m), d: n.clone().multiplyScalar(0.9).add(V(0, 0.35, 0)), n: c }; } return out;
  }
  static gripHands(view, root, H) { const m = root.matrixWorld.clone().invert().multiply(view.pitG.matrixWorld), out = {}; for (const [S, sd] of [['L', 1], ['R', -1]]) out[S] = { p: V(sd * H[0], H[1], H[2]).applyMatrix4(m), d: V(-sd * 0.15, 0.1, 1).transformDirection(m), n: V(-sd, 0, -0.15).transformDirection(m) }; return out; }

  // ---------- ragdoll (world space) ----------
  startRag(vel, push = null) {
    const m = this.root.matrixWorld, names = Object.keys(this.j), p = {}; for (const k of names) { const w = this.j[k].clone().applyMatrix4(m); p[k] = { x: w, o: w.clone().addScaledVector(V(...vel), -1 / 60), r: k === 'head' ? 0.11 : k === 'chest' || k === 'hips' || k === 'belly' ? 0.11 : 0.05 }; } const hd = this.j.head.clone().add(V(0, 0.16, 0.02).applyQuaternion(this.qHead)).applyMatrix4(m); p.top = { x: hd, o: hd.clone().addScaledVector(V(...vel), -1 / 60), r: 0.1 };
    if (push) for (const k of ['chest', 'head', 'shL', 'shR', 'top', 'belly']) p[k].o.addScaledVector(V(...push), -1 / 60);
    const S = [], st = (a, b, k = 1, min = 0) => S.push([p[a], p[b], p[a].x.distanceTo(p[b].x), k, min]); for (const [a, b] of [['hips', 'belly'], ['belly', 'chest'], ['chest', 'head'], ['chest', 'shL'], ['chest', 'shR'], ['shL', 'shR'], ['shL', 'head'], ['shR', 'head'], ['head', 'top'], ['hips', 'hpL'], ['hips', 'hpR'], ['hpL', 'hpR'], ['hips', 'chest'], ['hpL', 'belly'], ['hpR', 'belly'], ['shL', 'belly'], ['shR', 'belly'], ['shL', 'elL'], ['elL', 'wrL'], ['shR', 'elR'], ['elR', 'wrR'], ['hpL', 'knL'], ['knL', 'anL'], ['hpR', 'knR'], ['knR', 'anR']]) st(a, b); st('shL', 'hpL', 0.3); st('shR', 'hpR', 0.3); st('shL', 'hpR', 0.3); st('shR', 'hpL', 0.3); st('top', 'shL', 0.25); st('top', 'shR', 0.25);
    const lim = (a, b, min) => S.push([p[a], p[b], min, 1, 1]); lim('hpL', 'anL', 0.4); lim('hpR', 'anR', 0.4); lim('shL', 'wrL', 0.22); lim('shR', 'wrR', 0.22); lim('knL', 'knR', 0.15); lim('anL', 'anR', 0.13); lim('wrL', 'chest', 0.2); lim('wrR', 'chest', 0.2); lim('top', 'chest', 0.3);
    this.rag = { p, S, list: Object.values(p), t: 0 }; for (const g of this.guns) g.group.visible = false; this.root.position.set(0, 0, 0); this.root.quaternion.identity(); this.root.updateMatrixWorld(true);
  }
  // s.collide(point, radius) pushes a point out of things; s.water(x, z) = sea height
  ragStep(dt, s) {
    const R = this.rag; R.t += dt; const n = Math.max(1, Math.min(4, Math.round(dt * 60)));
    for (let k = 0; k < n; k++) {
      for (const q of R.list) { const x = q.x, wy = s.water ? s.water(x.x, x.z) : -99, sub = clamp((wy - x.y) / 0.25, 0, 1), dr = 1 - (0.004 + sub * 0.07), vx = (x.x - q.o.x) * dr, vy = (x.y - q.o.y) * dr, vz = (x.z - q.o.z) * dr; q.o.copy(x); x.x += vx; x.y += vy + (-9.81 + sub * (R.t < 9 ? 11.5 : 8.5)) / 3600; x.z += vz; }
      for (let it = 0; it < 6; it++) { for (const [a, b, L, kk, min] of R.S) { const dx = b.x.x - a.x.x, dy = b.x.y - a.x.y, dz = b.x.z - a.x.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; if (min && l > L) continue; const f = (l - L) / l * 0.5 * kk; a.x.x += dx * f; a.x.y += dy * f; a.x.z += dz * f; b.x.x -= dx * f; b.x.y -= dy * f; b.x.z -= dz * f; } if (s.collide && it % 3 === 2) for (const q of R.list) s.collide(q, k); }
    }
    const P = R.p, j = this.j; for (const k in j) j[k].copy(P[k].x); const ax = (u, l, o) => { const y = V().copy(u).normalize(), x = V().copy(l).addScaledVector(y, -l.dot(y)).normalize(), z = V().crossVectors(x, y); return o.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };
    ax(V().copy(j.belly).sub(j.hips), V().copy(j.hpL).sub(j.hpR), this.qHips); const shx = V().copy(j.shL).sub(j.shR); ax(V().copy(j.head).sub(j.chest), shx, this.qChest); this.qBelly.slerpQuaternions(this.qHips, this.qChest, 0.5); ax(V().copy(P.top.x).sub(j.head), shx, this.qHead);
    for (const S of ['L', 'R']) { const h = this.hd[S]; h.d.copy(j['wr' + S]).sub(j['el' + S]).normalize(); h.p.copy(j.hips).sub(j['wr' + S]); h.p.addScaledVector(h.d, -h.p.dot(h.d)).normalize(); h.c = 0.35; h.t = 0.3; }
    this.ragFeet = true; const lf = V(0, 0, 1); for (const S of ['L', 'R']) { const d = V().copy(j['an' + S]).sub(j['kn' + S]).normalize(), f = V().copy(lf).applyQuaternion(this.qHips); f.addScaledVector(d, -f.dot(d)).normalize(); this.ft[S].rd = d; this.ft[S].rf = f; }
    this.finish(); for (const S of ['L', 'R']) { const o = S === 'L' ? 0 : 1; basis(this.ft[S].rd, this.ft[S].rf, this.view.bones[B.footL + o].quaternion); }
  }
  endRag() { this.rag = null; }
  dispose() { this.view.dispose(); this.guns.forEach(g => g.dispose()); }
}
