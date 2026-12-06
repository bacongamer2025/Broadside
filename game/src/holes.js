// Bullet and shell holes. Every boat keeps a short list of them, in the space of the undamaged hull:
// the picture is cut open there, and sea comes in (or drains out) through each one on its own.
import { clamp, lerp } from './util.js';
import { section, halfAt } from './boatModels.js';

export const MAXH = 32;
export const SIDE = 0, WALL = 1, FLOOR = 2, PATCH = 4; // hull side, cabin wall, deck; + PATCH once somebody has mended it

// GLSL: hk is 0 outside holes, 1 for darkness behind the skin, 2 for daylight seen from inside. Cuts the rest away
export const HOLE_PARS = `uniform vec4 uHo[${MAXH * 2}]; uniform int uHn; uniform float uDk;`;
export const holeGlsl = (inner, deck) => `
  float hk = 0.0, hRing = 0.0, hSoot = 0.0, hPl = 0.0, hRiv = 0.0;
  for (int i = 0; i < ${MAXH}; i++) { if (i >= uHn) break; vec4 A = uHo[i * 2], D = uHo[i * 2 + 1]; vec3 e = vB - A.xyz; float al = dot(e, D.xyz); if (abs(al) > 0.36 + A.w) continue; vec3 o = ${deck ? 'e' : 'e - D.xyz * al'}; float q = length(o), ty = floor(D.w); if (q > A.w * 3.2 + 0.12) continue;
    if (ty > 3.5) { vec2 m = abs(vec2(o.y, o.z + o.x)); float s = A.w * 1.25 + 0.05, b = max(m.x, m.y); if (b < s) { hPl = max(hPl, 1.0 - smoothstep(s - 0.012, s, b) * 0.5); hRiv = max(hRiv, smoothstep(0.014, 0.008, length(m - vec2(s - 0.022)))); } continue; }
    vec3 u = o / max(q, 1e-4); float j = bn(u * 2.1 + A.xyz * 31.0), k = bn(u * 5.5 + A.zxy * 17.0), r = A.w * (0.72 + 0.42 * j + 0.26 * k);
    if (q < r) { ${deck ? 'hk = 1.0;' : inner ? 'if (vB.y < uDk) hk = 1.0; else if (ty < 0.5 && vB.y - A.y < (D.w - ty) * 2.0 - 1.0) hk = 2.0; else if ((vec4(-vViewPosition, 0.0) * viewMatrix).y > -0.015 * length(vViewPosition)) discard; else hk = 3.0;' : 'if (vB.y > uDk) discard; hk = max(hk, 1.0);'} }
    hRing = max(hRing, smoothstep(r * 1.75 + 0.006, r * 1.05, q)); hSoot = max(hSoot, smoothstep(r * 3.0 + 0.05, r, q) * (A.w > 0.09 ? 0.75 : 0.35)); }
  diffuseColor.rgb *= 1.0 - hSoot * (0.6 + 0.4 * g2); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.52, 0.5, 0.45) * (0.55 + g2 * 0.6), hRing * 0.85);
  if (hPl > 0.0 && hk < 0.5) diffuseColor.rgb = mix(vec3(0.3, 0.32, 0.33) * (0.75 + g2 * 0.3), vec3(0.62), hRiv) * hPl;
  if (hk > 0.5) diffuseColor.rgb = vec3(0.006, 0.008, 0.01);`;
// what is behind a hole gets no light of its own. hk 3: the open sea, which the lid over the hull would hide. hk 2: the sea pressing against the outside
export const holeLight = `if (hk > 1.5) {
  #ifdef USE_FOG
  if (hk > 2.5) { vec3 wd = normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz); float fr = pow(1.0 + min(wd.y, 0.0), 4.0); outgoingLight = fogColor * mix(vec3(0.035, 0.085, 0.14), vec3(0.6, 0.66, 0.72), fr * 0.85 + 0.03 * (bn(vB * 9.0) - 0.5)); } else outgoingLight = fogColor * vec3(0.1, 0.24, 0.27);
  #else
  outgoingLight = vec3(0.03, 0.1, 0.12);
  #endif
  } else if (hk > 0.5) outgoingLight *= 0.12;
`;

