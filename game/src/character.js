// The sailor: one skinned body built from lofted rings, with a sculpted face, working fingers, a life vest
// in the crew's colour, trousers, boots and gear. All sailors share the geometry.
import { simplify } from './simplify.js';
import * as THREE from 'three';
import { clamp, lerp, smooth, noise3 } from './util.js';

// bones
export const B = { hips: 0, belly: 1, chest: 2, head: 3, armL: 4, armR: 5, foreL: 6, foreR: 7, handL: 8, handR: 9, fa_L: 10, fa_R: 11, fb_L: 12, fb_R: 13, thL: 14, thR: 15, legL: 16, legR: 17, shinL: 18, shinR: 19, footL: 20, footR: 21 };
export const NB = 22;
export const DIM = { hip: 0.95, hipW: 0.098, belly: 0.12, chest: 0.16, neck: 0.275, shY: 0.168, shX: 0.186, upper: 0.285, fore: 0.255, thigh: 0.445, shin: 0.42, ankle: 0.085, palm: 0.085 };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// frame with y along the limb and x close to `side`
const ax = V(0, 0, 0), ay = V(0, 0, 0), az = V(0, 0, 0), mm = new THREE.Matrix4();
export function basis(dir, side, out) {
  ay.copy(dir).normalize(); ax.copy(side).addScaledVector(ay, -side.dot(ay)); if (ax.lengthSq() < 1e-8) ax.set(ay.y, -ay.x, 0.01); ax.normalize(); az.crossVectors(ax, ay);
  return out.setFromRotationMatrix(mm.makeBasis(ax, ay, az));
}

// ---------- bind pose (arms a little out from the body) ----------
export const BIND = (() => {
  const p = [], q = []; const set = (i, pos, quat = new THREE.Quaternion()) => { p[i] = pos; q[i] = quat; };
  const D = DIM, y1 = D.hip + D.belly, y2 = y1 + D.chest; set(B.hips, V(0, D.hip, 0)); set(B.belly, V(0, y1, 0)); set(B.chest, V(0, y2, 0)); set(B.head, V(0, y2 + D.neck, 0.005));
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', o = s > 0 ? 0 : 1, a = 0.62, dir = V(Math.sin(a) * s, -Math.cos(a), 0), sh = V(s * D.shX, y2 + D.shY, -0.01), el = sh.clone().addScaledVector(dir, D.upper), wr = el.clone().addScaledVector(dir, D.fore), kn = wr.clone().addScaledVector(dir, D.palm);
    // arm frames: y down the arm, x = the way the elbow points (back); hand: x = palm normal (towards the body)
    const back = V(0, 0, -1), palm = V(-Math.cos(a) * s, -Math.sin(a), 0);
    set(B.armL + o, sh, basis(dir, back, new THREE.Quaternion())); set(B.foreL + o, el, basis(dir, back, new THREE.Quaternion())); set(B.handL + o, wr, basis(dir, palm, new THREE.Quaternion()));
    set(B.fa_L + o, kn, basis(dir, palm, new THREE.Quaternion())); set(B.fb_L + o, kn.clone().addScaledVector(dir, 0.04), basis(dir, palm, new THREE.Quaternion()));
    const td = V(0, -0.62, 0.78).addScaledVector(dir, 0.75).normalize(); set(B.thL + o, wr.clone().addScaledVector(dir, 0.03).add(V(0, 0, 0.024)), basis(td, palm, new THREE.Quaternion()));
    const hp = V(s * D.hipW, D.hip - 0.03, 0), k = V(s * D.hipW, D.hip - 0.03 - D.thigh, 0), an = V(s * D.hipW, k.y - D.shin, -0.005), dn = V(0, -1, 0), fw = V(0, 0, 1);
    set(B.legL + o, hp, basis(dn, fw, new THREE.Quaternion())); set(B.shinL + o, k, basis(dn, fw, new THREE.Quaternion())); set(B.footL + o, an, basis(dn, fw, new THREE.Quaternion()));
  }
  return { p, q };
})();

