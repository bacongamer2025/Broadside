// The sea: one wave function used by both the physics (JS) and the picture (GLSL), a foam map that
// boats and explosions paint on, and the sky that the water mirrors.
import * as THREE from 'three';
import { smooth } from './util.js';
import { WT, cloudNoise, VOL_GLSL } from './lush.js';

// direction (rad), wavelength (m), height (m), speed factor
const WAVES = [[0.3, 46, 0.62, 1], [1.1, 31, 0.40, 1], [-0.6, 21, 0.26, 1], [2.2, 13.5, 0.13, 1], [0.8, 8.7, 0.07, 1.05], [-1.7, 6.1, 0.045, 1.1]]
  .map(([d, L, a, s]) => { const k = 2 * Math.PI / L; return [Math.sin(d) * k, Math.cos(d) * k, Math.sqrt(9.81 * k) * s, a]; });
export const SEAS = { calm: 0.3, choppy: 0.8, storm: 1.7 };

export class Sea {
  constructor(world) { this.world = world; this.t = 0; this.amp = SEAS.choppy; this.wakes = []; this.skip = null; }
  // how much waves die out in the shallows
  shoal(x, z) { return smooth(0, 7, -this.world.height(x, z)); }
  height(x, z) {
    let h = 0;
    for (const [kx, kz, w, a] of WAVES) h += a * Math.sin(kx * x + kz * z - w * this.t);
    h *= this.amp * this.shoal(x, z); if (this.wakes.length) h += this.wake(x, z); return h;
  }
  // the waves boats push up: two arms from the bow, spreading and bending with the turn, and a hump behind the stern.
  // The same sums as wk() in the shader below
  wake(x, z) {
    let h = 0; for (const w of this.wakes) {
      if (w.b === this.skip) continue; const dx = x - w.x, dz = z - w.z; if (dx * dx + dz * dz > 2300) continue; const d = w.L * 0.4 - dx * w.fx - dz * w.fz; if (d < -1 || d > 46) continue;
      const s = Math.abs(dx * w.fz - dz * w.fx - 0.5 * w.k * d * d), a = 0.5 * w.B + 0.31 * Math.max(0, d), r = 0.22 * w.B + 0.4 + 0.035 * Math.max(0, d), q = (s - a) / r; if (q > 3.5) continue; const st = d - w.L * 0.95;
      h += w.h * (smooth(-1, w.L * 0.3, d) * Math.exp(-Math.max(0, d) / 15) * (Math.exp(-q * q) - 0.42 * Math.exp(-(q + 1.9) * (q + 1.9))) + (st > 0 ? Math.sin(st * 1.05 - 1.2) * Math.exp(-st / 7 - (s / (w.B * 0.5 + st * 0.12)) ** 2) * 0.7 * smooth(0, 2.2, st) : 0));
    } return h;
  }
  // boats moving now, so every part of the game sees the same wakes
  setWakes(boats) { const L = this.wakes; L.length = 0; for (const b of boats) { if (b.dead || !b.def || !(b.speed > 2) || b.vf < 1.5 || b.up[1] < 0.5 || b.airT > 0.2) continue; const l = Math.hypot(b.fwd[0], b.fwd[2]) || 1, v = b.speed; L.push({ b, x: b.com[0], z: b.com[2], fx: b.fwd[0] / l, fz: b.fwd[2] / l, L: b.def.L, B: b.def.B, k: Math.max(-0.02, Math.min(0.02, b.w[1] / v)), h: Math.min(0.8, 0.034 * (v - 2) * Math.sqrt(b.def.B)) * smooth(0, 3, v - 2) * this.shoal(b.com[0], b.com[2]) }); } }
  // vertical speed of the surface
  rise(x, z) {
    let v = 0;
    for (const [kx, kz, w, a] of WAVES) v -= a * w * Math.cos(kx * x + kz * z - w * this.t);
    return v * this.amp * this.shoal(x, z);
  }
}

export const SKIES = {
  day:    { top: 0x2f6fb5, low: 0xb9d6e8, sun: 0xfff1d8, sunI: 3.0, amb: 0.75, dir: [0.45, 0.62, 0.35], deep: 0x06324a, shallow: 0x2fa7a4, fog: 0xb4d0e0, far: 900, cloud: 0.42 },
  sunset: { top: 0x3a4a86, low: 0xf2a56a, sun: 0xffb066, sunI: 2.8, amb: 0.6, dir: [0.75, 0.17, 0.35], deep: 0x0b2a40, shallow: 0x2f7f86, fog: 0xd9a37c, far: 850, cloud: 0.5 },
  storm:  { top: 0x39444f, low: 0x7f8b93, sun: 0xd5dde6, sunI: 1.2, amb: 0.85, dir: [0.3, 0.7, -0.4], deep: 0x0c2730, shallow: 0x3b6f70, fog: 0x7c8990, far: 420, cloud: 0.85, rain: 1, bolts: 1, lit: 1 },
  night:  { top: 0x0a1630, low: 0x24385a, sun: 0xb4ccff, sunI: 0.85, amb: 0.5, dir: [0.5, 0.42, 0.45], deep: 0x04111f, shallow: 0x0e3c4a, fog: 0x1b2a42, far: 700, cloud: 0.36, night: 1, lit: 1 },
  gale:   { top: 0x0b121c, low: 0x1e2a37, sun: 0x64758c, sunI: 0.7, amb: 0.5, dir: [0.3, 0.7, -0.4], deep: 0x030c14, shallow: 0x0d2c33, fog: 0x17212c, far: 380, cloud: 0.9, night: 1, rain: 1, bolts: 1, lit: 1 },
};

