// Night and storms: searchlights, running lights, rain and lightning, and how all of that lands on the water.
import * as THREE from 'three';
import { SKIES } from './sea.js';
import { clamp, damp, dampAng } from './util.js';
const V = THREE.Vector3, BOX = 36, REACH = 120, R = n => (Math.random() - 0.5) * 2 * n;
export class Weather {
  constructor(scene, sv, fx, sea) {
    this.scene = scene; this.sv = sv; this.fx = fx; this.sea = sea; this.k = SKIES.day; this.f = 0; this.next = 8; this.later = []; this.g = new THREE.Group(); scene.add(this.g); this.wind = new V(3.5, -19, 2);
    this.spots = [0, 1].map(() => { const l = new THREE.SpotLight(0xfff1d6, 0, REACH, 0.15, 0.55, 1.2); l.visible = false; this.g.add(l, l.target); return l; });
    const cone = new THREE.CylinderGeometry(0.02, 1, 1, 28, 1, true); cone.translate(0, -0.5, 0); cone.rotateX(-Math.PI / 2); // points along +z, 1 long, 1 wide at the far end
    this.bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexShader: 'varying float h; varying vec3 n, p; void main(){ h = position.z; n = normalize(normalMatrix * normal); vec4 q = modelViewMatrix * vec4(position, 1.0); p = q.xyz; gl_Position = projectionMatrix * q; }', fragmentShader: 'varying float h; varying vec3 n, p; void main(){ float e = abs(dot(normalize(n), normalize(p))); gl_FragColor = vec4(vec3(1.0, 0.93, 0.8) * pow(max(1.0 - h, 0.0), 1.6) * e * e * 0.42 * smoothstep(0.4, 5.0, -p.z), 1.0); }' });
    this.cones = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(cone, this.bm); m.frustumCulled = false; m.visible = false; m.renderOrder = 8; this.g.add(m); return m; });
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.12, 'rgba(255,255,255,.75)'); gr.addColorStop(0.35, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const g = this.lg = new THREE.BufferGeometry(); this.lp = new Float32Array(64 * 3); this.lc = new Float32Array(64 * 3); g.setAttribute('position', new THREE.BufferAttribute(this.lp, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.lc, 3)); this.lamps = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false })); this.lamps.frustumCulled = false; this.lamps.renderOrder = 8; this.g.add(this.lamps);
    const N = 5200, b = new Float32Array(N * 12), q = new Float32Array(N * 8), ix = new Uint32Array(N * 6); for (let i = 0; i < N; i++) { const s = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX]; for (let k = 0; k < 4; k++) { b.set(s, i * 12 + k * 3); q[i * 8 + k * 2] = k & 1 ? 1 : -1; q[i * 8 + k * 2 + 1] = k >> 1; } ix.set([0, 1, 2, 2, 1, 3].map(v => v + i * 4), i * 6); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(b, 3)); rg.setAttribute('q', new THREE.BufferAttribute(q, 2)); rg.setIndex(new THREE.BufferAttribute(ix, 1)); this.N = N;
    this.ru = { uO: { value: new V() }, uW: { value: this.wind }, uC: { value: new THREE.Color() } };
    this.rain = new THREE.Mesh(rg, new THREE.ShaderMaterial({ uniforms: this.ru, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `attribute vec2 q; uniform vec3 uO, uW; varying float a; void main(){ vec3 c = cameraPosition, P = mod(position + uO - c, ${BOX}.0) - ${BOX / 2}.0 + c, d = P - c; float l = length(d); vec3 s = normalize(cross(uW, d)) * (0.0035 + l * 0.0007) * q.x; P += s - uW * 0.032 * q.y; a = smoothstep(0.6, 2.5, l) * smoothstep(${BOX / 2}.0, ${BOX / 4}.0, l) * (1.0 - q.y * 0.6); gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0); }`, fragmentShader: 'uniform vec3 uC; varying float a; void main(){ gl_FragColor = vec4(uC, a * 0.34);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); this.rain.frustumCulled = false; this.rain.visible = false; this.rain.renderOrder = 11; this.rain.layers.set(1); this.g.add(this.rain);
  }
  // call after the sky is set
  set(name) { const k = this.k = SKIES[name] || SKIES.day, sv = this.sv, u = sv.u; this.f = 0; this.base = { low: u.uLow.value.clone(), top: u.uTop.value.clone(), fog: u.uFog.value.clone(), h: sv.hemi.intensity }; this.spots.forEach(l => { l.visible = !!k.night; }); this.rain.visible = !!k.rain; this.ru.uC.value.copy(u.uLow.value).multiplyScalar(1.3).addScalar(k.night ? 0.12 : 0.22); this.next = 3 + Math.random() * 5; this.later = []; this.drop(); }
  drop() { if (this.bolt) { this.g.remove(this.bolt); this.bolt.geometry.dispose(); this.bolt.material.dispose(); this.bolt = null; } }
  strike(cam) {
    this.drop(); const a = Math.random() * 6.283, d = 240 + Math.random() * 300, x = cam.position.x + Math.sin(a) * d, z = cam.position.z + Math.cos(a) * d, sx = Math.cos(a), sz = -Math.sin(a), P = [], add = (p, q, w) => { const A = [p[0] - sx * w, p[1], p[2] - sz * w], B = [p[0] + sx * w, p[1], p[2] + sz * w], C = [q[0] - sx * w, q[1], q[2] - sz * w], D = [q[0] + sx * w, q[1], q[2] + sz * w]; P.push(...A, ...B, ...C, ...C, ...B, ...D); };
    const run = (p, y1, w, kids) => { while (p[1] > y1) { const q = [p[0] + R(7) * sx, p[1] - 5 - Math.random() * 8, p[2] + R(7) * sz]; add(p, q, w); if (kids && Math.random() < 0.16) run(q, q[1] - 20 - Math.random() * 50, w * 0.45, false); p = q; } }; run([x + R(30), 210, z + R(30)], -1, 0.55, true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); this.bolt = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.9, 3.6), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.AdditiveBlending })); this.bolt.frustumCulled = false; this.g.add(this.bolt); this.f = 1; this.later.push({ t: Math.max(0, d / 340 - 0.9), p: [x, 60, z] });
  }
  // o: { boats, users(b) -> who steers, cam, flash, fx, sound }
  update(dt, o) {
    const k = this.k, u = this.sv.u, cam = o.cam;
    if (k.night) {
      const L = o.boats.filter(b => !b.dead && !b.gone).map(b => ({ b, d: Math.hypot(b.com[0] - cam.position.x, b.com[2] - cam.position.z) })).sort((a, b) => a.d - b.d); let n = 0; const z = o.extra ? 0.3 : 1, lamp = (p, r, g, b) => { if (n > 63) return; r *= z; g *= z; b *= z; this.lp.set(p, n * 3); this.lc.set([r, g, b], n * 3); n++; };
      for (let i = 0; i < 10; i++) {
        const q = L[i], m = this.cones[i]; m.visible = !!q && q.d < 420; if (i < 4) { u.uSa.value[i].w = 0; } if (!q) { if (this.spots[i]) this.spots[i].intensity = 0; continue; }
        const b = q.b, D = b.def, h = o.users(b), Y = h ? h.yaw : b.yaw, p = h ? clamp(h.pitch, -0.35, 0.12) : -0.05, A = b.lamp ||= { y: Y, p }; A.y = dampAng(A.y, Y, 6, dt); A.p = damp(A.p, p - 0.05, 6, dt); const at = b.toWorld([0, D.free + D.sheer + 0.45, D.L * 0.47]), d = new V(Math.sin(A.y) * Math.cos(A.p), Math.sin(A.p), Math.cos(A.y) * Math.cos(A.p));
        m.position.set(...at); m.lookAt(at[0] + d.x, at[1] + d.y, at[2] + d.z); m.scale.set(REACH * 0.13, REACH * 0.13, REACH * 0.85); lamp(at, 1, 0.95, 0.85); if (i < 4) { u.uSa.value[i].set(at[0], at[1], at[2], 1); u.uSb.value[i].copy(d); } const l = this.spots[i]; if (l) { l.position.set(...at); l.target.position.set(at[0] + d.x * 20, at[1] + d.y * 20, at[2] + d.z * 20); l.target.updateMatrixWorld(); l.intensity = 1500; }
        if (q.d < 420) { const w = D.B * 0.42, y = D.free + 0.35; lamp(b.toWorld([w, y, D.L * 0.2]), 0.9, 0.06, 0.04); lamp(b.toWorld([-w, y, D.L * 0.2]), 0.04, 0.8, 0.2); lamp(b.toWorld([0, y + 0.3, -D.L * 0.46]), 0.7, 0.7, 0.65); }
      }
      this.lg.setDrawRange(0, n); this.lg.attributes.position.needsUpdate = this.lg.attributes.color.needsUpdate = true; this.lamps.visible = true; this.lamps.material.size = o.extra ? 1 : 1.4;
    } else { this.lamps.visible = false; for (const m of this.cones) m.visible = false; }
    if (k.lit) this.fx.lights.forEach((l, i) => u.uPt.value[i].set(l.position.x, l.position.y, l.position.z, l.intensity)); // gunfire and blasts on the water
    if (k.rain) { this.rain.geometry.setDrawRange(0, Math.round(this.N * clamp(o.fx * 0.6, 0.15, 1)) * 6); const O = this.ru.uO.value; O.addScaledVector(this.wind, dt); for (const a of ['x', 'y', 'z']) O[a] = ((O[a] % BOX) + BOX) % BOX; }
    if (k.bolts) { this.next -= dt; if (this.next <= 0) { this.next = 7 + Math.random() * 14; this.strike(cam); } }
    for (const q of this.later) if ((q.t -= dt) <= 0) o.sound('thunder', q.p, 1); this.later = this.later.filter(q => q.t > 0);
    if (this.f > 0) { this.f = this.f < 0.012 ? 0 : this.f * Math.exp(-dt * 5.5); const f = o.flash ? this.f : 0, b = this.base; u.uLow.value.setRGB(b.low.r + f * 0.2, b.low.g + f * 0.23, b.low.b + f * 0.32); u.uTop.value.setRGB(b.top.r + f * 0.12, b.top.g + f * 0.14, b.top.b + f * 0.22); u.uFog.value.setRGB(b.fog.r + f * 0.14, b.fog.g + f * 0.16, b.fog.b + f * 0.22); this.scene.fog.color.copy(u.uFog.value); this.sv.hemi.intensity = b.h * (1 + f * 2.4) + f * 0.8; if (this.bolt) { this.bolt.material.opacity = clamp(this.f * 1.6, 0, 1); if (this.f < 0.06) this.drop(); } }
  }
  dispose() { this.drop(); this.scene.remove(this.g); this.g.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); this.spots.forEach(l => l.dispose()); }
}
