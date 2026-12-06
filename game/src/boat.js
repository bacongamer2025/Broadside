// A boat: a soft body that floats, planes, crumples on rocks and other hulls, floods and sinks.
import { X as XD } from './lush.js';
import * as THREE from 'three';
import { SoftBody, quatToMat } from './softbody.js';
import { CarSkin, deformMaterial } from './deform.js';
import { BOATS, M, section, halfAt, boatGeometry, boatMaterials } from './boatModels.js';
import { clamp, lerp, smooth, qrot, qinv, damp } from './util.js';
import { HOLE_PARS, holeGlsl, holeLight, initHoles, addHole, patchHoles, pierce, head, SIDE, PATCH } from './holes.js';

const RHO = 1025, G = 9.81, SUB = 8;
const A = () => [0, 0, 0];
const t1 = A(), t2 = A(), t3 = A(), N = A();
export const NF = 44; const PI = i => (i < 6 ? 26 + i : 30 + i); // numbers sent per boat; up to 14 guns and engines
const COMP = 3; // watertight parts: stern, middle, bow

const HT = { value: 0 }; // sea time, for the light the water throws on hulls
export class Boat {
  constructor(key, id, scene, world, sea, paint) {
    const d = this.def = BOATS[key]; this.key = key; this.id = id; this.scene = scene; this.world = world; this.sea = sea; this.paint = paint ?? d.paint; this.boost = 1; this.armor = 1; this.punch = 1;
    const [nx, ny, nz] = d.lat, e = 0.06;
    const b = this.body = new SoftBody({ nx, ny, nz, min: [-d.B / 2 - e, -d.draft - e, -d.L / 2 - e], max: [d.B / 2 + e, d.top, d.L / 2 + e], mass: d.mass, massBias: { bottom: 7, front: 0 }, stiffness: 0.5, yieldStrain: 0.03 });
    // softer towards the bow, tough keel, light upperworks
    for (let k = 0; k < b.nb; k++) {
      const za = b.rest[b.ba[k] * 3 + 2], zb = b.rest[b.bb[k] * 3 + 2], ya = b.rest[b.ba[k] * 3 + 1], yb = b.rest[b.bb[k] * 3 + 1], f = clamp(((za + zb) / 2) / (d.L / 2), -1, 1), up = (ya + yb) / 2 > d.free + 0.3;
      const y = lerp(0.028, 0.0032, smooth(-0.1, 0.8, f)) * (up ? 0.7 : 1); b.bYieldC[k] = y; b.bYieldT[k] = y * 1.5; b.bComp[k] = (b.bkind[k] === 1 ? 6e-7 : 1.2e-6) * 2300 / d.mass * (up ? 2 : 1) * 1.4;
    }
    // hull points that touch the world (keel, chine, side, gunwale along the length)
    this.probes = [];
    const ns = Math.round(d.L / (d.big ? 1.15 : 0.62));
    for (let i = 0; i <= ns; i++) {
      const z = -d.L / 2 + d.L * i / ns, s = section(d, z), add = (x, y, nrm) => this.probes.push({ p: [x, y, z], b: b.binding(x, y, z), n: nrm });
      add(0, s.ky, [0, -1, 0]); for (const q of [-1, 1]) { add(q * s.cw, s.cy, [q * 0.6, -0.8, 0]); if (i % 2 === 0 || i > ns - 4) add(q * lerp(s.cw, s.w, 0.5), (s.cy + s.gy) / 2, [q, 0, 0]); add(q * s.w, s.gy, [q, 0, 0]); }
    }
    for (const q of d.solids) if (q[4] > d.free + 1) for (const x of [q[0], q[1]]) for (const z of [q[2], q[3]]) this.probes.push({ p: [x, q[4], z], b: b.binding(x, q[4], z), n: [0, 1, 0] });
    // columns that float
    this.cols = []; let vol = 0; const nc = Math.min(19, Math.max(7, Math.round(d.L / 1.1)));
    for (let i = 0; i < nc; i++) { const z = -d.L / 2 + d.L * (i + 0.5) / nc, s = section(d, z); for (const q of [-1, 0, 1]) { const x = q * s.w * 0.64, hw = s.w / 3, y = q ? lerp(s.ky, s.cy, 0.64) : s.ky, A0 = hw * 2 * d.L / nc; vol += A0 * Math.max(0, -y); this.cols.push({ x, y, z, H: s.gy - y, area: A0, b: b.binding(x, y, z), top: 0, c: clamp(Math.floor((z / d.L + 0.5) * COMP), 0, COMP - 1), side: q, wy: 0, wv: 0, sub: 0 }); } }
    const kb = d.mass / (RHO * vol); for (const c of this.cols) c.area *= kb;
    this.prop = b.binding(0, -d.draft * 0.6, -d.L / 2 + 0.3);

    initHoles(this); const geo = boatGeometry(key); this.mats = boatMaterials(this.paint, this.def.big);
    this.skin = new CarSkin(geo.pieces, b, this.mats, new Set([M.GLASS, M.LAMP]));
    this.hw = { value: 1 }; this.mats.forEach((m, i) => { this.grime(m, i); deformMaterial(m, this.skin.uniforms, 'boat' + (i === M.GLASS ? 'g' : i === M.BOTTOM || i === M.HULL || i === M.STRIPE ? 'h' : i === M.DECK ? 'd' : i === M.WHITE ? 'w' : i === M.METAL ? 'm' : 'x')); });
    this.mesh = this.skin.mesh; scene.add(this.mesh, this.skin.shadowMesh);
    this.lidGeo = new THREE.BufferGeometry(); this.lidGeo.setAttribute('position', new THREE.BufferAttribute(geo.lid.P.slice(), 3)); this.lidGeo.setIndex(geo.lid.I);
    this.lidB = []; for (let i = 0; i < geo.lid.P.length; i += 3) this.lidB.push(b.binding(geo.lid.P[i], geo.lid.P[i + 1], geo.lid.P[i + 2]));
    this.lid = new THREE.Mesh(this.lidGeo, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, side: THREE.DoubleSide })); this.lid.renderOrder = 4; this.lid.frustumCulled = false; scene.add(this.lid);
    this.wheel = this.makeWheel(); scene.add(this.wheel);

    this.com = A(); this.vel = A(); this.q = [0, 0, 0, 1]; this.w = A(); this.L = new Float64Array(b.n * 3); this.lastL = null;
    this.fwd = [0, 0, 1]; this.up = [0, 1, 0]; this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.hp = d.hp; this.flood = new Float32Array(COMP); this.leak = new Float32Array(COMP); this.hole = [0, 1, 2].map(() => [0, -d.draft * 0.5]); this.slosh = 0; this.slV = 0; this.water = 0; this.nitro = 1; this.turbo = false; this.smoke = 0; this.throttle = 0; this.steer = 0; this.thr = 0; this.str = 0; this.dead = false; this.deadT = 0; this.crunch = 0; this.scrape = 0; this.speed = 0; this.aground = 0; this.lastHitBy = null; this.lastHitT = -99; this.inv = 3; this.soft = 0;
    this.guns = d.guns.map((g, i) => ({ ...g, i, b: b.binding(...g.at), yaw: g.rear ? Math.PI : 0, pitch: 0, heat: 0, cd: 0, recoil: 0, flash: 0, user: null, spin: 0 }));
    // guns and engines take damage of their own. box: what a bullet has to hit
    const GH = { mg: [0.42, 150], rocket: [0.6, 240], auto: [0.62, 290], heavy: [0.95, 480], aa: [0.72, 300], main: [1.72, 1150] };
    this.parts = this.guns.map(g => { const [r, hp] = GH[g.kind], [x, y, z] = g.at; return { k: 'gun' + g.i, name: g.name, gun: g, box: [x - r, x + r, y - r * 0.8, y + r, z - r, z + r], at: g.at, max: hp, hp, out: false }; });
    d.engines.forEach((q, i) => { const hp = 130 + Math.min(d.mass, 52000) * 0.021; this.parts.push({ k: 'eng' + i, name: d.engNames ? d.engNames[i] : d.engines.length === 1 ? 'engine' : d.engines.length > 2 ? 'engine ' + (i + 1) : i ? 'left engine' : 'right engine', eng: true, box: q, at: [(q[0] + q[1]) / 2, (q[2] + q[3]) / 2, (q[4] + q[5]) / 2], max: hp, hp, out: false }); });
    this.remote = false; this.tgt = null; b.bestRotation(this.q);
  }
  // salt, scuffs and a scum line so paint doesn't look like plastic
  grime(m, i) {
    if (i === M.GLASS) { // clear when you look straight through, a mirror at a glancing angle
      m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `float gf = pow(1.0 - min(1.0, abs(dot(normal, normalize(vViewPosition)))), 4.0), gs = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        diffuseColor.a = clamp(mix(diffuseColor.a, 0.96, gf) + smoothstep(0.7, 2.5, gs) * 0.5, 0.0, 1.0);
        #include <opaque_fragment>`); }; return; }
    if (i === M.LAMP) return; const wl = i === M.HULL || i === M.BOTTOM || i === M.STRIPE;
    m.onBeforeCompile = s => {
      s.vertexShader = 'varying vec3 vB; varying float vD;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vB = position; vD = length(transformed - position); transformed += normal * (sin(position.z * 9.0 + position.y * 5.0) + sin(position.z * 19.0 - position.y * 13.0 + position.x * 7.0)) * min(max(vD - 0.08, 0.0), 0.5) * 0.06;');
      s.uniforms.uHT = HT; s.uniforms.uHW = this.hw; Object.assign(s.uniforms, this.holeU); s.fragmentShader = `${HOLE_PARS} uniform float uHT, uHW; varying vec3 vB; varying float vD; float bh(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float bn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(mix(mix(bh(i), bh(i+vec3(1,0,0)), f.x), mix(bh(i+vec3(0,1,0)), bh(i+vec3(1,1,0)), f.x), f.y), mix(mix(bh(i+vec3(0,0,1)), bh(i+vec3(1,0,1)), f.x), mix(bh(i+vec3(0,1,1)), bh(i+vec3(1,1,1)), f.x), f.y), f.z); }\n` + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float dn = smoothstep(0.14, 0.55, vD), g1 = bn(vB * vec3(3.0, 1.2, 3.0)) * 0.6 + bn(vB * vec3(14.0, 3.0, 14.0)) * 0.4, g2 = bn(vB * 38.0);
          diffuseColor.rgb *= 0.86 + g1 * 0.2 + (g2 - 0.5) * 0.06; diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.09, 0.08, 0.075), vec3(0.45, 0.44, 0.42), g2), dn * smoothstep(0.52, 0.66, bn(vB * vec3(5.0, 11.0, 4.0))) * 0.9); ${wl ? 'float sl = smoothstep(0.42, 0.0, abs(vB.y - 0.02) + (g1 - 0.5) * 0.35); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.11), sl * 0.45);' : ''}
          ${holeGlsl(i === M.WHITE, i === M.DECK)}`)
        .replace('#include <opaque_fragment>', holeLight + '\n#include <opaque_fragment>')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float hh = (bn(vB * 6.0) + bn(vB * 13.0) * 0.5) * dn * 0.10;
          #ifdef EXTRA
          { float xk = exp(-length(vViewPosition) * 0.07); ${i === M.DECK ? 'vec2 tp = mat2(0.7071, -0.7071, 0.7071, 0.7071) * vB.xz * 13.0, ti = floor(tp), tq = fract(tp) - 0.5; if (mod(ti.x + ti.y, 2.0) > 0.5) tq = tq.yx; hh += smoothstep(0.5, 0.2, length(tq * vec2(1.1, 3.6))) * 0.0045 * xk;' : i === M.METAL ? 'hh += bn(vB * vec3(160.0, 9.0, 160.0)) * 0.0006 * xk;' : 'hh += (bn(vB * 55.0) * 0.0012 + bn(vB * 170.0) * 0.0004) * xk;'} }
          #endif
 vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition), r1 = cross(dpy, normal), r2 = cross(normal, dpx); float dt = dot(dpx, r1); normal = normalize(abs(dt) * normal - sign(dt) * (dFdx(hh) * r1 + dFdy(hh) * r2) * faceDirection); }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (g1 - 0.5) * ${i === M.METAL ? '0.1' : '0.25'}, 0.04, 1.0); roughnessFactor = max(roughnessFactor, max(hRing, max(hSoot * 0.8, hk * 0.98)));${i === M.DECK ? ' float wet = smoothstep(0.5, 0.64, bn(vB * vec3(1.5, 1.0, 1.1) + 3.0)) * 0.85; roughnessFactor = mix(roughnessFactor, 0.09, wet); diffuseColor.rgb *= 1.0 - wet * 0.38;' : ''}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n #ifdef USE_CLEARCOAT\n material.clearcoat *= (1.0 - min(1.0, max(max(hRing, hSoot), max(hk, hPl)))) * (1.0 - dn * 0.85) * smoothstep(0.95, 0.5, g1 * 0.5 + g2 * 0.35); material.clearcoatRoughness = clamp(material.clearcoatRoughness + g1 * 0.06, 0.03, 1.0);\n #endif`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n #ifdef USE_CLEARCOAT\n clearcoatSpecularIndirect *= 2.6;\n #endif`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>${wl ? `
          #ifdef USE_CLEARCOAT
          { vec3 rp = vec3(vB.x * 0.8, vB.y * 2.4 + uHT * 0.35, vB.z * 0.8 + uHT * 0.2); float rk = smoothstep(2.2, 0.0, vB.y) * 0.16 * uHW; clearcoatNormal = normalize(clearcoatNormal + (viewMatrix * vec4(bn(rp) - 0.5, (bn(rp + 7.0) - 0.5) * 2.0, bn(rp + 13.0) - 0.5, 0.0)).xyz * rk); }
          #endif` : ''}`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>${wl ? `
          #if NUM_DIR_LIGHTS > 0
          { vec3 cp = vec3(vB.x * 1.1, vB.y * 2.6, vB.z * 1.1); float c1 = abs(bn(cp + vec3(0.0, uHT * 0.9, uHT * 0.5)) - 0.5), c2 = abs(bn(cp * 1.7 + vec3(uHT * 0.6, -uHT * 0.7, 4.0)) - 0.5); float ca = pow(clamp(1.0 - (c1 + c2) * 2.6, 0.0, 1.0), 3.0);
            reflectedLight.indirectDiffuse += diffuseColor.rgb * directionalLights[0].color * ca * smoothstep(1.5, 0.1, vB.y) * 0.16 * uHW; }
          #endif` : ''}`);
    };
  }
  setEnv(t) { HT.value = this.sea.t % 3600; this.hw.value += ((this.aground > 0 ? 0 : 1) - this.hw.value) * 0.06; if (this.ex !== XD.extra) { this.ex = XD.extra; for (const m of this.mats) { m.defines ||= {}; if (XD.extra) m.defines.EXTRA = ''; else delete m.defines.EXTRA; m.needsUpdate = true; } } if (this.envT === t) return; this.envT = t; for (const m of [...this.mats, ...this.wheelM]) { if (!m.envMap) m.needsUpdate = true; m.envMap = t; } }
  makeWheel() {
    this.wheelM = []; const g = new THREE.Group(), w = this.def.wheel, r = 0.2 + 0.03 * (this.def.L > 10), dk = this.mats[M.DARK].clone(), mt = new THREE.MeshStandardMaterial({ color: 0xb9bfc4, roughness: 0.3, metalness: 0.9 }); dk.onBeforeCompile = () => {}; dk.customProgramCacheKey = () => 'plain'; this.wheelM.push(dk, mt);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.02, 8, 28), dk); g.add(rim); for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.025, r, 0.012), mt); s.position.set(Math.sin(i * 2.094) * r / 2, Math.cos(i * 2.094) * r / 2, 0); s.rotation.z = -i * 2.094; g.add(s); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 14), dk); hub.rotation.x = Math.PI / 2; g.add(hub); const o = new THREE.Group(); o.add(g); o.spin = g; o.r = r; o.traverse(q => { q.castShadow = true; }); this.wheelB = this.body.binding(w[0], w[1], w[2]); return o;
  }

  place(x, z, yaw, vel = [0, 0, 0]) { this.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; this.body.place([x, this.sea.height(x, z) + 0.05, z], this.q, vel); this.sync(); this.lastL = null; }

  // ---------- one 60 Hz step (only on the computer that owns the boat) ----------
  step(dt, input) {
    const b = this.body, d = this.def, S = this.sea, calm = this.soft <= 0 && !this.close && (!this.near || this.away), N_ = calm ? 4 : SUB, h = dt / N_; this.close = false; // fine steps only where something can be hit
    this.throttle = this.dead ? 0 : clamp(input.throttle || 0, -1, 1); this.steer = this.dead ? 0 : clamp(input.steer || 0, -1, 1);
    this.thr = damp(this.thr, this.throttle, 2.2, dt); this.str = damp(this.str, this.steer, 5, dt); this.inv = Math.max(0, this.inv - dt);
    this.turbo = !this.dead && !!input.turbo && this.thr > 0.2 && this.nitro > (this.turbo ? 0 : 0.12); this.nitro = clamp(this.nitro + (this.turbo ? -dt / 4.5 : dt / 15), 0, 1); this.smoke = Math.max(0, this.smoke - dt);
    S.skip = this; for (const c of this.cols) { b.evalPoint(c.b, t1); c.wy = S.height(t1[0], t1[2]); c.wv = S.rise(t1[0], t1[2]); c.top = t1[1] + c.H * this.up[1]; }
    b.evalPoint(this.prop, t1); const propIn = clamp((S.height(t1[0], t1[2]) - t1[1] + 0.25) / 0.45, 0, 1); S.skip = null; this.flooding(dt);
    for (const c of this.cols) c.fl = clamp(this.flood[c.c] * (1 + c.side * this.slosh * 0.75 * (1.15 - this.flood[c.c])), 0, 1); // water that has run to one side weighs that side down
    this.crunch *= 0.8; this.scrape *= 0.8; this.aground = 0; const dmg0 = b.damage; let hitV = 0;
    const swing = this.swing || 0; this.swing = 0; const E = this.drive(), power = this.dead ? 0 : lerp(0.35, 1, smooth(0.05, 0.45, this.hp / d.hp)) * E.k * (1 - 0.75 * smooth(0.45, 0.8, this.flood[0])) * (this.turbo ? 1.65 : 1);
    for (let s = 0; s < N_; s++) {
      const R = quatToMat(this.q), fx = R[2], fy = R[5], fz = R[8], rx = R[0], ry = R[3], rz = R[6], v = this.vel, vf = v[0] * fx + v[1] * fy + v[2] * fz;
      const plane = (d.plane ?? 0.5) * smooth(d.vmax * 0.18, d.vmax * 0.62, vf), drag = d.thrust / (d.vmax * d.vmax) * 0.86; let wet = 0;
      for (const c of this.cols) {
        b.evalPoint(c.b, t1); b.evalVel(c.b, t2); const sub = clamp(c.wy - t1[1], 0, c.H); c.sub = sub; if (sub <= 0) continue; const k = sub / c.H; wet += k;
        const full = c.wy - t1[1] > c.H + 0.3 ? 0.35 : 1; // decks awash: water pours in
        let F = RHO * G * c.area * sub * (1 - c.fl * 0.97) * (this.dead ? 1 - smooth(14, 32, this.deadT) * 0.5 : 1) * (full < 1 && this.dead ? 0.9 : 1);
        F += plane * d.mass * G / this.cols.length * (0.75 + 0.5 * (c.z / d.L + 0.5)) * Math.min(1, k * 4);
        const cv = d.mass / this.cols.length, vy = t2[1] - c.wv, m = Math.min(1, k * 2.5); F -= cv * m * (vy * 2.6 + vy * Math.abs(vy) * 0.5);
        const lat = t2[0] * rx + t2[1] * ry + t2[2] * rz, Fl = -cv * m * clamp(lat * (1.5 + Math.abs(lat) * 0.45), -18, 18) * (c.z < 0 ? 1.2 : 0.75), lon = t2[0] * fx + t2[2] * fz, Fd = -m * (drag * lon * Math.abs(lon) + d.mass * 0.035 * lon) / this.cols.length * (1 + c.fl * 5);
        b.applyImpulse(c.b, (rx * Fl + fx * Fd) * h, F * h, (rz * Fl + fz * Fd) * h);
      }
      if (propIn > 0 && !this.dead) {
        const th = this.thr, T = (th > 0 ? th : th * 0.4) * d.thrust * this.boost * power * propIn, a = this.str * 0.5 * d.turn + E.pull, ca = Math.cos(a), sa = Math.sin(a);
        // the jet pushes the stern sideways; a moving hull also answers the rudder without power
        const side = T * sa + this.str * d.turn * vf * Math.abs(vf) * d.mass * 0.006 + this.str * Math.sign(vf || 1) * Math.min(Math.abs(vf), 6) * d.mass * 0.09;
        b.rigidImpulse(b.evalPoint(this.prop, t1), (fx * T * ca + rx * side) * h, fy * T * ca * h * 0.4, (fz * T * ca + rz * side) * h);
      }
      // lean into turns, and a little help to stay upright
      const spin = this.w[1], lean = clamp(spin * vf * 0.085, -0.6, 0.6), ux = R[1], uy = R[4], uz = R[7];
      if (wet > 1) { const k = this.dead ? 1.6 : 9 * (1 - 0.85 * smooth(0.06, 0.55, this.water)), c = b.centerOfMass(t1), w = this.w, rr = this.dead ? 0 : (w[0] * fx + w[1] * fy + w[2] * fz) * 3.2; // towards the lean we want, without swinging past it
        b.addMotion(c, 0, 0, 0, [((-uz - fx * lean) * k - fx * rr) * h, (-fy * rr + (swing ? (swing * 0.85 - w[1]) * 2.2 : 0)) * h, ((ux - fz * lean) * k - fz * rr) * h]);
        b.dampTumble({ x: 0, y: 1, z: 0 }, h * 0.9); }
      b.integrate(h, -G); b.solveBeams(h);
      const hv = this.touch(h); hitV = Math.max(hitV, hv); if (hv > 2.5) this.soft = 0.25; else this.soft = Math.max(0, this.soft - h); b.hard = this.soft > 0 ? 1 : 5;
      b.updateVelocities(h, this.soft > 0 ? 0.03 : 0.12);
      if (s % 2) { b.velocity(this.vel); }
    }
    this.sync(dt);
    const bent = b.damage - dmg0; if (bent > 0.002) { this.crunch = Math.max(this.crunch, Math.min(1.5, bent * 0.9)); this.hurt(Math.min(bent * d.hp * 0.006, d.hp * 0.25), null, 'crash'); const c = this.hitComp ?? 2; if (bent > 0.05) { this.leak[c] = Math.max(this.leak[c], Math.min(0.5, this.leak[c] + bent * 0.014)); const q = this.lastTouch && this.toLocal(this.lastTouch, t3); if (q) this.hole[c] = [clamp(q[0] / (d.B / 2), -1, 1), clamp(q[1], -d.draft, d.free)]; } }
    this.hitV = hitV;
    if (this.dead) this.deadT += dt;
    for (const g of this.guns) { g.cd = Math.max(0, g.cd - dt); }
    if (!isFinite(this.com[0])) { this.broken = true; }
  }
  // push hull points out of the ground, rocks and piles
  touch(h) {
    const b = this.body, x = b.x, p = b.p, W = this.world, c = this.com; let worst = 0;
    // how deep is it here and just ahead? Checked once a step; most of the time there is nothing to touch
    const L = this.def.L * 0.62, lo = -1.6 - this.def.draft - Math.max(0, c[1] < 0 ? -c[1] : 0); let free = W.height(c[0], c[2]) < lo;
    for (let k = 0; k < 8 && free; k++) { const a = k * 0.7854, X = c[0] + Math.sin(a) * L + this.vel[0] * 0.1, Z = c[2] + Math.cos(a) * L + this.vel[2] * 0.1; if (W.height(X, Z) > lo) free = false; }
    if (free) { const l = W.rocksAt(c[0], c[2]), t = r => { const d = r.R + L + 1.5 + this.speed * 0.1; return (r.x - c[0]) ** 2 + (r.z - c[2]) ** 2 < d * d; }; if (l && l.some(t)) free = false; else for (let k = 0; k < 8 && free; k++) { const a = k * 0.7854, q = W.rocksAt(c[0] + Math.sin(a) * (L + 2), c[2] + Math.cos(a) * (L + 2)); if (q && q.some(t)) free = false; } }
    if (free) for (const q of W.solidsNear(c[0], c[2])) if ((q.x - c[0]) ** 2 + (q.z - c[2]) ** 2 < (L + q.r + 2) ** 2) { free = false; break; }
    if (free) { this.near = false; return 0; }
    this.near = true;
    for (const q of this.probes) {
      b.evalPoint(q.b, t1); let dep = W.height(t1[0], t1[2]) - t1[1], rock = false;
      if (dep > 0) { W.normal(t1[0], t1[2], N); dep *= N[1]; } else dep = 0;
      const r = W.rockHit(t1, t3); if (r > dep) { dep = r; N[0] = t3[0]; N[1] = t3[1]; N[2] = t3[2]; rock = true; }
      const s = W.solidHit(t1[0], t1[1], t1[2], 0, t3); if (s > dep) { dep = s; N[0] = t3[0]; N[1] = t3[1]; N[2] = t3[2]; rock = true; }
      if (dep <= 0) continue;
      let den = 0, mx = 0, my = 0, mz = 0; for (let k = 0; k < 8; k++) { const i = q.b.ids[k], w = q.b.wts[k]; den += w * w * b.w[i]; mx += (x[i * 3] - p[i * 3]) * w; my += (x[i * 3 + 1] - p[i * 3 + 1]) * w; mz += (x[i * 3 + 2] - p[i * 3 + 2]) * w; }
      const vn = mx * N[0] + my * N[1] + mz * N[2], push = Math.max(0, Math.min(dep, Math.min(dep * 0.25, 0.0035) - vn)), fr = rock ? 0.5 : 0.38, tx = mx - vn * N[0], ty = my - vn * N[1], tz = mz - vn * N[2], tl = Math.hypot(tx, ty, tz), kf = tl > 1e-9 ? Math.min(1, fr * push / tl) : 0;
      worst = Math.max(worst, -vn / h); if (-vn / h > 3 && rock) this.hitComp = clamp(Math.floor((q.p[2] / this.def.L + 0.5) * COMP), 0, COMP - 1);
      const gx = N[0] * push - tx * kf, gy = N[1] * push - ty * kf, gz = N[2] * push - tz * kf;
      for (let k = 0; k < 8; k++) { const i = q.b.ids[k] * 3, g = q.b.wts[k] * b.w[q.b.ids[k]] / den; x[i] += gx * g; x[i + 1] += gy * g; x[i + 2] += gz * g; }
      this.aground++; if (tl / h > 1) this.scrape = Math.max(this.scrape, Math.min(1, tl / h * 0.06)); this.lastTouch = [t1[0], t1[1], t1[2]];
    }
    return worst;
  }
  flooding(dt) {
    const f = this.flood, l = this.leak, d = this.def;
    if (this.god) { f.fill(0); l.fill(0); this.slosh = this.water = 0; return; }
    // three tanks: stern, middle, bow. Sea comes in through holes that are under water (faster the deeper they are)
    // and over the side when a wave or the boat's own weight puts the rim under. The pump throws some of it back out.
    const n = [0, 0, 0], wy = [0, 0, 0], ov = [0, 0, 0], sd = [0, 0, 0]; for (const c of this.cols) { n[c.c]++; wy[c.c] += c.wy; if (c.side) { const o = c.wy - c.top - 0.1; if (o > 0) { const q = Math.min(o, 1.2) ** 1.5; ov[c.c] += q; sd[c.c] += q * c.side; } } }
    const run = this.drive().on > 0, pump = this.dead ? 0 : run ? 0.013 : 0.004, R = this.R, lev = [0, 0, 0]; let side = 0; this.over1 = 0; this.gush = 0;
    for (let i = 0; i < COMP; i++) {
      const z = (i - 1) * d.L / 3, h = this.hole[i], hy = this.pos.y + R[3] * h[0] * d.B * 0.45 + R[4] * h[1] + R[5] * z, dep = Math.max(wy[i] / n[i] - hy, (l[i] - 0.25) * 0.45); let q = l[i] > 0.02 && dep > 0 ? l[i] * (this.dead ? 0.05 : 0.12) * Math.sqrt(Math.min(dep, 2)) : 0; q *= 1 - 0.5 * f[i]; side += q * h[0]; this.jet = this.jet || [0, 0, 0]; this.jet[i] = q;
      let qi = 0, sg = 0; for (const k of this.holes) if (k.c === i && k.f === SIDE) { const c = this.cols[k.col], e = head(this, k, c.wy), a = k.k * (this.dead ? 0.05 : 0.12) * Math.sqrt(Math.min(Math.abs(e), 2)) * (e < 0 ? -0.6 : 1); if (a > 0) { qi += a; sg += a * k.s; } else q += a; }
      if (qi > 0) { const s = 1 / (1 + qi * 14); q += qi * s; side += sg * s; this.gush += qi * s; } // a riddled hull goes down faster than a nicked one, but never at once
      const o = ov[i] / n[i] * (this.dead ? 0.14 : (i === 2 ? 0.16 : 0.32) * (1 - 0.6 * smooth(3, 12, this.speed))); side += o * Math.sign(sd[i]); this.over1 += o; q += o; if (this.up[1] < 0.2) q += 0.04; if (this.dead) q += 0.012 + 0.016 * l[i]; if (d.big) q *= this.dead ? 0.65 : 0.4; /* a lot more ship to fill */ f[i] = clamp(f[i] + (q - pump * Math.min(1, f[i] / 0.08)) * dt, 0, 1); lev[i] = R[5] * z * 0.7 + f[i] * d.free;
    }
    for (let i = 0; i < COMP - 1; i++) { const q = clamp((lev[i] - lev[i + 1]) / d.free, -1, 1) * (this.dead ? 0.03 : 0.11) * dt, m = q > 0 ? Math.min(q, f[i], 1 - f[i + 1]) : -Math.min(-q, f[i + 1], 1 - f[i]); f[i] -= m; f[i + 1] += m; const s = Math.max(0, f[i] - 0.82) - Math.max(0, f[i + 1] - 0.82), k = s * 0.35 * dt; if (k > 0 ? f[i + 1] < 1 : f[i] < 1) { f[i] -= k; f[i + 1] += k; } } // seeps through the bulkheads, downhill
    const t = this.water = (f[0] + f[1] + f[2]) / 3; this.slV += (-R[3] * 11 / (d.B / 2) + side * 7 - this.slosh * 1.1 - this.slV * 1.3) * dt; this.slosh += this.slV * dt; if (Math.abs(this.slosh) > 1) { this.slosh = Math.sign(this.slosh); this.slV *= -0.25; }
    if (this.dead) return;
    if (this.up[1] < 0.1) { this.over = (this.over || 0) + dt; if (this.over > 5) this.hurt(d.hp * 0.12 * dt, null, 'capsized'); } else this.over = 0;
    if (t > 0.74 || (t > 0.6 && ov[0] && ov[1] && ov[2])) this.sink('flooded');
  }
  // how much push is left, and which way the boat pulls with an engine out on one side
  drive() { let n = 0, on = 0, x = 0; for (const p of this.parts) if (p.eng) { n++; if (!p.out) { on++; x += Math.sign(p.at[0]); } } return { k: on ? lerp(0.35, 1, on / n) : 0.06, pull: on < n ? x * 0.07 : 0, on, n }; }
  hurtPart(p, n, by) { if (this.remote || this.dead || this.inv > 0 || this.god || p.out || n <= 0) return; p.hp -= n; p.hitT = this.sea.t; if (p.hp <= 0) { p.hp = 0; p.out = true; this.onPart?.(this, p, by); } }
  fixPart(p, n) { if (this.dead || p.hp >= p.max) return; p.hp = Math.min(p.max, p.hp + n); if (p.out && p.hp > p.max * 0.6) { p.out = false; this.onPart?.(this, p, null); } }
  partNear(l, r) { let best = null, bd = r; for (const p of this.parts) { if (p.hp >= p.max) continue; const q = p.box, d = Math.hypot(Math.max(0, q[0] - l[0], l[0] - q[1]), Math.max(0, q[4] - l[2], l[2] - q[5])); if (d < bd) { bd = d; best = p; } } return best; }
  hurt(n, by, how) { if (this.remote || this.dead || n <= 0 || this.inv > 0 || this.god) return; if (how !== 'capsized') n *= this.armor; if (by) { this.lastHitBy = by; this.lastHitT = this.sea.t; } this.hp -= n; if (this.hp <= 0) { this.hp = 0; this.sink(how); } else if (this.hp < this.def.hp * 0.35) { const i = this.hitComp ?? 1; this.leak[i] = Math.max(this.leak[i], 0.45); } }
  sink(how) { if (this.dead) return; this.dead = true; this.deadT = 0; this.hp = 0; this.deathBy = this.sea.t - this.lastHitT < (how === 'flooded' ? 60 : 12) ? this.lastHitBy : null; this.how = how; const i = this.hitComp ?? 0; this.leak[i] = 1; const j = i === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1; this.leak[j] = Math.max(0.35, this.leak[j]); this.onSink?.(this); }
  // a blast or bullet at a body-space point: kicks the boat, dents the metal, opens leaks
  hit(local, dir, dmg, blast, by, part) {
    if (this.remote) return; const P = part && this.parts.find(q => q.k === part); if (P) { if (by) { this.lastHitBy = by; this.lastHitT = this.sea.t; } this.hurtPart(P, dmg, by); dmg *= 0.5; }
    if (blast > 0) for (const q of this.parts) if (q !== P) { const B = q.box, r = Math.hypot(Math.max(0, B[0] - local[0], local[0] - B[1]), Math.max(0, B[2] - local[1], local[1] - B[3]), Math.max(0, B[4] - local[2], local[2] - B[5])), R = 0.5 + blast * 2.2; if (r < R) this.hurtPart(q, dmg * 0.8 * (1 - r / R), by); } const b = this.body; this.hitComp = clamp(Math.floor((local[2] / this.def.L + 0.5) * COMP), 0, COMP - 1);
    if (blast > 0) {
      this.soft = 0.25;
      const R = 0.9 + blast * 0.9, wd = qrot(this.q, local, A()); let s = 0; const cx = this.pos.x + wd[0], cy = this.pos.y + wd[1], cz = this.pos.z + wd[2];
      for (let i = 0; i < b.n; i++) { const o = i * 3, dx = b.x[o] - cx, dy = b.x[o + 1] - cy, dz = b.x[o + 2] - cz, r = Math.hypot(dx, dy, dz); if (r > R) continue; const k = (1 - r / R) * blast * 13 * Math.min(1, 5000 / this.def.mass + 0.35), l = Math.max(r, 0.2); b.v[o] += (dir[0] * 0.8 + dx / l * 0.4) * k; b.v[o + 1] += (dir[1] * 0.5 + dy / l * 0.2) * k; b.v[o + 2] += (dir[2] * 0.8 + dz / l * 0.4) * k; s++; }
      b.rigidImpulse([cx, cy, cz], dir[0] * blast * 2600, 900 * blast, dir[2] * blast * 2600);
      const leak = blast * 0.18 * (local[1] < 0.6 ? 1.3 : 0.6), sk = this.skinAt(local); if (sk && !this.god && this.inv <= 0) { const v = this.dirLocal(dir), n = sk.n; addHole(this, { p: sk.p, d: v[0] * n[0] + v[2] * n[2] < -0.5 ? v : n.map(k => -k), r: 0.07 + blast * 0.17, f: SIDE }, leak * this.armor * 1.15); } else if (!this.god) this.leak[this.hitComp] = Math.min(1, this.leak[this.hitComp] + leak); if (!sk) this.hole[this.hitComp] = [clamp(local[0] / (this.def.B / 2), -1, 1), clamp(local[1] - 0.25 * blast, -this.def.draft, this.def.free * 0.7)];
    } else if (!P && this.inv <= 0 && !this.god && dmg > 0) for (const h of pierce(this, local, this.dirLocal(dir), dmg).H) addHole(this, h, h.f === SIDE ? dmg * this.armor / this.def.hp * 4.5 : 0);
    this.hurt(dmg, by, 'shot');
  }
  // the nearest bit of the hull's side to a point, if there is one close by
  skinAt(l) { const d = this.def, z = clamp(l[2], -d.L / 2 + 0.02, d.L / 2 - 0.1), s = section(d, z), y = clamp(l[1], s.ky + 0.08, s.gy - 0.1), w = halfAt(d, y, z), q = Math.sign(l[0]) || 1; if (z < -d.L / 2 + 0.25 && Math.abs(l[0]) < w - 0.15) return { p: [l[0], y, -d.L / 2], n: [0, 0, -1] }; if (Math.abs(Math.abs(l[0]) - w) > 0.45) return null; const k = clamp((w - halfAt(d, y, Math.min(z + 0.2, d.L / 2 - 0.01))) / 0.2, 0, 3), m = Math.hypot(1, k); return { p: [q * w, y, z], n: [q / m, 0, k / m] }; }
  repair(n, at) { if (this.dead) return; patchHoles(this, at, at ? 2 : 99); if (at) { const p = this.partNear(at, 2.5); if (p) { this.fixPart(p, p.max * 0.13); return; } } else for (const p of this.parts) this.fixPart(p, p.max * n / this.def.hp * 1.6); this.hp = Math.min(this.def.hp, this.hp + n); const k = n / this.def.hp; for (let i = 0; i < COMP; i++) { this.leak[i] = Math.max(0, this.leak[i] - k * 3); this.flood[i] = Math.max(0, this.flood[i] - k * 2); } const b = this.body; for (let i = 0; i < b.nb; i++) b.bRest[i] += (b.bOrig[i] - b.bRest[i]) * Math.min(1, k * 1.5); }

  // ---------- frames of reference ----------
  sync(dt) {
    const b = this.body; b.centerOfMass(this.com); b.velocity(this.vel); const q0 = this.q.slice(); b.bestRotation(this.q);
    if (dt) { const a = this.q, c = qinv(q0), w = [a[3] * c[0] + a[0] * c[3] + a[1] * c[2] - a[2] * c[1], a[3] * c[1] - a[0] * c[2] + a[1] * c[3] + a[2] * c[0], a[3] * c[2] + a[0] * c[1] - a[1] * c[0] + a[2] * c[3]], s = (a[3] * c[3] - a[0] * c[0] - a[1] * c[1] - a[2] * c[2]) < 0 ? -2 : 2; for (let i = 0; i < 3; i++) this.w[i] = lerp(this.w[i], w[i] * s / dt, 0.4); }
    this.frame();
  }
  frame() {
    const R = this.R = quatToMat(this.q), rc = this.body._rc, c = this.com; this.fwd = [R[2], R[5], R[8]]; this.up = [R[1], R[4], R[7]]; this.speed = Math.hypot(this.vel[0], this.vel[2]); this.vf = this.vel[0] * R[2] + this.vel[1] * R[5] + this.vel[2] * R[8]; this.yaw = Math.atan2(R[2], R[8]);
    this.quat.set(...this.q); this.pos.set(c[0] - (R[0] * rc[0] + R[1] * rc[1] + R[2] * rc[2]), c[1] - (R[3] * rc[0] + R[4] * rc[1] + R[5] * rc[2]), c[2] - (R[6] * rc[0] + R[7] * rc[1] + R[8] * rc[2]));
  }
  toLocal(p, o = A()) { const R = this.R, x = p[0] - this.pos.x, y = p[1] - this.pos.y, z = p[2] - this.pos.z; o[0] = R[0] * x + R[3] * y + R[6] * z; o[1] = R[1] * x + R[4] * y + R[7] * z; o[2] = R[2] * x + R[5] * y + R[8] * z; return o; }
  toWorld(p, o = A()) { const R = this.R, x = p[0], y = p[1], z = p[2]; o[0] = R[0] * x + R[1] * y + R[2] * z + this.pos.x; o[1] = R[3] * x + R[4] * y + R[5] * z + this.pos.y; o[2] = R[6] * x + R[7] * y + R[8] * z + this.pos.z; return o; }
  // follows dents and bends
  bent(p, o = A()) { return this.body.evalPoint(this.body.binding(p[0], p[1], p[2]), o); }
  dirLocal(v, o = A()) { const R = this.R, [x, y, z] = v; o[0] = R[0] * x + R[3] * y + R[6] * z; o[1] = R[1] * x + R[4] * y + R[7] * z; o[2] = R[2] * x + R[5] * y + R[8] * z; return o; }
  dirWorld(v, o = A()) { return qrot(this.q, v, o); }
  velAt(p, o = A()) { const a = p[0] - this.com[0], b = p[1] - this.com[1], c = p[2] - this.com[2], w = this.w, v = this.vel; o[0] = v[0] + w[1] * c - w[2] * b; o[1] = v[1] + w[2] * a - w[0] * c; o[2] = v[2] + w[0] * b - w[1] * a; return o; }
  // ray against hull and cabin, all in body space. { t, p(local), n(local) } or null
  ray(o, dr, max) {
    const dx = this.com[0] - o[0], dy = this.com[1] - o[1], dz = this.com[2] - o[2], tc = dx * dr[0] + dy * dr[1] + dz * dr[2], r = this.def.L * 0.62 + 1; if (dx * dx + dy * dy + dz * dz - tc * tc > r * r || tc < -r || tc > max + r) return null;
    const d = this.def, p = this.toLocal(o), v = this.dirLocal(dr); let best = max, hit = null;
    for (const s of d.solids) { const B = [[s[0], s[1]], [d.deck, s[4]], [s[2], s[3]]]; let a = 0, e = best, ax = -1; for (let k = 0; k < 3 && a <= e; k++) { if (Math.abs(v[k]) < 1e-9) { if (p[k] < B[k][0] || p[k] > B[k][1]) e = -1; continue; } let m = (B[k][0] - p[k]) / v[k], n = (B[k][1] - p[k]) / v[k]; if (m > n) [m, n] = [n, m]; if (m > a) { a = m; ax = k; } e = Math.min(e, n); } if (a <= e && ax >= 0 && a < best) { best = a; hit = { t: a, n: [0, 0, 0] }; hit.n[ax] = -Math.sign(v[ax]); } }
    for (const q of this.parts) { if (q.out && !q.eng) continue; const s = q.box; let a = 0, e = best, ax = -1; for (let k = 0; k < 3 && a <= e; k++) { const l = s[k * 2], h = s[k * 2 + 1]; if (Math.abs(v[k]) < 1e-9) { if (p[k] < l || p[k] > h) e = -1; continue; } let m = (l - p[k]) / v[k], n = (h - p[k]) / v[k]; if (m > n) [m, n] = [n, m]; if (m > a) { a = m; ax = k; } e = Math.min(e, n); } if (a <= e && ax >= 0 && a < best) { best = a; hit = { t: a, n: [0, 0, 0], part: q.k }; hit.n[ax] = -Math.sign(v[ax]); } }
    const lo = Math.max(0, tc - r), hi = Math.min(best, tc + r);
    for (let t = lo; t < hi; t += 0.14) {
      const x = p[0] + v[0] * t, y = p[1] + v[1] * t, z = p[2] + v[2] * t, w = halfAt(d, y, z); if (!w || Math.abs(x) > w) continue;
      const inner = Math.abs(x) < w - 0.16 && y > d.deck + 0.02 && z > -d.L / 2 + 0.2; if (inner) continue; // above the deck, inside the rails
      best = t; hit = { t, n: y < d.deck + 0.1 && y > d.deck - 0.2 && Math.abs(x) < w - 0.16 ? [0, 1, 0] : [Math.sign(x) * 0.9, 0.1, z > d.L * 0.3 ? 0.4 : 0] }; break;
    }
    if (hit) hit.p = [p[0] + v[0] * hit.t, p[1] + v[1] * hit.t, p[2] + v[2] * hit.t];
    return hit;
  }

  // ---------- picture ----------
  locals() { // node positions in the boat's own space
    const b = this.body, R = this.R, c = this.com, rc = b._rc, L = this.L;
    for (let i = 0; i < b.n * 3; i += 3) { const x = b.x[i] - c[0], y = b.x[i + 1] - c[1], z = b.x[i + 2] - c[2]; L[i] = R[0] * x + R[3] * y + R[6] * z + rc[0]; L[i + 1] = R[1] * x + R[4] * y + R[7] * z + rc[1]; L[i + 2] = R[2] * x + R[5] * y + R[8] * z + rc[2]; }
    return L;
  }
  render(dt) {
    const b = this.body, L = this.locals(); let moved = 0; if (!this.lastL) this.lastL = new Float64Array(L.length).fill(1e9);
    for (let i = 0; i < L.length; i++) { const d = Math.abs(L[i] - this.lastL[i]); if (d > moved) moved = d; }
    if (moved > 0.002) { this.lastL.set(L); normals(this, L); this.skin.upload(L, this.nm); }
    const m = this.mesh, s = this.skin.shadowMesh; m.position.copy(this.pos); m.quaternion.copy(this.quat); s.position.copy(this.pos); s.quaternion.copy(this.quat);
    const P = this.lidGeo.attributes.position; this.bilge(); this.lid.visible = this.up[1] > 0.5 && Math.max(...this.flood) < (this.dead ? 0.7 : 0.82); if (this.lid.visible) { for (let i = 0; i < this.lidB.length; i++) { b.evalPoint(this.lidB[i], t1); P.setXYZ(i, t1[0], t1[1], t1[2]); } P.needsUpdate = true; }
    b.evalPoint(this.wheelB, t1); this.wheel.position.set(...t1); this.wheel.quaternion.copy(this.quat).multiply(qTmp.setFromAxisAngle(X, this.def.wheel[3] - Math.PI / 2 + 0.35)); this.wheel.spin.rotation.z = -this.str * 1.9;
    this.wheel.updateMatrixWorld(true);
  }

  // the water you can see inside: flat like the sea whatever the boat does, and it runs to the low side
  bilge() {
    const f = this.flood, d = this.def, NS = 13, on = !d.flush && Math.max(...f) > 0.1 && this.up[1] > 0.35 && !(this.dead && this.deadT > 30); if (!on) { if (this.pool) this.pool.visible = false; return; }
    if (!this.pool) { const g = new THREE.BufferGeometry(), ix = []; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NS * 5 * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(NS * 5 * 3), 3)); for (let i = 0; i < NS - 1; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; ix.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); } g.setIndex(ix); this.pool = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x17454f, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.8, side: THREE.DoubleSide })); this.pool.renderOrder = 3; this.pool.frustumCulled = false; this.scene.add(this.pool); }
    this.pool.visible = true; const P = this.pool.geometry.attributes.position, Q = this.pool.geometry.attributes.normal, R = this.R, uy = Math.max(0.4, R[4]), sx = clamp(-R[3] / uy * 0.6 + this.slosh * 0.22, -0.5, 0.5), sz = clamp(-R[5] / uy * 0.8, -0.3, 0.3), T = this.sea.t;
    for (let i = 0; i < NS; i++) {
      const z = -d.L / 2 + 0.25 + (d.L - 0.6) * i / (NS - 1), u = clamp((z / d.L + 0.5) * COMP - 0.5, 0, COMP - 1), a = Math.min(COMP - 2, Math.floor(u)), k = lerp(f[a], f[a + 1], u - a), gy = section(d, z).gy, lo = d.deck - 0.14, y0 = lo + (gy - lo) * Math.min(1, k * 1.15);
      for (let j = 0; j < 5; j++) { const q = (j - 2) / 2, w = Math.max(0.02, halfAt(d, Math.min(y0, gy - 0.02), z) - 0.09), x = q * w, r = Math.sin(T * 5 + z * 3.1 + x * 2) * 0.012 + Math.sin(T * 3.3 - z * 1.7 + x * 4.1) * 0.012, y = Math.min(gy - 0.03, y0 + x * sx + (z - (a + u - a - 1) * d.L / 3) * sz + r), o = i * 5 + j; this.toWorld([x, y, z], t1); P.setXYZ(o, t1[0], t1[1], t1[2]); const nx = Math.cos(T * 5 + z * 3.1 + x * 2) * 0.05, nz = Math.cos(T * 3.3 - z * 1.7 + x * 4.1) * 0.06; Q.setXYZ(o, nx, 1, nz); }
    }
    P.needsUpdate = Q.needsUpdate = true;
  }

  // ---------- online ----------
  pack() { // shape in body space as millimetres, plus the rigid motion
    const n = this.body.n, f = new Float32Array(NF), L = this.locals(), R = this.body.rest, s = new Int16Array(n * 3 + (n % 2 ? 1 : 0)); for (let i = 0; i < n * 3; i++) s[i] = clamp(Math.round((L[i] - R[i]) * 4000), -32000, 32000);
    f.set([...this.com, ...this.q, ...this.vel, ...this.w, this.hp, ...this.flood, ...this.leak, this.dead ? 1 : 0, this.deadT, this.thr, this.str, this.crunch, this.scrape]); this.parts.forEach((p, i) => { f[PI(i)] = p.out ? -p.hp / p.max - 0.001 : p.hp / p.max; }); f[32] = this.slosh; f[33] = this.turbo ? 1 : 0; f[34] = this.smoke; f[35] = this.nitro; return { f, s };
  }
  unpack(f, s) {
    const T = this.tgt ||= { com: A(), q: [0, 0, 0, 1], age: 0, off: new Float64Array(this.body.n * 3) }; T.com = [f[0], f[1], f[2]]; T.q = [f[3], f[4], f[5], f[6]]; T.age = 0; this.vel = [f[7], f[8], f[9]]; this.w = [f[10], f[11], f[12]]; this.hp = f[13]; for (let i = 0; i < 3; i++) { this.flood[i] = f[14 + i]; this.leak[i] = f[17 + i]; }
    const was = this.dead; this.dead = f[20] > 0.5; this.deadT = f[21]; this.thr = f[22]; this.str = f[23]; this.crunch = f[24]; this.scrape = f[25]; this.slosh = f[32]; this.turbo = f[33] > 0.5; this.smoke = f[34]; this.nitro = f[35]; this.water = (f[14] + f[15] + f[16]) / 3; this.parts.forEach((p, i) => { p.out = f[PI(i)] < 0; p.hp = Math.abs(f[PI(i)]) * p.max; }); for (let i = 0; i < T.off.length; i++) T.off[i] = s[i] / 4000;
    if (!T.init || Math.hypot(T.com[0] - this.com[0], T.com[2] - this.com[2]) > 14) { T.init = true; this.com = T.com.slice(); this.q = T.q.slice(); this.snap = true; } if (this.dead && !was) this.sankSeen = true;
  }
  remoteStep(dt) {
    const T = this.tgt; if (!T) return; T.age += dt; const b = this.body, w = this.w;
    if (T.age < 0.6) { for (let i = 0; i < 3; i++) { T.com[i] += this.vel[i] * dt; } spinQ(T.q, w, dt); for (let i = 0; i < 3; i++) this.com[i] += this.vel[i] * dt; spinQ(this.q, w, dt); }
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 9); this.snap = false; for (let i = 0; i < 3; i++) this.com[i] += (T.com[i] - this.com[i]) * k; const dt4 = this.q[0] * T.q[0] + this.q[1] * T.q[1] + this.q[2] * T.q[2] + this.q[3] * T.q[3], sg = dt4 < 0 ? -1 : 1; let l = 0; for (let i = 0; i < 4; i++) { this.q[i] += (T.q[i] * sg - this.q[i]) * k; l += this.q[i] ** 2; } l = Math.sqrt(l); for (let i = 0; i < 4; i++) this.q[i] /= l;
    this.frame(); const R = this.R, p = this.pos, r = b.rest, O = T.off;
    for (let i = 0; i < b.n * 3; i += 3) { const x = r[i] + O[i], y = r[i + 1] + O[i + 1], z = r[i + 2] + O[i + 2]; b.x[i] = b.p[i] = R[0] * x + R[1] * y + R[2] * z + p.x; b.x[i + 1] = b.p[i + 1] = R[3] * x + R[4] * y + R[5] * z + p.y; b.x[i + 2] = b.p[i + 2] = R[6] * x + R[7] * y + R[8] * z + p.z; }
    if (this.dead) this.deadT += dt;
  }
  dispose() { this.scene.remove(this.mesh, this.skin.shadowMesh, this.lid, this.wheel); if (this.pool) { this.scene.remove(this.pool); this.pool.geometry.dispose(); this.pool.material.dispose(); } this.skin.dispose(); this.mats.forEach(m => m.dispose()); this.lidGeo.dispose(); this.lid.material.dispose(); this.gunView?.dispose(); this.gone = true; }
}
const X = new THREE.Vector3(1, 0, 0), qTmp = new THREE.Quaternion();
function spinQ(q, w, dt) { const a = w[0] * dt / 2, b = w[1] * dt / 2, c = w[2] * dt / 2, [x, y, z, s] = q; q[0] += a * s + b * z - c * y; q[1] += b * s + c * x - a * z; q[2] += c * s + a * y - b * x; q[3] += -a * x - b * y - c * z; const l = Math.hypot(...q); for (let i = 0; i < 4; i++) q[i] /= l; }

