// Accounts: a name, coins, the boats you own and what you have done. They are kept on this computer.
const KEY = 'broadside.accounts', START = 300;
export const PRICE = { marlin: 0, warden: 1200, bulldog: 2000, dart: 2800, hammerhead: 4200, leviathan: 8000, titan: 18000, olympus: 24000 };
// what can be bolted onto each boat, once, and what it does
export const KIT = {
  tuned: { name: 'Engine', btn: 'Upgrade the engine', done: 'Engine upgraded', price: { marlin: 600, warden: 900, bulldog: 1000, dart: 1400, hammerhead: 1800, leviathan: 3000, titan: 5000, olympus: 5000 } },
  armored: { name: 'Armor', btn: 'Bolt on armor', done: 'Armor fitted', text: 'The hull takes 22% less damage.', price: { marlin: 700, warden: 1000, bulldog: 1200, dart: 1300, hammerhead: 1900, leviathan: 3200, titan: 6000, olympus: 5500 } },
  gunned: { name: 'Guns', btn: 'Upgrade the guns', done: 'Guns upgraded', text: 'Mounted guns hit 20% harder.', price: { marlin: 800, warden: 1200, bulldog: 1400, dart: 1600, hammerhead: 2200, leviathan: 3500, titan: 6500, olympus: 4000 } },
};
export const BOOST = 1.22, FASTER = 1.1, ARMOR = 0.78, PUNCH = 1.2;
// paint is bought once and goes on any boat you own
export const PAINT = { white: ['Arctic white', 0xeef2f4, 200], navy: ['Navy', 0x16305c, 200], teal: ['Lagoon', 0x0fa39a, 300], lime: ['Lime', 0x8fce1e, 300], pink: ['Hot pink', 0xf0438f, 400], purple: ['Royal purple', 0x5b2bb5, 400], orange: ['Blaze orange', 0xff6a12, 500], black: ['Midnight', 0x0c0e12, 700], gold: ['Gold', 0xd9a21b, 1500] };
// missions: each has a few steps, and every step pays once
export const MISSIONS = [
  { k: 'sinks', one: 'Sink a boat', many: 'Sink # boats', steps: [[1, 200], [5, 500], [20, 1500], [60, 4000]] },
  { k: 'steals', one: 'Steal a boat', many: 'Steal # boats', steps: [[1, 300], [5, 900], [20, 2500]] },
  { k: 'kills', one: 'Eliminate a sailor', many: 'Eliminate # sailors', steps: [[10, 300], [50, 1000], [200, 3000]] },
  { k: 'wins', one: 'Win a match', many: 'Win # matches', steps: [[1, 400], [5, 1500], [20, 5000]] },
  { k: 'wave', one: 'Beat wave 1', many: 'Beat wave #', steps: [[3, 400], [6, 1200], [10, 3500]] },
  { k: 'planes', one: 'Shoot down a plane', many: 'Shoot down # planes', steps: [[1, 300], [10, 1500], [40, 5000]] },
  { k: 'mined', one: 'Hit a boat with a mine', many: 'Hit # boats with mines', steps: [[1, 200], [10, 800], [40, 2500]] },
];
const fresh = name => ({ name, coins: START, owned: ['marlin'], paints: [], coat: {}, tuned: [], armored: [], gunned: [], wave: 0, kills: 0, sinks: 0, wins: 0, steals: 0, mined: 0, planes: 0, done: {}, earned: 0 });
export class Accounts {
  constructor() { let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage blocked or damaged */ } this.s = s && typeof s.list === 'object' && s.list ? s : { cur: null, list: {} }; for (const a of Object.values(this.s.list)) { const f = fresh(a.name); for (const k in f) if (typeof a[k] !== typeof f[k]) a[k] = f[k]; } this.guest = fresh('Guest'); this.guest.coins = 0; }
  get in() { return !!this.s.list[this.s.cur]; }
  get me() { return this.s.list[this.s.cur] || this.guest; }
  get names() { return Object.entries(this.s.list).map(([k, a]) => [k, a.name]); }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); return true; } catch { return false; } }
  create(name) { name = name.trim().slice(0, 16); if (!name) return 'Type a name first.'; const k = name.toLowerCase(); if (this.s.list[k]) return 'That name is taken on this computer.'; this.s.list[k] = fresh(name); if (this.guest.earned) { const a = this.s.list[k], g = this.guest; a.coins += g.coins; a.earned = g.earned; a.kills = g.kills; a.sinks = g.sinks; a.wins = g.wins; a.steals = g.steals; a.mined = g.mined; a.planes = g.planes; a.wave = g.wave; this.guest = fresh('Guest'); this.guest.coins = 0; } this.s.cur = k; this.save(); return ''; }
  use(k) { this.s.cur = this.s.list[k] ? k : null; this.save(); }
  remove(k) { delete this.s.list[k]; if (this.s.cur === k) this.s.cur = null; this.save(); }
  owns(type) { return this.me.owned.includes(type); }
  buy(type) { const a = this.me, p = PRICE[type]; if (!this.in || p === undefined || this.owns(type) || a.coins < p) return false; a.coins -= p; a.owned.push(type); this.save(); return true; }
  has(kit, type) { return this.owns(type) && this.me[kit].includes(type); }
  fit(kit, type) { const a = this.me, p = KIT[kit]?.price[type]; if (!this.in || !p || !this.owns(type) || this.has(kit, type) || a.coins < p) return false; a.coins -= p; a[kit].push(type); this.save(); return true; }
  coat(type) { const k = this.me.coat[type]; return PAINT[k] && this.me.paints.includes(k) ? k : ''; }
  color(type) { return PAINT[this.coat(type)]?.[1]; }
  buyPaint(k) { const a = this.me, p = PAINT[k]; if (!this.in || !p || a.paints.includes(k) || a.coins < p[2]) return false; a.coins -= p[2]; a.paints.push(k); this.save(); return true; }
  wear(type, k) { const a = this.me; if (!this.in || !this.owns(type) || (k && !a.paints.includes(k))) return false; if (k) a.coat[type] = k; else delete a.coat[type]; this.save(); return true; }
  earn(n, what, wave = 0) { const a = this.me; a.coins += n; a.earned += n; if (what) a[what]++; if (wave > a.wave) a.wave = wave; const r = []; if (this.in) for (const m of MISSIONS) for (let i = a.done[m.k] || 0; i < m.steps.length && a[m.k] >= m.steps[i][0]; i++) { a.done[m.k] = i + 1; a.coins += m.steps[i][1]; a.earned += m.steps[i][1]; r.push({ text: this.title(m, i), pay: m.steps[i][1] }); } if (this.in) this.save(); return r; }
  title(m, i) { const n = m.steps[i][0]; return n === 1 ? m.one : m.many.replace('#', n); }
}
