// Car body meshes that bend on the graphics card.
// Every vertex stores which lattice cell it sits in (aCell = base node + u,v,w); the vertex shader
// blends that cell's 8 nodes from a small per-car texture. The CPU only uploads the nodes, so the
// vertex data is shared by every car of the same type. Also builds cheaper index buffers for
// lower detail levels and shadows (same vertices, fewer triangles).
import * as THREE from 'three';
import { simplify } from './simplify.js';

const PARS = /* glsl */`
attribute vec4 aCell;
uniform highp sampler2D uNodes;
uniform ivec2 uDims;
vec4 dfBlend(int row) {
  int b = int(aCell.x + 0.5);
  vec3 t = aCell.yzw, s = 1.0 - t;
  #define DN(o) texelFetch(uNodes, ivec2(b + (o), row), 0)
  return ((DN(0) * s.x + DN(1) * t.x) * s.y + (DN(uDims.x) * s.x + DN(uDims.x + 1) * t.x) * t.y) * s.z
    + ((DN(uDims.y) * s.x + DN(uDims.y + 1) * t.x) * s.y + (DN(uDims.x + uDims.y) * s.x + DN(uDims.x + uDims.y + 1) * t.x) * t.y) * t.z;
}
`;

// cars with a real node structure: every vertex follows its 4 nearest nodes (turn, then move)
const BONE_PARS = /* glsl */`
attribute vec4 aBone;
attribute vec4 aBoneW;
uniform highp sampler2D uNodes;
vec3 dfTurn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 dfBone(vec3 v, float mv) {
  vec3 r = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    int b = int(aBone[i] + 0.5);
    r += aBoneW[i] * (dfTurn(texelFetch(uNodes, ivec2(b, 1), 0), v) + mv * texelFetch(uNodes, ivec2(b, 0), 0).xyz);
  }
  return r;
}
`;

