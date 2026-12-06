// The "extra detail" things: grass, dense palm crowns, leafy bushes, and the 3D noise that clouds are cut from.
import * as THREE from 'three';
import { rng } from './util.js';

export const WT = { value: 0 }; // seconds, for wind and the light that plays on the seabed
export const X = { extra: false }; // extra detail on or off, for boats that are built later

const TILE = 24, BLADES = 5;
// every island tile gets one mesh whose blades are placed by the graphics card itself
export class Grass {
  constructor(world, hmap, lvl = 1) {
    const TUFTS = lvl > 1 ? 42000 : 16000, D = lvl > 1 ? 2 : 1;
    this.group = new THREE.Group(); this.geos = []; const N = world.N, P = [], I = [];
    for (let b = 0; b < BLADES; b++) { const o = P.length / 3; P.push(-1, 0, b, 1, 0, b, -0.75, 0.5, b, 0.75, 0.5, b, 0, 1, b); I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3, o + 2, o + 3, o + 4); }
    const base = new THREE.Float32BufferAttribute(P, 3), geo = k => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', base); g.setAttribute('normal', base); g.setIndex(I); g.instanceCount = Math.round(TUFTS * k); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), TILE); this.geos.push(g); return g; };
    this.cm = new THREE.DataTexture(world.gc, N, N); this.cm.minFilter = this.cm.magFilter = THREE.LinearFilter; this.cm.needsUpdate = true;
    const m = this.mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = s => {
      s.uniforms.uH = { value: hmap }; s.uniforms.uGC = { value: this.cm }; s.uniforms.uWT = WT;
      s.vertexShader = /* glsl */`uniform sampler2D uH, uGC; uniform float uWT; varying vec3 vGC; varying float vGT;
        vec2 gh(float n){ vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.xx + p.yz) * p.zy); }
        vec2 guv(vec2 p){ return ((p / ${world.size.toFixed(1)} + 0.5) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}; }\n` + s.vertexShader
        .replace('#include <beginnormal_vertex>', /* glsl */`
          vec2 tile = modelMatrix[3].xz; float id = float(gl_InstanceID) + 1.0, seed = id * 3.17 + dot(tile, vec2(1.31, 7.77));
          vec2 r1 = gh(seed), r2 = gh(seed * 1.7 + position.z * 19.3 + 5.0), loc = (r1 - 0.5) * ${TILE.toFixed(1)}, wp = loc + tile, q = guv(wp);
          float gy = texture2D(uH, q).r, e = 1.2 / ${world.size.toFixed(1)}; vec4 gc = texture2D(uGC, q);
          vec3 objectNormal = normalize(vec3(texture2D(uH, q - vec2(e, 0.0)).r - texture2D(uH, q + vec2(e, 0.0)).r, 2.6, texture2D(uH, q - vec2(0.0, e)).r - texture2D(uH, q + vec2(0.0, e)).r));
          float gd = distance(cameraPosition, vec3(wp.x, gy, wp.y)), den = min(1.0, pow(${(12 * D).toFixed(1)} / max(gd, 1.0), 1.35)), rank = id / ${TUFTS.toFixed(1)};
          float keep = smoothstep(den, den * 0.75, rank) * smoothstep(0.25 + r2.x * 0.45, 0.6 + r2.x * 0.4, gc.a) * smoothstep(${(285 * D).toFixed(1)}, ${(230 * D).toFixed(1)}, gd);
          vGC = gc.rgb * gc.rgb * mix(vec3(0.8, 0.9, 0.7), vec3(1.35, 1.25, 0.9), r2.y * 0.7 + r1.y * 0.3); vGT = position.y;`)
        .replace('#include <begin_vertex>', /* glsl */`
          float ga = r2.x * 6.283 + position.z * 1.7, hgt = (0.26 + 0.42 * r2.y * r2.y + 0.12 * sin(wp.x * 0.21) * cos(wp.y * 0.17)) * keep, wid = 0.013 * keep / pow(den, 0.45);
          vec2 fw = vec2(sin(ga), cos(ga)), sd = vec2(fw.y, -fw.x); float bend = position.y * position.y * hgt;
          float gust = sin(dot(wp, vec2(0.23, 0.31)) - uWT * 1.9) * 0.5 + sin(dot(wp, vec2(0.71, -0.4)) - uWT * 3.1 + r1.x * 3.0) * 0.28 + 0.35;
          vec3 transformed = vec3(loc.x, gy - 0.03, loc.y); transformed.xz += fw * (0.05 + 0.1 * r2.y) * keep + sd * position.x * wid + (fw * (0.25 + 0.5 * r2.x) + vec2(0.3, 0.2) * gust) * bend; transformed.y += position.y * hgt * (1.0 - 0.2 * abs(gust) * position.y);
          if (keep < 0.02) transformed = vec3(0.0, -60.0, 0.0);`);
      s.fragmentShader = 'varying vec3 vGC; varying float vGT;\n' + s.fragmentShader
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vGC * mix(0.5, 1.45, vGT);')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    };
    const g = [1, 0.64, 0.21, 0.085, 0.036].map(geo), n = Math.ceil(world.size / TILE);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * TILE - world.size / 2, z = (j + 0.5) * TILE - world.size / 2; let top = -9, lo = 99; for (let a = -12; a <= 12; a += 3) for (let b = -12; b <= 12; b += 3) { const h = world.height(x + a, z + b); top = Math.max(top, h); lo = Math.min(lo, h); } if (top < 1.6) continue;
      const l = new THREE.LOD(); l.position.set(x, 0, z); [0, 33, 57, 97, 167].map((d, k) => (D > 1 ? [0, 46, 94, 174, 314][k] : d)).forEach((d, k) => { const q = new THREE.Mesh(g[k], m); q.receiveShadow = true; l.addLevel(q, d); }); l.addLevel(new THREE.Object3D(), 290 * D + 15); l.updateMatrixWorld(true); this.group.add(l);
    }
    for (const q of g) q.boundingSphere.radius = 60; // tiles reach from the beach to the hilltops
  }
  dispose() { this.geos.forEach(g => g.dispose()); this.mat.dispose(); this.cm.dispose(); }
}

