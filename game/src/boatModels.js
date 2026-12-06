// Boats are described by their hull sections. The same sections make the visible hull, the points that
// hit rocks, the places that float, the water mask and where you can stand.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smooth } from './util.js';

// material slots
export const M = { HULL: 0, STRIPE: 1, DECK: 2, DARK: 3, METAL: 4, GLASS: 5, SEAT: 6, BOTTOM: 7, WHITE: 8, LAMP: 9 };

export const BOATS = {
  marlin: {
    name: 'Marlin', text: 'Fast attack speedboat. Outruns everything, hates rocks.', L: 8.4, B: 2.75, draft: 0.48, free: 0.78, sheer: 0.42, dead: 0.3, deck: 0.3, flare: 0.84, full: 2.0,
    mass: 2300, vmax: 25, thrust: 17000, turn: 0.62, hp: 460, top: 2.55, lat: [5, 4, 10], crew: 3,
    helm: [0.0, 0.3, -0.62], wheel: [0.0, 1.22, -0.13, 0.95], cam: 11,
    guns: [{ kind: 'mg', at: [0, 1.54, 2.3], floor: 0.42, back: 0.78, name: 'bow gun' }],
    engines: [[-0.76, -0.25, 0.1, 1.22, -4.92, -4.2], [0.25, 0.76, 0.1, 1.22, -4.92, -4.2]],
    floors: [[-1.1, 1.1, 1.35, 3.1, 0.42]],
    solids: [[-0.52, 0.52, -0.18, 0.72, 1.35], [-0.95, 0.95, -4.2, -3.2, 0.85], [-0.2, 0.2, 2.1, 2.5, 1.0]],
    seats: [[-0.5, 0.3, -2.35], [0.5, 0.3, -2.35]], paint: 0xd8482f,
  },
  warden: {
    name: 'Warden', text: 'Patrol gunboat. Autocannon up front, machine gun at the back.', L: 12.4, B: 3.9, draft: 0.72, free: 1.05, sheer: 0.55, dead: 0.42, deck: 0.45, flare: 0.82, full: 2.2,
    mass: 9500, vmax: 17.5, thrust: 47000, turn: 0.8, hp: 950, top: 3.9, lat: [5, 5, 13], crew: 4,
    helm: [0.0, 0.62, 0.3], wheel: [0.0, 1.62, 0.82, 0.8], cam: 16,
    guns: [{ kind: 'auto', at: [0, 2.25, 3.55], floor: 1.1, back: 0.95, name: 'autocannon' }, { kind: 'mg', at: [0, 1.57, -4.35], floor: 0.45, back: 0.78, rear: true, name: 'stern gun' }],
    engines: [[-1.15, 0, 0.4, 1.08, -2.65, -1.65], [0, 1.15, 0.4, 1.08, -2.65, -1.65]],
    floors: [[-1.9, 1.9, 1.9, 5.3, 1.1], [-1.2, 1.2, -0.95, 1.4, 0.62], [-0.8, 0.8, 1.6, 1.95, 1.1]],
    solids: [[-1.22, 1.22, 0.95, 1.95, 3.1], [-1.22, -1.1, -0.95, 1.4, 3.1], [1.1, 1.22, -0.95, 1.4, 3.1], [-0.28, 0.28, 3.25, 3.85, 1.7], [-0.25, 0.25, -4.6, -4.1, 1.25], [-1.1, 1.1, -2.6, -1.7, 1.0]],
    seats: [[-0.65, 0.62, -0.35], [0.65, 0.62, -0.35], [0, 0.45, -3.2]], paint: 0x55708a,
  },
  bulldog: {
    name: 'Bulldog', text: 'Armed tug with a heavy deck gun. Slow, tough, hits like a truck.', L: 11.4, B: 4.5, draft: 0.95, free: 1.2, sheer: 0.75, dead: 0.35, deck: 0.5, flare: 0.9, full: 3.2,
    mass: 17000, vmax: 12.5, thrust: 62000, turn: 0.85, hp: 1500, top: 5.0, lat: [5, 5, 12], crew: 4,
    helm: [0.0, 1.55, -0.55], wheel: [0.0, 2.55, 0.0, 0.75], cam: 16,
    guns: [{ kind: 'heavy', at: [0, 2.38, 3.0], floor: 1.2, back: 1.15, name: 'deck gun' }, { kind: 'mg', at: [0, 1.62, -4.2], floor: 0.5, back: 0.78, rear: true, name: 'stern gun' }],
    engines: [[-2.05, -1.45, 0.45, 2.3, -2.95, -1.95], [1.45, 2.05, 0.45, 2.3, -2.95, -1.95]],
    floors: [[-2.1, 2.1, 1.5, 4.7, 1.2], [-1.15, 1.15, -1.45, 0.4, 1.55], [-1.4, 1.4, -2.05, -1.45, 1.02]],
    solids: [[-1.35, 1.35, 0.35, 1.2, 4.0], [-1.35, -1.15, -1.45, 0.4, 4.0], [1.15, 1.35, -1.45, 0.4, 4.0], [-0.4, 0.4, 2.65, 3.35, 1.95], [-0.25, 0.25, -4.45, -3.95, 1.3], [-2.0, -1.5, -2.9, -2.0, 2.2], [1.5, 2.0, -2.9, -2.0, 2.2]],
    seats: [[-0.7, 1.55, -1.0], [0.7, 1.55, -1.0], [0, 0.5, -3.0]], paint: 0x2f6b4f,
  },
  dart: {
    name: 'Dart', text: 'Racing hull with a gun at each end and three engines. The fastest thing afloat.', L: 10.4, B: 2.9, draft: 0.5, free: 0.82, sheer: 0.4, dead: 0.36, deck: 0.32, flare: 0.84, full: 1.8,
    mass: 3300, vmax: 30, thrust: 27000, turn: 0.6, hp: 520, top: 2.4, lat: [5, 4, 12], crew: 4,
    helm: [0.0, 0.32, -0.5], wheel: [0.0, 1.24, 0.0, 0.95], cam: 13,
    guns: [{ kind: 'mg', at: [0, 1.58, 2.7], floor: 0.45, back: 0.78, name: 'bow gun' }, { kind: 'mg', at: [0, 1.5, -3.1], floor: 0.35, back: 0.78, rear: true, name: 'stern gun' }],
    engines: [[-0.98, -0.5, 0.1, 1.22, -5.92, -5.2], [-0.24, 0.24, 0.1, 1.22, -5.92, -5.2], [0.5, 0.98, 0.1, 1.22, -5.92, -5.2]],
    floors: [[-1.1, 1.1, 1.75, 3.5, 0.45]],
    solids: [[-0.52, 0.52, -0.05, 0.9, 1.3], [-0.2, 0.2, 2.5, 2.9, 1.0], [-0.22, 0.22, -3.3, -2.9, 1.0]],
    seats: [[-0.65, 0.32, -1.5], [0.65, 0.32, -1.5]], paint: 0xe3a51c,
  },
  hammerhead: {
    name: 'Hammerhead', text: 'Rocket boat. Six tubes on the bow that chew up engines and guns.', L: 11.8, B: 3.7, draft: 0.66, free: 1.0, sheer: 0.5, dead: 0.4, deck: 0.42, flare: 0.82, full: 2.1,
    mass: 8200, vmax: 20, thrust: 47000, turn: 0.76, hp: 880, top: 3.3, lat: [5, 5, 13], crew: 4,
    helm: [0.0, 0.5, -0.9], wheel: [0.0, 1.45, -0.4, 0.9], cam: 15,
    guns: [{ kind: 'rocket', at: [0, 2.0, 3.3], floor: 0.95, back: 0.95, name: 'rocket pod' }, { kind: 'mg', at: [0, 1.6, -4.1], floor: 0.45, back: 0.78, rear: true, name: 'stern gun' }],
    engines: [[-1.1, -0.08, 0.36, 1.02, -3.25, -2.35], [0.08, 1.1, 0.36, 1.02, -3.25, -2.35]],
    floors: [[-1.8, 1.8, 1.75, 4.9, 0.95], [-1.2, 1.2, -1.9, 0.1, 0.5]],
    solids: [[-1.15, 1.15, -0.35, 0.75, 1.75], [-0.28, 0.28, 3.0, 3.6, 1.5], [-0.25, 0.25, -4.35, -3.85, 1.2], [-1.1, 1.1, -3.25, -2.35, 0.98]],
    seats: [[-0.75, 0.5, -1.6], [0.75, 0.5, -1.6]], paint: 0x3d4a57,
  },
  leviathan: {
    name: 'Leviathan', text: 'A small warship. Deck gun in front, autocannon behind, anti-air gun in the middle, and a hull that shrugs things off.', L: 16.5, B: 5.0, draft: 1.05, free: 1.35, sheer: 0.8, dead: 0.45, deck: 0.6, flare: 0.86, full: 2.5,
    mass: 27000, vmax: 15, thrust: 118000, turn: 0.95, hp: 2300, top: 5.2, lat: [5, 5, 15], crew: 5,
    helm: [0.0, 1.6, 0.1], wheel: [0.0, 2.6, 0.62, 0.78], cam: 21,
    guns: [{ kind: 'heavy', at: [0, 2.6, 4.9], floor: 1.42, back: 1.15, name: 'deck gun' }, { kind: 'auto', at: [0, 2.0, -5.7], floor: 0.85, back: 0.95, rear: true, name: 'stern cannon' }, { kind: 'aa', at: [0, 2.62, -4.0], floor: 1.35, back: 0.9, rear: true, name: 'anti-air gun' }],
    engines: [[-1.5, -0.75, 0.6, 3.1, -3.0, -2.0], [0.75, 1.5, 0.6, 3.1, -3.0, -2.0]],
    floors: [[-2.3, 2.3, 2.6, 7.0, 1.42], [-1.35, 1.35, -1.4, 1.2, 1.6], [-1.5, 1.5, -2.0, -1.4, 1.08], [-2.2, 2.2, -7.6, -4.4, 0.85], [-0.78, 0.78, -4.6, -2.0, 1.35]],
    solids: [[-1.6, 1.6, 0.95, 2.1, 3.9], [-1.6, -1.35, -1.4, 0.95, 4.0], [1.35, 1.6, -1.4, 0.95, 4.0], [-0.4, 0.4, 4.55, 5.25, 2.15], [-0.28, 0.28, -6.0, -5.4, 1.5], [-1.45, -0.8, -2.95, -2.05, 3.0], [0.8, 1.45, -2.95, -2.05, 3.0]],
    seats: [[-0.85, 1.6, -0.75], [0.85, 1.6, -0.75]], paint: 0x6d7a86,
  },
  titan: {
    name: 'Titan', text: 'A battleship. Nine big guns in three turrets fire together from the helm, four anti-air guns look after themselves, and the hull is thick armor.', L: 38, B: 8.8, draft: 1.9, free: 2.3, sheer: 0.8, dead: 0.8, deck: 1.95, flare: 0.86, full: 2.0,
    mass: 190000, vmax: 12.5, thrust: 400000, turn: 1.0, hp: 7200, top: 8.5, lat: [5, 5, 19], crew: 8, big: true, plane: 0.05, battery: 'main', ring: 130,
    helm: [0.0, 2.65, 0.7], wheel: [0.0, 3.65, 1.24, 0.78], cam: 42,
    guns: [{ kind: 'main', at: [0, 3.15, 11.6], floor: 2.2, back: 2.7, name: 'front turret' }, { kind: 'main', at: [0, 4.35, 6.7], floor: 1.95, back: 2.7, name: 'upper turret' }, { kind: 'main', at: [0, 2.95, -11.8], floor: 1.95, back: 2.7, rear: true, name: 'stern turret' },
      ...[[2.95, -1.4], [-2.95, -1.4], [2.9, -6.4], [-2.9, -6.4]].map(([x, z], i) => ({ kind: 'aa', at: [x, 3.2, z], floor: 1.95, back: 0.9, rear: i > 1, name: ['left front', 'right front', 'left back', 'right back'][i] + ' anti-air gun' }))],
    engines: [[-0.95, 0.95, 2, 7.6, -4.7, -2.9], [-0.95, 0.95, 2, 7.2, -8.1, -6.3]], engNames: ['front engine', 'back engine'],
    floors: [[-4.2, 4.2, 8.6, 17.4, 2.2], [-1.75, 1.75, -1.2, 1.7, 2.65]],
    solids: [[-2.2, 2.2, 1.7, 3.5, 5.3], [-2.2, -1.85, -1.2, 1.7, 5.3], [1.85, 2.2, -1.2, 1.7, 5.3], [-1.5, 1.5, 5.2, 8.2, 4.8], [-1.55, 1.55, 10.1, 13.1, 3.65], [-1.55, 1.55, -13.3, -10.3, 3.45], [-1.3, 1.3, -8.5, -2.5, 4.2], [-0.85, 0.85, -4.6, -3, 7.5], [-0.85, 0.85, -8, -6.4, 7.1]],
    seats: [[-1.1, 2.65, -0.4], [1.1, 2.65, -0.4]], paint: 0x66727c,
  },
  olympus: {
    name: 'Olympus', text: 'An aircraft carrier with two fighters and a torpedo bomber. Change seat to climb into one, take off, and land on the deck again to repair. Four anti-air guns look after the ship.', L: 62, B: 13, draft: 2.3, free: 4.15, sheer: 0, dead: 0.9, deck: 4.0, flare: 0.7, full: 5,
    mass: 270000, vmax: 13.5, thrust: 560000, turn: 1.0, hp: 6000, top: 11, lat: [5, 5, 21], crew: 8, big: true, plane: 0.05, battery: 'aa', ring: 300, flush: true,
    helm: [-5.0, 4.0, 7.6], wheel: [-5.0, 5.0, 8.14, 0.78], cam: 58,
    guns: [[5.1, 19], [-5.1, 19], [5.1, -22], [-5.1, -22]].map(([x, z], i) => ({ kind: 'aa', at: [x, 5.25, z], floor: 4.0, back: 0.9, rear: i > 1, name: ['left bow', 'right bow', 'left stern', 'right stern'][i] + ' anti-air gun' })),
    engines: [[-6.1, -4.1, 4.1, 11.5, 2.2, 4.8], [-2.6, 2.6, 0.2, 2.4, -31.35, -29.6]], engNames: ['engine under the funnel', 'stern engine'],
    air: { deck: 4.0, cat: -8, planes: [{ k: 'fighter', at: [-4.1, 0, -1.8, 0.5] }, { k: 'fighter', at: [-4.1, 0, -8.4, 0.5] }, { k: 'bomber', at: [-4.0, 0, -15.6, 0.5] }] },
    floors: [], solids: [[-6.2, -3.9, 8.9, 11.2, 9.2], [-6.35, -6.15, 5.6, 8.9, 9], [-6.2, -3.9, 0.6, 5.7, 9.2], [-6.0, -4.2, 2.3, 4.7, 11.4]],
    seats: [], paint: 0x6d7a86,
  },
};