// ---------- mesh ----------
// mask: 1 crew colour, 2 skin, 3 hair
class SB {
  constructor() { this.P = []; this.C = []; this.K = []; this.SI = []; this.SW = []; this.I = []; }
  v(x, y, z, col, mask, w) { this.P.push(x, y, z); this.C.push(...col); this.K.push(mask); const s = w.reduce((a, b) => a + b[1], 0); for (let i = 0; i < 4; i++) { this.SI.push(w[i]?.[0] ?? 0); this.SW.push((w[i]?.[1] ?? 0) / s); } return this.P.length / 3 - 1; }
  // rings: { c, x, z (half sizes), w, col, mask, sq }  around `dir` with local X axis `side`
  loft(rings, seg, dir, side, o = {}) {
    dir = dir.clone().normalize(); const X = side.clone().addScaledVector(dir, -side.dot(dir)).normalize(), Z = V(0, 0, 0).crossVectors(X, dir), base = this.P.length / 3; let n = 0;
    for (const r of rings) {
      const Xr = r.X || X, Zr = r.Z || Z;
      for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / (r.sq || 2), u = Math.sign(c) * Math.abs(c) ** e * r.x, v = Math.sign(s) * Math.abs(s) ** e * r.z, k = r.f ? r.f(c, s) : 1; this.v(r.c.x + Xr.x * u * k + Zr.x * v * k, r.c.y + Xr.y * u * k + Zr.y * v * k, r.c.z + Xr.z * u * k + Zr.z * v * k, r.col || o.col, r.mask ?? o.mask ?? 0, r.w); } n++;
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < seg; i++) { const a = base + j * seg + i, b = base + j * seg + (i + 1) % seg, c = a + seg, d = b + seg; this.I.push(a, b, c, b, d, c); }
    const cap = (r, j, fl) => { const m = this.v(r.c.x + dir.x * fl * (o.round ?? 0), r.c.y + dir.y * fl * (o.round ?? 0), r.c.z + dir.z * fl * (o.round ?? 0), r.col || o.col, r.mask ?? o.mask ?? 0, r.w); for (let i = 0; i < seg; i++) { const a = base + j * seg + i, b = base + j * seg + (i + 1) % seg; fl > 0 ? this.I.push(a, b, m) : this.I.push(b, a, m); } };
    if (o.c0 !== false) cap(rings[0], 0, -1); if (o.c1 !== false) cap(rings[n - 1], n - 1, 1);
    return this;
  }
  box(c, hx, hy, hz, col, mask, w, rot = null) { // soft-edged box
    const e = Math.min(hx, hy, hz) * 0.35, R = (y, s) => { const q = { c: V(c[0], c[1] + y, c[2]), x: hx - s, z: hz - s, sq: 7, w, col, mask }; return q; };
    const b0 = this.P.length; this.loft([R(-hy, e), R(-hy + e, 0), R(hy - e, 0), R(hy, e)], 16, V(0, 1, 0), V(1, 0, 0)); if (rot) { const m = new THREE.Vector3(); for (let i = b0; i < this.P.length; i += 3) { m.set(this.P[i] - c[0], this.P[i + 1] - c[1], this.P[i + 2] - c[2]).applyEuler(rot); this.P[i] = m.x + c[0]; this.P[i + 1] = m.y + c[1]; this.P[i + 2] = m.z + c[2]; } } return this;
  }
  grid(nu, nv, fn, w, closeU = true) { // fn(u,v) -> { p:[x,y,z], col, mask }
    const base = this.P.length / 3, cu = closeU ? nu : nu + 1; for (let j = 0; j <= nv; j++) for (let i = 0; i < cu; i++) { const r = fn(i / nu, j / nv); this.v(...r.p, r.col, r.mask ?? 0, r.w || w); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * cu + i, b = base + j * cu + (i + 1) % cu, c = a + cu, d = b + cu; this.I.push(a, b, c, b, d, c); } return this;
  }
  geo() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aMask', new THREE.Float32BufferAttribute(this.K, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4)); g.setIndex(this.I); g.computeVertexNormals(); return g;
  }
}
const hex = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const COL = { shirt: hex(0x3b4650), pants: hex(0x4a463c), boot: hex(0x1c1a18), sole: hex(0x0d0d0d), glove: hex(0x24272a), strap: hex(0x15171a), white: [1, 1, 1], metal: hex(0x9aa0a5), skin: [1, 1, 1], lip: [0.86, 0.6, 0.57], eye: hex(0xf2efe8), iris: hex(0x2f4a52), pouch: hex(0x3c3a2e), pad: hex(0x202326), reflect: hex(0xcfd6d8), hair: [1, 1, 1] };

