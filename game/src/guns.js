// Weapons: how they look, where the hands go, and what they do.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder } from './boatModels.js';
import { clamp, damp, angDiff } from './util.js';

// dmg: to people, hull: to boats, v: shell speed, spread in radians
export const WEAPONS = [
  { id: 'rifle', name: 'Assault rifle', dmg: 21, hull: 4.5, rate: 9, mag: 30, reload: 2.1, v: 380, spread: 0.011, ads: 0.0022, kick: 0.011, g: 4, auto: true, zoom: 0.55, snd: 'rifle' },
  { id: 'shotgun', name: 'Shotgun', dmg: 13, hull: 3.4, pellets: 9, rate: 1.15, mag: 6, reload: 0.55, shell: true, v: 260, spread: 0.045, ads: 0.032, kick: 0.05, g: 8, zoom: 0.75, snd: 'shotgun', range: 60 },
  { id: 'launcher', name: 'Rocket', dmg: 130, hull: 175, blast: 4.6, rate: 0.7, mag: 1, reload: 2.6, v: 62, spread: 0.006, ads: 0.0015, kick: 0.07, g: 1.6, rocket: true, zoom: 0.5, snd: 'rocket', carry: 6 },
  { id: 'pistol', name: 'Pistol', dmg: 27, hull: 4, rate: 5.5, mag: 15, reload: 1.35, v: 330, spread: 0.013, ads: 0.0035, kick: 0.014, g: 5, zoom: 0.7, snd: 'pistol', pistol: true },
  { id: 'wrench', name: 'Wrench', dmg: 45, hull: 12, melee: true, rate: 1.8, mag: 0, reload: 0, kick: 0, zoom: 1, snd: 'clank' },
];
export const MOUNTED = {
  mg: { name: 'Machine gun', dmg: 27, hull: 8.5, rate: 11, v: 420, spread: 0.007, kick: 0.004, g: 4, heat: 0.028, cool: 0.36, snd: 'mg', pitch: [-0.5, 1.15], arc: Math.PI, turn: 3.2, zoom: 0.6, big: 1 },
  auto: { name: 'Autocannon', dmg: 60, hull: 36, blast: 1.7, rate: 3.6, v: 260, spread: 0.004, kick: 0.013, g: 5, heat: 0.075, cool: 0.34, snd: 'auto', pitch: [-0.3, 1.1], arc: 2.35, turn: 2.0, zoom: 0.5, big: 2 },
  rocket: { name: 'Rocket pod', dmg: 85, hull: 78, blast: 3.2, rate: 2.2, v: 95, spread: 0.012, kick: 0.012, g: 1.5, heat: 0.17, cool: 0.2, snd: 'rocket', pitch: [-0.25, 0.8], arc: 2.35, turn: 1.9, zoom: 0.5, big: 2, rocket: true },
  heavy: { name: 'Deck gun', dmg: 150, hull: 215, blast: 5.2, rate: 0.42, v: 150, spread: 0.003, kick: 0.09, g: 9.8, heat: 0, cool: 1, snd: 'heavy', pitch: [-0.22, 0.7], arc: 2.35, turn: 1.15, zoom: 0.45, big: 3 },
  aa: { name: 'Anti-air gun', dmg: 34, hull: 15, blast: 1.2, prox: 6.5, air: 46, life: 1.5, rate: 4.4, v: 330, spread: 0.007, kick: 0.004, g: 4, heat: 0.05, cool: 0.3, snd: 'auto', pitch: [-0.18, 1.4], arc: Math.PI, turn: 2.6, zoom: 0.55, big: 2 },
  main: { name: 'Main guns', dmg: 170, hull: 135, blast: 6, rate: 0.17, v: 210, spread: 0.0045, kick: 0.035, push: 60, g: 9.8, heat: 0, cool: 1, snd: 'heavy', pitch: [-0.09, 0.6], arc: 2.4, turn: 0.62, zoom: 0.4, big: 3, barrels: 3, gap: 0.62, inside: true },
};