// ---------- hull shape ----------
export function section(d, z) {
  const s = clamp(z / d.L + 0.5, 0, 1), b = clamp((s - 0.5) / 0.5, 0, 1);
  const w = d.B / 2 * (s < 0.5 ? lerp(0.9, 1, s * 2) : Math.max(0.03, Math.pow(1 - Math.pow(b, d.full), 0.82)));
  const gy = d.free + d.sheer * b * b, rise = Math.pow(clamp((s - 0.62) / 0.38, 0, 1), 2.4);
  const ky = -d.draft + (d.draft + gy * 0.62) * rise, cw = w * lerp(d.flare, 0.52, smooth(0.45, 1, s)), cy = Math.min(gy - 0.05, ky + lerp(d.dead, d.dead * 1.6, b) * (1 - rise * 0.5));
  return { w, gy, ky, cw, cy };
}
// half width of the hull at height y (body space), 0 outside
export function halfAt(d, y, z) {
  if (Math.abs(z) > d.L / 2) return 0; const s = section(d, z);
  if (y < s.ky || y > s.gy) return 0;
  return y < s.cy ? s.cw * (y - s.ky) / (s.cy - s.ky) : lerp(s.cw, s.w, (y - s.cy) / (s.gy - s.cy));
}
export function floorAt(d, x, z) { // height of what you stand on, or null over the side
  const s = section(d, z); if (Math.abs(z) > d.L / 2 - 0.12) return null;
  let y = null; if (Math.abs(x) < Math.max(0, s.w - 0.14)) y = d.deck;
  for (const f of d.floors) if (x > f[0] && x < f[1] && z > f[2] && z < f[3] && Math.abs(x) < s.w - 0.1) y = Math.max(y ?? -9, f[4]);
  return y;
}