// add the bending step to a material (call last: it wraps whatever onBeforeCompile is there)
export function deformMaterial(mat, uniforms, key = '') {
  const prev = mat.onBeforeCompile, bones = uniforms.bones;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    if (bones) {
      sh.vertexShader = BONE_PARS + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          objectNormal = normalize(dfBone(normal, 0.0) + 1e-9);`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed = dfBone(position, 1.0);`);
      return;
    }
    sh.vertexShader = PARS + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        if (aCell.x > -0.5) objectNormal = normalize(vec3(dot(dfBlend(1).xyz, normal), dot(dfBlend(2).xyz, normal), dot(dfBlend(3).xyz, normal)) + 1e-9);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aCell.x > -0.5) transformed = dfBlend(0).xyz;`);
  };
  mat.customProgramCacheKey = () => (bones ? 'bones|' : 'deform|') + key;
  return mat;
}

const CACHE = new WeakMap(); // pieces object -> Map(lattice key -> asset)
const LODS = new WeakMap();  // pieces object -> { chunks, levels: [[ids…], …] }
const ERR = [0.002, 0.006, 0.025]; // how far the surface may move (m): medium, low+far, shadow

// merge order of the panels and their material chunks (indices into the merged vertex buffer)
function chunkList(pieces) {
  const chunks = []; let vo = 0;
  Object.keys(pieces).forEach((name, si) => {
    const g = pieces[name], cnt = g.attributes.position.count, ix = g.index ? g.index.array : null;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: ix ? ix.length : cnt, materialIndex: 0 }];
    for (const gr of groups) {
      const ids = new Uint32Array(gr.count);
      for (let t = 0; t < gr.count; t++) ids[t] = vo + (ix ? ix[gr.start + t] : gr.start + t);
      chunks.push({ mat: gr.materialIndex, skin: si, ids });
    }
    vo += cnt;
  });
  return chunks.sort((a, b) => a.mat - b.mat || a.skin - b.skin);
}
// let the page breathe (a message, because timers are throttled in hidden pages)
const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
// Build the cheaper versions of an imported car ahead of time, without freezing the page.
export async function prepareDetail(pieces, onStatus = () => {}) {
  const names = Object.keys(pieces), cat = k => { const out = new Float32Array(names.reduce((s, n) => s + pieces[n].attributes[k].array.length, 0)); let o = 0; for (const n of names) { out.set(pieces[n].attributes[k].array, o); o += pieces[n].attributes[k].array.length; } return out; };
  const P = cat('position'), N = cat('normal'), chunks = chunkList(pieces), levels = ERR.map(() => []);
  let t0 = performance.now();
  for (let i = 0; i < chunks.length; i++) {
    let ids = chunks[i].ids;
    ERR.forEach((e, l) => { ids = simplify(P, N, ids, e, [0.985, 0.94, -2][l]); levels[l].push(ids); });
    if (performance.now() - t0 > 30) { onStatus(`Making lighter versions (${Math.round(i / chunks.length * 100)}%)…`); await breathe(); t0 = performance.now(); }
  }
  LODS.set(pieces, levels);
}

export const getDetail = pieces => LODS.get(pieces);
export const setDetail = (pieces, levels) => LODS.set(pieces, levels);

function bindVertex(skel, flex, P, v, C, W) {
  const N = skel.nodes, list = skel.flex[flex] || skel.flex[0], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
  const id = [-1, -1, -1, -1, -1], d = [1e9, 1e9, 1e9, 1e9, 1e9];
  for (const i of list) {
    const e = (N[i * 4] - x) ** 2 + (N[i * 4 + 1] - y) ** 2 + (N[i * 4 + 2] - z) ** 2;
    if (e >= d[4]) continue;
    let k = 4; while (k > 0 && d[k - 1] > e) { d[k] = d[k - 1]; id[k] = id[k - 1]; k--; }
    d[k] = e; id[k] = i;
  }
  const far = Math.sqrt(d[4] < 1e8 ? d[4] : Math.max(...d.filter(q => q < 1e8)) * 1.5) + 1e-4;
  let s = 0;
  for (let k = 0; k < 4; k++) { const w = id[k] < 0 ? 0 : Math.max(1e-4, 1 - Math.sqrt(d[k]) / far) ** 2; W[v * 4 + k] = w; C[v * 4 + k] = Math.max(0, id[k]); s += w; }
  for (let k = 0; k < 4; k++) W[v * 4 + k] /= s;
}

// Merge all body pieces into one vertex buffer with index buffers sorted by material.
// asset.levels[n] = { index, ranges: [{ mat, skin, start, count }] }; level 0 is full detail.
export function carAsset(pieces, body) {
  let m = CACHE.get(pieces);
  if (!m) CACHE.set(pieces, m = new Map());
  const skel = body.skel, key = skel ? 'bones' : [body.nx, body.ny, body.nz].join('x');
  if (m.has(key)) return m.get(key);

  const names = Object.keys(pieces);
  let nv = 0;
  const uv2 = names.some(n => pieces[n].attributes.auv2);
  for (const n of names) nv += pieces[n].attributes.position.count;
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), U2 = uv2 ? new Float32Array(nv * 2) : null, C = new Float32Array(nv * 4), W = skel ? new Float32Array(nv * 4) : null;
  const skins = [], chunks = chunkList(pieces);
  let vo = 0;
  names.forEach((name, si) => {
    const g = pieces[name], cnt = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, vo * 3);
    N.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, vo * 2);
    if (uv2) U2.set((g.attributes.auv2 || g.attributes.uv).array, vo * 2);
    if (skel) { // pick the nodes each vertex follows, among those the mod says its mesh hangs on
      const F = g.attributes.aflex?.array;
      for (let v = 0; v < cnt; v++) bindVertex(skel, F ? F[v] : -1, P, vo + v, C, W);
      skins.push({ name, vStart: vo, vCount: cnt, nodes: [], beams: [] });
      vo += cnt;
      return;
    }
    const nodeSet = new Set();
    for (let v = vo; v < vo + cnt; v++) {
      const [i, j, k, a, b, c] = body.cellCoords(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      const base = body.idx(i, j, k);
      C[v * 4] = base; C[v * 4 + 1] = a; C[v * 4 + 2] = b; C[v * 4 + 3] = c;
      for (let q = 0; q < 8; q++) {
        const w = (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? c : 1 - c);
        if (w > 0.15) nodeSet.add(base + (q & 1 ? 1 : 0) + (q & 2 ? body.nx : 0) + (q & 4 ? body.nx * body.ny : 0));
      }
    }
    const beams = [];
    for (let k = 0; k < body.nb; k++) if (nodeSet.has(body.ba[k]) && nodeSet.has(body.bb[k])) beams.push(k);
    skins.push({ name, vStart: vo, vCount: cnt, nodes: [...nodeSet], beams });
    vo += cnt;
  });

  const pack = list => {
    let n = 0; for (const c of list) n += c.ids.length;
    const arr = new Uint32Array(n), ranges = [];
    let o = 0;
    for (const c of list) { if (!c.ids.length) continue; arr.set(c.ids, o); ranges.push({ mat: c.mat, skin: c.skin, start: o, count: c.ids.length }); o += c.ids.length; }
    return { index: new THREE.BufferAttribute(arr, 1), ranges, tris: n / 3 };
  };
  const lod = LODS.get(pieces);
  const at = l => (lod ? chunks.map((c, i) => ({ ...c, ids: lod[l][i] })) : chunks);
  const levels = [pack(chunks)];
  levels.push(lod ? pack(at(0)) : levels[0], lod ? pack(at(1)) : levels[0]);
  // one-material index for the shadow pass, grouped by panel
  const shadow = skinMats => pack(at(2).filter(c => !skinMats.has(c.mat)).sort((a, b) => a.skin - b.skin).map(c => ({ ...c, mat: 0 })));

  const attrs = {
    position: new THREE.BufferAttribute(P, 3), normal: new THREE.BufferAttribute(N, 3),
    uv: new THREE.BufferAttribute(U, 2), [skel ? 'aBone' : 'aCell']: new THREE.BufferAttribute(C, 4),
  };
  if (skel) attrs.aBoneW = new THREE.BufferAttribute(W, 4);
  if (uv2) attrs.auv2 = new THREE.BufferAttribute(U2, 2);
  const asset = { attrs, levels, skins, shadow, shadowLevel: null, free: [], freeShadow: [] };
  m.set(key, asset);
  return asset;
}

// The visible body of one car: shared vertices, its own node texture, its own list of attached panels.
export class CarSkin {
  constructor(pieces, body, materials, glassIdx) {
    const a = this.asset = carAsset(pieces, body);
    this.body = body; this.level = 0;
    a.shadowLevel ||= a.shadow(glassIdx);
    const W = body.n, rows = body.skel ? 2 : 4;
    this.data = new Float32Array(W * rows * 4);
    this.tex = new THREE.DataTexture(this.data, W, rows, THREE.RGBAFormat, THREE.FloatType);
    this.uniforms = body.skel ? { uNodes: { value: this.tex } } : { uNodes: { value: this.tex }, uDims: { value: [body.nx, body.nx * body.ny] } };
    if (body.skel) Object.defineProperty(this.uniforms, 'bones', { value: true, enumerable: false });
    this.geo = a.free.pop() || this.makeGeo();
    this.sgeo = a.freeShadow.pop() || this.makeGeo();
    this.mesh = new THREE.Mesh(this.geo, materials);
    this.mesh.receiveShadow = true;
    this.shadowMesh = new THREE.Mesh(this.sgeo, [SHADOW_MAT()]);
    this.shadowMesh.castShadow = true;
    this.shadowMesh.customDepthMaterial = deformMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), this.uniforms, 'depth');
    this.shadowMesh.matrixAutoUpdate = true;
    this.attached = a.skins.map(() => true);
    this.rebuild();
  }
  makeGeo() {
    const g = new THREE.BufferGeometry();
    for (const [k, v] of Object.entries(this.asset.attrs)) g.setAttribute(k, v);
    const bb = (this.asset.bb ||= new THREE.Box3().setFromBufferAttribute(this.asset.attrs.position)).clone();
    g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
    g.boundingSphere.radius += 0.8; // room for a bent body
    return g;
  }
  setLevel(l) { l = Math.min(l, this.asset.levels.length - 1); if (l !== this.level) { this.level = l; this.rebuild(); } }
  // visible groups: one draw per material, split only where a panel is missing
  rebuild() {
    const fill = (g, lv) => {
      if (g.index !== lv.index) g.setIndex(lv.index);
      g.clearGroups();
      let cur = null;
      for (const r of lv.ranges) {
        if (!this.attached[r.skin]) { cur = null; continue; }
        if (cur && cur.materialIndex === r.mat && cur.start + cur.count === r.start) cur.count += r.count;
        else { g.addGroup(r.start, r.count, r.mat); cur = g.groups[g.groups.length - 1]; }
      }
    };
    fill(this.geo, this.asset.levels[this.level]);
    fill(this.sgeo, this.asset.shadowLevel);
  }
  setAttached(i, on) { if (this.attached[i] !== on) { this.attached[i] = on; this.rebuild(); } }

  // upload node positions (L: n*3, body space) and normal matrices (NM: n*9)
  upload(L, NM) {
    const d = this.data, n = this.body.n;
    for (let i = 0; i < n; i++) {
      const o = i * 4, l = i * 3, m = i * 9;
      d[o] = L[l]; d[o + 1] = L[l + 1]; d[o + 2] = L[l + 2];
      for (let r = 0; r < 3; r++) { const q = (n * (r + 1) + i) * 4; d[q] = NM[m + r * 3]; d[q + 1] = NM[m + r * 3 + 1]; d[q + 2] = NM[m + r * 3 + 2]; }
    }
    this.tex.needsUpdate = true;
  }

  // real structure: each node's turn Q and the move t = L - Q·rest
  uploadBones(L, Q, R) {
    const d = this.data, n = this.body.n;
    for (let i = 0; i < n; i++) {
      const o = i * 4, l = i * 3, q = (n + i) * 4, x = Q[o], y = Q[o + 1], z = Q[o + 2], w = Q[o + 3], a = R[l], b = R[l + 1], c = R[l + 2];
      const tx = y * c - z * b + w * a, ty = z * a - x * c + w * b, tz = x * b - y * a + w * c;
      d[o] = L[l] - a - 2 * (y * tz - z * ty); d[o + 1] = L[l + 1] - b - 2 * (z * tx - x * tz); d[o + 2] = L[l + 2] - c - 2 * (x * ty - y * tx);
      d[q] = x; d[q + 1] = y; d[q + 2] = z; d[q + 3] = w;
    }
    this.tex.needsUpdate = true;
  }

  // a stand-alone rigid copy of one panel in its current bent shape (for debris)
  bake(si) {
    const { attrs, levels } = this.asset, lv = levels[Math.max(this.level, 1)];
    const P = attrs.position.array, N = attrs.normal.array, U = attrs.uv.array, U2 = attrs.auv2?.array, C = attrs.aCell.array;
    const remap = new Map(), pos = [], nrm = [], uv = [], uv2 = [], I = [], g = new THREE.BufferGeometry();
    const d = this.data, n = this.body.n, nx = this.body.nx, nxy = nx * this.body.ny;
    for (const r of lv.ranges) {
      if (r.skin !== si) continue;
      g.addGroup(I.length, r.count, r.mat);
      for (let t = r.start; t < r.start + r.count; t++) {
        const v = lv.index.array[t];
        let k = remap.get(v);
        if (k === undefined) {
          k = remap.size; remap.set(v, k);
          const base = C[v * 4], a = C[v * 4 + 1], b = C[v * 4 + 2], c = C[v * 4 + 3], o = [0, 0, 0], q = [0, 0, 0];
          for (let e = 0; e < 8; e++) {
            const w = (e & 1 ? a : 1 - a) * (e & 2 ? b : 1 - b) * (e & 4 ? c : 1 - c), id = base + (e & 1 ? 1 : 0) + (e & 2 ? nx : 0) + (e & 4 ? nxy : 0);
            for (let x = 0; x < 3; x++) {
              o[x] += d[id * 4 + x] * w;
              const m = (n * (x + 1) + id) * 4;
              q[x] += (d[m] * N[v * 3] + d[m + 1] * N[v * 3 + 1] + d[m + 2] * N[v * 3 + 2]) * w;
            }
          }
          const l = Math.hypot(...q) || 1;
          pos.push(...o); nrm.push(q[0] / l, q[1] / l, q[2] / l); uv.push(U[v * 2], U[v * 2 + 1]);
          if (U2) uv2.push(U2[v * 2], U2[v * 2 + 1]);
        }
        I.push(k);
      }
    }
    if (!I.length) return null;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (U2) g.setAttribute('auv2', new THREE.Float32BufferAttribute(uv2, 2));
    g.setAttribute('aCell', new THREE.BufferAttribute(new Float32Array(remap.size * 4).fill(-1), 4));
    g.setIndex(I);
    return g;
  }
  dispose() {
    // geometries share their buffers, so they go back to a pool instead of being freed
    this.asset.free.push(this.geo); this.asset.freeShadow.push(this.sgeo);
    this.shadowMesh.customDepthMaterial.dispose(); this.tex.dispose();
  }
}
let shadowMat = null;
const SHADOW_MAT = () => (shadowMat ||= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