const MATS = () => (MATS.m ||= [
  new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.42, metalness: 0.75 }), // steel
  new THREE.MeshStandardMaterial({ color: 0x1a1b1c, roughness: 0.8 }),                   // polymer
  new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.6 }),                   // wood
  new THREE.MeshStandardMaterial({ color: 0x59604a, roughness: 0.75, metalness: 0.1 }),  // green paint
  new THREE.MeshStandardMaterial({ color: 0xb5872f, roughness: 0.35, metalness: 0.85 }), // brass
  new THREE.MeshStandardMaterial({ color: 0x9aa1a6, roughness: 0.3, metalness: 0.9 }),   // bright steel
  new THREE.MeshStandardMaterial({ color: 0x79838a, roughness: 0.6, metalness: 0.25 }),  // navy grey
  new THREE.MeshBasicMaterial({ color: 0xff3020 }),                                      // sight dot
]);
const ST = 0, PO = 1, WO = 2, GR = 3, BR = 4, BS = 5, NG = 6, DOT = 7;
const mesh = f => { const b = new Builder(); f(b); const m = new THREE.Mesh(b.build(), MATS()); m.castShadow = true; return m; };
const tubeZ = (b, m, r0, r1, l, x, y, z, seg = 14) => b.cyl(m, r1, r0, l, x, y, z, Math.PI / 2, 0, seg); // barrel along z

