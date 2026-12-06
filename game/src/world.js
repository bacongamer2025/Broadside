// Islands, reefs and rocks. The ground is a height grid, every rock is a lumpy ellipsoid whose exact
// shape is used both for the picture and for what your hull hits.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, fbm, noise3, smooth, clamp, lerp } from './util.js';
import { Grass, WT, palmCrown, palmTrunk, leafBush } from './lush.js';

export const MAPS = {
  cays: { name: "Smuggler's Cays", text: 'Green islands, sandy beaches and narrow channels, with tall mountain islands further out. Good for ambushes.', seed: 11, size: 1800,
    isl: [[-40, 30, 92, 30], [170, 130, 70, 20], [150, -150, 80, 26], [-190, -130, 74, 18], [-200, 160, 60, 14], [20, 250, 46, 10], [10, -260, 52, 12], [290, 0, 42, 9], [-320, 10, 48, 11], [255, 270, 44, 10], [-290, -290, 50, 14],
      [-580, -30, 150, 62], [490, 430, 125, 46], [565, -320, 140, 54], [-470, 530, 112, 40], [60, 620, 95, 32], [-60, -630, 122, 44], [745, 70, 80, 22], [-745, -470, 92, 28], [-775, 320, 70, 18], [330, -710, 76, 22], [705, 705, 84, 26], [-360, -500, 55, 14], [430, 90, 48, 12], [-715, 700, 80, 24], [260, 470, 48, 12], [735, -735, 72, 18], [-420, 290, 50, 12], [-520, -745, 62, 16], [400, -520, 44, 10]], rocks: 230, stacks: 52 },
  teeth: { name: 'The Teeth', text: 'Few beaches, lots of jagged sea stacks. One wrong turn and your bow is gone.', seed: 29, size: 1600,
    isl: [[0, 0, 46, 24], [210, -190, 48, 16], [-220, 180, 52, 18], [-150, -240, 36, 10], [200, 220, 34, 9], [-520, 50, 100, 58], [490, -480, 108, 62], [430, 470, 84, 40], [-430, -520, 90, 46], [20, 560, 72, 34], [80, -590, 76, 36], [620, 30, 70, 38], [-590, 480, 82, 40], [-660, -280, 50, 18], [-250, 640, 40, 14], [650, 660, 54, 22]], rocks: 330, stacks: 210 },
  atoll: { name: 'Twin Atolls', text: 'Ring-shaped reefs with calm lagoons, and a volcano out to the east. Fight for the gaps.', seed: 47, size: 1800,
    isl: [...ring(-175, -40, 135, 8, 0.2, 40, 9), ...ring(190, 60, 120, 7, 0.7, 38, 8), [-175, -40, 26, 12], [0, 280, 42, 12], [20, -290, 44, 14],
      [590, -30, 135, 70], ...ring(-530, 500, 160, 10, 0.1, 44, 10), [-530, 500, 30, 14], ...ring(480, 570, 130, 8, 0.4, 40, 9), ...ring(-570, -500, 150, 9, 0.9, 42, 9), [-570, -500, 34, 16], ...ring(420, -560, 140, 8, 1.3, 42, 10), [0, 650, 80, 30], [-40, -680, 84, 32], [-640, 20, 70, 22], [770, 350, 48, 12], [760, -380, 52, 14]], rocks: 250, stacks: 44 },
};
function ring(cx, cz, R, n, ph, r, h) { const o = []; for (let i = 0; i < n; i++) { if (i === 2 || i === 5) continue; const a = ph + i / n * Math.PI * 2; o.push([cx + Math.sin(a) * R, cz + Math.cos(a) * R, r, h]); } return o; }

const ROCKS = 6; // different rock shapes
const rockR = (v, x, y, z) => { // radius in direction (x,y,z)
  const a = noise3(x * 1.6 + v * 9.1 + 20, y * 1.6 + 20, z * 1.6 + 20), b = noise3(x * 3.7 + v * 5 + 50, y * 3.7 + 50, z * 3.7 + 50), c = noise3(x * 9 + v * 3 + 90, y * 9 + 90, z * 9 + 90);
  return 0.62 + a * 0.5 + Math.abs(b - 0.5) * 0.42 + c * 0.07;
};