// ---------- geometry helpers ----------
export class Builder {
  constructor() { this.g = new Map(); }
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    geo = geo.index ? geo.toNonIndexed() : geo; for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')); m.setPosition(x, y, z); geo.applyMatrix4(m);
    if (!this.g.has(mat)) this.g.set(mat, []); this.g.get(mat).push(geo); return this;
  }
  box(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, bev = 0.02) {
    const n = v => Math.max(1, Math.round(v / 0.55)); bev = Math.min(bev, w / 2.5, h / 2.5, d / 2.5);
    return this.add(mat, bevelBox(w, h, d, bev, n(w), n(h), n(d)), x, y, z, rx, ry, rz);
  }
  cyl(mat, r0, r1, h, x, y, z, rx = 0, rz = 0, seg = 14, open = false) { return this.add(mat, new THREE.CylinderGeometry(r0, r1, h, seg, Math.max(1, Math.round(h / 0.6)), open), x, y, z, rx, 0, rz); }
  tube(mat, pts, r = 0.025, seg = 7) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.12); return this.add(mat, new THREE.TubeGeometry(c, Math.max(4, pts.length * 5), r, seg)); }
  // strip between lists of points (rows of equal length); smooth inside, hard at its edges
  strip(mat, rows, flip = false) {
    const P = [], I = [], U = [], n = rows[0].length;
    rows.forEach((r, j) => r.forEach((p, i) => { P.push(...p); U.push(i / (n - 1), j / (rows.length - 1)); }));
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    return this.add(mat, g);
  }
  build() {
    const keys = [...this.g.keys()].sort((a, b) => a - b), gs = keys.map(k => mergeGeometries(this.g.get(k))), g = mergeGeometries(gs); let o = 0;
    gs.forEach((q, i) => { g.addGroup(o, q.attributes.position.count, keys[i]); o += q.attributes.position.count; });
    return g;
  }
}
function bevelBox(w, h, d, b, nx, ny, nz) {
  const g = new THREE.BoxGeometry(w, h, d, nx + 2, ny + 2, nz + 2), P = g.attributes.position, N = g.attributes.normal;
  const snap = (v, s, n) => { const t = Math.round((v / s + 0.5) * (n + 2)); return t === 0 ? -s / 2 : t === n + 2 ? s / 2 : -s / 2 + b + (s - 2 * b) * (t - 1) / n; };
  for (let i = 0; i < P.count; i++) {
    let x = snap(P.getX(i), w, nx), y = snap(P.getY(i), h, ny), z = snap(P.getZ(i), d, nz);
    const cx = clamp(x, -w / 2 + b, w / 2 - b), cy = clamp(y, -h / 2 + b, h / 2 - b), cz = clamp(z, -d / 2 + b, d / 2 - b); let a = x - cx, e = y - cy, c = z - cz; const l = Math.hypot(a, e, c);
    if (l > 1e-6) { const on = [a, e, c].filter(v => Math.abs(v) > 1e-6).length; a /= l; e /= l; c /= l; if (on > 1) { x = cx + a * b; y = cy + e * b; z = cz + c * b; } N.setXYZ(i, a, e, c); }
    P.setXYZ(i, x, y, z);
  }
  return g;
}

function hull(B, d) {
  const inner = (s, q, y, z) => { y = Math.max(y, q.ky + 0.12); return [s * Math.max(0, Math.min(q.w, halfAt(d, y, z)) - 0.11), y, z]; };
  const n = d.L > 20 ? 60 : 34, SP = d.big ? M.HULL : M.STRIPE, zs = Array.from({ length: n + 1 }, (_, i) => -d.L / 2 + d.L * (i / n)), S = zs.map(z => section(d, z)), T = 0.11;
  for (const s of [1, -1]) {
    const f = s < 0;
    B.strip(M.BOTTOM, S.map((q, i) => [[0, q.ky, zs[i]], [s * q.cw * 0.5, lerp(q.ky, q.cy, 0.46), zs[i]], [s * q.cw, q.cy, zs[i]]]), f);
    const side = t => S.map((q, i) => { const r = q.gy - q.cy; return [s * lerp(q.cw, q.w, t) + s * 0.03 * Math.sin(t * Math.PI), q.cy + r * t, zs[i]]; }), A = [0, 0.18, 0.36, 0.54, 0.72].map(side), zip = L => S.map((_, i) => L.map(r => r[i]));
    B.strip(M.HULL, zip([A[0], A[1], A[2], A[3], side(0.66)]), f); B.strip(SP, zip([side(0.66), side(0.82)]), f); B.strip(M.HULL, zip([side(0.82), side(1)]), f);
    B.strip(M.DARK, S.map((q, i) => [[s * q.w, q.gy - 0.07, zs[i]], [s * (q.w + 0.05), q.gy - 0.04, zs[i]], [s * (q.w + 0.05), q.gy + 0.03, zs[i]], [s * q.w, q.gy + 0.05, zs[i]]]), f); // rubbing strake
    B.strip(M.WHITE, S.map((q, i) => [[s * q.w, q.gy + 0.05, zs[i]], [s * Math.max(0, q.w - T), q.gy + 0.05, zs[i]]]), f);
    B.strip(M.WHITE, S.map((q, i) => [[s * Math.max(0, q.w - T), q.gy + 0.05, zs[i]], inner(s, q, (q.gy + d.deck) / 2, zs[i]), inner(s, q, d.deck - 0.02, zs[i])]), f);
  }
  B.strip(M.DECK, S.map((q, i) => [-1, -0.5, 0, 0.5, 1].map(t => { const e = inner(1, q, d.deck, zs[i]); return [t * e[0], e[1], zs[i]]; })), true);
  const q = S[0], z = zs[0]; // transom, with an inner face
  B.strip(M.HULL, [[[-q.w, q.gy + 0.05, z], [0, q.gy + 0.05, z], [q.w, q.gy + 0.05, z]], [[-q.cw, q.cy, z], [0, q.cy, z], [q.cw, q.cy, z]], [[-0.01, q.ky, z], [0, q.ky, z], [0.01, q.ky, z]]], false);
  B.box(M.WHITE, halfAt(d, d.deck, z) * 2 - 0.1, q.gy + 0.05 - d.deck + 0.1, 0.14, 0, (q.gy + d.deck - 0.05) / 2, z + 0.08);
  // raised floors: a plate with a front/back wall
  for (const f of d.floors) {
    const rows = []; for (let k = 0; k <= 8; k++) { const zz = lerp(f[2], f[3], k / 8), w = Math.min(f[1], Math.max(0.02, halfAt(d, f[4] - 0.02, zz) - T)); rows.push([-1, -0.5, 0, 0.5, 1].map(t => [t * w, f[4], zz])); }
    B.strip(M.DECK, rows, true); const w = Math.min(rows[0][4][0], halfAt(d, d.deck + 0.05, f[2]) - 0.13), h = f[4] - d.deck; B.box(M.WHITE, w * 2, h, 0.05, 0, d.deck + h / 2 - 0.01, f[2] + 0.02); const w2 = Math.min(rows[8][4][0], halfAt(d, d.deck + 0.05, f[3]) - 0.13); if (w2 > 0.1) B.box(M.WHITE, w2 * 2, h, 0.05, 0, d.deck + h / 2 - 0.01, f[3] - 0.02);
    if (f[1] < section(d, (f[2] + f[3]) / 2).w - 0.3) for (const s of [-1, 1]) B.box(M.WHITE, 0.05, h, f[3] - f[2], s * (f[1] - 0.02), d.deck + h / 2 - 0.01, (f[2] + f[3]) / 2);
  }
}
const rail = (B, d, z0, z1, h, n, inset = 0.08) => {
  for (const s of [-1, 1]) { const top = [], mid = []; for (let i = 0; i <= n; i++) { const z = lerp(z0, z1, i / n), q = section(d, z), x = s * Math.max(0.04, q.w - inset); B.cyl(M.METAL, 0.018, 0.018, h, x, q.gy + h / 2 + 0.04, z, 0, 0, 6); top.push([x, q.gy + h + 0.04, z]); mid.push([x, q.gy + h * 0.55 + 0.04, z]); } B.tube(M.METAL, top, 0.024); B.tube(M.METAL, mid, 0.014, 5); }
};
const cleat = (B, x, y, z) => { B.box(M.METAL, 0.05, 0.05, 0.2, x, y + 0.07, z); B.box(M.METAL, 0.04, 0.07, 0.05, x, y + 0.03, z); };
const outboard = (B, x, z, y) => {
  B.box(M.DARK, 0.42, 0.5, 0.62, x, y + 0.55, z - 0.3, -0.06, 0, 0, 0.12); B.box(M.HULL, 0.43, 0.09, 0.6, x, y + 0.5, z - 0.3, -0.06, 0, 0, 0.03); B.box(M.DARK, 0.2, 0.85, 0.28, x, y - 0.05, z - 0.28, 0, 0, 0, 0.06);
  B.box(M.DARK, 0.34, 0.03, 0.5, x, y - 0.36, z - 0.38); B.cyl(M.DARK, 0.07, 0.1, 0.5, x, y - 0.55, z - 0.3, Math.PI / 2); for (let i = 0; i < 3; i++) B.box(M.METAL, 0.05, 0.3, 0.02, x + Math.sin(i * 2.09) * 0.13, y - 0.55 + Math.cos(i * 2.09) * 0.13, z - 0.58, 0, 0.4, -i * 2.09); B.box(M.DARK, 0.03, 0.22, 0.18, x, y - 0.72, z - 0.3);
};
const seat = (B, x, y, z) => { B.box(M.SEAT, 0.46, 0.12, 0.42, x, y + 0.42, z, 0, 0, 0, 0.05); B.box(M.SEAT, 0.46, 0.5, 0.1, x, y + 0.68, z - 0.2, -0.15, 0, 0, 0.045); B.box(M.METAL, 0.09, 0.4, 0.09, x, y + 0.2, z); };
const console_ = (B, w, h, x, y, z, ang = 0.6) => { // sloped dash with screens and throttles
  B.box(M.DARK, w, 0.05, 0.4, x, y + h, z, ang); for (const s of [-1, 1]) { B.box(M.GLASS, w * 0.22, 0.02, 0.17, x + s * w * 0.33, y + h + 0.035, z, ang); }
  B.box(M.METAL, 0.05, 0.16, 0.04, x - w * 0.5 + 0.07, y + h + 0.11, z - 0.1, -0.3); B.cyl(M.DARK, 0.03, 0.03, 0.09, x - w * 0.5 + 0.07, y + h + 0.2, z - 0.12, 0, Math.PI / 2);
};
const raft = (B, x, y, z) => { B.cyl(M.WHITE, 0.26, 0.26, 0.85, x, y, z, 0, Math.PI / 2, 16); for (const s of [-0.22, 0.22]) B.cyl(M.DARK, 0.265, 0.265, 0.04, x + s, y, z, 0, Math.PI / 2, 16); };