// origin = pistol grip, +z = muzzle. Anchors are where the palms sit.
const MODELS = {
  rifle() {
    const body = mesh(b => {
      b.box(ST, 0.044, 0.062, 0.25, 0, 0.065, 0.05, 0, 0, 0, 0.007).box(PO, 0.046, 0.045, 0.2, 0, 0.026, 0.05, 0, 0, 0, 0.006); b.box(PO, 0.034, 0.12, 0.045, 0, -0.045, -0.012, -0.3, 0, 0, 0.012); b.box(PO, 0.05, 0.056, 0.23, 0, 0.066, 0.285, 0, 0, 0, 0.012);
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.box(ST, 0.004, 0.018, 0.026, s * 0.0255, 0.068, 0.2 + i * 0.042); for (let i = 0; i < 13; i++) b.box(ST, 0.022, 0.008, 0.011, 0, 0.1, -0.05 + i * 0.03);
      tubeZ(b, ST, 0.0105, 0.009, 0.22, 0, 0.066, 0.49); tubeZ(b, ST, 0.014, 0.014, 0.055, 0, 0.066, 0.6); for (let i = 0; i < 3; i++) b.box(PO, 0.03, 0.006, 0.006, 0, 0.066, 0.585 + i * 0.013); b.box(ST, 0.012, 0.05, 0.014, 0, 0.105, 0.385); b.box(PO, 0.006, 0.026, 0.06, 0, -0.012, 0.045);
      tubeZ(b, ST, 0.015, 0.015, 0.16, 0, 0.058, -0.14); b.box(PO, 0.036, 0.11, 0.15, 0, 0.038, -0.25, 0, 0, 0, 0.012); b.box(PO, 0.038, 0.13, 0.022, 0, 0.03, -0.33, 0, 0, 0, 0.008); // stock
      tubeZ(b, PO, 0.021, 0.021, 0.07, 0, 0.137, 0.05, 20); b.box(ST, 0.026, 0.026, 0.045, 0, 0.113, 0.05); b.box(DOT, 0.0022, 0.0022, 0.001, 0, 0.137, 0.052); b.box(ST, 0.004, 0.012, 0.05, 0.024, 0.07, 0.05); // red dot
    });
    const mag = mesh(b => { b.box(PO, 0.027, 0.085, 0.062, 0, -0.035, 0, 0.06, 0, 0, 0.006).box(PO, 0.027, 0.085, 0.062, 0, -0.105, 0.011, 0.22, 0, 0, 0.006).box(BR, 0.012, 0.012, 0.045, 0, 0.012, 0); });
    const bolt = mesh(b => { b.box(BS, 0.03, 0.012, 0.02, -0.03, 0.078, 0.02); }); return { body, mag, magAt: [0, 0.01, 0.115], bolt, boltDir: [0, 0, -0.05], anchors: { grip: [0, -0.035, -0.012], fore: [0, 0.033, 0.3], stock: [0, 0.035, -0.34], muzzle: [0, 0.066, 0.63], sight: [0, 0.137, -0.02], eject: [-0.03, 0.07, 0.04], well: [0, -0.06, 0.12] } };
  },
  shotgun() {
    const body = mesh(b => {
      b.box(ST, 0.042, 0.068, 0.22, 0, 0.055, 0.06, 0, 0, 0, 0.012); b.box(WO, 0.036, 0.06, 0.1, 0, 0.01, -0.04, -0.5, 0, 0, 0.015).box(WO, 0.036, 0.085, 0.16, 0, 0.0, -0.17, 0.16, 0, 0, 0.016).box(WO, 0.038, 0.118, 0.13, 0, -0.012, -0.275, 0.06, 0, 0, 0.016); b.box(PO, 0.04, 0.125, 0.02, 0, -0.014, -0.345, 0, 0, 0, 0.007);
      tubeZ(b, ST, 0.0125, 0.0115, 0.5, 0, 0.075, 0.42); tubeZ(b, ST, 0.0135, 0.0135, 0.38, 0, 0.044, 0.36); b.box(ST, 0.03, 0.05, 0.016, 0, 0.06, 0.53); b.box(BR, 0.006, 0.008, 0.006, 0, 0.092, 0.655); b.box(PO, 0.006, 0.03, 0.07, 0, 0.005, 0.03); for (let i = 0; i < 4; i++) tubeZ(b, BR, 0.0095, 0.0095, 0.02, 0.028, 0.035 + i * 0.0, 0.0 + i * 0.026); b.box(ST, 0.03, 0.006, 0.17, 0, 0.092, 0.06);
    });
    const pump = mesh(b => { b.box(WO, 0.05, 0.046, 0.17, 0, 0, 0, 0, 0, 0, 0.018); for (let i = 0; i < 6; i++) b.box(PO, 0.052, 0.03, 0.006, 0, 0, -0.055 + i * 0.022); });
    const shell = mesh(b => { tubeZ(b, GR, 0.0095, 0.0095, 0.045, 0, 0, 0.01); tubeZ(b, BR, 0.0102, 0.0102, 0.016, 0, 0, -0.02); });
    return { body, pump, pumpAt: [0, 0.044, 0.36], shell, anchors: { grip: [0, 0.005, -0.05], fore: [0, 0.022, 0.36], stock: [0, -0.005, -0.35], muzzle: [0, 0.075, 0.68], sight: [0, 0.103, -0.02], eject: [-0.03, 0.06, 0.06], well: [0, 0.012, 0.11] } };
  },
  launcher() {
    const body = mesh(b => {
      tubeZ(b, GR, 0.052, 0.052, 0.95, 0, 0.12, 0.05, 22); tubeZ(b, ST, 0.056, 0.056, 0.03, 0, 0.12, 0.52, 22); tubeZ(b, ST, 0.052, 0.085, 0.16, 0, 0.12, -0.49, 22); tubeZ(b, WO, 0.058, 0.058, 0.26, 0, 0.12, 0.2, 22); tubeZ(b, PO, 0.0555, 0.0555, 0.06, 0, 0.12, -0.16, 22);
      b.box(PO, 0.034, 0.12, 0.045, 0, -0.03, 0, -0.2, 0, 0, 0.012).box(ST, 0.03, 0.05, 0.11, 0, 0.05, 0.02).box(PO, 0.034, 0.11, 0.042, 0, -0.025, 0.2, 0.1, 0, 0, 0.012); b.box(ST, 0.035, 0.06, 0.1, 0.075, 0.185, 0.06, 0, 0, 0, 0.008); tubeZ(b, PO, 0.018, 0.018, 0.12, 0.075, 0.2, 0.05, 16); b.box(ST, 0.06, 0.012, 0.02, 0.05, 0.165, 0.06);
    });
    const rocket = mesh(b => { tubeZ(b, NG, 0.036, 0.03, 0.16, 0, 0, -0.06); tubeZ(b, GR, 0.045, 0.05, 0.1, 0, 0, 0.06, 18); tubeZ(b, GR, 0.05, 0.008, 0.14, 0, 0, 0.18, 18); tubeZ(b, BR, 0.009, 0.005, 0.03, 0, 0, 0.26); for (let i = 0; i < 4; i++) b.box(ST, 0.004, 0.1, 0.06, Math.sin(i * 1.571) * 0.05, Math.cos(i * 1.571) * 0.05, -0.12, 0, 0, -i * 1.571); });
    return { body, rocket, rocketAt: [0, 0.12, 0.42], anchors: { grip: [0, -0.02, 0], fore: [0, -0.015, 0.2], stock: [0, 0.07, -0.16], muzzle: [0, 0.12, 0.7], sight: [0.075, 0.2, -0.02], well: [0, 0.12, 0.64] }, shoulder: true };
  },
  pistol() {
    const body = mesh(b => { b.box(PO, 0.028, 0.03, 0.17, 0, 0.032, 0.055, 0, 0, 0, 0.005).box(PO, 0.03, 0.11, 0.048, 0, -0.03, -0.008, -0.22, 0, 0, 0.01); b.box(PO, 0.007, 0.006, 0.05, 0, -0.002, 0.045).box(PO, 0.007, 0.03, 0.006, 0, 0.012, 0.07); b.box(ST, 0.005, 0.022, 0.006, 0, 0.012, 0.035, 0.2); tubeZ(b, ST, 0.0075, 0.0075, 0.02, 0, 0.06, 0.148); });
    const bolt = mesh(b => { b.box(ST, 0.029, 0.034, 0.19, 0, 0.062, 0.048, 0, 0, 0, 0.005); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.box(PO, 0.002, 0.024, 0.003, s * 0.0147, 0.062, -0.037 + i * 0.008); b.box(ST, 0.004, 0.01, 0.006, 0, 0.083, 0.132).box(DOT, 0.003, 0.003, 0.001, 0, 0.086, 0.128); for (const s of [-1, 1]) b.box(ST, 0.006, 0.01, 0.008, s * 0.007, 0.083, -0.036); });
    const mag = mesh(b => { b.box(ST, 0.02, 0.1, 0.034, 0, -0.05, 0, -0.22, 0, 0, 0.004).box(PO, 0.03, 0.01, 0.05, 0, -0.103, 0.012, -0.22, 0, 0, 0.003); });
    return { body, mag, magAt: [0, 0.012, -0.002], bolt, boltDir: [0, 0, -0.04], anchors: { grip: [0, -0.02, -0.008], fore: [0.028, -0.04, 0.012], stock: [0.06, 0.02, -0.4], muzzle: [0, 0.06, 0.17], sight: [0, 0.088, -0.3], eject: [-0.02, 0.07, 0.03], well: [0.01, -0.1, -0.02] } };
  },
  wrench() {
    const body = mesh(b => { b.box(BS, 0.026, 0.28, 0.014, 0, 0.12, 0, 0, 0, 0, 0.006); b.box(PO, 0.03, 0.13, 0.02, 0, 0.0, 0, 0, 0, 0, 0.008); b.cyl(BS, 0.042, 0.042, 0.02, 0, 0.28, 0, Math.PI / 2, 0, 18); for (const s of [-1, 1]) b.box(BS, 0.022, 0.075, 0.02, s * 0.03, 0.315, 0, 0, 0, s * -0.12, 0.005); });
    return { body, anchors: { grip: [0, 0, 0], muzzle: [0, 0.32, 0] } };
  },
};
export class HandGun {
  constructor(i) { const d = WEAPONS[i], m = MODELS[d.id](); this.d = d; this.m = m; this.a = m.anchors; const g = this.group = new THREE.Group(); g.add(m.body); if (m.mag) { m.mag.position.set(...m.magAt); g.add(m.mag); } if (m.bolt) g.add(m.bolt); if (m.pump) { m.pump.position.set(...m.pumpAt); g.add(m.pump); } if (m.shell) { m.shell.visible = false; g.add(m.shell); } if (m.rocket) { m.rocket.position.set(...m.rocketAt); g.add(m.rocket); } }
  dispose() { this.group.traverse(o => o.geometry?.dispose()); }
}
let rocketGeo = null; export function flyingRocket() { rocketGeo ||= MODELS.launcher().rocket; const m = rocketGeo.clone(); m.scale.setScalar(1.5); return m; }

