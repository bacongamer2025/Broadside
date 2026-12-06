// Triangle reduction with an error limit: repeatedly collapses edges onto existing vertices as long
// as the surface moves less than `maxErr` metres (quadric error metric). Returns a new index list into
// the same vertices. Borders (panel gaps, window lines, material edges) are held in place.
export function simplify(P, N, ids, maxErr, minDot = -2) {
  let nt = ids.length / 3;
  if (nt < 24) return ids;
  // weld by position: several render vertices ("wedges") can share one point
  const weld = new Map(), wedge = [], X = [], Y = [], Z = [];
  const wOf = new Map();
  const tri = new Int32Array(ids.length), cor = Uint32Array.from(ids);
  for (let i = 0; i < ids.length; i++) {
    let w = wOf.get(ids[i]);
    if (w === undefined) {
      const v = ids[i] * 3, k = (Math.round(P[v] * 10000) + 65536) * 131072 * 131072 + (Math.round(P[v + 1] * 10000) + 65536) * 131072 + Math.round(P[v + 2] * 10000) + 65536;
      w = weld.get(k);
      if (w === undefined) { w = X.length; weld.set(k, w); X.push(P[v]); Y.push(P[v + 1]); Z.push(P[v + 2]); wedge.push([]); }
      wOf.set(ids[i], w); wedge[w].push(ids[i]);
    }
    tri[i] = w;
  }
  // many mods ship every panel twice (front + back face). Materials are two-sided, so drop the copies —
  // otherwise the open edges look closed and get eaten away
  const seen = new Set(), NV = X.length; let keep = 0;
  for (let t = 0; t < nt; t++) {
    const q = t * 3, a = tri[q], b = tri[q + 1], c = tri[q + 2];
    if (a === b || b === c || a === c) continue;
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), k = (lo * NV + (a + b + c - lo - hi)) * NV + hi;
    if (seen.has(k)) continue;
    seen.add(k);
    for (let e = 0; e < 3; e++) { tri[keep * 3 + e] = tri[q + e]; cor[keep * 3 + e] = cor[q + e]; }
    keep++;
  }
  nt = keep;
  const nv = NV, Q = new Float64Array(nv * 10), QB = new Float64Array(nv * 10), rim = new Uint8Array(nv), area = new Float64Array(nv);
  const add = (v, a, b, c, d, w, Q_ = Q) => {
    const q = v * 10;
    Q_[q] += w * a * a; Q_[q + 1] += w * a * b; Q_[q + 2] += w * a * c; Q_[q + 3] += w * a * d; Q_[q + 4] += w * b * b;
    Q_[q + 5] += w * b * c; Q_[q + 6] += w * b * d; Q_[q + 7] += w * c * c; Q_[q + 8] += w * c * d; Q_[q + 9] += w * d * d;
  };
  const err = (u, v) => { // summed squared distance of both vertices' planes to v's position
    const x = X[v], y = Y[v], z = Z[v], q = u * 10, r = v * 10;
    const S = k => Q[q + k] + Q[r + k];
    const e = S(0) * x * x + 2 * S(1) * x * y + 2 * S(2) * x * z + 2 * S(3) * x + S(4) * y * y + 2 * S(5) * y * z + 2 * S(6) * y + S(7) * z * z + 2 * S(8) * z + S(9);
    return Math.abs(e);
  };
  const errRim = (u, v) => { // how far the open edge would move (worst case, not averaged)
    const x = X[v], y = Y[v], z = Z[v], q = u * 10;
    return Math.abs(QB[q] * x * x + 2 * QB[q + 1] * x * y + 2 * QB[q + 2] * x * z + 2 * QB[q + 3] * x + QB[q + 4] * y * y + 2 * QB[q + 5] * y * z + 2 * QB[q + 6] * y + QB[q + 7] * z * z + 2 * QB[q + 8] * z + QB[q + 9]);
  };
  const edges = new Map();
  for (let t = 0; t < nt; t++) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (l < 1e-14) continue;
    nx /= l; ny /= l; nz /= l;
    const d = -(nx * X[a] + ny * Y[a] + nz * Z[a]);
    // weight planes by corner angle, not size, so the narrow rim of a thin panel counts as much as its face
    const ang = (o, p, q) => { const ax = X[p] - X[o], ay = Y[p] - Y[o], az = Z[p] - Z[o], bx = X[q] - X[o], by = Y[q] - Y[o], bz = Z[q] - Z[o]; return Math.atan2(l, ax * bx + ay * by + az * bz); };
    for (const [v, w] of [[a, ang(a, b, c)], [b, ang(b, c, a)], [c, ang(c, a, b)]]) { add(v, nx, ny, nz, d, w); area[v] += w; }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p < q ? p * nv + q : q * nv + p; const e = edges.get(k); if (e) e[0]++; else edges.set(k, [1, nx, ny, nz, l]); }
  }
  for (const [k, [n, nx, ny, nz, l]] of edges) {
    if (n !== 1) continue;
    const p = Math.floor(k / nv), q = k % nv;
    let ex = X[q] - X[p], ey = Y[q] - Y[p], ez = Z[q] - Z[p];
    const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1; ex /= el; ey /= el; ez /= el;
    const mx = ey * nz - ez * ny, my = ez * nx - ex * nz, mz = ex * ny - ey * nx;
    const d = -(mx * X[p] + my * Y[p] + mz * Z[p]), dn = -(nx * X[p] + ny * Y[p] + nz * Z[p]);
    for (const v of [p, q]) { add(v, mx, my, mz, d, 1, QB); add(v, nx, ny, nz, dn, 1, QB); rim[v] = 1; }
  }
  // every vertex starts with weight 1, so big flat areas can't hide a large local error
  for (let v = 0; v < nv; v++) if (area[v] > 0) for (let k = 0; k < 10; k++) Q[v * 10 + k] *= 3 / area[v];
  const limit = maxErr * maxErr, start = new Int32Array(nv + 1), busy = new Uint8Array(nv);
  let alive = nt;
  for (let pass = 0; pass < 14; pass++) {
    const thr = limit * Math.min(1, Math.pow((pass + 1) / 8, 3));
    // vertex -> triangles
    start.fill(0); busy.fill(0);
    for (let i = 0; i < alive * 3; i++) start[tri[i] + 1]++;
    for (let v = 0; v < nv; v++) start[v + 1] += start[v];
    const fill = start.slice(0, nv), refs = new Int32Array(alive * 3);
    for (let i = 0; i < alive * 3; i++) refs[fill[tri[i]]++] = (i / 3) | 0;
    let collapsed = 0;
    for (let t = 0; t < alive; t++) for (let e = 0; e < 3; e++) {
      let u = tri[t * 3 + e], v = tri[t * 3 + (e + 1) % 3];
      if (u === v || busy[u] || busy[v]) continue;
      let e1 = err(u, v), e2 = err(v, u);
      if (Math.min(e1, e2) > thr) continue;
      if (rim[u] || rim[v]) {
        // open edges only slide along themselves
        let shared = 0;
        for (let r = start[u]; r < start[u + 1]; r++) { const q = refs[r] * 3; if (tri[q] === v || tri[q + 1] === v || tri[q + 2] === v) shared++; }
        const along = rim[u] && rim[v] && shared === 1;
        if (rim[u] && (!along || errRim(u, v) > thr * 2)) e1 = Infinity;
        if (rim[v] && (!along || errRim(v, u) > thr * 2)) e2 = Infinity;
        if (Math.min(e1, e2) > thr) continue;
      }
      if (e2 < e1) { const s = u; u = v; v = s; }
      // would any remaining triangle around u flip or bend sharply?
      let ok = true;
      for (let r = start[u]; r < start[u + 1] && ok; r++) {
        const q = refs[r] * 3, a = tri[q], b = tri[q + 1], c = tri[q + 2];
        if (a === v || b === v || c === v) continue;
        const A = a === u ? v : a, B = b === u ? v : b, C = c === u ? v : c;
        const n = (i, j, k) => { const ux = X[j] - X[i], uy = Y[j] - Y[i], uz = Z[j] - Z[i], vx = X[k] - X[i], vy = Y[k] - Y[i], vz = Z[k] - Z[i]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
        const n0 = n(a, b, c), n1 = n(A, B, C), l0 = Math.hypot(n0[0], n0[1], n0[2]), l1 = Math.hypot(n1[0], n1[1], n1[2]);
        if (minDot > -1) { // keep the shading: the corner must find a similar normal at its new place
          const o = cor[q + (a === u ? 0 : b === u ? 1 : 2)] * 3; let best = -9;
          for (const w of wedge[v]) { const s = N[w * 3] * N[o] + N[w * 3 + 1] * N[o + 1] + N[w * 3 + 2] * N[o + 2]; if (s > best) best = s; }
          if (best < minDot) { ok = false; break; }
        }
        if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.6 * l0 * l1 || l1 < 1e-13) ok = false;
      }
      if (!ok) continue;
      for (let r = start[u]; r < start[u + 1]; r++) {
        const q = refs[r] * 3;
        for (let k = 0; k < 3; k++) {
          busy[tri[q + k]] = 1;
          if (tri[q + k] !== u) continue;
          tri[q + k] = v;
          // pick the render vertex at v whose normal fits this corner best
          const o = cor[q + k] * 3; let best = -9, bi = wedge[v][0];
          for (const w of wedge[v]) { const s = N[w * 3] * N[o] + N[w * 3 + 1] * N[o + 1] + N[w * 3 + 2] * N[o + 2]; if (s > best) { best = s; bi = w; } }
          cor[q + k] = bi;
        }
      }
      for (let r = start[v]; r < start[v + 1]; r++) { const q = refs[r] * 3; busy[tri[q]] = busy[tri[q + 1]] = busy[tri[q + 2]] = 1; }
      for (let k = 0; k < 10; k++) { Q[v * 10 + k] += Q[u * 10 + k]; QB[v * 10 + k] += QB[u * 10 + k]; }
      busy[v] = busy[u] = 1;
      collapsed++;
      break;
    }
    // drop collapsed triangles
    let o = 0;
    for (let t = 0; t < alive; t++) {
      const q = t * 3, a = tri[q], b = tri[q + 1], c = tri[q + 2];
      if (a === b || b === c || a === c) continue;
      if (o !== t) { tri[o * 3] = a; tri[o * 3 + 1] = b; tri[o * 3 + 2] = c; cor[o * 3] = cor[q]; cor[o * 3 + 1] = cor[q + 1]; cor[o * 3 + 2] = cor[q + 2]; }
      o++;
    }
    alive = o;
    if (pass > 7 && collapsed < nt * 0.002) break;
  }
  return cor.slice(0, alive * 3);
}