export class World {
  constructor(scene, id) {
    const M = this.map = MAPS[id] || MAPS.cays; this.id = MAPS[id] ? id : 'cays'; this.scene = scene; this.size = M.size;
    this.group = new THREE.Group(); scene.add(this.group);
    const N = this.N = Math.round(M.size / 2.5) + 1; this.cell = M.size / (N - 1); this.H = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.H[j * N + i] = this.gen(i * this.cell - M.size / 2, j * this.cell - M.size / 2);
    this.swaps = []; this.mats = []; this.rocks = []; this.grid = new Map(); this.solids = [];
    this.placeRocks(); this.buildGround(); this.buildRocks(); this.buildPlants(); this.buildPlaces();
    this.findSpawns(); this.group.updateMatrixWorld(true); this.group.updateMatrixWorld = () => {}; // nothing here moves
  }
  gen(x, z) {
    const S = this.map.seed; let h = -17 + fbm(x * 0.012 + S, z * 0.012, 3) * 5;
    for (const [ix, iz, r, H] of this.map.isl) {
      const dx = x - ix, dz = z - iz, d0 = Math.hypot(dx, dz); if (d0 > r * 2.2) continue;
      const a = Math.atan2(dx, dz), w = 0.72 + 0.62 * noise3(Math.sin(a) * 1.3 + ix + 9, Math.cos(a) * 1.3 + iz + 9, S) + 0.16 * (fbm(x * 0.05, z * 0.05, 3, S) - 0.5);
      const t = 1 - d0 / (r * w);
      let k;
      if (t < 0) k = t * 24 - t * t * 2;
      else { const hill = smooth(0.13, 0.95, t); k = Math.min(t * 13, 1.3 + t * 2) + H * hill * (0.45 + 1.0 * fbm(x * 0.03 + 5, z * 0.03 + S, 4)) + hill * Math.max(0, fbm(x * 0.07, z * 0.07 + 40, 3) - 0.42) * H * 0.9; }
      h = Math.max(h, k);
    }
    return h;
  }
  height(x, z) {
    const N = this.N, u = (x + this.size / 2) / this.cell, v = (z + this.size / 2) / this.cell;
    if (!(u > 0 && v > 0 && u < N - 1 && v < N - 1)) return -17;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * N + i, H = this.H;
    return (H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[o + N] * (1 - a) + H[o + N + 1] * a) * b;
  }
  normal(x, z, o = [0, 0, 0]) { const e = 1.2, a = this.height(x - e, z) - this.height(x + e, z), b = this.height(x, z - e) - this.height(x, z + e), l = Math.hypot(a, 2 * e, b); o[0] = a / l; o[1] = 2 * e / l; o[2] = b / l; return o; }