// ---------- guns bolted to boats ----------
export const HANDLE = { mg: [0.085, -0.02, -0.4], rocket: [0.17, -0.1, -0.52], auto: [0.17, -0.06, -0.52], heavy: [0.3, -0.18, -0.5], aa: [0.3, -0.1, -0.5], main: [0.3, 0, -0.5] };
const MUZZLE = { mg: 1.28, rocket: 0.85, auto: 2.35, heavy: 3.0, aa: 2.2, main: 6.2 };
const MT = {
  rocket() {
    const base = mesh(b => { b.cyl(NG, 0.24, 0.28, 0.2, 0, -0.26, 0, 0, 0, 20); for (const s of [-1, 1]) b.box(NG, 0.05, 0.4, 0.3, s * 0.34, -0.03, 0, 0, 0, 0, 0.02); b.box(NG, 0.72, 0.05, 0.34, 0, -0.2, 0, 0, 0, 0, 0.015); });
    const cradle = mesh(b => { b.cyl(ST, 0.05, 0.05, 0.74, 0, 0, 0, 0, Math.PI / 2); b.box(GR, 0.6, 0.42, 0.12, 0, 0.05, -0.38, 0, 0, 0, 0.03).box(GR, 0.62, 0.44, 0.1, 0, 0.05, 0.25, 0, 0, 0, 0.03); for (const s of [-1, 1]) { b.cyl(PO, 0.017, 0.017, 0.14, s * 0.17, -0.1, -0.52); b.box(ST, 0.03, 0.03, 0.12, s * 0.17, -0.03, -0.46); } b.box(PO, 0.07, 0.09, 0.16, 0.36, 0.28, -0.2, 0, 0, 0, 0.012); });
    const barrel = mesh(b => { for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const x = (i - 1) * 0.185, y = 0.05 + (j - 0.5) * 0.185; tubeZ(b, GR, 0.08, 0.08, 1.15, x, y, 0.1, 16); tubeZ(b, ST, 0.086, 0.086, 0.05, x, y, 0.66, 16); tubeZ(b, NG, 0.06, 0.012, 0.14, x, y, 0.69, 14); } }); return { base, cradle, barrel };
  },
  mg() {
    const base = mesh(b => { b.cyl(ST, 0.06, 0.075, 0.16, 0, -0.16, 0); for (const s of [-1, 1]) b.box(ST, 0.018, 0.17, 0.1, s * 0.072, -0.02, 0, 0, 0, 0, 0.006); });
    const cradle = mesh(b => { b.box(ST, 0.1, 0.13, 0.5, 0, 0.02, -0.05, 0, 0, 0, 0.012); b.box(ST, 0.085, 0.03, 0.4, 0, 0.095, -0.03); b.cyl(ST, 0.02, 0.02, 0.19, 0, 0, 0, 0, Math.PI / 2); for (const s of [-1, 1]) { b.cyl(PO, 0.016, 0.016, 0.13, s * 0.085, -0.02, -0.4); b.box(ST, 0.09, 0.016, 0.03, s * 0.045, 0.05, -0.385).box(ST, 0.09, 0.016, 0.03, s * 0.045, -0.085, -0.385); } b.box(BS, 0.05, 0.03, 0.02, 0, 0.0, -0.33);
      b.box(GR, 0.14, 0.19, 0.27, 0.15, -0.02, -0.02, 0, 0, 0, 0.012); for (let i = 0; i < 5; i++) tubeZ(b, BR, 0.009, 0.007, 0.13, 0.085 - i * 0.004, 0.055 + i * 0.012, 0.0, 8); // ammo box and belt
      b.box(NG, 0.36, 0.42, 0.016, 0.26, 0.09, 0.2, -0.12, -0.1, 0, 0.006).box(NG, 0.36, 0.42, 0.016, -0.26, 0.09, 0.2, -0.12, 0.1, 0, 0.006).box(NG, 0.17, 0.14, 0.016, 0, -0.06, 0.21, -0.12, 0, 0, 0.005); b.box(ST, 0.012, 0.06, 0.012, 0, 0.14, 0.16); b.box(ST, 0.05, 0.05, 0.01, 0, 0.14, -0.24); });
    const barrel = mesh(b => { tubeZ(b, ST, 0.033, 0.033, 0.42, 0, 0.02, 0.4, 16); for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) b.box(PO, 0.014, 0.014, 0.03, Math.sin(k * 1.571 + 0.785) * 0.026, 0.02 + Math.cos(k * 1.571 + 0.785) * 0.026, 0.25 + i * 0.06, 0, 0, -(k * 1.571 + 0.785)); tubeZ(b, ST, 0.017, 0.015, 0.62, 0, 0.02, 0.9); tubeZ(b, ST, 0.024, 0.027, 0.09, 0, 0.02, 1.22); }); return { base, cradle, barrel };
  },
  auto() {
    const base = mesh(b => { b.cyl(NG, 0.24, 0.28, 0.2, 0, -0.26, 0, 0, 0, 20); for (const s of [-1, 1]) b.box(NG, 0.05, 0.36, 0.3, s * 0.2, -0.05, 0, 0, 0, 0, 0.02); });
    const cradle = mesh(b => { b.box(ST, 0.22, 0.24, 0.85, 0, 0, -0.02, 0, 0, 0, 0.03); b.cyl(ST, 0.05, 0.05, 0.46, 0, 0, 0, 0, Math.PI / 2); b.box(NG, 0.26, 0.34, 0.4, 0.28, 0.02, 0.05, 0, 0, 0, 0.03).box(BR, 0.1, 0.03, 0.24, 0.13, 0.13, 0.04); for (const s of [-1, 1]) { b.cyl(PO, 0.017, 0.017, 0.14, s * 0.17, -0.06, -0.52); b.box(ST, 0.1, 0.02, 0.03, s * 0.13, 0.015, -0.5); b.box(ST, 0.03, 0.03, 0.14, s * 0.1, 0.015, -0.45); b.box(NG, 0.5, 0.62, 0.022, s * 0.37, 0.12, 0.42, -0.14, s * -0.16, 0, 0.008); } b.box(NG, 0.26, 0.17, 0.022, 0, -0.14, 0.44, -0.14).box(NG, 0.26, 0.12, 0.022, 0, 0.36, 0.4, -0.14); tubeZ(b, PO, 0.03, 0.03, 0.2, 0, 0.17, -0.28, 16); b.box(ST, 0.04, 0.05, 0.1, 0, 0.13, -0.25); });
    const barrel = mesh(b => { tubeZ(b, ST, 0.062, 0.055, 0.6, 0, 0, 0.66, 18); for (let i = 0; i < 9; i++) tubeZ(b, ST, 0.068, 0.068, 0.018, 0, 0, 0.45 + i * 0.05, 18); tubeZ(b, ST, 0.036, 0.03, 1.2, 0, 0, 1.5, 16); tubeZ(b, ST, 0.05, 0.056, 0.2, 0, 0, 2.2, 16); }); return { base, cradle, barrel };
  },
  heavy() {
    const base = mesh(b => { b.cyl(NG, 0.42, 0.5, 0.22, 0, -0.42, 0, 0, 0, 24); for (const s of [-1, 1]) b.box(NG, 0.09, 0.62, 0.5, s * 0.33, -0.1, -0.02, 0, 0, 0, 0.03); b.box(NG, 0.85, 0.06, 0.8, 0, -0.34, -0.3, 0, 0, 0, 0.02);
      for (const s of [-1, 1]) { b.box(NG, 0.74, 1.25, 0.035, s * 0.6, 0.1, 0.36, -0.16, s * -0.3, 0, 0.012); b.box(NG, 0.03, 0.9, 0.6, s * 0.94, -0.05, -0.02, 0, 0, 0, 0.01); } b.box(NG, 0.5, 0.45, 0.035, 0, 0.52, 0.4, -0.16, 0, 0, 0.012); });
    const cradle = mesh(b => { b.box(ST, 0.36, 0.4, 0.95, 0, 0, -0.1, 0, 0, 0, 0.05); b.cyl(ST, 0.08, 0.08, 0.72, 0, 0, 0, 0, Math.PI / 2, 18); b.box(BS, 0.28, 0.28, 0.1, 0, 0, -0.6, 0, 0, 0, 0.03); b.cyl(ST, 0.05, 0.05, 0.9, 0, 0.24, 0.0, Math.PI / 2, 0, 14); for (const s of [-1, 1]) { b.cyl(PO, 0.018, 0.018, 0.15, s * 0.3, -0.18, -0.5); b.box(ST, 0.14, 0.03, 0.04, s * 0.23, -0.1, -0.48); } tubeZ(b, PO, 0.035, 0.035, 0.32, -0.22, 0.25, -0.2, 16); });
    const barrel = mesh(b => { tubeZ(b, NG, 0.13, 0.11, 0.8, 0, 0, 0.75, 22); tubeZ(b, NG, 0.09, 0.07, 1.7, 0, 0, 1.95, 20); tubeZ(b, ST, 0.095, 0.1, 0.22, 0, 0, 2.86, 20); for (const s of [-1, 1]) b.box(PO, 0.02, 0.07, 0.06, s * 0.095, 0, 2.86); }); return { base, cradle, barrel };
  },
};
MT.aa = () => { // twin barrels with ring sights, a seat rail and clips of shells
  const base = mesh(b => { b.cyl(NG, 0.4, 0.46, 0.16, 0, -0.42, 0, 0, 0, 24); for (const s of [-1, 1]) b.box(NG, 0.06, 0.6, 0.42, s * 0.4, -0.12, 0, 0, 0, 0, 0.02); b.box(NG, 0.95, 0.05, 0.9, 0, -0.34, -0.2, 0, 0, 0, 0.02); for (const s of [-1, 1]) { b.box(NG, 0.62, 0.78, 0.025, s * 0.5, 0.02, 0.5, -0.14, s * -0.2, 0, 0.01); b.box(PO, 0.28, 0.05, 0.26, s * 0.62, -0.28, -0.36, 0, 0, 0, 0.02); } });
  const cradle = mesh(b => { b.cyl(ST, 0.055, 0.055, 0.84, 0, 0, 0, 0, Math.PI / 2, 16); for (const s of [-1, 1]) { b.box(ST, 0.17, 0.24, 0.9, s * 0.17, 0, -0.06, 0, 0, 0, 0.03); b.box(GR, 0.12, 0.24, 0.22, s * 0.17, 0.22, -0.1, 0.1, 0, 0, 0.02); for (let i = 0; i < 4; i++) b.cyl(BR, 0.026, 0.026, 0.2, s * 0.17, 0.4, -0.17 + i * 0.055, 0.1, 0, 8); b.cyl(PO, 0.017, 0.017, 0.14, s * 0.3, -0.1, -0.5); b.box(ST, 0.03, 0.03, 0.16, s * 0.28, -0.03, -0.44); } b.add(ST, new THREE.TorusGeometry(0.13, 0.007, 6, 24), 0, 0.46, 0.3); b.add(ST, new THREE.TorusGeometry(0.06, 0.006, 6, 20), 0, 0.46, 0.3); b.box(ST, 0.012, 0.36, 0.012, 0, 0.26, 0.3); b.box(ST, 0.26, 0.008, 0.008, 0, 0.46, 0.3); });
  const barrel = mesh(b => { for (const s of [-1, 1]) { tubeZ(b, ST, 0.062, 0.05, 0.6, s * 0.17, 0, 0.66, 16); for (let i = 0; i < 7; i++) tubeZ(b, BS, 0.064, 0.064, 0.02, s * 0.17, 0, 0.5 + i * 0.06, 16); tubeZ(b, ST, 0.036, 0.03, 1.0, s * 0.17, 0, 1.4, 14); tubeZ(b, ST, 0.032, 0.066, 0.2, s * 0.17, 0, 2.0, 16); } }); return { base, cradle, barrel };
};
MT.main = () => { // an armored house you sit inside, three long barrels
  const base = mesh(b => {
    const P = [[-1.45, -1.75], [1.45, -1.75], [1.7, 0.2], [1.15, 1.95], [-1.15, 1.95], [-1.7, 0.2]], lo = -0.62, hi = [0.62, 0.62, 0.66, 0.34, 0.34, 0.66], rows = [0, 0.5, 1].map(t => [...P, P[0]].map((p, i) => { const k = i % 6; return [p[0] * (1 - 0.05 * t), lo + (hi[k] - lo) * t, p[1] * (1 - 0.05 * t)]; })); for (let i = 0; i < 6; i++) b.strip(NG, rows.map(r => [r[i], r[i + 1]]), true);
    const T = rows[2].slice(0, 6); b.strip(NG, [[T[5], T[2]], [T[0], T[1]]]); b.strip(NG, [[T[4], T[3]], [T[5], T[2]]]); b.cyl(NG, 1.4, 1.5, 0.3, 0, -0.75, 0, 0, 0, 30);
    b.box(NG, 4.1, 0.36, 0.42, 0, 0.5, -1.15, 0, 0, 0, 0.08); for (const s of [-1, 1]) { b.cyl(PO, 0.12, 0.12, 0.05, s * 1.95, 0.5, -0.93, Math.PI / 2, 0, 14); b.box(ST, 0.4, 0.1, 0.4, s * 0.8, 0.66, -0.5, 0, 0, 0, 0.04); for (let i = 0; i < 4; i++) b.box(ST, 0.3, 0.03, 0.03, s * 1.35, -0.4 + i * 0.25, -1.76); } b.cyl(NG, 0.22, 0.24, 0.16, 0, 0.7, 0.35, 0, 0, 16);
  });
  const cradle = mesh(b => { for (const x of [-0.62, 0, 0.62]) { b.add(PO, new THREE.SphereGeometry(0.27, 16, 12), x, 0, 1.72); tubeZ(b, NG, 0.23, 0.2, 0.5, x, 0, 2.0, 20); } });
  const barrel = mesh(b => { for (const x of [-0.62, 0, 0.62]) { tubeZ(b, NG, 0.17, 0.15, 1.5, x, 0, 2.9, 20); tubeZ(b, NG, 0.14, 0.105, 2.6, x, 0, 4.9, 20); tubeZ(b, ST, 0.125, 0.13, 0.12, x, 0, 6.12, 20); tubeZ(b, PO, 0.085, 0.085, 0.02, x, 0, 6.18, 16); } }); return { base, cradle, barrel };
};
export class MountView {
  constructor(scene, gun) { const m = MT[gun.kind](); this.gun = gun; this.kind = gun.kind; this.scene = scene; this.root = new THREE.Group(); this.yawG = new THREE.Group(); this.pitG = new THREE.Group(); this.barrel = m.barrel; this.root.add(this.yawG); this.yawG.add(m.base, this.pitG); this.pitG.add(m.cradle, m.barrel); scene.add(this.root); this.rec = 0; }
  update(boat, dt) {
    const g = this.gun, p = boat.body.evalPoint(g.b, [0, 0, 0]); this.root.position.set(...p); this.root.quaternion.copy(boat.quat); this.yawG.rotation.y = g.yaw; const out = boat.parts[g.i].out; this.sag = damp(this.sag || 0, out ? 1 : 0, 5, dt); this.pitG.rotation.x = -g.pitch * (1 - this.sag) + this.sag * 0.42; this.pitG.rotation.z = this.sag * 0.3; g.recoil = damp(g.recoil, 0, this.kind === 'main' ? 2.2 : this.kind === 'heavy' ? 4 : 16, dt); this.barrel.position.z = -g.recoil * { mg: 0.035, rocket: 0.02, auto: 0.16, heavy: 0.5, aa: 0.1, main: 0.95 }[this.kind]; this.root.updateMatrixWorld(true);
  }
  far(d) { const K = this.kind, s = d < (K === 'main' ? 160 : 45); this.root.visible = d < (K === 'main' ? 1500 : K === 'aa' ? 420 : 260); if (s !== this.sh) { this.sh = s; this.root.traverse(o => { if (o.isMesh) o.castShadow = s; }); } }
  point(local, out = new THREE.Vector3()) { return out.set(...local).applyMatrix4(this.pitG.matrixWorld); }
  dispose() { this.scene.remove(this.root); this.root.traverse(o => o.geometry?.dispose()); }
}
// muzzle position and direction of a mounted gun from the physics state
export function muzzle(boat, g, dir, pos) {
  const cp = Math.cos(g.pitch), d = boat.dirWorld([Math.sin(g.yaw) * cp, Math.sin(g.pitch), Math.cos(g.yaw) * cp], dir), p = boat.body.evalPoint(g.b, pos), L = MUZZLE[g.kind]; p[0] += d[0] * L; p[1] += d[1] * L; p[2] += d[2] * L; return p;
}
// turn a gun towards a world direction, within its limits
export function aimMount(boat, g, want, dt) {
  const K = MOUNTED[g.kind], l = boat.dirLocal(want), mid = g.rear ? Math.PI : 0; let y = angDiff(Math.atan2(l[0], l[2]), mid); const p = Math.asin(clamp(l[1] / Math.hypot(...l), -1, 1)); y = clamp(y, -K.arc, K.arc); const cur = angDiff(g.yaw, mid), s = K.turn * dt;
  let dy = y - cur; if (K.arc >= Math.PI - 0.01) dy = angDiff(y, cur); g.yaw = mid + cur + clamp(dy, -s, s); g.pitch = clamp(g.pitch + clamp(p - g.pitch, -s, s), K.pitch[0], K.pitch[1]);
  return Math.abs(dy) < 0.06 && Math.abs(p - g.pitch) < 0.06;
}