// hull against hull. Every contact is equal and opposite; a boat from another computer doesn't move here
export function collideBoats(P, Q, dt) {
  const dx = P.com[0] - Q.com[0], dz = P.com[2] - Q.com[2], r = (P.def.L + Q.def.L) / 2 + 0.6; if (dx * dx + dz * dz > r * r || (P.remote && Q.remote)) return 0; P.close = Q.close = true;
  return one(P, Q, dt) + one(Q, P, dt);
}
function one(P, Q, dt) {
  const pb = P.body, qb = Q.body, d = Q.def, n = A(), L = A(), v1 = A(), v2 = A(); let hit = 0;
  for (const s of P.probes) {
    pb.evalPoint(s.b, t1); Q.toLocal(t1, L); const w = halfAt(d, L[1], L[2]); if (!w) continue; const side = w - Math.abs(L[0]); if (side <= 0) continue;
    const sec = section(d, L[2]), end = L[2] + d.L / 2, top = sec.gy - L[1]; let dep = side; const sl = (halfAt(d, L[1], L[2] + 0.2) - w) / 0.2, ll = Math.hypot(1, sl); n[0] = Math.sign(L[0] || 1) / ll; n[1] = 0; n[2] = -sl / ll; dep = side / ll;
    if (end < dep) { dep = end; n[0] = 0; n[1] = 0; n[2] = -1; } if (top < dep && top < 0.3) { dep = top; n[0] = 0; n[1] = 1; n[2] = 0; }
    Q.dirWorld(n, t2); P.body.evalVel(s.b, v1); const bq = qb.binding(L[0], L[1], L[2]); Q.remote ? Q.velAt(t1, v2) : qb.evalVel(bq, v2);
    const vn = (v1[0] - v2[0]) * t2[0] + (v1[1] - v2[1]) * t2[1] + (v1[2] - v2[2]) * t2[2], want = Math.min(3, dep * 7) - vn; if (want <= 0) continue;
    const cap = Math.max(1400, Math.min(P.def.mass, Q.def.mass) * 0.03), mp = 1 / Math.min(P.def.mass * 0.16, cap), mq = 1 / Math.min(Q.def.mass * 0.16, cap), J = want / (mp + mq) * 0.55; hit = Math.max(hit, -vn); if (-vn > 2.5) P.soft = Q.soft = 0.25;
    const tx = v1[0] - v2[0] - vn * t2[0], ty = v1[1] - v2[1] - vn * t2[1], tz = v1[2] - v2[2] - vn * t2[2], tl = Math.hypot(tx, ty, tz) || 1, f = Math.min(0.25 * J, tl / (mp + mq) * 0.3) / tl, jx = t2[0] * J - tx * f, jy = t2[1] * J - ty * f, jz = t2[2] * J - tz * f;
    if (!P.remote) { pb.applyImpulse(s.b, jx, jy, jz); if (-vn > 2) P.hitComp = clamp(Math.floor((s.p[2] / P.def.L + 0.5) * 3), 0, 2); } if (!Q.remote) { qb.applyImpulse(bq, -jx, -jy, -jz); if (-vn > 2) Q.hitComp = clamp(Math.floor((L[2] / d.L + 0.5) * 3), 0, 2); }
  }
  return hit;
}
function normals(o, L) {
  const b = o.body, { nx, ny, nz } = b, [sx, sy, sz] = b.spacing, NM = (o.nm ||= new Float64Array(b.n * 9)), cnt = (o.nc ||= new Float64Array(b.n)); NM.fill(0); cnt.fill(0); const I = (i, j, k) => (i + nx * (j + ny * k)) * 3, a = A(), e = A(), c = A();
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const p = [I(i, j, k), I(i + 1, j, k), I(i, j + 1, k), I(i + 1, j + 1, k), I(i, j, k + 1), I(i + 1, j, k + 1), I(i, j + 1, k + 1), I(i + 1, j + 1, k + 1)];
    for (let d = 0; d < 3; d++) { const g = p.map(q => L[q + d]); a[d] = (g[1] - g[0] + g[3] - g[2] + g[5] - g[4] + g[7] - g[6]) / (4 * sx); e[d] = (g[2] - g[0] + g[3] - g[1] + g[6] - g[4] + g[7] - g[5]) / (4 * sy); c[d] = (g[4] - g[0] + g[5] - g[1] + g[6] - g[2] + g[7] - g[3]) / (4 * sz); }
    const bc = [e[1] * c[2] - e[2] * c[1], e[2] * c[0] - e[0] * c[2], e[0] * c[1] - e[1] * c[0]], ca = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]], ab = [a[1] * e[2] - a[2] * e[1], a[2] * e[0] - a[0] * e[2], a[0] * e[1] - a[1] * e[0]];
    for (const q of p) { const m = q * 3; for (let r = 0; r < 3; r++) { NM[m + r * 3] += bc[r]; NM[m + r * 3 + 1] += ca[r]; NM[m + r * 3 + 2] += ab[r]; } cnt[q / 3]++; }
  }
  for (let i = 0; i < b.n; i++) for (let e2 = 0; e2 < 9; e2++) NM[i * 9 + e2] /= cnt[i] || 1;
}