function build() {
  const S = new SB(), D = DIM, up = V(0, 1, 0), X = V(1, 0, 0), Y = y => V(0, y, 0), c2 = D.hip + D.belly + D.chest;
  const tw = y => { const a = []; const h = smooth(D.hip + 0.12, D.hip - 0.0, y), ch = smooth(c2 - 0.07, c2 + 0.07, y); a.push([B.hips, h], [B.chest, ch], [B.belly, Math.max(0, 1 - h - ch)]); return a.filter(q => q[1] > 0.001); };
  const R = (y, x, z, zo = 0, o = {}) => ({ c: V(0, y, zo), x, z, w: tw(y), ...o });
  // trousers top, then shirt
  S.loft([R(0.84, 0.10, 0.08, 0), R(0.87, 0.158, 0.107, -0.004), R(0.92, 0.172, 0.122, -0.008), R(0.98, 0.166, 0.118, -0.004), R(1.03, 0.154, 0.108, 0)], 28, up, X, { col: COL.pants, sq: 2.3, c1: false });
  S.loft([R(1.02, 0.162, 0.115, 0), R(1.05, 0.158, 0.112, 0), R(1.10, 0.150, 0.105, 0.002), R(1.18, 0.158, 0.110, 0.002), R(1.27, 0.176, 0.120, 0), R(1.36, 0.186, 0.124, -0.004), R(1.42, 0.180, 0.116, -0.008), R(1.46, 0.150, 0.098, -0.010), R(1.49, 0.100, 0.078, -0.008), R(1.515, 0.070, 0.066, -0.002)], 28, up, X, { col: COL.shirt, c0: false });
  // belt
  S.loft([R(1.005, 0.164, 0.118), R(1.008, 0.171, 0.125), R(1.045, 0.168, 0.122), R(1.048, 0.160, 0.114)], 28, up, X, { col: COL.strap, c0: false, c1: false }); S.box([0, 1.027, 0.125], 0.028, 0.02, 0.008, COL.metal, 0, [[B.hips, 1]]);
  // life vest: two padded shells with a gap for the zip, collar and straps
  const vest = (y, x, z, zo, k) => R(y, x, z, zo, { sq: 2.4, f: (c, s) => 1 + 0.03 * Math.cos(s * 9) * k - (Math.abs(c) < 0.07 && s < 0 ? 0.05 : 0) });
  S.loft([vest(1.09, 0.150, 0.11, 0, 0), vest(1.095, 0.183, 0.143, 0.002, 0.2), vest(1.12, 0.193, 0.156, 0.004, 1), vest(1.19, 0.196, 0.16, 0.004, 0.2), vest(1.21, 0.189, 0.15, 0.004, 0.2), vest(1.23, 0.198, 0.16, 0.004, 1), vest(1.31, 0.203, 0.163, 0.002, 0.3), vest(1.33, 0.197, 0.152, 0, 0.2), vest(1.35, 0.2, 0.158, 0, 0.8), vest(1.41, 0.186, 0.146, -0.004, 0.6), vest(1.455, 0.155, 0.124, -0.008, 0.2), vest(1.48, 0.118, 0.1, -0.008, 0), vest(1.475, 0.095, 0.08, -0.008, 0)], 36, up, X, { col: COL.white, mask: 1, c0: false, c1: false });
  for (const y of [1.2, 1.335]) { S.loft([R(y - 0.016, 0.197, 0.158, 0.003), R(y - 0.014, 0.206, 0.172, 0.002), R(y + 0.014, 0.206, 0.172, 0.002), R(y + 0.016, 0.197, 0.158, 0.003)], 32, up, X, { col: COL.strap, c0: false, c1: false }); S.box([0, y, 0.172], 0.024, 0.018, 0.01, COL.pad, 0, tw(y)); }
  S.box([0.1, 1.27, 0.163], 0.045, 0.035, 0.022, COL.strap, 0, tw(1.27)); S.box([-0.1, 1.265, 0.163], 0.042, 0.045, 0.024, COL.strap, 0, tw(1.265)); S.box([0.1, 1.395, 0.135], 0.035, 0.009, 0.01, COL.reflect, 0, [[B.chest, 1]]); S.box([-0.1, 1.395, 0.135], 0.035, 0.009, 0.01, COL.reflect, 0, [[B.chest, 1]]); S.box([0, 1.39, -0.155], 0.1, 0.012, 0.008, COL.reflect, 0, [[B.chest, 1]]);
  S.box([0.185, 1.0, 0.03], 0.03, 0.055, 0.045, COL.pouch, 0, [[B.hips, 1]]); S.box([0.14, 1.0, -0.1], 0.045, 0.05, 0.03, COL.pouch, 0, [[B.hips, 1]]); S.box([-0.13, 1.0, -0.105], 0.05, 0.045, 0.03, COL.pouch, 0, [[B.hips, 1]]); S.box([0.1, 0.995, 0.12], 0.034, 0.05, 0.02, COL.pouch, 0, [[B.hips, 1]]);

  for (const s of [1, -1]) {
    const o = s > 0 ? 0 : 1, bp = i => BIND.p[i + o];
    // ---- arm ----
    const sh = bp(B.armL), el = bp(B.foreL), wr = bp(B.handL), dir = el.clone().sub(sh).normalize(), bk = V(0, 0, 1), L1 = D.upper, at = t => sh.clone().addScaledVector(dir, t);
    const aw = t => { const c = smooth(0.05, -0.06, t) * 0.8, f = smooth(L1 - 0.05, L1 + 0.05, t), h = smooth(L1 + D.fore - 0.03, L1 + D.fore + 0.02, t); return [[B.chest, c], [B.armL + o, Math.max(0, 1 - c - f)], [B.foreL + o, Math.max(0, f - h)], [B.handL + o, h]].filter(q => q[1] > 0.001); };
    const A = (t, x, z, e = {}) => ({ c: at(t), x, z, w: aw(t), ...e });
    S.loft([A(-0.072, 0.022, 0.034), A(-0.055, 0.045, 0.056), A(-0.02, 0.06, 0.067), A(0.03, 0.063, 0.065), A(0.09, 0.059, 0.06), A(0.16, 0.053, 0.055), A(0.22, 0.05, 0.051), A(0.26, 0.048, 0.05), A(0.285, 0.048, 0.051), A(0.31, 0.048, 0.05), A(0.35, 0.05, 0.051), A(0.375, 0.051, 0.052), A(0.378, 0.054, 0.055), A(0.405, 0.054, 0.055), A(0.408, 0.044, 0.045)], 18, dir, bk, { col: COL.shirt, c1: false });
    S.loft([A(0.37, 0.043, 0.044), A(0.42, 0.039, 0.041), A(0.48, 0.032, 0.035), A(0.515, 0.027, 0.031), A(0.54, 0.025, 0.031)], 16, dir, bk, { col: COL.skin, mask: 2, c0: false });
    if (s > 0) S.loft([A(0.5, 0.032, 0.036), A(0.503, 0.035, 0.039), A(0.522, 0.034, 0.038), A(0.525, 0.028, 0.033)], 14, dir, bk, { col: COL.strap, c0: false, c1: false }).box(at(0.512).add(V(0.034, 0.02, 0)).toArray(), 0.011, 0.018, 0.018, COL.metal, 0, [[B.foreL, 1]], new THREE.Euler(0, 0, 0.62));
    // ---- hand: palm plus four fingers and a thumb. x axis of the hand = palm normal ----
    const pn = V(-Math.cos(0.62) * s, -Math.sin(0.62), 0), H = (t, w, d, zo = 0, po = 0) => ({ c: wr.clone().addScaledVector(dir, t).add(V(0, 0, zo)).addScaledVector(pn, po), x: d, z: w, w: t < 0 ? [[B.foreL + o, 0.6], [B.handL + o, 0.4]] : [[B.handL + o, 1]], sq: 2.6 });
    S.loft([H(-0.03, 0.033, 0.03), H(-0.027, 0.036, 0.033), H(0.0, 0.032, 0.026), H(0.02, 0.036, 0.022), H(0.05, 0.043, 0.02), H(0.078, 0.044, 0.018), H(0.092, 0.04, 0.013)], 16, dir, pn, { col: COL.glove, round: 0.004 });
    [[0.031, 0.072, 0.0098], [0.0105, 0.08, 0.0102], [-0.0105, 0.075, 0.0098], [-0.031, 0.06, 0.0088]].forEach(([z, len, r], k) => {
      const K = bp(B.fa_L).clone().add(V(0, 0, z)).addScaledVector(dir, -0.004 - (k === 3 ? 0.008 : 0)), F = (t, q, col) => { const b = smooth(0.032, 0.048, t), p = smooth(0.004, -0.006, t); return { c: K.clone().addScaledVector(dir, t), x: r * q, z: r * q, w: [[B.handL + o, p], [B.fa_L + o, (1 - b) * (1 - p)], [B.fb_L + o, b]].filter(e => e[1] > 0.001), col: t > 0.05 ? COL.skin : COL.glove, mask: t > 0.05 ? 2 : 0 }; };
      S.loft([F(-0.014, 0.9), F(0, 1.1), F(0.02, 1.02), F(0.036, 1.0), F(0.044, 1.03), F(0.0495, 1.06), F(0.0505, 0.92), F(len - 0.012, 0.9), F(len - 0.003, 0.65)], 9, dir, pn, { round: 0.003 });
    });
    { const T = bp(B.thL), td = V(0, 1, 0).applyQuaternion(BIND.q[B.thL + o]), F = (t, r, m) => ({ c: T.clone().addScaledVector(td, t), x: r, z: r, w: t < 0.006 ? [[B.handL + o, 0.6], [B.thL + o, 0.4]] : [[B.thL + o, 1]], col: m ? COL.skin : COL.glove, mask: m ? 2 : 0 }); S.loft([F(-0.018, 0.014), F(0, 0.0165), F(0.02, 0.0135), F(0.036, 0.0135), F(0.037, 0.0115, 1), F(0.056, 0.011, 1), F(0.064, 0.0075, 1)], 10, td, pn, { round: 0.003 }); }
    // ---- leg ----
    const hp = bp(B.legL), kn = bp(B.shinL), an = bp(B.footL), dn = V(0, -1, 0), L2 = D.thigh, lt = t => V(hp.x, hp.y - t, 0), lw = t => { const h = smooth(0.07, -0.07, t), k = smooth(L2 - 0.06, L2 + 0.06, t), f = smooth(L2 + D.shin - 0.05, L2 + D.shin + 0.03, t); return [[B.hips, h], [B.legL + o, Math.max(0, 1 - h - k)], [B.shinL + o, Math.max(0, k - f)], [B.footL + o, f]].filter(q => q[1] > 0.001); };
    const G = (t, x, z, zo = 0, xo = 0, e = {}) => ({ c: lt(t).add(V(xo * s, 0, zo)), x, z, w: lw(t), ...e });
    S.loft([G(-0.07, 0.05, 0.07, -0.005, -0.01), G(-0.04, 0.078, 0.096, -0.01, -0.012), G(0.02, 0.088, 0.104, -0.008, -0.006), G(0.1, 0.085, 0.097, -0.003), G(0.2, 0.076, 0.085), G(0.3, 0.068, 0.075), G(0.38, 0.064, 0.07, 0.002), G(0.44, 0.063, 0.069, 0.003), G(0.5, 0.061, 0.067, -0.004), G(0.58, 0.061, 0.07, -0.012), G(0.66, 0.06, 0.066, -0.011), G(0.69, 0.062, 0.066, -0.008), G(0.71, 0.055, 0.058, -0.008)], 20, dn, X, { col: COL.pants, c0: false, c1: false });
    S.loft([{ ...G(0.395, 0.03, 0.02, 0.06) }, { ...G(0.4, 0.05, 0.03, 0.062) }, { ...G(0.445, 0.055, 0.032, 0.066) }, { ...G(0.49, 0.05, 0.03, 0.058) }, { ...G(0.497, 0.03, 0.018, 0.054) }], 16, dn, X, { col: COL.pad });
    for (const t of [0.42, 0.475]) S.loft([G(t - 0.01, 0.063, 0.069, 0.001), G(t - 0.009, 0.067, 0.073, 0.001), G(t + 0.009, 0.067, 0.073, 0.0), G(t + 0.01, 0.062, 0.068, 0)], 16, dn, X, { col: COL.strap, c0: false, c1: false });
    if (s < 0) S.box([hp.x - 0.095, hp.y - 0.16, 0], 0.02, 0.075, 0.04, COL.strap, 0, [[B.legR, 1]]).box([hp.x - 0.1, hp.y - 0.075, -0.005], 0.014, 0.03, 0.03, COL.pad, 0, [[B.legR, 1]]);
    // boot: shaft, then the foot lofted forward
    S.loft([G(0.655, 0.05, 0.055, -0.01), G(0.66, 0.058, 0.063, -0.01), G(0.72, 0.055, 0.061, -0.01), G(0.79, 0.05, 0.06, -0.01), G(0.84, 0.049, 0.064, -0.008), G(0.875, 0.046, 0.066, 0.0)], 18, dn, X, { col: COL.boot, c0: false });
    const fw = [[B.footL + o, 1]], Fz = (z, x, h, e = {}) => ({ c: V(hp.x + s * 0.004, an.y - D.ankle + 0.02 + h, z), x, z: h, w: fw, sq: 2.8, ...e });
    S.loft([Fz(-0.085, 0.028, 0.03), Fz(-0.078, 0.038, 0.044), Fz(-0.05, 0.042, 0.052), Fz(0, 0.044, 0.056), Fz(0.05, 0.046, 0.047), Fz(0.1, 0.05, 0.034), Fz(0.145, 0.049, 0.028), Fz(0.172, 0.04, 0.023), Fz(0.186, 0.022, 0.014)], 18, V(0, 0, 1), X, { col: COL.boot, round: 0.003 });
    const So = (z, x) => ({ c: V(hp.x + s * 0.004, an.y - D.ankle + 0.013, z), x, z: 0.013, w: fw, sq: 6 }); S.loft([So(-0.09, 0.03), So(-0.08, 0.042), So(0, 0.046), So(0.06, 0.049), So(0.12, 0.054), So(0.165, 0.048), So(0.19, 0.028)], 14, V(0, 0, 1), X, { col: COL.sole });
  }

  // ---------- head ----------
  const hy = BIND.p[B.head].y, C = [0, hy + 0.115, 0.018], hw = [[B.head, 1]], g = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
  S.loft([{ c: V(0, hy - 0.06, -0.008), x: 0.064, z: 0.064, w: [[B.chest, 1]] }, { c: V(0, hy - 0.02, -0.002), x: 0.056, z: 0.058, w: [[B.chest, 0.6], [B.head, 0.4]] }, { c: V(0, hy + 0.02, 0.0), x: 0.054, z: 0.058, w: [[B.chest, 0.2], [B.head, 0.8]] }, { c: V(0, hy + 0.06, 0.002), x: 0.054, z: 0.06, w: hw }], 20, up, X, { col: COL.skin, mask: 2, c0: false, c1: false });
  const faceZ = (x, y, z) => { // extra forward push at a point on the front of the head
    const m = Math.abs(x); let f = 0; f += 0.0235 * g(x, y, 0, -0.026, 0.0125, 0.012) + 0.013 * g(x, y, 0, -0.006, 0.0085, 0.02) + 0.006 * g(m, y, 0.011, -0.029, 0.007, 0.007); // nose
    f -= 0.0125 * g(m, y, 0.031, 0.008, 0.0155, 0.0105); f += 0.0045 * g(m, y, 0.028, 0.029, 0.026, 0.008); // sockets, brow
    f += 0.0045 * g(m, y, 0.042, -0.018, 0.017, 0.014); f += 0.0065 * g(x, y, 0, -0.0545, 0.021, 0.0052) + 0.0068 * g(x, y, 0, -0.0665, 0.018, 0.006) - 0.004 * g(x, y, 0, -0.0603, 0.023, 0.0022); f += 0.0085 * g(x, y, 0, -0.094, 0.02, 0.013) - 0.003 * g(x, y, 0, -0.079, 0.02, 0.006); return f * smooth(0.02, 0.06, z);
  };
  const headAt = (th, ph) => { // ph 0 top … pi bottom, th around, 0 = front
    const sy = Math.cos(ph), sr = Math.sin(ph), y = sy * (sy > 0 ? 0.112 : 0.118), t = clamp(-y / 0.118, 0, 1), jaw = 1 - 0.3 * smooth(0.25, 1, t), front = Math.cos(th) > 0;
    let x = Math.sin(th) * sr * 0.0775 * jaw, z = Math.cos(th) * sr * (front ? 0.094 - 0.004 * t : 0.1 * (1 - 0.32 * smooth(0.1, 0.9, t))); if (front) { z += 0.012 * t * Math.cos(th) * sr; x *= 1 + 0.05 * Math.cos(th); } z += faceZ(x, y, z); return [x, y, z];
  };
  S.grid(64, 52, (u, v) => {
    // more vertices at the front of the face
    const th0 = u * Math.PI * 2, th = th0 - 0.55 * Math.sin(th0), p = headAt(th, 0.02 + (Math.PI - 0.04) * v), [x, y, z] = p, m = Math.abs(x); let col = COL.skin, mask = 2;
    const lip = z > 0.05 ? Math.max(g(x, y, 0, -0.055, 0.02, 0.0045), g(x, y, 0, -0.0665, 0.017, 0.005)) : 0, line = z > 0.05 ? g(x, y, 0, -0.0603, 0.022, 0.0014) : 0, sock = z > 0.04 ? g(m, y, 0.031, 0.008, 0.017, 0.011) * 0.18 : 0, stub = smooth(-0.04, -0.06, y) * smooth(-0.03, 0.03, z) * (1 - lip) * 0.16, warm = g(m, y, 0.045, -0.025, 0.02, 0.02) * 0.07 + (z > 0.1 ? 0.06 * g(x, y, 0, -0.028, 0.014, 0.012) : 0);
    col = [lerp(1, 0.84, lip) - sock * 0.8 - stub - line * 0.6, lerp(1, 0.6, lip) - sock - stub - line * 0.75 - warm, lerp(1, 0.58, lip) - sock - stub * 0.9 - line * 0.7 - warm]; col = col.map(q => Math.max(0.05, q));
    const hairline = z < 0.012 - 0.35 * Math.max(0, -y) + (m > 0.06 && y > -0.03 ? 0.018 : 0) && y > -0.062 + Math.max(0, z) * 0.3; if (hairline || y > 0.07) { mask = 3; col = [0.9 + noise3(x * 260, y * 90, z * 260) * 0.4, 0, 0].fill(0.85 + noise3(x * 260, y * 60, z * 260) * 0.45); }
    const k = mask === 3 ? 1.03 : 1; return { p: [C[0] + x * k, C[1] + y, C[2] + z * k], col, mask };
  }, hw);
  for (const s of [1, -1]) {
    const e = [s * 0.031, C[1] + 0.007, C[2] + 0.0725], r = 0.0128; // eyeball, iris, lids, brow, ear
    S.grid(16, 14, (u, v) => { const ph = v * Math.PI, th = u * Math.PI * 2, x = Math.sin(ph) * Math.cos(th), y = Math.sin(ph) * Math.sin(th), z = Math.cos(ph), q = Math.hypot(x, y); return { p: [e[0] + x * r, e[1] + y * r, e[2] + z * r * 1.02], col: z > 0 && q < 0.27 ? [0.015, 0.015, 0.02] : z > 0 && q < 0.6 ? COL.iris : COL.eye, mask: 0 }; }, hw);
    for (const [a0, a1] of [[0.35, 1.5], [-1.5, -0.42]]) S.grid(10, 5, (u, v) => { const a = lerp(a0, a1, v), b = (u - 0.5) * 2.5, R2 = r * 1.11, cy = Math.sin(a), cz = Math.cos(a); return { p: [e[0] + Math.sin(b) * cz * R2 * 1.12, e[1] + cy * R2, e[2] + Math.cos(b) * cz * R2], col: v < 0.1 && a0 > 0 || v > 0.9 && a0 < 0 ? [0.45, 0.35, 0.33] : [0.93, 0.89, 0.88], mask: 2 }; }, hw, false);
    const br = []; for (let i = 0; i <= 6; i++) { const t = i / 6, x = s * (0.013 + t * 0.036), y = 0.0275 + Math.sin(t * 2.4) * 0.0055 - t * 0.002, th = Math.asin(clamp(x / 0.0775, -1, 1)); const z = Math.sqrt(Math.max(0, 1 - (x / 0.0785) ** 2 - (y / 0.112) ** 2)) * 0.094 + faceZ(x, y, 0.09) + 0.0015; br.push({ c: V(C[0] + x, C[1] + y, C[2] + z), x: 0.0042 * (1 - t * 0.5), z: 0.0028, w: hw }); } S.loft(br, 8, V(s, 0, 0), up, { col: [0.75, 0.75, 0.75], mask: 3 });
    S.grid(14, 8, (u, v) => { const a = u * Math.PI * 2, b = v * Math.PI * 2, R2 = 0.0165, q = 0.0052, x = (Math.cos(b)) * q, rr = R2 + Math.sin(b) * q; return { p: [C[0] + s * (0.0795 + x + 0.006 * smooth(0, 1, Math.cos(a + 2.6) * 0.5 + 0.5)), C[1] - 0.004 + Math.cos(a) * rr * 1.55, C[2] - 0.006 + Math.sin(a) * rr * 0.95], col: [0.95, 0.86, 0.84], mask: 2 }; }, hw); S.box([C[0] + s * 0.077, C[1] - 0.004, C[2] - 0.004], 0.005, 0.022, 0.013, [0.8, 0.68, 0.66], 2, hw);
  }
  // cap with a curved brim, and a headset
  const cy = C[1] + 0.036; S.grid(40, 12, (u, v) => { const th = u * Math.PI * 2, ph = v * Math.PI / 2, x = Math.sin(th) * Math.sin(ph), z = Math.cos(th) * Math.sin(ph), seam = Math.abs(Math.sin(th * 3)) < 0.1 ? 0.985 : 1; return { p: [C[0] + x * 0.0865 * seam, cy + Math.cos(ph) * 0.094 + (v > 0.95 ? -0.002 : 0), C[2] - 0.002 + z * 0.106 * seam], col: v > 0.93 ? [0.72, 0.72, 0.72] : COL.white, mask: 1 }; }, hw);
  for (const t of [0, 1]) S.grid(18, 8, (u, v) => { if (t) u = 1 - u; const a = (u - 0.5) * 2.1, k = v; const x = Math.sin(a) * (0.086 - k * 0.012), z = Math.cos(a) * 0.104 + k * (0.068 * Math.cos(a * 0.75)), y = -0.004 * t - 0.018 * k - 0.16 * Math.abs(x) ** 1.35 * (0.4 + k); return { p: [C[0] + x, cy + 0.003 + y, C[2] - 0.004 + z], col: t ? [0.25, 0.25, 0.25] : [0.82, 0.82, 0.82], mask: 1 }; }, hw, false);
  for (const s of [1, -1]) S.loft([0.072, 0.074, 0.094, 0.098].map((x, i) => ({ c: V(s * x, C[1] - 0.002, C[2] - 0.004), x: [0.02, 0.027, 0.027, 0.02][i], z: [0.026, 0.033, 0.033, 0.026][i], w: hw })), 18, V(s, 0, 0), V(0, 0, 1), { col: i => 0, col: COL.pad });
  { const arc = []; for (let i = 0; i <= 16; i++) { const a = -Math.PI / 2 + i / 16 * Math.PI; arc.push({ c: V(Math.sin(a) * 0.094, cy - 0.012 + Math.cos(a) * 0.112, C[2] - 0.012), x: 0.004, z: 0.011, X: V(Math.sin(a), Math.cos(a), 0), Z: V(0, 0, 1), w: hw }); } S.loft(arc, 10, V(1, 0, 0), up, { col: COL.strap }); }
  { const mic = []; for (let i = 0; i <= 8; i++) { const t = i / 8; mic.push({ c: V(lerp(0.093, 0.028, t * t), C[1] - 0.02 - t * 0.046, C[2] + 0.01 + Math.sin(t * 1.5) * 0.097), x: t > 0.85 ? 0.0055 : 0.0021, z: t > 0.85 ? 0.0055 : 0.0021, w: hw }); } S.loft(mic, 8, V(-0.4, -0.4, 0.8), up, { col: COL.strap }); }
  return S.geo();
}