const DRESS = {
  marlin(B, d) {
    // centre console with a wrap-around screen and a tubular top
    B.box(M.WHITE, 1.02, 1.0, 0.72, 0, d.deck + 0.5, 0.34, 0, 0, 0, 0.07); B.box(M.HULL, 1.04, 0.2, 0.74, 0, d.deck + 0.7, 0.34, 0, 0, 0, 0.05); console_(B, 0.95, 0.83, 0, d.deck + 0.12, 0.05, 0.55);
    B.strip(M.GLASS, [0, 1].map(t => [-1, -0.7, 0, 0.7, 1].map(u => [u * (0.5 - t * 0.04), 1.3 + t * 0.5, 0.62 - Math.abs(u) ** 3 * 0.5 - t * 0.2]))); B.strip(M.GLASS, [0, 1].map(t => [-1, -0.7, 0, 0.7, 1].map(u => [u * (0.5 - t * 0.04), 1.3 + t * 0.5, 0.61 - Math.abs(u) ** 3 * 0.5 - t * 0.2])), true);
    B.tube(M.METAL, [-1, -0.7, 0, 0.7, 1].map(u => [u * 0.46, 1.81, 0.42 - Math.abs(u) ** 3 * 0.5]), 0.02);
    for (const s of [-1, 1]) { B.tube(M.METAL, [[s * 0.56, d.deck, 0.55], [s * 0.6, 1.4, 0.5], [s * 0.62, 2.35, 0.3]], 0.03); B.tube(M.METAL, [[s * 0.56, d.deck, -0.75], [s * 0.62, 1.4, -0.8], [s * 0.62, 2.35, -0.85]], 0.03); }
    B.box(M.HULL, 1.5, 0.07, 1.75, 0, 2.38, -0.28, 0, 0, 0, 0.03); B.box(M.DARK, 1.4, 0.04, 1.6, 0, 2.33, -0.28); B.cyl(M.WHITE, 0.2, 0.22, 0.12, 0, 2.48, -0.1, 0, 0, 18); B.cyl(M.METAL, 0.008, 0.012, 1.3, 0.5, 3.0, -0.9, -0.12, 0, 5); B.box(M.LAMP, 0.34, 0.07, 0.06, 0, 2.46, 0.56);
    // leaning post, stern bench, engines
    B.box(M.SEAT, 0.95, 0.16, 0.36, 0, d.deck + 0.78, -1.12, 0, 0, 0, 0.06); for (const s of [-0.38, 0.38]) B.cyl(M.METAL, 0.03, 0.03, 0.75, s, d.deck + 0.37, -1.12, 0, 0, 8);
    B.box(M.WHITE, 1.9, 0.5, 0.85, 0, d.deck + 0.25, -3.68, 0, 0, 0, 0.05); B.box(M.SEAT, 1.8, 0.12, 0.7, 0, d.deck + 0.54, -3.6, 0, 0, 0, 0.05); B.box(M.SEAT, 1.8, 0.42, 0.12, 0, d.deck + 0.72, -3.97, -0.12, 0, 0, 0.05);
    for (const x of [-0.5, 0.5]) outboard(B, x, -d.L / 2 - 0.02, 0.35);
    B.cyl(M.DARK, 0.2, 0.3, 0.12, 0, 0.48, 2.3, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.55, 0, 0.76, 2.3, 0, 0, 14); rail(B, d, 1.1, 4.05, 0.3, 6); for (const s of [-1, 1]) { cleat(B, s * 1.0, 0.86, -3.2); cleat(B, s * 0.55, 1.05, 3.1); }
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) B.cyl(M.DARK, 0.1, 0.1, 0.5, s * 1.47, 0.35, -2.4 + i * 1.7, 0, 0, 10);
  },
  warden(B, d) {
    const y0 = 0.62;
    // wheelhouse: solid lower half, slim pillars, glass, roof, mast
    B.box(M.WHITE, 2.5, 1.5, 0.9, 0, y0 + 0.75, 1.45, 0, 0, 0, 0.06); B.box(M.HULL, 2.52, 0.22, 0.92, 0, y0 + 1.1, 1.45, 0, 0, 0, 0.04); console_(B, 2.1, 1.2, 0, y0 - 0.08, 0.98, 0.5);
    for (const s of [-1, 1]) { B.box(M.WHITE, 0.1, 1.15, 2.3, s * 1.18, y0 + 0.55, 0.25, 0, 0, 0, 0.03); B.box(M.HULL, 0.11, 0.22, 2.32, s * 1.18, y0 + 0.98, 0.25, 0, 0, 0, 0.03); for (const z of [-0.85, 0.2, 1.2]) B.box(M.WHITE, 0.08, 1.25, 0.1, s * 1.17, y0 + 1.75, z); B.box(M.GLASS, 0.03, 1.0, 1.85, s * 1.17, y0 + 1.68, 0.2); }
    B.box(M.GLASS, 2.3, 0.95, 0.03, 0, y0 + 1.95, 1.34, -0.3); for (const x of [-1.13, -0.38, 0.38, 1.13]) B.box(M.WHITE, 0.07, 1.05, 0.06, x, y0 + 1.95, 1.36, -0.3);
    B.box(M.HULL, 2.7, 0.12, 2.75, 0, y0 + 2.5, 0.2, 0, 0, 0, 0.05); B.box(M.LAMP, 0.7, 0.09, 0.07, 0, y0 + 2.6, 1.5);
    for (const s of [-1, 1]) B.tube(M.METAL, [[s * 0.75, y0 + 2.5, -0.9], [s * 0.6, y0 + 3.2, -0.95], [0, y0 + 3.3, -0.95]], 0.045); B.box(M.WHITE, 1.25, 0.12, 0.16, 0, y0 + 3.42, -0.95, 0, 0.5, 0, 0.04); B.cyl(M.METAL, 0.01, 0.015, 1.5, 0.6, y0 + 3.3, -0.6, -0.1, 0, 5); B.cyl(M.METAL, 0.01, 0.015, 1.5, -0.6, y0 + 3.3, -0.6, -0.1, 0, 5);
    for (const x of [-0.65, 0.65]) seat(B, x, y0, -0.35);
    B.box(M.WHITE, 2.2, 0.55, 0.9, 0, d.deck + 0.27, -2.15, 0, 0, 0, 0.05); B.box(M.DARK, 2.0, 0.05, 0.7, 0, d.deck + 0.57, -2.15); for (let i = 0; i < 7; i++) B.box(M.METAL, 1.9, 0.02, 0.04, 0, d.deck + 0.6, -2.45 + i * 0.1);
    raft(B, -1.45, 1.5, -1.0); raft(B, 1.45, 1.5, -1.0); for (const s of [-1, 1]) B.box(M.METAL, 0.5, 0.05, 0.35, s * 1.45, 1.22, -1.0);
    B.cyl(M.DARK, 0.42, 0.52, 0.16, 0, 1.18, 3.55, 0, 0, 20); B.cyl(M.METAL, 0.2, 0.26, 0.55, 0, 1.45, 3.55, 0, 0, 16); B.cyl(M.DARK, 0.22, 0.3, 0.12, 0, 0.51, -4.35, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.75, 0, 0.9, -4.35, 0, 0, 12);
    rail(B, d, 2.2, 6.0, 0.5, 7); rail(B, d, -5.9, -1.4, 0.45, 7); for (const s of [-1, 1]) { cleat(B, s * 1.7, 1.1, -5.2); cleat(B, s * 1.0, 1.4, 4.7); for (let i = 0; i < 4; i++) B.cyl(M.DARK, 0.13, 0.13, 0.6, s * 2.1, 0.5, -4.2 + i * 1.8, 0, 0, 10); B.box(M.DARK, 0.5, 0.35, 0.12, s * 0.95, 0.1, -6.22, 0, 0, 0, 0.03); }
    B.box(M.DARK, 0.12, 0.9, 0.34, 0, -0.55, -6.2, 0, 0, 0, 0.03); B.tube(M.DARK, [[-0.55, 1.5, 5.4], [-0.3, 1.45, 5.7], [0, 1.4, 5.5]], 0.05);
  },
  bulldog(B, d) {
    const y0 = 1.55;
    B.box(M.WHITE, 2.75, 2.35, 0.95, 0, y0 + 0.3, 0.75, 0, 0, 0, 0.08); B.box(M.STRIPE, 2.77, 0.25, 0.97, 0, y0 + 0.85, 0.75, 0, 0, 0, 0.04); console_(B, 2.0, 1.05, 0, y0, 0.12, 0.5); B.box(M.WHITE, 2.4, 1.1, 0.2, 0, y0 + 0.5, 0.3);
    for (const s of [-1, 1]) { B.box(M.WHITE, 0.14, 2.1, 2.1, s * 1.27, y0 - 0.0, -0.5, 0, 0, 0, 0.04); B.box(M.STRIPE, 0.15, 0.25, 2.12, s * 1.27, y0 + 0.85, -0.5, 0, 0, 0, 0.03); for (const z of [-1.45, -0.5, 0.4]) B.box(M.WHITE, 0.12, 1.3, 0.12, s * 1.26, y0 + 1.7, z); B.box(M.GLASS, 0.03, 1.0, 1.75, s * 1.26, y0 + 1.65, -0.5); for (const z of [-0.9, -0.1]) B.cyl(M.METAL, 0.17, 0.17, 0.03, s * 1.35, y0 - 0.3, z, 0, Math.PI / 2, 16); }
    B.box(M.GLASS, 2.4, 0.95, 0.03, 0, y0 + 1.95, 0.5, 0.12); for (const x of [-1.2, -0.4, 0.4, 1.2]) B.box(M.WHITE, 0.09, 1.15, 0.08, x, y0 + 1.95, 0.52, 0.12);
    B.box(M.HULL, 3.1, 0.16, 2.7, 0, y0 + 2.52, -0.35, 0, 0, 0, 0.06); B.box(M.LAMP, 0.8, 0.12, 0.08, 0, y0 + 2.65, 0.95);
    for (const s of [-1, 1]) { B.cyl(M.DARK, 0.2, 0.24, 2.3, s * 1.75, d.deck + 1.6, -2.45, 0, 0, 18); B.cyl(M.STRIPE, 0.245, 0.245, 0.3, s * 1.75, d.deck + 2.2, -2.45, 0, 0, 18); B.box(M.WHITE, 0.55, 1.0, 0.9, s * 1.75, d.deck + 0.4, -2.45, 0, 0, 0, 0.05); }
    B.cyl(M.METAL, 0.06, 0.08, 1.6, 0, y0 + 3.3, -0.9, 0, 0, 10); B.box(M.METAL, 1.2, 0.05, 0.05, 0, y0 + 3.6, -0.9); B.box(M.WHITE, 1.0, 0.12, 0.16, 0, y0 + 4.1, -0.9, 0, 0.6);
    for (const x of [-0.7, 0.7]) seat(B, x, y0, -1.1);
    // tyres along the sides, big bow fender, towing post
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const z = -4.4 + i * 1.55, q = section(d, z); B.add(M.DARK, new THREE.TorusGeometry(0.33, 0.13, 10, 18), s * (q.w + 0.12), q.gy - 0.55, z, 0, Math.PI / 2); }
    const bow = []; for (let i = 0; i <= 12; i++) { const t = i / 12 * 2 - 1, z = d.L / 2 - 0.05 - Math.abs(t) ** 1.8 * 1.5, q = section(d, z); bow.push([Math.sign(t) * (q.w + 0.08) * Math.min(1, Math.abs(t) * 6), q.gy - 0.22, z]); } B.tube(M.DARK, bow, 0.2, 10);
    B.cyl(M.METAL, 0.12, 0.14, 0.8, 0, d.deck + 0.4, -2.9 + 0.3, 0, 0, 12); B.box(M.METAL, 0.9, 0.14, 0.14, 0, d.deck + 0.66, -2.6);
    B.cyl(M.DARK, 0.6, 0.7, 0.2, 0, 1.3, 3.0, 0, 0, 24); B.cyl(M.METAL, 0.32, 0.42, 0.6, 0, 1.62, 3.0, 0, 0, 18); B.cyl(M.DARK, 0.22, 0.3, 0.12, 0, 0.56, -4.2, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.75, 0, 0.95, -4.2, 0, 0, 12);
    rail(B, d, 1.6, 4.6, 0.45, 6, 0.1); for (const s of [-1, 1]) { cleat(B, s * 1.9, 1.25, -4.8); cleat(B, s * 1.6, 1.6, 3.6); }
    B.box(M.DARK, 0.14, 1.3, 0.5, 0, -0.5, -5.75, 0, 0, 0, 0.03);
  },
  dart(B, d) {
    // long foredeck, low screen, roll bar with lamps and a row of three outboards
    B.box(M.HULL, 1.02, 0.92, 0.9, 0, d.deck + 0.46, 0.42, 0, 0, 0, 0.1); B.box(M.STRIPE, 1.04, 0.16, 0.92, 0, d.deck + 0.66, 0.42, 0, 0, 0, 0.05); console_(B, 0.95, 0.83, 0, d.deck + 0.12, 0.17, 0.55);
    for (const o of [0, 0.01]) B.strip(M.GLASS, [0, 1].map(t => [-1, -0.7, 0, 0.7, 1].map(u => [u * (0.52 - t * 0.06), 1.22 + t * 0.4, 0.8 - o - Math.abs(u) ** 3 * 0.55 - t * 0.38])), !!o); B.tube(M.DARK, [-1, -0.7, 0, 0.7, 1].map(u => [u * 0.46, 1.63, 0.42 - Math.abs(u) ** 3 * 0.55]), 0.018);
    B.tube(M.DARK, [[-1.18, d.deck, -1.95], [-1.15, 1.6, -2.05], [-0.95, 2.1, -2.15], [0, 2.22, -2.2], [0.95, 2.1, -2.15], [1.15, 1.6, -2.05], [1.18, d.deck, -1.95]], 0.055, 10); for (const x of [-0.5, 0, 0.5]) B.box(M.LAMP, 0.2, 0.1, 0.07, x, 2.33, -2.14); B.cyl(M.METAL, 0.008, 0.012, 1.1, 0.8, 2.7, -2.2, -0.15, 0, 5);
    B.box(M.SEAT, 0.8, 0.16, 0.34, 0, d.deck + 0.78, -1.0, 0, 0, 0, 0.06); for (const s of [-0.32, 0.32]) B.cyl(M.METAL, 0.03, 0.03, 0.75, s, d.deck + 0.37, -1.0, 0, 0, 8); for (const x of [-0.65, 0.65]) seat(B, x, d.deck, -1.62);
    B.box(M.DARK, 2.1, 0.4, 0.4, 0, d.deck + 0.2, -4.75, 0, 0, 0, 0.05); for (const x of [-0.74, 0, 0.74]) outboard(B, x, -d.L / 2 - 0.02, 0.35);
    B.cyl(M.DARK, 0.2, 0.3, 0.12, 0, 0.51, 2.7, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.6, 0, 0.8, 2.7, 0, 0, 14); B.cyl(M.DARK, 0.2, 0.3, 0.1, 0, 0.37, -3.1, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.75, 0, 0.75, -3.1, 0, 0, 14);
    rail(B, d, 1.9, 4.9, 0.22, 5); for (const s of [-1, 1]) { cleat(B, s * 1.05, 0.9, -4.2); cleat(B, s * 0.5, 1.08, 3.9); B.box(M.STRIPE, 0.03, 0.2, 3.2, s * 1.49, 0.5, -2.2, 0, 0, 0, 0.01); }
  },
  hammerhead(B, d) {
    const y0 = 0.5; // open bridge behind a sloped armoured front, radar arch, engine hatches
    B.box(M.HULL, 2.3, 1.2, 1.05, 0, y0 + 0.6, 0.2, 0, 0, 0, 0.1); B.box(M.STRIPE, 2.32, 0.18, 1.07, 0, y0 + 0.86, 0.2, 0, 0, 0, 0.04); B.box(M.DARK, 2.1, 0.06, 0.8, 0, y0 + 1.24, 0.25, 0.1, 0, 0, 0.02); console_(B, 1.7, 1.05, 0, y0 - 0.08, -0.27, 0.5);
    for (const o of [0, 0.01]) B.strip(M.GLASS, [0, 1].map(t => [-1, -0.75, 0, 0.75, 1].map(u => [u * (1.12 - t * 0.08), y0 + 1.22 + t * 0.5, 0.62 - o - Math.abs(u) ** 4 * 0.8 - t * 0.28])), !!o); B.tube(M.METAL, [-1, -0.75, 0, 0.75, 1].map(u => [u * 1.04, y0 + 1.73, 0.34 - Math.abs(u) ** 4 * 0.8]), 0.024);
    for (const s of [-1, 1]) { B.box(M.HULL, 0.1, 0.85, 1.6, s * 1.2, y0 + 0.4, -1.0, 0, 0, 0, 0.03); B.box(M.HULL, 0.12, 1.9, 0.42, s * 1.22, y0 + 1.2, -2.0, 0.28, 0, s * -0.1, 0.04); } B.box(M.HULL, 2.45, 0.13, 0.5, 0, y0 + 2.15, -2.28, 0.05, 0, 0, 0.04); B.cyl(M.WHITE, 0.32, 0.34, 0.16, 0, y0 + 2.32, -2.28, 0, 0, 20); B.box(M.LAMP, 0.6, 0.08, 0.06, 0, y0 + 2.13, -2.02); for (const s of [-1, 1]) B.cyl(M.METAL, 0.01, 0.014, 1.2, s * 1.0, y0 + 2.75, -2.3, -0.15, 0, 5);
    for (const x of [-0.75, 0.75]) seat(B, x, y0, -1.65);
    for (const s of [-1, 1]) { B.box(M.WHITE, 1.02, 0.56, 0.9, s * 0.59, d.deck + 0.28, -2.8, 0, 0, 0, 0.05); B.box(M.DARK, 0.86, 0.05, 0.74, s * 0.59, d.deck + 0.57, -2.8); for (let i = 0; i < 6; i++) B.box(M.METAL, 0.8, 0.02, 0.04, s * 0.59, d.deck + 0.6, -3.08 + i * 0.11); }
    B.cyl(M.DARK, 0.4, 0.5, 0.16, 0, 1.03, 3.3, 0, 0, 20); B.cyl(M.METAL, 0.2, 0.26, 0.6, 0, 1.35, 3.3, 0, 0, 16); B.cyl(M.DARK, 0.22, 0.3, 0.12, 0, 0.48, -4.1, 0, 0, 16); B.cyl(M.METAL, 0.09, 0.11, 0.8, 0, 0.9, -4.1, 0, 0, 12);
    rail(B, d, 2.0, 5.6, 0.36, 6); rail(B, d, -5.6, -3.4, 0.4, 4); for (const s of [-1, 1]) { cleat(B, s * 1.55, 1.05, -5.0); cleat(B, s * 0.9, 1.3, 4.5); for (let i = 0; i < 4; i++) B.cyl(M.DARK, 0.12, 0.12, 0.55, s * 2.0, 0.48, -3.9 + i * 1.7, 0, 0, 10); B.box(M.DARK, 0.5, 0.35, 0.12, s * 0.85, 0.1, -5.93, 0, 0, 0, 0.03); } B.box(M.DARK, 0.12, 0.85, 0.34, 0, -0.5, -5.9, 0, 0, 0, 0.03);
  },
  leviathan(B, d) {
    const y0 = 1.6;
    B.box(M.HULL, 3.2, 2.4, 1.1, 0, y0 + 0.1, 1.5, 0, 0, 0, 0.08); B.box(M.WHITE, 3.22, 0.2, 1.12, 0, y0 + 0.95, 1.5, 0, 0, 0, 0.04); console_(B, 2.5, 1.18, 0, y0 - 0.06, 0.78, 0.5); B.box(M.WHITE, 2.7, 1.1, 0.2, 0, y0 + 0.5, 1.0);
    for (const s of [-1, 1]) { B.box(M.HULL, 0.16, 2.1, 2.4, s * 1.48, y0, -0.2, 0, 0, 0, 0.04); B.box(M.WHITE, 0.17, 0.2, 2.42, s * 1.48, y0 + 0.95, -0.2, 0, 0, 0, 0.03); for (const z of [-1.35, -0.2, 0.95]) B.box(M.HULL, 0.13, 1.3, 0.13, s * 1.48, y0 + 1.7, z); B.box(M.GLASS, 0.03, 1.0, 2.2, s * 1.48, y0 + 1.65, -0.2); for (const z of [-0.9, 0.4]) B.cyl(M.METAL, 0.16, 0.16, 0.03, s * 1.57, y0 - 0.2, z, 0, Math.PI / 2, 16); }
    B.box(M.GLASS, 2.8, 0.95, 0.03, 0, y0 + 1.9, 1.1, -0.22); for (const x of [-1.42, -0.48, 0.48, 1.42]) B.box(M.HULL, 0.09, 1.1, 0.08, x, y0 + 1.9, 1.13, -0.22);
    B.box(M.HULL, 3.5, 0.15, 3.0, 0, y0 + 2.45, -0.1, 0, 0, 0, 0.06); B.box(M.LAMP, 0.9, 0.11, 0.08, 0, y0 + 2.58, 1.35);
    for (const s of [-1, 1]) B.tube(M.METAL, [[s * 0.9, y0 + 2.5, -1.2], [s * 0.35, y0 + 3.9, -1.1], [s * 0.1, y0 + 4.9, -1.05]], 0.05); B.box(M.METAL, 1.9, 0.06, 0.06, 0, y0 + 4.1, -1.1); B.box(M.WHITE, 1.7, 0.16, 0.2, 0, y0 + 4.95, -1.05, 0, 0.5, 0, 0.05); B.cyl(M.WHITE, 0.4, 0.42, 0.3, 0.95, y0 + 2.7, -0.9, 0, 0, 20); for (const s of [-1, 1]) B.cyl(M.METAL, 0.01, 0.015, 1.6, s * 0.9, y0 + 4.8, -1.1, 0, 0, 5);
    for (const x of [-0.85, 0.85]) seat(B, x, y0, -0.85);
    for (const s of [-1, 1]) { B.box(M.HULL, 0.66, 2.3, 0.9, s * 1.125, d.deck + 1.15, -2.5, -0.08, 0, 0, 0.08); B.box(M.DARK, 0.6, 0.14, 0.78, s * 1.125, d.deck + 2.36, -2.6, -0.08, 0, 0, 0.04); B.box(M.STRIPE, 0.68, 0.28, 0.92, s * 1.125, d.deck + 1.85, -2.55, -0.08, 0, 0, 0.04); for (let i = 0; i < 4; i++) B.box(M.DARK, 0.03, 0.07, 0.6, s * 1.46, d.deck + 0.5 + i * 0.14, -2.45); raft(B, s * 1.95, 1.95, -0.4); B.box(M.METAL, 0.5, 0.05, 0.35, s * 1.85, 1.66, -0.4); }
    B.cyl(M.DARK, 0.62, 0.74, 0.2, 0, 1.52, 4.9, 0, 0, 24); B.cyl(M.METAL, 0.34, 0.44, 0.65, 0, 1.85, 4.9, 0, 0, 18); B.cyl(M.DARK, 0.42, 0.52, 0.16, 0, 0.93, -5.7, 0, 0, 20); B.cyl(M.METAL, 0.2, 0.26, 0.6, 0, 1.25, -5.7, 0, 0, 16);
    rail(B, d, 2.9, 7.9, 0.5, 8, 0.1); rail(B, d, -8.0, -1.8, 0.48, 9, 0.1); for (const s of [-1, 1]) { cleat(B, s * 2.1, 1.4, -6.8); cleat(B, s * 1.4, 1.85, 5.9); for (let i = 0; i < 5; i++) B.cyl(M.DARK, 0.15, 0.15, 0.75, s * 2.65, 0.65, -5.6 + i * 2.2, 0, 0, 10); B.tube(M.DARK, [[s * 1.1, 1.75, 6.6], [s * 0.8, 1.65, 7.0], [s * 0.55, 1.7, 6.7]], 0.05); }
    B.box(M.DARK, 0.16, 1.4, 0.55, 0, -0.55, -8.3, 0, 0, 0, 0.03); B.cyl(M.DARK, 0.5, 0.6, 0.14, 0, 1.42, -4.0, 0, 0, 20); B.cyl(M.METAL, 0.2, 0.26, 0.75, 0, 1.8, -4.0, 0, 0, 16);
  },
  titan(B, d) {
    const D = d.deck, H = M.HULL, ring = (r, y, z, h = 0.2) => { B.cyl(M.DARK, r, r * 1.06, h, 0, y + h / 2, z, 0, 0, 30); }, port = (x, y, z) => B.cyl(M.METAL, 0.13, 0.13, 0.04, x, y, z, 0, Math.PI / 2, 12);
    // what the turrets stand on
    ring(1.75, 2.2, 11.6, 0.35); B.cyl(H, 1.5, 1.62, 1.75, 0, D + 0.8, 6.7, 0, 0, 30); ring(1.72, D + 1.55, 6.7, 0.2); ring(1.75, D, -11.8, 0.4);
    // the bridge you steer from, open at the back
    B.box(H, 4.4, 2.2, 1.6, 0, D + 1.1, 2.6, 0, 0, 0, 0.1); B.box(M.WHITE, 3.3, 1.1, 0.2, 0, 3.2, 1.66); console_(B, 2.6, 1.2, 0, 2.6, 1.4, 0.5);
    for (const s of [-1, 1]) { B.box(H, 0.3, 2.2, 2.9, s * 2.03, D + 1.1, 0.25, 0, 0, 0, 0.05); for (const z of [-1.1, 0.3, 1.75]) B.box(H, 0.2, 1.2, 0.2, s * 2.03, 4.65, z); B.box(M.GLASS, 0.03, 1.0, 2.7, s * 2.03, 4.6, 0.3); for (let i = 0; i < 4; i++) port(s * 2.2, 3.1, -0.8 + i * 1.0); }
    B.box(M.GLASS, 4.0, 0.95, 0.03, 0, 4.62, 1.9, -0.15); for (let i = 0; i < 7; i++) B.box(H, 0.1, 1.15, 0.1, -1.95 + i * 0.65, 4.65, 1.92, -0.15); B.box(H, 5.2, 0.2, 4.6, 0, 5.3, 0.9, 0, 0, 0, 0.06); for (const s of [-1, 1]) { B.box(H, 1.3, 0.12, 1.6, s * 3.0, 5.28, 1.6); B.tube(M.METAL, [[s * 2.6, 5.95, 2.4], [s * 3.6, 5.95, 2.4], [s * 3.6, 5.95, 0.85], [s * 2.6, 5.95, 0.85]], 0.03); for (const z of [2.4, 0.85]) B.cyl(M.METAL, 0.025, 0.025, 0.65, s * 3.6, 5.6, z, 0, 0, 6); B.cyl(M.DARK, 0.2, 0.2, 0.3, s * 3.2, 5.6, 1.6, 0, 0, 14); B.box(M.LAMP, 0.26, 0.26, 0.04, s * 3.2, 5.62, 1.78); }
    // the tower: decks that get smaller, a gun director, radar and the mast
    B.box(H, 3.6, 1.5, 3.3, 0, 6.1, 0.8, 0, 0, 0, 0.1); B.box(M.DARK, 3.65, 0.35, 3.35, 0, 6.35, 0.8); B.box(H, 4.2, 0.14, 3.9, 0, 6.9, 0.8); B.box(H, 2.5, 1.5, 2.5, 0, 7.6, 0.6, 0, 0, 0, 0.1); B.box(M.GLASS, 2.54, 0.4, 2.54, 0, 7.85, 0.6); B.box(H, 3.0, 0.12, 3.0, 0, 8.4, 0.6); B.cyl(H, 0.85, 0.95, 0.7, 0, 8.8, 0.7, 0, 0, 22); B.box(M.DARK, 3.6, 0.34, 0.5, 0, 9.1, 0.8, 0, 0, 0, 0.1); B.cyl(M.METAL, 0.09, 0.16, 4.2, 0, 11.0, 0.0, 0, 0, 10); B.box(M.METAL, 3.0, 0.07, 0.07, 0, 11.3, 0); B.box(M.METAL, 2.1, 0.07, 0.07, 0, 12.2, 0); for (let i = 0; i < 5; i++) { B.box(M.METAL, 0.04, 1.1, 0.04, -1 + i * 0.5, 10.2, 0.28, 0.1); B.box(M.METAL, 2.1, 0.04, 0.04, 0, 9.8 + i * 0.22, 0.28, 0.1); }
    for (const s of [-1, 1]) B.tube(M.DARK, [[s * 1.4, 11.3, 0], [s * 0.9, 8.4, -6.5], [0, 7.2, -9.2]], 0.014, 4);
    // two raked funnels on a long deckhouse, boats, ventilators and searchlights
    B.box(H, 2.6, 2.2, 6.0, 0, D + 1.1, -5.5, 0, 0, 0, 0.12); B.box(H, 3.0, 0.1, 6.4, 0, D + 2.2, -5.5); for (const s of [-1, 1]) for (let i = 0; i < 6; i++) port(s * 1.3, D + 1.4, -3.1 - i * 0.95);
    for (const [z, h] of [[-3.8, 3.3], [-7.2, 2.9]]) { const g = new THREE.CylinderGeometry(0.82, 0.95, h, 26, 5); g.scale(1, 1, 1.12); B.add(H, g, 0, D + 2.2 + h / 2, z, -0.09); B.add(M.DARK, new THREE.CylinderGeometry(0.86, 0.86, 0.5, 26), 0, D + 2.1 + h, z - h * 0.05, -0.09); B.add(M.STRIPE, new THREE.CylinderGeometry(0.875, 0.895, 0.6, 26).scale(1, 1, 1.12), 0, D + 1.5 + h, z - h * 0.03, -0.09); for (let i = 0; i < 3; i++) B.add(M.METAL, new THREE.TorusGeometry(0.9, 0.025, 6, 26), 0, D + 2.9 + i * 0.6, z, Math.PI / 2); for (const s of [-1, 1]) B.cyl(M.METAL, 0.06, 0.06, h - 0.3, s * 0.6, D + 2.1 + h / 2, z - 1.02, -0.09, 0, 8); }
    for (const s of [-1, 1]) { raft(B, s * 1.75, D + 2.5, -5.5); B.cyl(H, 0.14, 0.14, 1.1, s * 1.05, D + 2.7, -5.5, 0, 0, 12); B.add(M.WHITE, new THREE.SphereGeometry(0.5, 16, 10).scale(0.8, 0.62, 2.4), s * 3.45, D + 0.75, -9.2); B.box(M.METAL, 0.9, 0.08, 0.08, s * 3.45, D + 0.28, -8.6); B.box(M.METAL, 0.9, 0.08, 0.08, s * 3.45, D + 0.28, -9.8); }
    for (const q of d.guns) if (q.kind === 'aa') { const [x, , z] = q.at; B.cyl(M.DARK, 0.95, 1.0, 0.08, x, D + 0.04, z, 0, 0, 24); B.cyl(M.METAL, 0.22, 0.3, 0.85, x, D + 0.45, z, 0, 0, 16); }
    // stern mast, crane, chains, rails, propeller shafts and rudder
    B.cyl(H, 0.5, 0.6, 2.0, 0, D + 3.1, -9.6, 0, 0, 18); B.box(M.DARK, 1.9, 0.26, 0.36, 0, D + 4.2, -9.6, 0, 0, 0, 0.08); B.tube(M.METAL, [[1.2, D, -16.6], [1.2, D + 1.6, -16.6], [2.2, D + 2.7, -17.4]], 0.07); B.cyl(M.METAL, 0.035, 0.04, 2.6, 0, D + 1.4, -18.5, 0.12, 0, 8);
    for (const s of [-1, 1]) { B.tube(M.DARK, [[s * 0.5, 2.3, 14.2], [s * 0.8, 2.26, 15.6], [s * 1.0, 2.34, 16.9]], 0.06); B.cyl(M.METAL, 0.26, 0.32, 0.4, s * 0.5, 2.4, 14.1, 0, 0, 16); cleat(B, s * 2.4, 2.2, 14.6); cleat(B, s * 3.3, D, -16.5); for (let i = 0; i < 12; i++) port(s * (section(d, -14 + i * 1.9).w * 0.985 + 0.02), 1.25, -14 + i * 1.9); B.cyl(M.METAL, 0.07, 0.07, 4.2, s * 1.7, -1.35, -16.4, Math.PI / 2 + 0.08, 0, 8); for (let i = 0; i < 4; i++) B.box(M.METAL, 0.16, 0.85, 0.05, s * 1.7 + Math.sin(i * 1.571) * 0.42, -1.5 + Math.cos(i * 1.571) * 0.42, -18.5, 0, 0.4, -i * 1.571); B.box(M.DARK, 0.2, 1.7, 1.2, s * 0.9, -1.1, -18.9, 0, 0, 0, 0.06); B.add(M.METAL, new THREE.TorusGeometry(0.2, 0.06, 8, 14), s * 1.9, 2.2, 16.3, 0, 1.2); }
    rail(B, d, 8.8, 17.6, 0.42, 12, 0.1); rail(B, d, -18.6, 8.0, 0.5, 30, 0.1);
  },
  olympus(B, d) {
    const D = d.deck, H = M.HULL, line = (x0, x1, z0, z1, m = M.WHITE, y = 0.025, n = 24) => B.strip(m, Array.from({ length: n + 1 }, (_, i) => [x0, (x0 + x1) / 2, x1].map(x => [x, D + y, lerp(z0, z1, i / n)])), true), port = (x, y, z) => B.cyl(M.METAL, 0.15, 0.15, 0.05, x, y, z, 0, Math.PI / 2, 12);
    // flight deck: dark planking, a dashed centre line, edge lines, lifts, the catapult track, arrestor wires and a big number
    line(-3.7, 4.7, -29.6, 29.4, M.DARK, 0.012, 60); for (let i = 0; i < 12; i++) line(-0.14, 0.14, -28.5 + i * 4.9, -26 + i * 4.9, M.WHITE, 0.03, 4); for (const x of [-3.6, 4.6]) line(x - 0.09, x + 0.09, -29.5, 29.3, M.WHITE, 0.03, 50); for (const x of [-0.5, 0.5]) line(x - 0.05, x + 0.05, -6, 28, M.METAL, 0.035, 30); B.box(M.METAL, 8.2, 0.02, 0.16, 0.5, D + 0.03, -9.8);
    for (let i = 0; i < 4; i++) B.cyl(M.METAL, 0.025, 0.025, 8, 0.5, D + 0.1, -17 - i * 2.6, 0, Math.PI / 2, 6); for (const [x, z] of [[1.2, 22], [1.2, -13]]) for (const s of [-1, 1]) { line(x + s * 2.5 - 0.04, x + s * 2.5 + 0.04, z - 2.4, z + 2.4, M.METAL, 0.03, 8); B.box(M.METAL, 5.0, 0.012, 0.07, x, D + 0.03, z + s * 2.4); }
    { const g = (x, z, w, h) => line(x - w / 2, x + w / 2, z - h / 2, z + h / 2, M.WHITE, 0.032, 5); g(2.2, 25.4, 0.35, 3); g(3.2, 26.7, 1.3, 0.35); g(3.7, 25.4, 0.35, 3); g(3.2, 24.1, 1.3, 0.35); g(2.7, 25.4, 0.35, 3); }
    for (let i = 0; i < 9; i++) line(-3.2 + i * 0.86, -2.8 + i * 0.86, -30.2, -29.5, M.WHITE, 0.03, 2);
    // the island: bridge with the wheel, flying bridge, funnel, mast and radar
    B.box(H, 2.3, 5.2, 2.3, -5.05, D + 2.6, 10.05, 0, 0, 0, 0.12); B.box(H, 2.3, 5.2, 5.1, -5.05, D + 2.6, 3.15, 0, 0, 0, 0.12); B.box(H, 0.22, 2.3, 3.4, -6.25, D + 1.15, 7.3); console_(B, 1.9, 1.2, -5.0, D - 0.04, 8.32, 0.5); B.box(M.WHITE, 2.1, 1.1, 0.2, -5.0, D + 0.55, 8.78);
    B.box(H, 2.5, 2.1, 3.5, -5.05, D + 4.15, 7.3, 0, 0, 0, 0.08); B.box(M.GLASS, 2.54, 0.6, 9.4, -5.05, D + 4.45, 6.4); B.box(M.DARK, 2.4, 0.56, 9.2, -5.05, D + 4.45, 6.4); for (let i = 0; i < 10; i++) B.box(H, 2.58, 0.62, 0.1, -5.05, D + 4.45, 1.9 + i * 1.0); B.box(H, 3.4, 0.14, 10.4, -4.9, D + 5.25, 6.2, 0, 0, 0, 0.05);
    for (const s of [0, 1]) { const x = s ? -3.35 : -6.5; B.tube(M.METAL, [[x, D + 5.95, 1.2], [x, D + 5.95, 6], [x, D + 5.95, 11.2]], 0.03); for (let i = 0; i < 9; i++) B.cyl(M.METAL, 0.022, 0.022, 0.65, x, D + 5.6, 1.2 + i * 1.25, 0, 0, 6); } B.box(H, 2.0, 1.4, 2.4, -5.05, D + 6.0, 9.2, 0, 0, 0, 0.1); B.box(M.GLASS, 2.04, 0.5, 2.44, -5.05, D + 6.3, 9.2); B.box(H, 2.5, 0.12, 2.9, -5.05, D + 6.75, 9.2);
    { const g = new THREE.CylinderGeometry(0.8, 0.95, 2.6, 24, 4); g.scale(1, 1, 1.35); B.add(H, g, -5.1, D + 6.5, 3.5, -0.08); const t = new THREE.CylinderGeometry(0.84, 0.84, 0.5, 24); t.scale(1, 1, 1.35); B.add(M.DARK, t, -5.1, D + 7.75, 3.4, -0.08); const r = new THREE.CylinderGeometry(0.85, 0.89, 0.7, 24); r.scale(1, 1, 1.35); B.add(M.STRIPE, r, -5.1, D + 7.1, 3.45, -0.08); }
    B.cyl(M.METAL, 0.09, 0.18, 6.4, -5.05, D + 8.6, 6.4, 0, 0, 10); B.box(M.METAL, 2.6, 0.07, 0.07, -5.05, D + 9.8, 6.4); B.box(M.METAL, 1.8, 0.07, 0.07, -5.05, D + 10.8, 6.4); for (let i = 0; i < 6; i++) { B.box(M.METAL, 0.04, 1.5, 0.04, -6.3 + i * 0.5, D + 8.6, 6.8, 0.1); B.box(M.METAL, 2.6, 0.04, 0.04, -5.05, D + 7.9 + i * 0.28, 6.8, 0.1); } B.cyl(M.WHITE, 0.5, 0.52, 0.5, -5.05, D + 7.1, 9.2, 0, 0, 20); B.box(M.LAMP, 0.1, 0.22, 0.6, -3.84, D + 3.4, 7.3);
    for (const q of d.guns) { const [x, , z] = q.at; B.cyl(M.DARK, 1.0, 1.05, 0.08, x, D + 0.05, z, 0, 0, 24); B.cyl(M.METAL, 0.22, 0.3, 0.85, x, D + 0.5, z, 0, 0, 16); }
    // gallery under the edge of the deck, hangar openings, portholes, life rafts, screws
    for (const s of [-1, 1]) { const w = z => section(d, z).w; B.strip(M.DARK, Array.from({ length: 31 }, (_, i) => { const z = -29 + i * 1.75; return [[s * w(z), D - 0.2, z], [s * (w(z) + 0.75), D - 0.75, z], [s * (w(z) + 0.75), D - 0.85, z], [s * w(z) * 0.985, D - 1.1, z]]; }), s < 0); B.tube(M.METAL, Array.from({ length: 16 }, (_, i) => { const z = -29 + i * 3.5; return [s * (w(z) + 0.74), D + 0.05, z]; }), 0.02, 5); for (let i = 0; i < 28; i++) { const z = -28.6 + i * 1.9; B.cyl(M.METAL, 0.018, 0.018, 0.85, s * (w(z) + 0.74), D - 0.36, z, 0, 0, 5); }
      for (let i = 0; i < 5; i++) { const z = -20 + i * 8.5; B.strip(M.DARK, Array.from({ length: 9 }, (_, k) => [1.45, 1.8, 2.15, 2.5].map(y => { const q = z - 2.2 + k * 0.55; return [s * (halfAt(d, y, q) + 0.02), y, q]; })), s < 0); B.strip(M.LAMP, Array.from({ length: 4 }, (_, k) => [2.36, 2.42].map(y => { const q = z - 0.6 + k * 0.4; return [s * (halfAt(d, y, q) + 0.035), y, q]; })), s < 0); } for (let i = 0; i < 20; i++) { const z = -26 + i * 2.4; port(s * (halfAt(d, 0.95, z) + 0.01), 0.95, z); } for (let i = 0; i < 4; i++) raft(B, s * (w(8) + 0.5), D - 0.5, -24 + i * 1.4);
      B.cyl(M.METAL, 0.09, 0.09, 5, s * 2.3, -1.6, -28.6, Math.PI / 2 + 0.06, 0, 8); for (let i = 0; i < 4; i++) B.box(M.METAL, 0.2, 1.0, 0.06, s * 2.3 + Math.sin(i * 1.571) * 0.5, -1.75, -31.1, 0, 0.4, -i * 1.571); B.box(M.DARK, 0.24, 2.0, 1.4, s * 1.2, -1.2, -31.2, 0, 0, 0, 0.06); }
    B.box(M.DARK, 7, 1.7, 0.1, 0, 2.3, -31.03); B.box(M.METAL, 5.2, 0.9, 0.5, 0, 1.2, -31.1, 0, 0, 0, 0.1);
  },
};