const inBox = (s, p, lo) => p[0] > s[0] && p[0] < s[1] && p[2] > s[2] && p[2] < s[3] && p[1] > lo && p[1] < s[4];
// Follow a bullet through a boat, in the boat's own space. l: where it struck, v: direction, dmg: how hard.
// Returns the holes it makes, how far it gets (to: metres), whether it comes out (out), what it has left (pw), and an engine or gun it runs into
export function pierce(b, l, v, dmg) {
  const d = b.def, tough = clamp(d.mass / 4200, 0.75, 4), full = dmg * 0.15; let pw = full; const H = [], r = clamp(0.0115 * Math.sqrt(dmg), 0.018, 0.06);
  const at = t => [l[0] + v[0] * t, l[1] + v[1] * t, l[2] + v[2] * t];
  const zone = p => { for (const s of d.solids) if (inBox(s, p, d.deck)) return 'solid'; const w = halfAt(d, p[1], p[2]); if (!w || Math.abs(p[0]) > w) return ''; return Math.abs(p[0]) < w - 0.12 && p[1] > d.deck && p[2] > -d.L / 2 + 0.16 ? 'in' : p[1] <= d.deck ? 'bilge' : 'wall'; };
  let t = 0; while (t > -0.24 && zone(at(t - 0.02))) t -= 0.02; const t0 = t; let z = zone(at(t + 0.01)), last = ''; if (!z) { t += 0.06; z = zone(at(t)); }
  const hole = (tt, f) => H.push({ p: at(tt), d: v.slice(), r: r * (H.length ? 1.25 : 1), f });
  const res = (to, out, part) => ({ H, to, out, pw: clamp(pw / full, 0, 1), part, t0 });
  for (; t < t0 + 9; t += 0.03) {
    const p = at(t); z = zone(p);
    if (z !== last) {
      if (!last) { hole(t, z === 'solid' ? WALL : z === 'in' ? FLOOR : SIDE); pw -= 0.3 * tough; }
      else if (z === 'solid') { hole(t, WALL); pw -= 0.3; } else if (last === 'solid' && z) { if (pw > 0) hole(t, WALL); }
      else if (last === 'in' && z === 'bilge') { hole(t, FLOOR); return res(t, false); }
      else if (last === 'in' && z === 'wall') pw -= 0.3 * tough;
      else if (!z && last !== 'in') { hole(t, last === 'solid' ? WALL : SIDE); return res(t, true); }
      else if (!z) return res(t, true);
      last = z;
    }
    if (z === 'bilge') pw -= 0.03 * 0.5 * tough; else if (z === 'solid') pw -= 0.03 * 0.6;
    if (z === 'in' || z === 'bilge') for (const q of b.parts) if (!q.out) { const B = q.box; if (p[0] > B[0] && p[0] < B[1] && p[1] > B[2] && p[1] < B[3] && p[2] > B[4] && p[2] < B[5]) return res(t, false, q.k); }
    if (pw <= 0) return res(t, false);
  }
  return res(t, true);
}