let GEO = null, LOW = null;
// the same sailor with a fraction of the triangles, for when they are far away
function lower(g) { const P = g.attributes.position.array, N = g.attributes.normal.array, l = new THREE.BufferGeometry(); for (const k in g.attributes) l.setAttribute(k, g.attributes[k]); l.setIndex(new THREE.BufferAttribute(Uint32Array.from(simplify(P, N, Uint32Array.from(g.index.array), 0.012)), 1)); return l; }
const SKINS = [0xe0ac8a, 0xc98d66, 0x8d5a3b, 0xf0c6a4, 0x5f3b27, 0xb57a52], HAIRS = [0x2a1c12, 0x0e0c0b, 0x6b4526, 0xa8752f, 0x3a3a3a, 0x7a2e12];
export class SailorMesh {
  constructor(scene, color, seed = 0) {
    if (!GEO) { GEO = build(); LOW = lower(GEO); } this.group = new THREE.Group(); const bones = []; for (let i = 0; i < NB; i++) { const b = new THREE.Bone(); b.position.copy(BIND.p[i]); b.quaternion.copy(BIND.q[i]); bones.push(b); this.group.add(b); } this.bones = bones;
    const inv = bones.map((b, i) => new THREE.Matrix4().compose(BIND.p[i], BIND.q[i], V(1, 1, 1)).invert()); this.skel = new THREE.Skeleton(bones, inv);
    const U = this.uniforms = { uTeam: { value: new THREE.Color(color) }, uSkin: { value: new THREE.Color(SKINS[seed % SKINS.length]) }, uHair: { value: new THREE.Color(HAIRS[(seed * 5 + 1) % HAIRS.length]) }, uWet: { value: 0 } };
    const m = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide, envMapIntensity: 0.8 });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U); s.vertexShader = 'attribute float aMask; varying float vM; varying vec3 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vM = aMask; vO = position;');
      s.fragmentShader = `varying float vM; varying vec3 vO; uniform vec3 uTeam, uSkin, uHair; uniform float uWet; float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n31(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y), mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }\n` + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float kT = 1.0 - step(0.5, abs(vM - 1.0)), kS = 1.0 - step(0.5, abs(vM - 2.0)), kH = 1.0 - step(0.5, abs(vM - 3.0)), cl = (1.0 - kS) * (1.0 - kH);
          diffuseColor.rgb *= mix(vec3(1.0), uTeam, kT) * mix(vec3(1.0), uSkin, kS) * mix(vec3(1.0), uHair, kH);
          float wv = n31(vO * 420.0), bl = n31(vO * 11.0); diffuseColor.rgb *= 1.0 + cl * ((wv - 0.5) * 0.22 + (bl - 0.5) * 0.22) + kS * (bl - 0.5) * 0.08; diffuseColor.rgb *= 1.0 - uWet * 0.4 * cl;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(mix(0.88, 0.5, kS), 0.6, kH) - uWet * 0.4;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float hh = (n31(vO * vec3(34.0, 15.0, 34.0)) * 0.006 + n31(vO * vec3(70.0, 40.0, 70.0)) * 0.002) * cl; vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition), r1 = cross(dpy, normal), r2 = cross(normal, dpx); float dt = dot(dpx, r1); normal = normalize(abs(dt) * normal - sign(dt) * (dFdx(hh) * r1 + dFdy(hh) * r2)); }`);
    };
    const me = this.mesh = new THREE.SkinnedMesh(GEO, m); me.bind(this.skel, new THREE.Matrix4()); me.castShadow = me.receiveShadow = true; me.boundingSphere = new THREE.Sphere(V(0, 0.9, 0), 1.9); me.frustumCulled = false;
    this.group.add(me); scene.add(this.group); this.scene = scene;
  }
  detail(d) { // d: how far away it looks
    const m = this.mesh; m.geometry = d > 16 ? LOW : GEO; m.castShadow = d < 45; }
  setColor(c) { this.uniforms.uTeam.value.set(c); }
  dispose() { this.scene.remove(this.group); this.mat.dispose(); this.skel.dispose(); }
}