  // ---------- rocks ----------
  addRock(x, z, rx, ry, rz, yaw, v, y) {
    const r = { x, y, z, rx, ry, rz, c: Math.cos(yaw), s: Math.sin(yaw), yaw, v, R: Math.max(rx, ry, rz) * 1.3 }; this.rocks.push(r);
    const g = 20, a = Math.floor((x - r.R) / g), b = Math.floor((x + r.R) / g), c = Math.floor((z - r.R) / g), d = Math.floor((z + r.R) / g);
    for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const k = i * 1000 + j; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(r); }
  }
  rocksAt(x, z) { return this.grid.get(Math.floor(x / 20) * 1000 + Math.floor(z / 20)); }
  // how deep is a point inside a rock? returns depth (m) and writes the outward normal, or 0
  rockHit(p, n) {
    const L = this.rocksAt(p[0], p[2]); if (!L) return 0;
    let best = 0;
    for (const r of L) {
      const dx = p[0] - r.x, dy = p[1] - r.y, dz = p[2] - r.z; if (dx * dx + dy * dy + dz * dz > r.R * r.R) continue;
      const F = (a, b, c) => { const l = Math.sqrt(a * a + b * b + c * c) || 1e-6; return l - rockR(r.v, a / l, b / l, c / l); };
      const a = (dx * r.c - dz * r.s) / r.rx, b = dy / r.ry, c = (dx * r.s + dz * r.c) / r.rz, f = F(a, b, c); if (f >= 0) continue;
      const e = 0.04; let gx = (F(a + e, b, c) - f) / e / r.rx, gy = (F(a, b + e, c) - f) / e / r.ry, gz = (F(a, b, c + e) - f) / e / r.rz;
      const l = Math.hypot(gx, gy, gz) || 1, dep = -f / l; if (dep <= best) continue;
      best = dep; gx /= l; gy /= l; gz /= l; n[0] = gx * r.c + gz * r.s; n[1] = gy; n[2] = -gx * r.s + gz * r.c;
    }
    return best;
  }
  placeRocks() {
    const M = this.map, R = rng(M.seed * 77), S = M.size / 2 - 40; let n = 0, t = 0;
    while (n < M.rocks && t++ < 9000) { // boulders and reefs near the shores
      const x = (R() * 2 - 1) * S, z = (R() * 2 - 1) * S, h = this.height(x, z); if (h < -7 || h > 1.5) continue;
      const k = 1 + R() * 2; for (let i = 0; i < k; i++) { const a = x + (R() - 0.5) * 9, b = z + (R() - 0.5) * 9, hh = this.height(a, b), r = 1.5 + R() * 2.8, top = R() < 0.35 ? -0.35 : 0.4 + R() * 2; this.addRock(a, b, r * (0.8 + R() * 0.5), Math.max(r * 0.8, (top - hh) * 0.95), r * (0.8 + R() * 0.5), R() * 7, (R() * ROCKS) | 0, hh); }
      n++;
    }
    n = t = 0;
    while (n < M.stacks && t++ < 9000) { // tall sea stacks standing in deep water
      const x = (R() * 2 - 1) * S, z = (R() * 2 - 1) * S, h = this.height(x, z); if (h > -4) continue;
      const r = 3.5 + R() * 5, top = 4 + R() * 13; this.addRock(x, z, r, (top - h) / 1.05, r * (0.7 + R() * 0.5), R() * 7, (R() * ROCKS) | 0, h);
      for (let i = 0; i < 3; i++) { const a = R() * 7, d = r * (1.1 + R() * 0.7), q = 1.4 + R() * 2.2; this.addRock(x + Math.sin(a) * d, z + Math.cos(a) * d, q, (R() * 2.4 - h) / 1.05, q, R() * 7, (R() * ROCKS) | 0, h); }
      n++;
    }
  }
  buildRocks() {
    this.lods = []; this.bushes = []; this.palmLods = []; this.bushLods = [];
    const tex = this.noiseTex(), mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.93, envMapIntensity: 0.4 });
    this.triplanar(mat, tex, 0.22, true);
    for (let v = 0; v < ROCKS; v++) {
      const L = this.rocks.filter(r => r.v === v); if (!L.length) continue;
      const shape = det => { const g = new THREE.IcosahedronGeometry(1, det), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y, z), r = rockR(v, x / l, y / l, z / l); P.setXYZ(i, x / l * r, y / l * r, z / l * r); } g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(P.count * 3).fill(1), 3)); return g; }; // faceted on purpose: the triangles are not shared
      const near = shape(9); this.swaps.push({ geo: near, make: () => shape(20) }); const mid = shape(4), far = shape(2), tiles = new Map(); for (const r of L) { const k = Math.floor(r.x / 90) + ',' + Math.floor(r.z / 90); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(r); }
      const o = new THREE.Object3D(), c = new THREE.Color();
      for (const T of tiles.values()) {
        const cx = T.reduce((a, r) => a + r.x, 0) / T.length, cz = T.reduce((a, r) => a + r.z, 0) / T.length, lod = new THREE.LOD(); lod.position.set(cx, 0, cz); lod.updateMatrixWorld();
        [near, mid, far].forEach((g, n) => { const m = new THREE.InstancedMesh(g, mat, T.length); T.forEach((r, i) => { o.position.set(r.x - cx, r.y, r.z - cz); o.rotation.set(0, r.yaw, 0); o.scale.set(r.rx, r.ry, r.rz); o.updateMatrix(); m.setMatrixAt(i, o.matrix); c.setHSL(0.08 + noise3(r.x, 1, r.z) * 0.04, 0.16, 0.17 + noise3(r.z, 5, r.x) * 0.11); m.setColorAt(i, c); }); m.castShadow = n < 2; m.receiveShadow = n < 2; m.computeBoundingSphere(); lod.addLevel(m, [0, 75, 190][n]); }); if (T.every(r => r.y + r.ry < 3.2)) lod.addLevel(new THREE.Object3D(), 400); this.lods.push(lod); this.group.add(lod);
      }
    }
  }
  // k: how far detail reaches, plants: share of the bushes
  setDetail(k, plants, ex) { const kp = ex > 1 ? Math.min(k, 1.5) : ex ? Math.min(k, 0.75) : k; if (ex === 1) k = Math.min(k, 1.4); for (const l of this.lods) { l.levels[1].distance = 75 * k; l.levels[2].distance = 190 * k; if (l.levels[3]) l.levels[3].distance = 400 * Math.max(0.6, k); } for (const l of this.bushLods) l.levels[1].distance = 340 * Math.max(0.6, kp); for (const l of this.palmLods) l.levels[1].distance = 130 * kp; for (const m of this.bushes) { m.count = Math.round(m.total * plants); m.visible = m.count > 0; } }
  // grass, real leaves, finer rocks, rougher ground
  setExtra(on, hmap) {
    const lvl = +on; on = !!on; if (lvl && this.grass && this.glvl !== lvl) { this.group.remove(this.grass.group); this.grass.dispose(); this.grass = null; } if (on && !this.grass) { this.glvl = lvl; this.grass = new Grass(this, hmap, lvl); this.group.add(this.grass.group); } if (this.grass) this.grass.group.visible = on;
    if (on === !!this.ex) return; this.ex = on; for (const m of this.mats) { m.defines ||= {}; if (on) m.defines.EXTRA = ''; else delete m.defines.EXTRA; m.needsUpdate = true; }
    for (const s of this.swaps) { if (on) s.hi ||= s.make(); const a = on ? s.geo : s.hi, b = on ? s.hi : s.geo; this.group.traverse(o => { if (o.isMesh && o.geometry === a) { o.geometry = b; if (o.isInstancedMesh) o.computeBoundingSphere(); if (s.leaf) o.castShadow = on; } }); }
  }
  noiseTex() {
    if (this._nt) return this._nt; const n = 256, d = new Uint8Array(n * n * 4);
    const per = (x, y, f) => { const a = x / n * Math.PI * 2, b = y / n * Math.PI * 2; return noise3(Math.cos(a) * f + 50, Math.sin(a) * f + Math.cos(b) * f + 50, Math.sin(b) * f + 50); };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = per(i, j, 4) * 0.4 + per(i, j, 11) * 0.3 + per(i, j, 26) * 0.2 + Math.random() * 0.1, o = (j * n + i) * 4; d[o] = d[o + 1] = d[o + 2] = v * 255; d[o + 3] = 255; }
    const t = this._nt = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
  }
  // world-space grain and a dark wet band at the waterline
  triplanar(mat, tex, sc, rock) {
    this.mats.push(mat); mat.customProgramCacheKey = () => 'tri' + sc;
    mat.onBeforeCompile = s => {
      s.uniforms.uN = { value: tex }; s.uniforms.uWT = WT;
      s.vertexShader = 'varying vec3 vW; varying vec3 vWN;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 iM = modelMatrix;
        #ifdef USE_INSTANCING
          iM = modelMatrix * instanceMatrix;
        #endif
        vW = (iM * vec4(position, 1.0)).xyz; vWN = normalize(mat3(iM) * normal);`);
      s.fragmentShader = 'varying vec3 vW; varying vec3 vWN; uniform sampler2D uN; uniform float uWT;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tw = pow(abs(normalize(vWN)), vec3(3.0)); tw /= tw.x + tw.y + tw.z;
        float tg = dot(tw, vec3(texture2D(uN, vW.zy * ${sc}).r, texture2D(uN, vW.xz * ${sc}).r, texture2D(uN, vW.xy * ${sc}).r));
        float tl = dot(tw, vec3(texture2D(uN, vW.zy * ${sc * 0.13}).r, texture2D(uN, vW.xz * ${sc * 0.13}).r, texture2D(uN, vW.xy * ${sc * 0.13}).r));
        diffuseColor.rgb *= 0.55 + tg * 0.75 + (tl - 0.5) * 0.5;
        float wet = smoothstep(0.9, 0.1, vW.y + (tg - 0.5) * 0.7); diffuseColor.rgb *= 1.0 - wet * 0.45;
        #ifdef EXTRA
        float xd = distance(cameraPosition, vW), xk = exp(-xd * 0.03), tf = dot(tw, vec3(texture2D(uN, vW.zy * ${rock ? '1.3' : '1.7'}).r, texture2D(uN, vW.xz * ${rock ? '1.3' : '1.7'}).r, texture2D(uN, vW.xy * ${rock ? '1.3' : '1.7'}).r)), tv = dot(tw, vec3(texture2D(uN, vW.zy * 7.0).r, texture2D(uN, vW.xz * 7.0).r, texture2D(uN, vW.xy * 7.0).r));
        diffuseColor.rgb *= 1.0 + ((tf - 0.5) * 0.7 + (tv - 0.5) * 0.5 * xk) * ${rock ? '1.0' : '0.75'};
        ${rock ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.03) * (0.6 + tf), smoothstep(0.75, 0.2, vW.y) * smoothstep(-0.9, 0.0, vW.y) * smoothstep(0.4, 0.6, tg) * 0.8); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.24) * (0.6 + tf * 0.8), smoothstep(0.55, 0.64, tl * 0.6 + tf * 0.45) * smoothstep(1.2, 2.5, vW.y) * 0.5);' : ''}
        { // light focused by the waves, crawling over the bottom
          vec2 cp = vW.xz * 0.085; float ca = texture2D(uN, cp + uWT * vec2(0.011, 0.007)).r, cb = texture2D(uN, cp * 1.37 - uWT * vec2(0.009, 0.013)).r, cc = texture2D(uN, cp * 2.3 + uWT * vec2(-0.014, 0.01)).r; float cau = pow(clamp(1.0 - abs(ca - cb) * 5.5, 0.0, 1.0), 4.0) + 0.5 * pow(clamp(1.0 - abs(cb - cc) * 5.5, 0.0, 1.0), 5.0);
          diffuseColor.rgb *= 1.0 + cau * 1.5 * smoothstep(0.1, -0.5, vW.y) * smoothstep(-9.0, -1.0, vW.y); }
        #endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef EXTRA
        { float gz = ${rock ? '0.0' : 'smoothstep(0.0, 0.06, vColor.g - vColor.r)'}, hh = (1.0 - gz * 0.85) * smoothstep(-1.2, 0.2, vW.y) * (tg * ${rock ? '0.3' : '0.05'} + tf * ${rock ? '0.09' : '0.013'} + tv * ${rock ? '0.018' : '0.004'} * xk) * exp(-xd * 0.012)${rock ? '' : ' + sin(vW.x * 9.0 + vW.z * 4.0 + tl * 26.0) * 0.012 * xk * smoothstep(2.2, 1.0, vW.y)'}; vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition), r1 = cross(dpy, normal), r2 = cross(normal, dpx); float dt = dot(dpx, r1); normal = normalize(abs(dt) * normal - sign(dt) * (dFdx(hh) * r1 + dFdy(hh) * r2)); }
        #endif`);
    };
  }
  // leaves move in the wind (extra detail only)
  wind(mat, k) { this.mats.push(mat); mat.onBeforeCompile = s => { s.uniforms.uWT = WT; s.vertexShader = 'uniform float uWT;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #if defined(EXTRA) && defined(USE_INSTANCING)
        { vec2 o = instanceMatrix[3].xz + modelMatrix[3].xz; float r = length(position.xz - vec2(${k > 0.1 ? '1.3' : '0.0'}, 0.0)), g = sin(dot(o, vec2(0.05, 0.07)) - uWT * 1.3) * 0.5 + 0.5; transformed.y += (sin(uWT * 2.3 + o.x + position.x * 1.7) + sin(uWT * 3.7 + o.y + position.z * 2.3) * 0.5) * r * r * 0.05 * ${k} * (0.5 + g); transformed.xz += vec2(0.7, 0.5) * (g - 0.3 + 0.2 * sin(uWT * 5.0 + position.z * 4.0 + o.x)) * ${k} * (0.4 + r * 0.3); }
        #endif`); s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #ifdef EXTRA
        normal *= faceDirection; diffuseColor.rgb *= 0.86 + 0.14 * faceDirection;
        #endif`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef EXTRA
        material.specularColor *= 0.35; material.specularF90 = 0.12;
        #endif`); }; mat.customProgramCacheKey = () => 'wind' + k; }
  // ---------- ground ----------
  buildGround() {
    const { N, H, cell, size } = this, mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, envMapIntensity: 0.35 }); this.triplanar(mat, this.noiseTex(), 0.16);
    const sand = new THREE.Color(0xd9c48f), wet = new THREE.Color(0x9d8a62), grass = new THREE.Color(0x5c7a33), dry = new THREE.Color(0x8b8a48), rock = new THREE.Color(0x7c766b), deep = new THREE.Color(0x3d5a55), c = new THREE.Color();
    const T = 40, gc = this.gc = new Uint8Array(N * N * 4), gn = [0, 0, 0];
    const tint = (x, y, z, n) => { const k = fbm(x * 0.04, z * 0.04, 3, 3), g = smooth(1.5, 2.8, y + (k - 0.5) * 3), r = smooth(0.86, 0.7, n[1]) * smooth(1, 3, y); c.copy(wet).lerp(sand, smooth(0.1, 1.0, y)).lerp(deep, smooth(-1, -9, y)).lerp(k > 0.5 ? grass : dry, g * 0.95).lerp(grass, smooth(1.8, 5, y) * 0.5).lerp(rock, r); return g * (1 - r); };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const y = H[j * N + i], o = (j * N + i) * 4; if (y < 0.5) continue; const x = i * cell - size / 2, z = j * cell - size / 2; this.normal(x, z, gn); const a = tint(x, y, z, gn); gc[o] = Math.sqrt(c.r) * 255; gc[o + 1] = Math.sqrt(c.g) * 255; gc[o + 2] = Math.sqrt(c.b) * 255; gc[o + 3] = a * 255; }
    for (let cj = 0; cj < N - 1; cj += T) for (let ci = 0; ci < N - 1; ci += T) {
      const w = Math.min(T, N - 1 - ci), h = Math.min(T, N - 1 - cj); let top = -99;
      const P = [], C = [], Nn = [], I = [], n = [0, 0, 0];
      for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
        const x = (ci + i) * cell - size / 2, z = (cj + j) * cell - size / 2, y = H[(cj + j) * N + ci + i]; top = Math.max(top, y); P.push(x, y, z); this.normal(x, z, n); Nn.push(...n);
        tint(x, y, z, n);
        C.push(c.r, c.g, c.b);
      }
      if (top < -14.5) continue; // nothing to see down there
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = j * (w + 1) + i, b = a + 1, d = a + w + 1; I.push(a, d, b, b, d, d + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.castShadow = top > 4; this.group.add(m);
    }
  }
  buildPlants() {
    const R = rng(this.map.seed * 5), palms = [], bush = [], S = this.size / 2 - 5;
    const nP = 1500, nB = 3400; for (let t = 0; t < 170000 && (palms.length < nP || bush.length < nB); t++) {
      const x = (R() * 2 - 1) * S, z = (R() * 2 - 1) * S, h = this.height(x, z); if (h < 1.3) continue; const n = this.normal(x, z); if (n[1] < 0.8 || this.rockHit([x, h + 0.3, z], [0, 0, 0])) continue;
      const k = fbm(x * 0.06, z * 0.06, 2, 8);
      if (palms.length < nP && k > 0.36 && R() < (h < 4 ? 0.7 : 0.35)) palms.push([x, h, z, 0.8 + R() * 0.6, R() * 7, (R() - 0.5) * 0.3]); else if (bush.length < nB && h > 1.8) bush.push([x, h, z, 0.5 + R() * 1.1, R() * 7, 0]);
    }
    this.palms = palms;
    const col = (g, f) => { const P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color(); for (let i = 0; i < P.count; i++) { f(c, P.getX(i), P.getY(i), P.getZ(i)); C.set([c.r, c.g, c.b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); return g; };
    // a leaning trunk with rings and drooping fronds made of leaflets
    const trunk = new THREE.CylinderGeometry(0.13, 0.24, 7, 8, 14, true); { const P = trunk.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 3.5, b = 1 + 0.12 * ((Math.round(y * 2) % 2) ? 1 : 0); P.setXYZ(i, P.getX(i) * b + (y / 7) ** 2 * 1.3, y, P.getZ(i) * b); } }
    col(trunk, (c, x, y) => c.setHSL(0.09, 0.22, 0.36 + (Math.round(y * 2) % 2) * 0.06));
    const V = [], I = [], C = [];
    for (let f = 0; f < 13; f++) {
      const a = f / 13 * Math.PI * 2 + (f % 2) * 0.2, up = 0.35 + (f % 3) * 0.28, L = 2.9 + (f % 4) * 0.22; const pt = s => { const r = s * L; return [1.3 + Math.sin(a) * r, 7 + up * r - 0.36 * r * r * (1 + up * 0.3), Math.cos(a) * r]; };
      for (let s = 1; s < 15; s++) { const p = pt(s / 15), q = pt((s + 0.8) / 15), w = 0.85 * Math.sin(Math.PI * Math.min(1, s / 15 * 0.9 + 0.12));
        for (const sd of [-1, 1]) { const o = V.length / 3; const tx = p[0] + Math.cos(a) * w * sd + Math.sin(a) * 0.35, tz = p[2] - Math.sin(a) * w * sd + Math.cos(a) * 0.35; V.push(...p, ...q, tx, p[1] - w * 0.42, tz); I.push(o, o + 1, o + 2); const g = 0.20 + s / 15 * 0.12 + (f % 3) * 0.03; for (let e = 0; e < 3; e++) { const cc = new THREE.Color().setHSL(0.25, 0.5, g + (e === 2 ? 0.05 : 0)); C.push(cc.r, cc.g, cc.b); } } }
    }
    const fr = new THREE.BufferGeometry(); fr.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); fr.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); fr.setIndex(I); fr.computeVertexNormals();
    { const n = fr.attributes.normal; for (let i = 0; i < n.count; i++) { n.setXYZ(i, n.getX(i) * 0.4, Math.abs(n.getY(i)) + 0.5, n.getZ(i) * 0.4); } fr.normalizeNormals(); }
    const tm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, envMapIntensity: 0.4 }), lm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.4 }); this.wind(lm, 0.35); const bm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.4 }); this.wind(bm, 0.05); this.swaps.push({ geo: fr, make: () => palmCrown() }, { geo: trunk, make: palmTrunk });
    const ub = new THREE.IcosahedronGeometry(0.8, 2); { const P = ub.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), r = 0.7 + noise3(x * 4 + 9, y * 4 + 9, z * 4 + 9) * 0.8; P.setXYZ(i, x * r, Math.max(-0.2, y * r * 0.8 + 0.3), z * r); } ub.computeVertexNormals(); } col(ub, (c, x, y) => c.setHSL(0.26, 0.42, 0.16 + y * 0.12));
    // split into tiles so far islands can be skipped
    const inst = (geo, mat, list, shadow, low) => {
      const tiles = new Map(), T = low ? 90 : 130; for (const p of list) { const k = Math.floor(p[0] / T) + ',' + Math.floor(p[2] / T); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(p); }
      const o = new THREE.Object3D(); for (const L of tiles.values()) {
        const cx = L.reduce((a, p) => a + p[0], 0) / L.length, cz = L.reduce((a, p) => a + p[2], 0) / L.length, make = (g, sh) => { const m = new THREE.InstancedMesh(g, mat, L.length); L.forEach((p, i) => { o.position.set(p[0] - cx, p[1] - 0.1, p[2] - cz); o.rotation.set(p[5], p[4], p[5] * 0.6); o.scale.setScalar(p[3]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); m.castShadow = sh; m.receiveShadow = sh; m.computeBoundingSphere(); return m; };
        if (low) { const l = new THREE.LOD(); l.position.set(cx, 0, cz); l.addLevel(make(geo, shadow), 0); l.addLevel(make(low, false), 130); this.palmLods.push(l); this.group.add(l); } else { const m = make(geo, shadow), l = new THREE.LOD(); m.total = L.length; this.bushes.push(m); l.position.set(cx, 0, cz); l.addLevel(m, 0); l.addLevel(new THREE.Object3D(), 340); this.bushLods.push(l); this.group.add(l); }
      }
    };
    const trunk2 = new THREE.CylinderGeometry(0.13, 0.24, 7, 4, 3, true); { const P = trunk2.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i) + 3.5; P.setXYZ(i, P.getX(i) + (y / 7) ** 2 * 1.3, y, P.getZ(i)); } col(trunk2, c => c.setHSL(0.09, 0.22, 0.39)); }
    const fr2 = new THREE.BufferGeometry(); { const p2 = [], c2 = [], n2 = [], a = fr.attributes; for (let t = 0; t < I.length; t += 3) { if ((t / 3 >> 1) % 2) continue; const e = [0, 1, 2].map(k => [a.position.getX(I[t + k]), a.position.getY(I[t + k]), a.position.getZ(I[t + k])]); for (let q = 0; q < 3; q++) e[1][q] += (e[1][q] - e[0][q]) * 0.9; e.forEach((v, k) => { p2.push(...v); c2.push(a.color.getX(I[t + k]), a.color.getY(I[t + k]), a.color.getZ(I[t + k])); n2.push(a.normal.getX(I[t + k]), a.normal.getY(I[t + k]), a.normal.getZ(I[t + k])); }); } fr2.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3)); fr2.setAttribute('color', new THREE.Float32BufferAttribute(c2, 3)); fr2.setAttribute('normal', new THREE.Float32BufferAttribute(n2, 3)); }
    this.swaps.push({ geo: fr2, make: () => palmCrown(17, 13) }); inst(trunk, tm, palms, true, trunk2); inst(fr, lm, palms, true, fr2); inst(ub, bm, bush, false); this.swaps.push({ geo: ub, make: leafBush, leaf: true });
    for (const p of palms) this.solids.push({ x: p[0], z: p[2], r: 0.28, y0: p[1] - 1, y1: p[1] + 6 });
  }
  buildPlaces() {
    const M = this.map, std = (c, r = 0.85, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, envMapIntensity: 0.5 });
    // lighthouse on the highest point of the first island
    let bx = 0, bz = 0, bh = -9; const [ix, iz, ir] = M.isl[0];
    for (let a = -ir; a < ir; a += 3) for (let b = -ir; b < ir; b += 3) { const h = this.height(ix + a, iz + b); if (h > bh) { bh = h; bx = ix + a; bz = iz + b; } }
    const L = new THREE.Group(), white = std(0xf1ede2), red = std(0xb8352a), dark = std(0x2b2f33, 0.5, 0.5);
    for (let i = 0; i < 5; i++) { const r0 = 2.6 - i * 0.28, m = new THREE.Mesh(new THREE.CylinderGeometry(r0 - 0.28, r0, 3.4, 24), i % 2 ? red : white); m.position.y = 1.7 + i * 3.4; L.add(m); }
    const gal = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.7, 0.3, 24), dark); gal.position.y = 17.1; const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.8, 16), new THREE.MeshStandardMaterial({ color: 0xfff3c0, emissive: 0xffe08a, emissiveIntensity: 1.6 })); lamp.position.y = 18.1; const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.3, 24), red); roof.position.y = 19.6; L.add(gal, lamp, roof);
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), dark); p.position.set(Math.sin(a) * 1.8, 17.6, Math.cos(a) * 1.8); L.add(p); }
    L.position.set(bx, bh - 0.8, bz); L.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.group.add(L); this.solids.push({ x: bx, z: bz, r: 2.7, y0: bh - 2, y1: bh + 20 });
    // piers and huts where the beach is gentle
    const R = rng(M.seed * 3), wood = std(0x8a6b47), wood2 = std(0x6b5136), thatch = std(0xa98d52), box = (w, h, d) => new THREE.BoxGeometry(w, h, d); this.piers = [];
    for (let k = 0; k < Math.min(13, M.isl.length - 1); k++) {
      const [x0, z0, r] = M.isl[k + (M.isl.length > 5 ? 1 : 0)] || M.isl[k]; let a = R() * 7, d = 0; for (let t = 0; t < 12; t++, a += 0.55) { for (d = 0; d < r * 1.9 && this.height(x0 + Math.sin(a) * d, z0 + Math.cos(a) * d) > 0.8; d += 1); if (d > 6 && this.height(x0 + Math.sin(a) * (d + 18), z0 + Math.cos(a) * (d + 18)) < -2.2) break; }
      if (d < 6) continue; const sx = Math.sin(a), sz = Math.cos(a), px = x0 + sx * d, pz = z0 + sz * d, len = 20, g1 = [], g2 = [];
      for (let i = 0; i < len * 2; i++) { const g = box(2.4, 0.1, 0.42); g.translate((R() - 0.5) * 0.12, 1.55, i * 0.5 - 1); g1.push(g); }
      for (let i = 0; i <= len; i += 4) for (const s of [-1.1, 1.1]) { const g = new THREE.CylinderGeometry(0.16, 0.19, 8, 8); g.translate(s, -1.7 + 0.2, i - 0.5); g2.push(g); }
      const G = new THREE.Group(), A = new THREE.Mesh(mergeGeometries(g1), wood), B = new THREE.Mesh(mergeGeometries(g2), wood2); G.add(A, B); G.position.set(px, 0, pz); G.rotation.y = a; G.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.group.add(G);
      this.piers.push({ x: px, z: pz, s: sx, c: sz, len, w: 1.2, y: 1.6 });
      for (let i = 0; i <= len; i += 2) for (const s of [-1.1, 1.1]) this.solids.push({ x: px + sz * s + sx * (i - 0.5), z: pz - sx * s + sz * (i - 0.5), r: 0.24, y0: -20, y1: 1.6 });
      for (let h = 0; h < 2; h++) { // huts a little inland
        const q = d - 7 - h * 2, b = a + (h ? -0.3 : 0.3), hx = x0 + Math.sin(b) * q, hz = z0 + Math.cos(b) * q, hy = this.height(hx, hz); if (q < 3 || hy < 1 || this.normal(hx, hz)[1] < 0.9) continue;
        const H = new THREE.Group(), w = new THREE.Mesh(box(4.2, 2.6, 3.4), wood), r2 = new THREE.Mesh(new THREE.ConeGeometry(3.7, 2.2, 4), thatch), dr = new THREE.Mesh(box(0.95, 1.9, 0.08), wood2); w.position.y = 1.4; r2.position.y = 3.7; r2.rotation.y = Math.PI / 4; dr.position.set(0, 1.1, 1.72); H.add(w, r2, dr); H.position.set(hx, hy - 0.25, hz); H.rotation.y = a; H.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.group.add(H); this.solids.push({ x: hx, z: hz, r: 2.2, y0: hy - 1, y1: hy + 3.5 });
      }
    }
  }
  // walkable pier height at a point, or null
  pier(x, z) { for (const p of this.piers) { const dx = x - p.x, dz = z - p.z, l = dx * p.s + dz * p.c, w = dx * p.c - dz * p.s; if (l > -1.3 && l < p.len - 0.8 && Math.abs(w) < p.w) return p.y; } return null; }
  solidHit(x, y, z, r, n) { let best = 0; for (const s of this.solidsNear(x, z)) { if (y < s.y0 || y > s.y1) continue; const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz), p = s.r + r - d; if (p > best) { best = p; n[0] = dx / (d || 1); n[1] = 0; n[2] = dz / (d || 1); } } return best; }
  solidsNear(x, z) {
    if (!this.sg) { this.sg = new Map(); for (const s of this.solids) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = (Math.floor(s.x / 10) + i) * 1000 + Math.floor(s.z / 10) + j; if (!this.sg.has(k)) this.sg.set(k, []); this.sg.get(k).push(s); } }
    return this.sg.get(Math.floor(x / 10) * 1000 + Math.floor(z / 10)) || [];
  }
  clear(x, z, r) { if (this.height(x, z) > -5) return false; for (let a = 0; a < 6.28; a += 0.78) if (this.height(x + Math.sin(a) * r, z + Math.cos(a) * r) > -3) return false; for (let i = Math.floor((x - r) / 20); i <= Math.floor((x + r) / 20); i++) for (let j = Math.floor((z - r) / 20); j <= Math.floor((z + r) / 20); j++) for (const k of this.grid.get(i * 1000 + j) || []) if (Math.hypot(k.x - x, k.z - z) < k.R + r) return false; return true; }
  findSpawns() {
    this.ring = []; const S = this.size / 2 - 70, M = Math.min(S, 470);
    for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; for (let d = M; d > 60; d -= 8) { const x = Math.sin(a) * d, z = Math.cos(a) * d; if (this.clear(x, z, 14)) { this.ring.push({ x, z, yaw: a + Math.PI }); break; } } }
    this.spawns = this.ring.slice(); { const R = rng(this.map.seed * 19); for (let t = 0; t < 6000 && this.spawns.length < 90; t++) { const x = (R() * 2 - 1) * S, z = (R() * 2 - 1) * S; if (this.spawns.every(c => (c.x - x) ** 2 + (c.z - z) ** 2 > 12000) && this.clear(x, z, 14)) this.spawns.push({ x, z, yaw: Math.atan2(-x, -z) }); } } // ring: the old places near the middle, then the rest of the sea
    this.crates = []; const R = rng(this.map.seed * 13); for (let t = 0; t < 4000 && this.crates.length < 34; t++) { const x = (R() * 2 - 1) * S, z = (R() * 2 - 1) * S; if (this.clear(x, z, 8) && this.crates.every(c => Math.hypot(c.x - x, c.z - z) > 130)) this.crates.push({ x, z }); }
  }
  // first thing a ray meets: { t, kind, n } or null. d must be a unit vector
  ray(o, d, max, sea) {
    const p = [0, 0, 0], n = [0, 0, 0]; let t = 0, w = null;
    while (t < max) {
      for (let k = 0; k < 3; k++) p[k] = o[k] + d[k] * t;
      const h = this.height(p[0], p[2]), gap = p[1] - h;
      if (gap < 0.02) return { t, kind: 'ground', n: this.normal(p[0], p[2]), water: w };
      if (this.rockHit(p, n)) return { t, kind: 'rock', n: n.slice(), water: w };
      if (this.solidHit(p[0], p[1], p[2], 0, n)) return { t, kind: 'wood', n: n.slice(), water: w };
      if (sea && w === null && p[1] < sea.height(p[0], p[2])) { w = t; return { t, kind: 'water', n: [0, 1, 0] }; }
      const near = this.rocksAt(p[0], p[2]) || gap < 8;
      t += near ? 0.45 : clamp(gap * 0.4, 0.6, 4);
      if (p[1] > 60 && d[1] > 0) return null;
    }
    return null;
  }
  dispose() { this.grass?.dispose(); for (const s of this.swaps) { s.geo.dispose(); s.hi?.dispose(); } this.scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); }); this._nt?.dispose(); }
}
