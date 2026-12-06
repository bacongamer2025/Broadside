// What happens to the finished picture on the Max setting: contact shading, sun rays, glow and sharpening.
import * as THREE from 'three';
import { cloudNoise } from './lush.js';
const VS = 'varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEP = /* glsl */`uniform sampler2D tD; uniform vec2 uNF; uniform vec2 uPr; float lin(vec2 u){ float z = textureLod(tD, u, 0.0).r * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); } vec3 vp(vec2 u){ float d = lin(u); return vec3((u * 2.0 - 1.0) / uPr * d, -d); }`;
const IGN = 'float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';
export class Post {
  constructor(r) {
    this.r = r; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.q.frustumCulled = false; this.s = new THREE.Scene(); this.s.add(this.q); this.w = this.h = 0;
    const u = this.u = { tC: { value: null }, tD: { value: null }, tA: { value: null }, tB: { value: null }, tR: { value: null }, tS: { value: null }, uNF: { value: new THREE.Vector2() }, uPr: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, uDir: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector3() }, uSunC: { value: new THREE.Color() }, uT: { value: 0 }, tG: { value: null }, tV: { value: null }, tL: { value: null }, tSh: { value: null }, uShM: { value: new THREE.Matrix4() }, uIV: { value: new THREE.Matrix4() }, uSd: { value: new THREE.Vector3() }, uVol: { value: null }, uCl: { value: new THREE.Vector4() }, uSky: { value: new THREE.Color() } };
    const m = this.mk = (f, x = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: f, depthTest: false, depthWrite: false, toneMapped: false, ...x });
    this.mAO = m(`varying vec2 vU; uniform vec2 uPx; uniform mat4 uIV; ${DEP}${IGN}
      void main(){ vec2 sz = vec2(textureSize(tD, 0)), U = (floor(vU * sz) + 0.5) / sz; vec3 p = vp(U); if (-p.z > 220.0) { gl_FragColor = vec4(1.0, 220.0, 0.0, 1.0); return; }
        vec2 e = uPx; vec3 l = p - vp(U - vec2(e.x, 0.0)), r = vp(U + vec2(e.x, 0.0)) - p, b = p - vp(U - vec2(0.0, e.y)), t = vp(U + vec2(0.0, e.y)) - p; vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
        // open water is not smooth enough up close to be shaded like the rest
        float flat_ = step(abs((uIV * vec4(p, 1.0)).y), 1.6) * smoothstep(0.75, 0.92, dot(n, normalize((vec4(0.0, 1.0, 0.0, 0.0) * uIV).xyz)));
        float o = 0.0, j = ign(gl_FragCoord.xy) * 6.283; for (int k = 0; k < 2; k++) { float R = k == 0 ? 0.45 : 1.9, s = 0.0; vec2 rad = min(R * uPr * 0.5 / -p.z, vec2(0.16));
          for (int i = 0; i < 14; i++) { float a = j + float(i) * 2.39996, q = sqrt((float(i) + 0.5) / 14.0); vec3 v = vp(U + vec2(cos(a), sin(a)) * rad * q) - p; float d2 = dot(v, v); s += max(dot(n, v) / sqrt(d2 + 1e-5) - 0.12 - 0.3 * flat_, 0.0) * smoothstep(R * R * 2.2, 0.0, d2); } o += s / 14.0 * (k == 0 ? 1.5 : 1.7); }
        gl_FragColor = vec4(mix(clamp(1.0 - o, 0.0, 1.0), 1.0, smoothstep(120.0, 220.0, -p.z)), -p.z, 0.0, 1.0); }`);
    this.mBl = m(`varying vec2 vU; uniform sampler2D tA; uniform vec2 uDir; void main(){ vec2 c = textureLod(tA, vU, 0.0).rg; float s = c.r, w = 1.0; for (int i = -4; i <= 4; i++) { if (i == 0) continue; vec2 a = textureLod(tA, vU + uDir * float(i), 0.0).rg; float k = exp(-abs(a.g - c.g) * 14.0 / (0.4 + c.g * 0.12)) * (1.0 - abs(float(i)) * 0.16); s += a.r * k; w += k; } gl_FragColor = vec4(s / w, c.g, 0.0, 1.0); }`);
    this.mSun = m(`varying vec2 vU; uniform sampler2D tC, tD; uniform vec3 uSun; uniform vec2 uPr; void main(){ vec3 c = min(textureLod(tC, vU, 0.0).rgb, vec3(5.0)); float sky = step(0.99999, textureLod(tD, vU, 0.0).r), d = length((vU - uSun.xy) / uPr); gl_FragColor = vec4(max(c - 0.55, 0.0) * sky * exp(-d * d * 10.0) , 1.0); }`);
    this.mRay = m(`varying vec2 vU; uniform sampler2D tS; uniform vec3 uSun; ${IGN} void main(){ vec2 d = (uSun.xy - vU) / 64.0 * 0.92, p = vU + d * ign(gl_FragCoord.xy); vec3 s = vec3(0.0); float w = 1.0; for (int i = 0; i < 64; i++) { vec2 b = step(vec2(0.0), p) * step(p, vec2(1.0)); s += textureLod(tS, p, 0.0).rgb * w * b.x * b.y; w *= 0.972; p += d; } gl_FragColor = vec4(s / 36.0, 1.0); }`);
    this.mDn = m(`varying vec2 vU; uniform sampler2D tB; uniform vec2 uPx; uniform float uT; vec3 g(vec2 o){ return min(textureLod(tB, vU + o * uPx, 0.0).rgb, vec3(24.0)); } void main(){ vec3 c = g(vec2(0.0)) * 0.125 + (g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1))) * 0.125 + (g(vec2(-2, 0)) + g(vec2(2, 0)) + g(vec2(0, 2)) + g(vec2(0, -2))) * 0.0625 + (g(vec2(-2, -2)) + g(vec2(2, -2)) + g(vec2(-2, 2)) + g(vec2(2, 2))) * 0.03125; if (uT > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.0, 3.2, l) / (1.0 + l * 0.12); } gl_FragColor = vec4(c, 1.0); }`);
    this.mUp = m(`varying vec2 vU; uniform sampler2D tB; uniform vec2 uPx; vec3 g(float x, float y){ return textureLod(tB, vU + vec2(x, y) * uPx, 0.0).rgb; } void main(){ gl_FragColor = vec4((g(0.0, 0.0) * 4.0 + (g(-1.0, 0.0) + g(1.0, 0.0) + g(0.0, 1.0) + g(0.0, -1.0)) * 2.0 + g(-1.0, -1.0) + g(1.0, -1.0) + g(-1.0, 1.0) + g(1.0, 1.0)) / 16.0 * 0.85, 1.0); }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.mOut = m(`varying vec2 vU; uniform sampler2D tC, tA, tB, tR; uniform vec2 uPx; uniform vec3 uSun, uSunC; uniform float uT; ${IGN}
      #ifdef BEAST
      uniform sampler2D tG, tV; uniform highp sampler3D uVol; uniform vec3 uSd; uniform vec4 uCl; uniform mat4 uIV; ${DEP}
      #endif
      vec3 tm(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); } vec3 ti(vec3 c){ return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3); }
      void main(){ vec3 m = tm(textureLod(tC, vU, 0.0).rgb), a = tm(textureLod(tC, vU + vec2(uPx.x, 0.0), 0.0).rgb), b = tm(textureLod(tC, vU - vec2(uPx.x, 0.0), 0.0).rgb), d = tm(textureLod(tC, vU + vec2(0.0, uPx.y), 0.0).rgb), e = tm(textureLod(tC, vU - vec2(0.0, uPx.y), 0.0).rgb), lo = min(m, min(min(a, b), min(d, e))), hi = max(m, max(max(a, b), max(d, e)));
        vec3 c = ti(min(clamp(m + (m * 4.0 - a - b - d - e) * 0.16, lo, hi), vec3(0.995))); float o = textureLod(tA, vU, 0.0).r;
        #ifdef BEAST
        vec4 gi = textureLod(tG, vU, 0.0); o = gi.a; vec3 P = vp(vU), W = (uIV * vec4(P, 1.0)).xyz; float solid = step(textureLod(tD, vU, 0.0).r, 0.99999);
        { // clouds shade the land and the sea as they pass
          vec3 q = W + uSd * (560.0 - W.y) / max(uSd.y, 0.16) + vec3(uCl.y * 7.0, 0.0, uCl.y * 4.0); float big = textureLod(uVol, vec3(q.xz * 0.000105, 0.37), 0.0).r, b = textureLod(uVol, q * vec3(0.00042, 0.0006, 0.00042), 0.0).r, d = b - (1.0 - clamp(uCl.x * 0.78 - 0.07 + (big - 0.5) * 1.5, 0.0, 0.95)) * 0.66; c *= 1.0 - solid * smoothstep(0.0, 0.13, d) * uCl.z; }
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)); c += solid * gi.rgb * (c / (lum + 0.18)) * 0.55;
        #endif
        c *= mix(vec3(1.0), vec3(o) + (1.0 - o) * c * 0.25, 0.85);
        c += textureLod(tB, vU, 0.0).rgb * 0.16 + textureLod(tR, vU, 0.0).rgb * uSun.z; vec2 q = vU - 0.5; c *= 1.0 - dot(q, q) * 0.28;
        #ifdef BEAST
        { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) s += textureLod(tV, vU + (vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0) * uPx * 1.5, 0.0).rgb; c += s * 0.25; } c = pow(max(c, 0.0) * 1.42, vec3(1.3)); c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.28), 0.0);
        #endif
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (ign(gl_FragCoord.xy + uT) - 0.5) / 160.0; }`, { toneMapped: true });
  }
  beast(scene) {
    const m = this.mk, u = this.u; u.uVol.value = cloudNoise(); this.mOut2 = this.mOut.clone(); this.mOut2.uniforms = u; this.mOut2.defines = { BEAST: 1 };
    // light that has already hit something nearby: 40 looks around every point, for both shade and colour
    this.mGI = m(`varying vec2 vU; uniform mat4 uIV; uniform vec2 uPx; uniform sampler2D tL; ${DEP}${IGN}
      void main(){ vec2 sz = vec2(textureSize(tD, 0)), U = (floor(vU * sz) + 0.5) / sz; vec3 p = vp(U); if (-p.z > 260.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } vec2 e = uPx; vec3 l = p - vp(U - vec2(e.x, 0.0)), r = vp(U + vec2(e.x, 0.0)) - p, b = p - vp(U - vec2(0.0, e.y)), t = vp(U + vec2(0.0, e.y)) - p; vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
        float flat_ = step(abs((uIV * vec4(p, 1.0)).y), 1.6) * smoothstep(0.75, 0.92, dot(n, normalize((vec4(0.0, 1.0, 0.0, 0.0) * uIV).xyz))); float o = 0.0, j = ign(gl_FragCoord.xy), R = 2.6; vec3 g = vec3(0.0); vec2 rad = min(R * uPr * 0.5 / -p.z, vec2(0.25));
        for (int i = 0; i < 40; i++) { float a = (j + float(i) * 0.381966) * 6.28318, q = (float(i) + j) / 40.0; q *= q; vec2 w = U + vec2(cos(a), sin(a)) * rad * max(q, 0.004); if (w.x < 0.0 || w.y < 0.0 || w.x > 1.0 || w.y > 1.0) continue; vec3 v = vp(w) - p; float d2 = dot(v, v), c = max(dot(n, v) / sqrt(d2 + 1e-5) - 0.1 - 0.3 * flat_, 0.0), f = smoothstep(R * R * 1.8, 0.0, d2); o += c * f; g += min(textureLod(tL, w, 0.0).rgb, vec3(4.0)) * c * f; }
        float far = smoothstep(150.0, 260.0, -p.z); gl_FragColor = vec4(g / 40.0 * 2.2 * (1.0 - far), mix(clamp(1.0 - o / 40.0 * 2.1, 0.0, 1.0), 1.0, far)); }`);
    this.mGB = m(`varying vec2 vU; uniform sampler2D tG; uniform vec2 uDir; ${DEP} void main(){ float z = lin(vU); vec4 s = textureLod(tG, vU, 0.0); float w = 1.0; for (int i = -5; i <= 5; i++) { if (i == 0) continue; vec2 q = vU + uDir * float(i); float k = exp(-abs(lin(q) - z) * 12.0 / (0.4 + z * 0.12)) * exp(-float(i * i) * 0.06); s += textureLod(tG, q, 0.0) * k; w += k; } gl_FragColor = s / w; }`);
    // sunlight in the air, stopped by everything that throws a shadow
    this.mVol = m(`#include <packing>
      varying vec2 vU; uniform sampler2D tSh; uniform mat4 uShM, uIV; uniform vec3 uSd, uSunC; uniform vec4 uCl; ${DEP}${IGN}
      void main(){ vec3 p = vp(vU); float L = length(p), far = min(L, 170.0); vec3 o = (uIV * vec4(0.0, 0.0, 0.0, 1.0)).xyz, d = normalize((uIV * vec4(p, 0.0)).xyz); float st = far / 48.0, t = st * ign(gl_FragCoord.xy), s = 0.0;
        for (int i = 0; i < 48; i++) { vec3 w = o + d * t; vec4 c = uShM * vec4(w, 1.0); vec3 q = c.xyz / c.w; float lit = 1.0; if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) lit = step(q.z - 0.0006, unpackRGBAToDepth(textureLod(tSh, q.xy, 0.0))); s += lit * exp(-max(w.y, 0.0) * 0.035) * st; t += st; }
        float mu = dot(d, uSd), g = 0.72, ph = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); gl_FragColor = vec4(uSunC * s * (0.00022 + 0.00034 * ph) * uCl.w, 1.0); }`);
  }
  size(w, h) {
    if (this.w === w && this.h === h) return; this.free(); this.w = w; this.h = h; const H = THREE.HalfFloatType, t = (k, o = {}) => new THREE.WebGLRenderTarget(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), { type: H, depthBuffer: false, ...o });
    this.main = t(1, { depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); this.ao = [t(0.5), t(0.5)]; this.sun = t(0.5); this.gi = this.lvl ? [t(0.5), t(0.5)] : []; this.vol = this.lvl ? t(0.5) : null; this.sm = this.lvl ? t(0.25) : null; this.ray = t(0.5); this.bl = [1, 2, 3, 4, 5, 6].map(i => t(0.5 ** i));
  }
  free() { if (!this.main) return; this.main.depthTexture.dispose(); for (const t of [this.main, ...this.ao, this.sun, this.ray, ...this.bl, ...this.gi, this.vol, this.sm]) t?.dispose(); this.main = null; this.w = this.h = 0; }
  pass(m, to) { this.q.material = m; this.r.setRenderTarget(to); this.r.render(this.s, this.cam); }
  // draw one view. vp: where it goes on the screen, in points; w and h: its size in real dots
  render(scene, cam, vp, w, h, sunDir, t, B) {
    if (B && !this.mGI) this.beast(); if (!!B !== !!this.lvl) { this.free(); this.lvl = B ? 1 : 0; }
    const r = this.r, u = this.u, sc = r.getScissorTest(); this.size(Math.max(2, Math.round(w)), Math.max(2, Math.round(h))); r.setScissorTest(false); r.setRenderTarget(this.main); r.clear(); r.render(scene, cam); const au = r.shadowMap.autoUpdate, ac = r.autoClear; r.shadowMap.autoUpdate = false; r.autoClear = false;
    const P = cam.projectionMatrix.elements, px = (T) => u.uPx.value.set(1 / T.width, 1 / T.height); u.tC.value = this.main.texture; u.tD.value = this.main.depthTexture; u.uNF.value.set(cam.near, cam.far); u.uPr.value.set(P[0], P[5]); px(this.main); u.uIV.value.copy(cam.matrixWorld);
    if (B) {
      const s = B.sky, hi = s.uSunDir.value.y; u.uIV.value.copy(cam.matrixWorld); u.uSd.value.copy(s.uSunDir.value); u.uSunC.value.copy(B.light.color).multiplyScalar(B.light.intensity); u.uCl.value.set(s.uCloud.value, s.uT.value, s.uCloud.value > 0.7 ? 0.12 : 0.42, s.uCloud.value > 0.7 ? 0.35 : hi < 0.35 ? 0.5 : 0.3);
      u.tB.value = this.main.texture; u.uT.value = 0; this.pass(this.mDn, this.sm); u.tL.value = this.sm.texture; this.pass(this.mGI, this.gi[0]);
      for (const k of [1, 2]) { u.tG.value = this.gi[0].texture; u.uDir.value.set(k / this.gi[0].width, 0); this.pass(this.mGB, this.gi[1]); u.tG.value = this.gi[1].texture; u.uDir.value.set(0, k / this.gi[0].height); this.pass(this.mGB, this.gi[0]); } u.tG.value = this.gi[0].texture;
      if (B.light.shadow.map) { u.tSh.value = B.light.shadow.map.texture; u.uShM.value.copy(B.light.shadow.matrix); this.pass(this.mVol, this.vol); } u.tV.value = this.vol.texture;
    }
    if (!B) this.pass(this.mAO, this.ao[0]); if (!B) { u.tA.value = this.ao[0].texture; u.uDir.value.set(1 / this.ao[0].width, 0); this.pass(this.mBl, this.ao[1]); u.tA.value = this.ao[1].texture; u.uDir.value.set(0, 1 / this.ao[0].height); this.pass(this.mBl, this.ao[0]); u.tA.value = this.ao[0].texture; }
    v.copy(sunDir).transformDirection(cam.matrixWorldInverse); const f = -v.z; if (f > 0.05) { u.uSun.value.set(v.x / f * P[0] * 0.5 + 0.5, v.y / f * P[5] * 0.5 + 0.5, 0); const e = Math.max(Math.abs(u.uSun.value.x - 0.5), Math.abs(u.uSun.value.y - 0.5)); u.uSun.value.z = 0.75 * Math.max(0, Math.min(1, (1.25 - e) / 0.6)); } else u.uSun.value.z = 0;
    if (u.uSun.value.z > 0) { this.pass(this.mSun, this.sun); u.tS.value = this.sun.texture; this.pass(this.mRay, this.ray); } u.tR.value = this.ray.texture;
    let src = this.main; this.bl.forEach((b, i) => { u.tB.value = src.texture; px(src); u.uT.value = i ? 0 : 1; this.pass(this.mDn, b); src = b; }); for (let i = this.bl.length - 1; i > 0; i--) { u.tB.value = this.bl[i].texture; px(this.bl[i]); this.pass(this.mUp, this.bl[i - 1]); }
    u.tB.value = this.bl[0].texture; u.uT.value = (t * 60 | 0) % 64; px(this.main); r.setRenderTarget(null); r.setScissorTest(sc); r.setViewport(...vp); this.pass(B ? this.mOut2 : this.mOut, null); r.shadowMap.autoUpdate = au; r.autoClear = ac;
  }
  dispose() { this.free(); for (const m of [this.mAO, this.mBl, this.mSun, this.mRay, this.mDn, this.mUp, this.mOut, this.mGI, this.mGB, this.mVol, this.mOut2]) m?.dispose(); }
}
const v = new THREE.Vector3();