const SKY_GLSL = /* glsl */`
uniform vec3 uTop, uLow, uSun, uSunDir; uniform float uCloud, uT, uStar;
float sh(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(sh(i), sh(i+vec2(1,0)), f.x), mix(sh(i+vec2(0,1)), sh(i+vec2(1,1)), f.x), f.y); }
float sf(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * sn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
vec3 skyBase(vec3 d) {
  float y = max(d.y, 0.0);
  vec3 c = mix(uLow, uTop, pow(y, 0.5));
  float s = max(dot(d, uSunDir), 0.0);
  return c + uSun * (pow(s, 12.0) * 0.16 + pow(s, 90.0) * 0.25);
}
vec3 stars(vec3 d){
  if (uStar <= 0.0 || d.y < 0.02) return vec3(0.0); vec3 q = abs(d), p = q.y > max(q.x, q.z) ? vec3(d.xz / d.y, 1.0) : q.x > q.z ? vec3(d.yz / q.x, 2.0 + step(0.0, d.x)) : vec3(d.xy / q.z, 4.0 + step(0.0, d.z));
  vec2 g = p.xy * 70.0, i = floor(g), f = fract(g) - 0.5; float h = sh(i + p.z * 37.0); if (h < 0.9) return vec3(0.0); vec2 o = vec2(sh(i + 3.1), sh(i + 8.7)) * 0.6 - 0.3; float b = pow((h - 0.9) * 10.0, 3.0), tw = 0.75 + 0.25 * sin(uT * 3.0 + h * 900.0);
  return mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.9, 0.75), sh(i + 5.5)) * smoothstep(0.16, 0.02, length(f - o)) * (0.15 + b * 1.6) * tw * uStar * smoothstep(0.02, 0.3, d.y);
}
vec3 skyFull(vec3 d) {
  vec3 c = skyBase(d) + stars(d);
  if (d.y > 0.015) {
    vec2 p = d.xz / (d.y + 0.12) * 1.5 + uT * 0.006;
    float n = sf(p), m = sf(p + uSunDir.xz * 0.35);
    float k = smoothstep(1.0 - uCloud * 1.05, 1.22 - uCloud * 0.9, n + 0.22) * smoothstep(0.015, 0.16, d.y);
    vec3 cc = mix(uSun * 0.95 + 0.06, uTop * 0.45 + uLow * 0.42, clamp(m * 1.7 - 0.25, 0.0, 1.0));
    c = mix(c, cc, k * 0.9);
  }
  return c + uSun * smoothstep(0.99935, 0.9997, dot(d, uSunDir)) * 6.0 * (1.0 - uCloud);
}`;