const colour = (g, C) => g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
// a palm crown with folded, curved leaflets and a bunch of coconuts
export function palmCrown(F = 24, S = 34) {
  const V = [], C = [], No = [], c = new THREE.Color(), R = rng(5), tri = (a, b, d, ca, cb, cd, n) => { V.push(...a, ...b, ...d); C.push(...ca, ...cb, ...cd); for (let i = 0; i < 3; i++) No.push(...n); }, hs = (h, s, l) => { c.setHSL(h, s, l); return [c.r, c.g, c.b]; };
  for (let f = 0; f < F; f++) {
    const a = f / F * 6.283 * 2.0 + R() * 0.25, up = 0.15 + (f / F) * 0.95 + R() * 0.12, L = 2.7 + R() * 0.8, old = f < 4, sa = Math.sin(a), ca = Math.cos(a), hue = old ? 0.12 : 0.235 + R() * 0.03, sat = old ? 0.4 : 0.52;
    const pt = s => { const r = s * L; return [1.3 + sa * r, 7 + up * r - 0.36 * r * r * (1 + up * 0.3), ca * r]; };
    for (let s = 0; s < 12; s++) { const p = pt(s / 12), q = pt((s + 1) / 12), w = 0.035 * (1 - s / 13), k = hs(0.17, 0.4, 0.26), A = [p[0] + ca * w, p[1], p[2] - sa * w], B = [p[0] - ca * w, p[1], p[2] + sa * w]; tri(A, B, q, k, k, k, [0, 1, 0]); }
    for (let s = 2; s < S; s++) {
      const t = s / S, p = pt(t), w = 0.95 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.12)), 0.7) * (0.9 + R() * 0.2), q = pt(Math.min(1, t + 1.0 / S)), lit = 0.095 + t * 0.06 + R() * 0.035;
      for (const sd of [-1, 1]) {
        const dr = 0.28 + R() * 0.22, mx = p[0] + ca * w * 0.5 * sd + sa * 0.16, mz = p[2] - sa * w * 0.5 * sd + ca * 0.16, my = p[1] + 0.03 - w * dr * 0.3, tx = p[0] + ca * w * sd + sa * 0.42, tz = p[2] - sa * w * sd + ca * 0.42, ty = p[1] - w * dr * 1.35;
        const n = [ca * sd * 0.35 + sa * 0.2, 0.85, -sa * sd * 0.35 + ca * 0.2], k0 = hs(hue, sat, lit * 0.8), k1 = hs(hue, sat, lit), k2 = hs(hue - 0.02, sat, lit + 0.04), m2 = [mx + sa * 0.1, my, mz + ca * 0.1];
        tri(p, q, [mx, my, mz], k0, k0, k1, n); tri(q, m2, [mx, my, mz], k0, k1, k1, n); tri([mx, my, mz], m2, [tx, ty, tz], k1, k1, k2, n);
      }
    }
  }
  for (let i = 0; i < (F > 20 ? 7 : 0); i++) { const g = new THREE.IcosahedronGeometry(0.13, 2), P = g.attributes.position, a = i * 0.9, x = 1.3 + Math.sin(a) * 0.24, y = 6.78 - (i % 2) * 0.14, z = Math.cos(a) * 0.24, k = hs(0.1 + (i % 3) * 0.04, 0.45, 0.17); for (let v = 0; v < P.count; v++) { V.push(x + P.getX(v), y + P.getY(v) * 1.2, z + P.getZ(v)); No.push(P.getX(v) / 0.13, P.getY(v) / 0.13, P.getZ(v) / 0.13); C.push(...k); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(No, 3)); colour(g, C); g.normalizeNormals(); return g;
}
// a trunk with real ridges where old leaves broke off
export function palmTrunk() {
  const g = new THREE.CylinderGeometry(0.13, 0.24, 7, 12, 74, true), P = g.attributes.position, C = [], c = new THREE.Color(); for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 3.5, a = Math.atan2(P.getX(i), P.getZ(i)), f = (y * 5.2 + Math.sin(a * 3) * 0.16 + Math.sin(a + y) * 0.2) % 1, b = 1 + 0.16 * f * f + 0.025 * Math.sin(a * 7 + y * 3) + 0.5 * Math.exp(-y * 3); P.setXYZ(i, P.getX(i) * b + (y / 7) ** 2 * 1.3, y, P.getZ(i) * b); c.setHSL(0.085, 0.2, 0.17 + 0.17 * f * f + 0.03 * Math.sin(a * 9 + y * 11)); C.push(c.r, c.g, c.b); }
  g.computeVertexNormals(); return colour(g, C), g;
}
// a bush made of separate leaves
export function leafBush() {
  const V = [], C = [], No = [], c = new THREE.Color(), R = rng(9);
  for (let i = 0; i < 420; i++) {
    const a = R() * 6.283, u = R() * 1.1 - 0.1, r = (0.55 + R() * 0.42) * (1 + 0.22 * Math.sin(a * 3 + 1) * Math.cos(u * 4)), h = Math.sqrt(Math.max(0, 1 - u * u)), d = [Math.sin(a) * h, u, Math.cos(a) * h], p = [d[0] * r, d[1] * r * 0.85 + 0.12, d[2] * r];
    const b = R() * 6.283, l = 0.13 + R() * 0.1, t = [Math.sin(b) * l + d[0] * l * 0.8, (R() - 0.35) * l, Math.cos(b) * l + d[2] * l * 0.8], s = [Math.cos(b) * l * 0.38, 0.02, -Math.sin(b) * l * 0.38], k = (r - 0.5) * 0.16 + R() * 0.06;
    const q = [p, [p[0] + t[0] * 0.5 + s[0], p[1] + t[1] * 0.5 + 0.02, p[2] + t[2] * 0.5 + s[2]], [p[0] + t[0] * 0.5 - s[0], p[1] + t[1] * 0.5 + 0.02, p[2] + t[2] * 0.5 - s[2]], [p[0] + t[0], p[1] + t[1] - 0.03, p[2] + t[2]]];
    for (const j of [0, 1, 2, 1, 3, 2]) { V.push(...q[j]); No.push(d[0] + t[0], d[1] + 0.6, d[2] + t[2]); c.setHSL(0.235 + (i % 7) * 0.008, 0.5, 0.05 + k * 0.6 + (j === 3 ? 0.025 : 0)); C.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(No, 3)); colour(g, C); g.normalizeNormals(); return g;
}

// repeating 3D noise. r: billowy shapes, g: fine puffs to eat away the edges
let cn = null;
export function cloudNoise() {
  if (cn) return cn; const n = 64, d = new Uint8Array(n * n * n * 2), R = rng(77);
  const cells = f => { const p = new Float32Array(f * f * f * 3); for (let i = 0; i < p.length; i++) p[i] = R(); return (x, y, z) => { x *= f; y *= f; z *= f; const X = x | 0, Y = y | 0, Z = z | 0; let m = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const o = (((Z + k + f) % f) * f * f + ((Y + j + f) % f) * f + (X + i + f) % f) * 3, a = X + i + p[o] - x, b = Y + j + p[o + 1] - y, c = Z + k + p[o + 2] - z, q = a * a + b * b + c * c; if (q < m) m = q; } return 1 - Math.min(1, Math.sqrt(m)); }; };
  const value = f => { const p = new Float32Array(f * f * f); for (let i = 0; i < p.length; i++) p[i] = R(); const s = t => t * t * (3 - 2 * t), at = (x, y, z) => p[(z % f) * f * f + (y % f) * f + x % f]; return (x, y, z) => { x *= f; y *= f; z *= f; const X = x | 0, Y = y | 0, Z = z | 0, a = s(x - X), b = s(y - Y), c = s(z - Z), L = (p0, q, t) => p0 + (q - p0) * t; return L(L(L(at(X, Y, Z), at(X + 1, Y, Z), a), L(at(X, Y + 1, Z), at(X + 1, Y + 1, Z), a), b), L(L(at(X, Y, Z + 1), at(X + 1, Y, Z + 1), a), L(at(X, Y + 1, Z + 1), at(X + 1, Y + 1, Z + 1), a), b), c); }; };
  const v1 = value(4), v2 = value(8), v3 = value(16), w1 = cells(4), w2 = cells(8), w3 = cells(15), w4 = cells(10), w5 = cells(21); let o = 0;
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i / n, y = j / n, z = k / n, v = v1(x, y, z) * 0.55 + v2(x, y, z) * 0.3 + v3(x, y, z) * 0.15, w = w1(x, y, z) * 0.6 + w2(x, y, z) * 0.28 + w3(x, y, z) * 0.12; d[o++] = Math.max(0, Math.min(1, v * 0.5 + w * 0.6)) * 255; d[o++] = Math.min(1, w4(x, y, z) * 0.6 + w5(x, y, z) * 0.4) * 255; }
  const t = cn = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