const cache = new Map();
export function boatGeometry(key) {
  if (cache.has(key)) return cache.get(key);
  const d = BOATS[key], B = new Builder(); hull(B, d); DRESS[key](B, d);
  const g = B.build();
  // an invisible lid over the open hull keeps the sea from showing inside
  const n = 24, P = [], I = []; for (let i = 0; i <= n; i++) { const z = -d.L / 2 + 0.1 + (d.L - 0.25) * i / n, q = section(d, z), w = Math.max(0, q.w - 0.06); P.push(-w, q.gy - 0.02, z, w, q.gy - 0.02, z); } for (let i = 0; i < n; i++) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const r = { pieces: { hull: g }, lid: { P: new Float32Array(P), I } }; cache.set(key, r); return r;
}

export function boatMaterials(paint, navy) { // the big ships are navy grey with a hint of your colour, and wear it in full on the funnels
  const s = (color, roughness, metalness = 0, x = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.9, ...x }), c = new THREE.Color(paint), full = c.clone(), L = []; if (navy) c.lerp(new THREE.Color(0x56646c), 0.95);
  const gel = (col, r) => new THREE.MeshPhysicalMaterial({ color: col, roughness: r, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 }); L[M.HULL] = gel(c, 0.42); L[M.STRIPE] = gel(navy ? full : 0xf4f1e8, 0.42); L[M.DECK] = s(0x8d9296, 0.92); L[M.DARK] = s(0x1d2023, 0.72); L[M.METAL] = s(0xc9ced2, 0.13, 1);
  L[M.GLASS] = s(0x14242d, 0.025, 0, { transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 1.5 }); L[M.SEAT] = s(0x2c3238, 0.75); L[M.BOTTOM] = s(0x5a2019, 0.75); L[M.WHITE] = gel(0xdedbd2, 0.5); L[M.LAMP] = s(0xffffff, 0.3, 0, { emissive: 0xfff1c8, emissiveIntensity: 1.2 });
  return L;
}
