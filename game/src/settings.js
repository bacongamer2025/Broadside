const KEY = 'broadside';
// what each preset sets. res: sharpness (1 = one picture dot per screen point), the rest go from off to full
export const QUALITY = {
  potato: { res: 0.55, shadows: 0, mirror: 0, water: 0, fx: 0.35, view: 0.6, plants: 0.15, detail: 0.35, aa: false, extra: 0 },
  low: { res: 0.8, shadows: 1, mirror: 1, water: 0, fx: 0.5, view: 0.75, plants: 0.4, detail: 0.6, aa: false, extra: 0 },
  medium: { res: 1, shadows: 2, mirror: 2, water: 1, fx: 0.8, view: 1, plants: 0.8, detail: 1, aa: true, extra: 0 },
  high: { res: 1.5, shadows: 3, mirror: 3, water: 2, fx: 1, view: 1.1, plants: 1, detail: 1.3, aa: true, extra: 0 },
  ultra: { res: 2, shadows: 4, mirror: 3, water: 2, fx: 1.3, view: 1.4, plants: 1, detail: 2.2, aa: true, extra: 0 },
  max: { res: 1.5, shadows: 5, mirror: 4, water: 3, fx: 2, view: 1.6, plants: 1, detail: 2.5, aa: true, extra: 1 },
  beast: { res: 2, shadows: 6, mirror: 5, water: 4, fx: 2, view: 1.6, plants: 1, detail: 2.5, aa: true, extra: 2 },
};
export const SHADOWS = [0, 1024, 1536, 2048, 4096, 8192, 12288];
export const GFX = Object.keys(QUALITY.medium);
export const DEF = { quality: 'medium', ...QUALITY.medium, limit: 0, auto: true, fps: true, shake: 1, flash: true, tags: true, radar: true, hud: 1, volume: 0.7, engine: 0.8, mute: false, sens: 1, zoomSens: 1, padSens: 1, assist: true, pad: true, invert: false, fov: 72, map: 'cays', sky: 'day', sea: 'choppy', bots: 3, heavy: 'match', skill: 'normal', raid: true, mode: 'battle', goal: 30, room: false, sb: { god: true, free: true, ai: 'fight', add: 'marlin' }, players: 1, names: ['Captain', 'Player 2'], types: ['marlin', 'warden'], crew: ['own', 'own'] };
export function load() { let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* storage blocked */ } const o = { ...DEF, ...s }; if (s.mirror === undefined && QUALITY[s.quality]) o.mirror = QUALITY[s.quality].mirror; if (s.quality && s.res === undefined && QUALITY[s.quality]) Object.assign(o, QUALITY[s.quality]); return o; }
export function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked */ } }
export function preset(c, name) { c.quality = name; Object.assign(c, QUALITY[name]); }
// one notch easier on the computer; what it changed, or '' when there is nothing left
export function stepDown(c) {
  const K = Object.keys(QUALITY), i = K.indexOf(c.quality); if (i > 0) { preset(c, K[i - 1]); return c.quality; } if (i === 0) return '';
  if (c.extra) c.extra--; else if (c.mirror > 1) c.mirror--; else if (c.shadows > 1) c.shadows--; else if (c.water > 0) c.water--; else if (c.mirror) c.mirror = 0; else if (c.res > 0.6) c.res = Math.max(0.55, c.res - 0.2); else if (c.shadows) c.shadows = 0; else if (c.view > 0.6) c.view = Math.max(0.6, c.view - 0.2); else return ''; return 'custom';
}