// clouds you look into rather than at: steps along the ray, and from each step towards the sun
export const VOL_GLSL = /* glsl */`
uniform sampler3D uVol; uniform float uVS;
float cden(vec3 p, bool fine) {
  float y = (p.y - 420.0) / 520.0; if (y < 0.0 || y > 1.0) return 0.0;
  vec3 q = p + vec3(uT * 7.0, 0.0, uT * 4.0); float big = textureLod(uVol, vec3(q.xz * 0.000105, 0.37), 0.0).r, b = textureLod(uVol, q * vec3(0.00042, 0.0006, 0.00042), 0.0).r;
  float cov = clamp(uCloud * 0.78 - 0.07 + (big - 0.5) * 1.5, 0.0, 0.95), d = b - (1.0 - cov) * (0.62 + 0.5 * y * y); d *= smoothstep(0.0, 0.12, y) * smoothstep(1.0, 0.55, y);
  if (d > 0.0 && fine) { float f = textureLod(uVol, q * 0.0021 + vec3(0.0, uT * 0.004, 0.0), 0.0).g, g = textureLod(uVol, q * 0.0067, 0.0).g; d -= (f * 0.65 + g * 0.35) * 0.17 * (1.0 - smoothstep(0.0, 0.4, d)); }
  return max(d, 0.0);
}
vec4 skyVol(vec3 d, vec2 px) { // light from the clouds, and how much sky shines through
  if (d.y < 0.02) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = 420.0 / (d.y + 0.02), t1 = min(940.0 / (d.y + 0.02), t0 + 5200.0), st = (t1 - t0) / uVS, j = fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))), t = t0 + st * j, T = 1.0; vec3 L = vec3(0.0);
  float mu = dot(d, uSunDir), ph = 0.62 + 0.9 * pow(max(mu, 0.0), 6.0) + 1.2 * pow(max(mu, 0.0), 40.0); vec3 amb = uTop * 0.5 + uLow * 0.42;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= uVS || T < 0.02) break; vec3 p = d * t; float s = cden(p, true);
    if (s > 0.002) {
      float od = 0.0, l = 40.0; vec3 q = p; for (int k = 0; k < 4; k++) { q += uSunDir * l; od += cden(q, k < 2) * l; l *= 1.6; }
      float y = clamp((p.y - 420.0) / 520.0, 0.0, 1.0), e = s * st * 0.026, be = max(exp(-od * 0.026), exp(-od * 0.006) * 0.35); vec3 S = uSun * (be * ph * (1.0 - 0.45 * exp(-s * 14.0))) * 1.15 + amb * (0.5 + 0.6 * y);
      float a = 1.0 - exp(-e); L += T * a * S; T *= 1.0 - a;
    }
    t += st;
  }
  float far = smoothstep(0.02, 0.17, d.y); T = mix(1.0, T, far); return vec4(L * far, T);
}`;