// ---------- the list on a boat ----------
export function initHoles(b) { b.holes = []; b.holeV = 0; b.holeS = 0; b.holeA = new Float32Array(MAXH * 8); b.holeU = { uHo: { value: b.holeA }, uHn: { value: 0 }, uDk: { value: b.def.deck - 0.02 } }; }
function bind(b, h) { // what the water needs to know about a hole
  const d = b.def, [x, y, z] = h.p; h.b = b.body.binding(x, y, z); h.c = clamp(Math.floor((z / d.L + 0.5) * 3), 0, 2); h.s = Math.sign(x) || 1; h.deep = y < d.deck + 0.04;
  if (z < -d.L / 2 + 0.12) h.n = [0, 0, -1]; else { const e = halfAt(d, y, z) || 0, f = halfAt(d, y, Math.min(z + 0.2, d.L / 2)) || 0, k = clamp((e - f) / 0.2, 0, 3), m = Math.hypot(1, k); h.n = [h.s / m, 0, k / m]; }
  let bd = 1e9; b.cols.forEach((c, i) => { const q = (c.z - z) ** 2 + (c.x - x) ** 2 * 0.5; if (q < bd) { bd = q; h.col = i; } }); return h;
}
function refresh(b) { const A = b.holeA; b.holes.forEach((h, i) => A.set([...h.p, h.r, ...h.d, h.f], i * 8)); b.holeU.uHn.value = b.holes.length; b.holeV++; }
// tell the picture how high the sea stands outside a hole (metres above it)
export function seaAt(b, i, h, m) { b.holeA[i * 8 + 7] = h.f + clamp(m * 0.5 + 0.5, 0.01, 0.98); }
// no room left: the two holes closest together tear into one
function squeeze(b) { const L = b.holes; let x = 0, y = 1, bd = 1e9; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const p = L[i].p, q = L[j].p, e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) + (L[i].r + L[j].r) * 0.5; if (e < bd) { bd = e; x = i; y = j; } } if (L[y].r > L[x].r) [x, y] = [y, x]; const a = L[x], c = L[y]; a.r = Math.min(0.36, Math.hypot(a.r, c.r)); a.k = Math.min(1, a.k + c.k); L.splice(y, 1); }
export function addHole(b, h, k) { // h: { p, d, r, f } as struck; k: how much it leaks
  const w = b.body.evalPoint(b.body.binding(...h.p), [0, 0, 0]), q = b.toLocal(w); h.p = h.p.map((v, i) => 2 * v - q[i]); h.k = k; // back to where that spot was before the hull bent
  const L = b.holes, open = L.filter(o => o.f === h.f), dist = o => Math.hypot(o.p[0] - h.p[0], o.p[1] - h.p[1], o.p[2] - h.p[2]); let m = null, bd = 1e9; for (const o of open) { const e = dist(o); if (e < bd) { bd = e; m = o; } }
  if (!m || bd > Math.max(0.035, (m.r + h.r) * 0.85)) { if (L.length >= MAXH) { const i = L.findIndex(o => o.f >= PATCH); if (i >= 0) L.splice(i, 1); else { const j = L.findIndex(o => o.f !== SIDE); if (j >= 0) L.splice(j, 1); else squeeze(b); } } m = null; }
  if (m) { const a = m.r * m.r, c = h.r * h.r, t = c / (a + c); for (let i = 0; i < 3; i++) m.p[i] = lerp(m.p[i], h.p[i], bd < 0.4 ? t : 0); m.r = Math.min(0.36, Math.sqrt(a + c)); m.k = Math.min(1, m.k + k); bind(b, m); } else L.push(bind(b, h)); refresh(b);
}
export function patchHoles(b, at, n, reach = 2.6) { // mend up to n holes near a place (or anywhere): biggest leaks first
  const L = b.holes.filter(h => h.f < PATCH && (!at || Math.hypot(h.p[0] - at[0], h.p[2] - at[2]) < reach)).sort((a, c) => (at ? Math.hypot(a.p[0] - at[0], a.p[2] - at[2]) - Math.hypot(c.p[0] - at[0], c.p[2] - at[2]) : c.k - a.k)).slice(0, n); for (const h of L) { h.f += PATCH; h.k = 0; } if (L.length) refresh(b); return L.length;
}
const R3 = v => Math.round(v * 1000) / 1000;
export const packHoles = b => b.holes.map(h => [...h.p.map(R3), ...h.d.map(R3), R3(h.r), h.f, R3(h.k)]);
export function setHoles(b, L) { b.holes = L.slice(0, MAXH).map(a => bind(b, { p: a.slice(0, 3), d: a.slice(3, 6), r: a[6], f: a[7], k: a[8] })); refresh(b); }

// ---------- water ----------
// how hard the sea pushes (it laps a little up the side, more so at speed) through a hole, in metres of water: above 0 it comes in, below 0 the boat drains. wy: height of the sea there
export function head(b, h, wy) {
  const R = b.R, p = h.p, y = b.pos.y + R[3] * p[0] + R[4] * p[1] + R[5] * p[2], f = b.flood[h.c], d = b.def, gy = section(d, p[2]).gy, lvl = -d.draft + (gy + d.draft) * Math.pow(f, 0.8) + h.s * b.slosh * 0.12, lap = 0.14 + Math.min(b.speed || 0, 12) * 0.018, out = wy - y + lap, back = Math.max(0, lvl - p[1]) * Math.max(0, b.up[1]);
  return out > 0 ? Math.max(0, out - back * 0.6) : f > 0.04 ? -Math.max(0, back - 0.02) : 0;
}