export class SeaView {
  constructor(scene, renderer, world, sea) {
    this.scene = scene; this.renderer = renderer; this.world = world; this.sea = sea;
    const c = h => new THREE.Color(h);
    this.sky = { uTop: { value: c(0) }, uLow: { value: c(0) }, uSun: { value: c(0) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uCloud: { value: 0.4 }, uT: { value: 0 }, uStar: { value: 0 }, uVol: { value: null }, uVS: { value: 40 }, uSkyT: { value: null }, uSkyS: { value: new THREE.Vector2() }, uSkyR: { value: new THREE.Matrix3() }, uSkyP: { value: new THREE.Vector2() } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      uniforms: this.sky, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0); gl_Position = p.xyww; }',
      fragmentShader: SKY_GLSL + '\n#ifdef VOL\n' + VOL_GLSL + 'uniform sampler2D uSkyT; uniform vec2 uSkyS;\n#endif\nvarying vec3 vD; void main(){\n#ifdef VOL\nvec3 d = normalize(vD); vec4 k = uSkyS.x > 0.0 ? texture2D(uSkyT, gl_FragCoord.xy * uSkyS) : skyVol(d, gl_FragCoord.xy); gl_FragColor = vec4((skyBase(d) + stars(d) + uSun * smoothstep(0.99935, 0.9997, dot(d, uSunDir)) * 6.0) * k.a + k.rgb, 1.0);\n#else\ngl_FragColor = vec4(skyFull(normalize(vD)), 1.0);\n#endif\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    }));
    this.dome.frustumCulled = false; this.dome.renderOrder = 4; // last of the solid things, so only visible sky is worked out
    scene.add(this.dome);

    // seabed height for colour and shoaling, and the foam everyone paints on
    const N = world.N, hd = new Uint16Array(N * N);
    for (let i = 0; i < N * N; i++) hd[i] = THREE.DataUtils.toHalfFloat(world.H[i]);
    this.hmap = new THREE.DataTexture(hd, N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.hmap.minFilter = this.hmap.magFilter = THREE.LinearFilter; this.hmap.needsUpdate = true;
    this.initFoam();

    const S = world.size, f = u => Math.sign(u) * (Math.abs(u) * 42 + Math.pow(Math.abs(u), 4) * 1500), grid = G => { const pos = new Float32Array((G + 1) * (G + 1) * 3), ix = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const o = (j * (G + 1) + i) * 3; pos[o] = f(i / G * 2 - 1); pos[o + 2] = f(j / G * 2 - 1); }
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * (G + 1) + i, b = a + 1, d = a + G + 1; ix.push(a, d, b, b, d, d + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(ix); return g; }, g = grid(190); this.grid = grid; this.g0 = g;
    this.u = { ...this.sky, uAmp: { value: 1 }, uTime: { value: 0 }, uH: { value: this.hmap }, uFoam: { value: this.foam.texture }, uSize: { value: S }, uDeep: { value: c(0) }, uShallow: { value: c(0) }, uFog: { value: c(0) }, uFar: { value: 900 }, uSunI: { value: 1 }, uCam: { value: new THREE.Vector2() }, uRef: { value: null }, uRefM: { value: new THREE.Matrix4() }, uRefY: { value: 0 }, uRain: { value: 0 }, uWa: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector4()) }, uWb: { value: [0, 1, 2, 3, 4].map(() => new THREE.Vector4()) }, uPt: { value: [0, 1].map(() => new THREE.Vector4()) }, uSa: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uSb: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 0, 1)) } };
    const wv = WAVES.map(([a, b, w, h]) => `vec4(${a.toFixed(6)},${b.toFixed(6)},${w.toFixed(6)},${h.toFixed(6)})`).join(',');
    const W2 = [[0.9, 3.9, 0.024], [-0.4, 2.7, 0.017], [1.9, 1.9, 0.011], [0.1, 1.31, 0.008], [-1.2, 0.93, 0.0055]].map(([d, L, a]) => { const k = 2 * Math.PI / L; return `vec4(${(Math.sin(d) * k).toFixed(6)},${(Math.cos(d) * k).toFixed(6)},${Math.sqrt(9.81 * k).toFixed(6)},${a.toFixed(6)})`; }).join(',');
    const common = /* glsl */`
      uniform float uAmp, uTime, uSize; uniform sampler2D uH; uniform vec4 uWa[5], uWb[5];
      // wakes: see Sea.wake. y: how much of a breaking crest there is
      vec2 wk(vec2 p){ vec2 o = vec2(0.0); for (int i = 0; i < 5; i++) { vec4 A = uWa[i], B = uWb[i]; if (B.x <= 0.0) break; vec2 e = p - A.xy; if (dot(e, e) > 2300.0) continue; float d = B.y * 0.4 - dot(e, A.zw); if (d < -1.0 || d > 46.0) continue; float c = max(d, 0.0), s = abs(e.x * A.w - e.y * A.z - 0.5 * B.w * d * d), r = 0.22 * B.z + 0.4 + 0.035 * c, q = (s - 0.5 * B.z - 0.31 * c) / r; if (q > 3.5) continue;
        float g = smoothstep(-1.0, B.y * 0.3, d) * exp(-c / 15.0), m = exp(-q * q), st = d - B.y * 0.95, u = s / (B.z * 0.5 + max(st, 0.0) * 0.12); o.x += B.x * (g * (m - 0.42 * exp(-(q + 1.9) * (q + 1.9))) + (st > 0.0 ? sin(st * 1.05 - 1.2) * exp(-st / 7.0 - u * u) * 0.7 * smoothstep(0.0, 2.2, st) : 0.0)); o.y += B.x * g * exp(-(q - 0.25) * (q - 0.25) * 2.2); }
        return o; }
      const vec4 W[6] = vec4[6](${wv});
      #if Q > 2
      const vec4 W2[5] = vec4[5](${W2});
      #endif
      float seabed(vec2 p){ vec2 q = p / uSize + 0.5; if (any(lessThan(q, vec2(0.001))) || any(greaterThan(q, vec2(0.999)))) return -18.0; float n = ${N}.0; return texture2D(uH, (q * (n - 1.0) + 0.5) / n).r; }`;
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: true, defines: { Q: 2, REFL: 0 },
      vertexShader: common + /* glsl */`
        uniform vec2 uCam; varying vec3 vP; varying float vSh;
        void main(){
          vec3 p = position; p.xz += uCam; float sb = seabed(p.xz); vSh = smoothstep(0.0, 7.0, -sb);
          float h = 0.0; for (int i = 0; i < 6; i++) h += W[i].w * sin(dot(W[i].xy, p.xz) - W[i].z * uTime);
          #if Q > 2
          float sm = exp(-length(position.xz) * 0.03); for (int i = 0; i < 5; i++) h += W2[i].w * sm * sin(dot(W2[i].xy, p.xz) - W2[i].z * uTime);
          #endif
          p.y = h * uAmp * vSh + wk(p.xz).x; vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: SKY_GLSL + common + /* glsl */`
        uniform sampler2D uFoam; uniform vec3 uDeep, uShallow, uFog; uniform float uFar, uSunI; varying vec3 vP; varying float vSh;
        uniform sampler2D uRef; uniform mat4 uRefM; uniform float uRefY;
        #ifdef LIT
        uniform vec4 uPt[2], uSa[4]; uniform vec3 uSb[4]; uniform float uRain;
        #endif
        vec2 rip(vec2 p){ float e = 0.35; float a = sn(p), b = sn(p + vec2(e, 0.0)), c = sn(p + vec2(0.0, e)); return vec2(a - b, a - c) / e; }
        void main(){
          vec2 s = vec2(0.0); float cr = 0.0;
          for (int i = 0; i < 6; i++) { float ph = dot(W[i].xy, vP.xz) - W[i].z * uTime; s += W[i].w * W[i].xy * cos(ph); }
          #if Q > 2
          { float sm = exp(-distance(cameraPosition.xz, vP.xz) * 0.02); for (int i = 0; i < 5; i++) { float ph = dot(W2[i].xy, vP.xz) - W2[i].z * uTime; s += W2[i].w * W2[i].xy * cos(ph) * sm * 1.2; } }
          #endif
          s *= uAmp * vSh; vec2 w0 = vec2(0.0); if (uWb[0].x > 0.0) { w0 = wk(vP.xz); s += vec2(wk(vP.xz + vec2(0.12, 0.0)).x - w0.x, wk(vP.xz + vec2(0.0, 0.12)).x - w0.x) / 0.12; }
          float dist = distance(cameraPosition, vP), near = exp(-dist * 0.012);
          vec2 p = vP.xz;
          #if Q > 0
          s -= (rip(p * 0.55 + uTime * vec2(0.5, 0.35)) * 0.10 + rip(p * 1.7 - uTime * vec2(0.6, -0.8)) * 0.085) * (0.35 + 0.65 * near) * (0.6 + 0.4 * uAmp);
          #else
          s -= rip(p * 0.8 + uTime * vec2(0.5, 0.35)) * 0.15 * (0.4 + 0.6 * near);
          #endif
          #if Q > 1
          if (near > 0.05) s -= rip(p * 5.1 + uTime * vec2(-1.1, 1.3)) * 0.06 * near;
          #endif
          #if Q > 2
          { float n1 = exp(-dist * 0.03), n2 = exp(-dist * 0.07), n3 = exp(-dist * 0.16), gu = 0.45 + 0.9 * sn(p * 0.045 - uTime * 0.12); // cat's paws: gusts roughen patches of water
            s -= (rip(p * 3.1 + uTime * vec2(0.9, -0.7)) * 0.045 * n1 + rip(p * 11.0 + uTime * vec2(1.6, 1.9)) * 0.038 * n1) * gu; if (n2 > 0.04) s -= rip(p * 23.0 + uTime * vec2(-2.6, 1.8)) * 0.026 * n2 * gu; if (n3 > 0.04) s -= rip(p * 51.0 - uTime * vec2(2.2, 3.4)) * 0.018 * n3 * gu; }
          #endif
          #ifdef LIT
          if (uRain > 0.0 && near > 0.1) s -= (rip(p * 9.0 + floor(uTime * 14.0) * 7.3) * 0.07 + rip(p * 17.0 - floor(uTime * 17.0) * 5.1) * 0.05) * uRain * near;
          #endif
          vec3 n = normalize(vec3(-s.x, 1.0, -s.y)), v = normalize(cameraPosition - vP);
          if (dot(n, v) < 0.02) n = normalize(n + v * (0.03 - dot(n, v)));
          float sb = seabed(p), depth = max(vP.y - sb, 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
          vec3 r = reflect(-v, n); r.y = abs(r.y) + 0.01;
          vec3 refl = skyBase(normalize(r));
          #if REFL > 0
          { // the mirrored picture. Waves too small to see smear it up and down, more so far away
            float rough = (0.012 + 0.05 * (1.0 - near)) * (0.4 + 0.6 * uAmp), D = 2.5 + min(dist * 0.35, 22.0), lod = 0.4 + 2.2 * (1.0 - near); vec3 sum = vec3(0.0); vec2 tv = normalize(v.xz + 1e-5);
            for (int i = 0; i < REFL; i++) {
              float o = ((float(i) + 0.5) / float(REFL) - 0.5) * 2.0 * rough; vec3 m = normalize(vec3(-s * 0.8 + tv * o, 1.0).xzy), w = reflect(-v, m); w.y = abs(w.y) + 0.004; w = normalize(w);
              vec4 k = uRefM * vec4(vec3(vP.x, uRefY, vP.z) + w * D, 1.0); vec2 q = k.xy / max(k.w, 1e-4), e = smoothstep(vec2(0.0), vec2(0.05), q) * smoothstep(vec2(0.0), vec2(0.05), 1.0 - q);
              sum += mix(skyBase(w), min(textureLod(uRef, q, lod).rgb, vec3(6.0)), k.w > 0.0 ? e.x * e.y : 0.0);
            }
            refl = sum / float(REFL);
          }
          #endif
          float sun = pow(max(dot(normalize(r), uSunDir), 0.0), 500.0) * 3.2 * uSunI * (0.35 + 0.65 * near) + pow(max(dot(normalize(r), uSunDir), 0.0), 40.0) * 0.07 * uSunI;
          float sss = pow(max(dot(v, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * smoothstep(-0.3, 1.2, vP.y) * 0.35;
          vec3 body = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.30)) * (0.55 + 0.45 * max(uSunDir.y, 0.2) + sss + s.x * 0.2);
          vec3 c = mix(body, refl, F) + uSun * sun * (1.0 - uCloud * 0.6);
          // foam: painted (wakes, blasts), along the shore, and on steep crests
          vec2 q = p / uSize + 0.5; float f = (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) ? texture2D(uFoam, q).r : 0.0;
          float shore = smoothstep(1.1, 0.0, depth + sin(uTime * 0.9 + sn(p * 0.12) * 9.0) * 0.28) * 0.95;
          float crest = smoothstep(0.75, 1.5, vP.y / max(uAmp * 0.85, 0.2) + length(s) * 1.2 - 0.35 + sn(p * 0.2) * 0.5) * smoothstep(0.55, 1.3, uAmp) * 0.9;
          float nz = sn(p * 2.3 + uTime * 0.2) * 0.55 + sn(p * 6.1 - uTime * 0.15) * 0.45;
          f = max(f, clamp(w0.y * 1.7 - 0.12, 0.0, 0.8)); float fo = clamp(max(max(f * 1.5, shore), crest), 0.0, 1.0); fo = smoothstep(1.0 - fo, 1.25 - fo * 0.6, nz + 0.16) * min(1.0, fo * 1.8);
          
          #if Q > 1
          float fine = fo > 0.01 ? sn(p * 13.0 + uTime * 0.3) * 0.6 + sn(p * 4.1 - uTime * 0.25) * 0.4 : 0.5;
          #else
          float fine = nz;
          #endif
           vec3 fs = uSun * 0.35 * uSunI * 0.5 + uLow * 0.45; fs = mix(vec3(dot(fs, vec3(0.3, 0.59, 0.11))), fs, 0.55);
           c = mix(c, (fs + 0.12 * mix(vec3(1.0), uLow / max(uLow.b, 0.01), 0.8 * smoothstep(0.35, 0.12, uLow.b))) * (0.82 + 0.28 * fine), fo * mix(0.9, smoothstep(0.1, 0.62, fine) * 0.6 + 0.3, step(shore, f)));
          #if Q > 2
          { // bubbles and lace in the foam
            mat2 ro = mat2(0.8, -0.6, 0.6, 0.8); float b1 = sn(ro * p * 19.0 + uTime * 0.4), b2 = sn(ro * ro * p * 43.0 - uTime * 0.5), nr = exp(-dist * 0.05); c *= 1.0 + fo * (b1 * 0.6 + b2 * 0.4 - 0.5) * 0.5 * nr;
          }
          #endif
          #ifdef LIT
          vec3 base = uShallow * 0.5 + 0.02 + fo * 0.75;
          for (int i = 0; i < 2; i++) if (uPt[i].w > 0.3) { vec3 l = uPt[i].xyz - vP; float d2 = dot(l, l); l /= sqrt(d2); c += vec3(1.0, 0.62, 0.28) * uPt[i].w * 0.32 / (3.0 + d2) * (base * (0.3 + max(dot(n, l), 0.0)) + pow(max(dot(n, normalize(l + v)), 0.0), 70.0) * 2.2); }
          for (int i = 0; i < 4; i++) if (uSa[i].w > 0.0) { vec3 l = uSa[i].xyz - vP; float d = length(l); l /= d; float k = smoothstep(0.988, 0.9965, dot(-l, uSb[i])) * 90.0 / (18.0 + d * d * 0.04) * smoothstep(125.0, 60.0, d); if (k > 0.0) c += vec3(1.0, 0.94, 0.82) * k * (base * 0.5 + pow(max(dot(n, normalize(l + v)), 0.0), 50.0) * 0.9); }
          #endif
          float a = mix(clamp(0.28 + depth * 0.22, 0.0, 1.0), 1.0, max(F, fo)); if (depth <= 0.0) a = 0.0;
          float fg = 1.0 - exp(-pow(dist / uFar, 2.0) * 2.2);
          gl_FragColor = vec4(mix(c, uFog, fg), max(a, fg));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
    this.mesh.onBeforeRender = (r, s, cam) => { const e = cam.matrixWorld.elements; this.u.uCam.value.set(e[12], e[14]); const K = this.sea.wakes; for (const w of K) w.o = (w.x - e[12]) ** 2 + (w.z - e[14]) ** 2; if (K.length > 5) K.sort((a, b) => a.o - b.o); for (let i = 0; i < 5; i++) { const w = K[i], A = this.u.uWa.value[i], B = this.u.uWb.value[i]; if (w && w.h > 0) { A.set(w.x, w.z, w.fx, w.fz); B.set(Math.max(1e-4, w.h * (1 - smooth(170, 240, Math.sqrt(w.o)))), w.L, w.B, w.k); } else B.x = 0; } this.mat.uniformsNeedUpdate = true; };
    this.sunLight = new THREE.DirectionalLight(0xffffff, 3); this.sunLight.castShadow = true; scene.add(this.sunLight, this.sunLight.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x334455, 1); scene.add(this.hemi);
  }
  // what the water mirrors: the world seen from below its surface, drawn small. hide: things that must not be in it
  setMirror(level) { // 0 off, 1 low, 2 medium, 3 high
    this.mirror = level; const n = [0, 2, 4, 6, 10, 16][level]; if (this.mat.defines.REFL !== n) { this.mat.defines.REFL = n; this.mat.needsUpdate = true; } if (!level) { this.rt?.dispose(); this.rt = null; this.u.uRef.value = null; if (this.env) this.scene.environment = this.env.texture; if (this.ar) { this.ar.at.x = 1e9; this.ar.t = 999; this.ar.go = false; } }
  }
  drawMirror(cam, y, w, h, hide) {
    if (!this.mirror) return; const k = [0, 0.35, 0.5, 0.75, 0.7, 1][this.mirror], W = Math.max(64, Math.round(w * k)), H = Math.max(64, Math.round(h * k)), r = this.renderer;
    if (!this.rt) { this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.mc = new THREE.PerspectiveCamera(); this.mc.matrixAutoUpdate = true; } else if (this.rt.width !== W || this.rt.height !== H) this.rt.setSize(W, H);
    const c = this.mc, e = cam.matrixWorld.elements, p = mp.set(e[12], e[13], e[14]); cam.getWorldDirection(md); mu.set(e[4], e[5], e[6]);
    c.position.set(p.x, 2 * y - p.y, p.z); c.up.set(mu.x, -mu.y, mu.z); c.lookAt(p.x + md.x, 2 * y - p.y - md.y, p.z + md.z); c.near = cam.near; c.far = cam.far; c.aspect = cam.aspect; c.fov = 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * 1.12) * 180 / Math.PI; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    this.u.uRefM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse); this.u.uRefY.value = y;
    // cut everything below the surface away by tilting the near plane onto it
    mpl.set(UP, -(y - 0.12)).applyMatrix4(c.matrixWorldInverse); const P = c.projectionMatrix.elements, N = mpl.normal; mq.set((Math.sign(N.x) + P[8]) / P[0], (Math.sign(N.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); const s = 2 / (N.x * mq.x + N.y * mq.y + N.z * mq.z + mpl.constant * mq.w); P[2] = N.x * s; P[6] = N.y * s; P[10] = N.z * s + 1; P[14] = mpl.constant * s; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    this.clouds(c, 1, W, H, this.mirror > 4 ? 0.5 : 0.28, this.mirror > 4 ? 36 : 20); this.u.uRef.value = null; const off = [this.mesh, ...hide, this.world.grass?.group].filter(o => o?.visible); for (const o of off) o.visible = false; const sc = r.getScissorTest(); r.setScissorTest(false); r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, c); this.sky.uSkyS.value.set(0, 0); r.setRenderTarget(null); r.setScissorTest(sc); for (const o of off) o.visible = true; this.u.uRef.value = this.rt.texture;
  }
  // what boats mirror: sky, sea and islands around a point, one side of the cube per frame
  drawAround(p, hide) {
    if (!this.mirror) return; const r = this.renderer, A = this.ar ||= { f: 0, at: new THREE.Vector3(1e9, 0, 0), t: 99, go: false }; A.t++; if (!A.go) { if (A.t < 40 || (A.t < 500 && A.at.distanceTo(p) < 25)) return; A.go = true; A.f = 0; A.t = 0; A.at.copy(p); A.at.y = Math.max(p.y, 0) + 3.2; }
    if (!this.cube) { this.cube = new THREE.WebGLCubeRenderTarget(this.mirror > 4 ? 512 : 256, { type: THREE.HalfFloatType }); this.cc = new THREE.CubeCamera(0.5, 1500, this.cube); this.pm = new THREE.PMREMGenerator(r); }
    if (A.f < 6) { const c = this.cc; c.position.copy(A.at); if (c.coordinateSystem !== r.coordinateSystem) { c.coordinateSystem = r.coordinateSystem; c.updateCoordinateSystem(); } c.updateMatrixWorld(true); const off = hide.filter(o => o.visible); for (const o of off) o.visible = false; const sc = r.getScissorTest(); r.setScissorTest(false); r.setRenderTarget(this.cube, A.f); r.clear(); this.sky.uVS.value = 12; r.render(this.scene, c.children[A.f]); this.sky.uVS.value = 40; r.setRenderTarget(null); r.setScissorTest(sc); for (const o of off) o.visible = true; A.f++; return; }
    const sc = r.getScissorTest(); r.setScissorTest(false); this.around = this.pm.fromCubemap(this.cube.texture, this.around || null); this.scene.environment = this.around.texture; r.setScissorTest(sc); A.go = false;
  }
  // the clouds for one camera, drawn small; they are soft, so nobody can tell. Call again with 0 steps when the picture is done
  clouds(cam, i, w, h, k, steps) {
    const s = this.sky; if (!this.volOn || !steps) { s.uSkyS.value.set(0, 0); return; } const r = this.renderer, W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
    if (!this.cq) { this.cq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: s, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SKY_GLSL + VOL_GLSL + 'uniform mat3 uSkyR; uniform vec2 uSkyP; varying vec2 vU; void main(){ gl_FragColor = skyVol(normalize(uSkyR * vec3(vU * uSkyP, -1.0)), gl_FragCoord.xy); }' })); this.cq.frustumCulled = false; this.cs = new THREE.Scene(); this.cs.add(this.cq); this.crt = []; }
    let t = this.crt[i]; if (!t) t = this.crt[i] = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false }); else if (t.width !== W || t.height !== H) t.setSize(W, H);
    const P = cam.projectionMatrix.elements, sc = r.getScissorTest(), au = r.shadowMap.autoUpdate; s.uSkyR.value.setFromMatrix4(cam.matrixWorld); s.uSkyP.value.set(1 / P[0], 1 / P[5]); s.uSkyT.value = null; s.uSkyS.value.set(0, 0); s.uVS.value = steps; r.shadowMap.autoUpdate = false; r.setScissorTest(false); r.setRenderTarget(t); r.render(this.cs, this.fCam); r.setRenderTarget(null); r.setScissorTest(sc); r.shadowMap.autoUpdate = au; s.uVS.value = 40; s.uSkyT.value = t.texture; s.uSkyS.value.set(1 / w, 1 / h);
  }
  setExtra(on) { this.volOn = on; const d = this.dome.material; if (!!d.defines.VOL === on) return; if (on) { this.sky.uVol.value = cloudNoise(); d.defines.VOL = 1; } else delete d.defines.VOL; d.needsUpdate = true; if (this.skyName) this.setSky(this.skyName); }
  setDetail(q) { if (q > 2 && this.gq !== q) { this.g1?.dispose(); this.g1 = this.grid(q > 3 ? 760 : 460); this.gq = q; } this.mesh.geometry = q > 2 ? this.g1 : this.g0; if (this.mat.defines.Q !== q) { this.mat.defines.Q = q; this.mat.needsUpdate = true; } }
  setSky(name) {
    const k = SKIES[name] || SKIES.day, s = this.sky, u = this.u, col = (v, h) => v.value.set(h);
    this.skyName = name;
    col(s.uTop, k.top); col(s.uLow, k.low); col(s.uSun, k.sun); s.uSunDir.value.set(...k.dir).normalize(); s.uCloud.value = k.cloud;
    col(u.uDeep, k.deep); col(u.uShallow, k.shallow); col(u.uFog, k.fog); u.uFar.value = k.far; u.uSunI.value = k.sunI / 3;
    s.uStar.value = k.night ? 1 - k.cloud * 0.9 : 0; u.uRain.value = k.rain || 0; if (!!this.mat.defines.LIT !== !!k.lit) { if (k.lit) this.mat.defines.LIT = 1; else delete this.mat.defines.LIT; this.mat.needsUpdate = true; }
    this.sunLight.color.set(k.sun); this.sunLight.intensity = k.sunI;
    this.hemi.color.set(k.top).lerp(new THREE.Color(0xffffff), 0.5); this.hemi.groundColor.set(k.deep).lerp(new THREE.Color(0x808080), 0.35); this.hemi.intensity = k.amb * 1.5;
    this.scene.fog = new THREE.FogExp2(k.fog, 1.48 / k.far); // same curve as the water's
    this.env?.dispose();
    const pm = new THREE.PMREMGenerator(this.renderer), es = new THREE.Scene(); const d = this.dome.clone(); d.material = this.dome.material; es.add(d);
    const sg = new THREE.CircleGeometry(150, 32), sm = new THREE.MeshBasicMaterial({ color: new THREE.Color(k.deep).lerp(new THREE.Color(k.low), 0.22), fog: false }), sp = new THREE.Mesh(sg, sm); sp.rotation.x = -Math.PI / 2; sp.position.y = -2; sp.renderOrder = 5; es.add(sp); // water below the horizon, so undersides don't mirror bright sky
    this.env = pm.fromScene(es, 0, 0.1, 200); sg.dispose(); sm.dispose(); this.scene.environment = this.env.texture; this.scene.environmentIntensity = 0.55; pm.dispose(); if (this.ar) { this.ar.t = 999; this.ar.go = false; this.ar.at.x = 1e9; }
  }
  initFoam() {
    this.foam = new THREE.WebGLRenderTarget(this.fR = this.world.size > 1000 ? 2048 : 1024, this.fR, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false });
    this.fCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, -1, 1);
    this.fScene = new THREE.Scene();
    this.fade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x010101, blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, toneMapped: false }));
    const MAX = this.fMax = 400, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)); g.setAttribute('s', new THREE.BufferAttribute(new Float32Array(MAX * 2), 2));
    this.fPts = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'attribute vec2 s; varying float a; void main(){ a = s.y; gl_PointSize = s.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(a * smoothstep(1.0, 0.25, d)); }' }));
    this.fPts.frustumCulled = false; this.fade.renderOrder = 0; this.fPts.renderOrder = 1; this.fScene.add(this.fade, this.fPts);
    this.fN = 0; this.fT = 0; this.foamClear = true;
  }
  // paint foam: centre, radius in metres, strength 0..1
  paint(x, z, r, a) {
    if (this.fN >= this.fMax) return; const i = this.fN++, g = this.fPts.geometry.attributes, S = this.world.size;
    g.position.setXYZ(i, x / S, z / S, 0); g.s.setXY(i, Math.max(2, r * 2 / S * this.fR), a);
  }
  update(dt, focus, shadowR) {
    const s = this.sea; this.u.uTime.value = s.t; this.u.uAmp.value = s.amp; this.sky.uT.value = s.t; WT.value = s.t % 3600;
    const d = this.sky.uSunDir.value; this.sunLight.target.position.copy(focus); this.sunLight.position.copy(focus).addScaledVector(d, 140);
    this.fT += dt; this.fade.visible = this.fT > 0.045; if (this.fade.visible) this.fT = Math.min(0.045, this.fT - 0.045);
    if (!this.fN && !this.fade.visible && !this.foamClear) return;
    const g = this.fPts.geometry; g.setDrawRange(0, this.fN); g.attributes.position.needsUpdate = g.attributes.s.needsUpdate = true; this.fPts.visible = this.fN > 0;
    const r = this.renderer, ac = r.autoClear, sc = r.getScissorTest(); r.setScissorTest(false); r.autoClear = false; r.setRenderTarget(this.foam);
    if (this.foamClear) { r.setClearColor(0, 0); r.clear(); this.foamClear = false; }
    r.render(this.fScene, this.fCam); r.setRenderTarget(null); r.autoClear = ac; r.setScissorTest(sc); this.fN = 0;
  }
  dispose() { this.sunLight.dispose(); for (const o of [this.dome, this.mesh, this.sunLight, this.sunLight.target, this.hemi]) this.scene.remove(o); this.cq?.geometry.dispose(); this.cq?.material.dispose(); this.crt?.forEach(t => t.dispose()); this.g0.dispose(); this.g1?.dispose(); this.mat.dispose(); this.foam.dispose(); this.hmap.dispose(); this.env?.dispose(); this.rt?.dispose(); this.cube?.dispose(); this.around?.dispose(); this.pm?.dispose(); }
}
const UP = new THREE.Vector3(0, 1, 0), mp = new THREE.Vector3(), md = new THREE.Vector3(), mu = new THREE.Vector3(), mq = new THREE.Vector4(), mpl = new THREE.Plane();
