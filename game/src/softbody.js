// Node-beam soft body solved with XPBD + substepping.
// The body is a lattice of nodes (nx * ny * nz) connected by beams across every cell.
// Beams yield plastically (permanent dents) and can snap when overstretched.

export class SoftBody {
  constructor(opts) {
    const { nx, ny, nz, min, max, mass, massBias } = opts;
    this.nx = nx; this.ny = ny; this.nz = nz;
    this.min = min.slice(); this.max = max.slice();
    const n = nx * ny * nz;
    this.n = n;
    this.x = new Float64Array(n * 3);   // position
    this.p = new Float64Array(n * 3);   // previous position (substep)
    this.v = new Float64Array(n * 3);   // velocity
    this.rest = new Float64Array(n * 3); // rest positions in body space
    this.w = new Float64Array(n);        // inverse mass
    this.m = new Float64Array(n);
    this.collide = new Uint8Array(n).fill(1);
    this.radius = opts.nodeRadius ?? 0.06;
    this.contact = new Uint8Array(n);

    const sx = (max[0] - min[0]) / (nx - 1);
    const sy = (max[1] - min[1]) / (ny - 1);
    const sz = (max[2] - min[2]) / (nz - 1);
    this.spacing = [sx, sy, sz];

    // mass distribution: heavier at the bottom and at the engine end
    let total = 0;
    const raw = new Float64Array(n);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = this.idx(i, j, k);
      this.rest[id * 3] = min[0] + i * sx;
      this.rest[id * 3 + 1] = min[1] + j * sy;
      this.rest[id * 3 + 2] = min[2] + k * sz;
      const fy = 1 - j / (ny - 1);            // 1 at bottom
      const fz = k / (nz - 1);                // 1 at front (+z)
      raw[id] = 1 + (massBias?.bottom ?? 1.2) * fy + (massBias?.front ?? 0.6) * fz;
      total += raw[id];
    }
    for (let i = 0; i < n; i++) { this.m[i] = mass * raw[i] / total; this.w[i] = 1 / this.m[i]; }
    this.totalMass = mass;

    // beams across every cell (edges, face diagonals, body diagonals)
    const seen = new Set();
    const A = [], B = [];
    const kind = [];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const c = [];
      for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) c.push(this.idx(i + di, j + dj, k + dk));
      for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) {
        const ia = c[a], ib = c[b];
        const key = ia < ib ? ia * 100000 + ib : ib * 100000 + ia;
        if (seen.has(key)) continue;
        seen.add(key);
        A.push(ia); B.push(ib);
        const diff = (a ^ b);
        const bits = (diff & 1) + ((diff >> 1) & 1) + ((diff >> 2) & 1);
        kind.push(bits); // 1 = edge, 2 = face diag, 3 = body diag
      }
    }
    // long "spine" beams (skip one node) for extra bending stiffness
    for (let k = 0; k < nz - 2; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      A.push(this.idx(i, j, k)); B.push(this.idx(i, j, k + 2)); kind.push(4);
    }
    const nb = A.length;
    this.nb = nb;
    this.ba = Int32Array.from(A);
    this.bb = Int32Array.from(B);
    this.bkind = Uint8Array.from(kind);
    this.bRest = new Float64Array(nb);
    this.bOrig = new Float64Array(nb);
    this.bComp = new Float64Array(nb);
    this.bYieldC = new Float64Array(nb);
    this.bYieldT = new Float64Array(nb);
    this.bBreak = new Float64Array(nb);
    this.bAlive = new Uint8Array(nb).fill(1);
    const stiff = opts.stiffness ?? 1;
    for (let b = 0; b < nb; b++) {
      const ia = this.ba[b], ib = this.bb[b];
      const dx = this.rest[ia * 3] - this.rest[ib * 3];
      const dy = this.rest[ia * 3 + 1] - this.rest[ib * 3 + 1];
      const dz = this.rest[ia * 3 + 2] - this.rest[ib * 3 + 2];
      const L = Math.hypot(dx, dy, dz);
      this.bRest[b] = L; this.bOrig[b] = L;
      const kd = this.bkind[b];
      // compliance (inverse stiffness) — smaller = stiffer
      this.bComp[b] = (kd === 1 ? 6e-7 : kd === 4 ? 1.8e-6 : 1.2e-6) / stiff;
      // floor beams are tougher so suspension loads don't bend the chassis
      const jA = Math.floor(ia / nx) % ny, jB = Math.floor(ib / nx) % ny;
      let floor = (jA === 0 && jB === 0) ? 1.6 : 1;
      if (jA === ny - 1 || jB === ny - 1) { floor *= 0.14; this.bComp[b] *= 1.6; } // roof & pillars crush first
      const ady = Math.abs(this.rest[ia * 3 + 1] - this.rest[ib * 3 + 1]), adz = Math.abs(this.rest[ia * 3 + 2] - this.rest[ib * 3 + 2]);
      const adx = Math.abs(this.rest[ia * 3] - this.rest[ib * 3]);
      if (adx > 1e-6) {                                    // anything spanning the width: doors & sills dent
        floor *= 0.55; this.bComp[b] *= 2;
        if (ady < 1e-6 && adz < 1e-6) floor *= 0.8;
      }
      const y = (opts.yieldStrain ?? 0.035) * floor;
      this.bYieldC[b] = y;
      this.bYieldT[b] = y * 1.4;
      this.bBreak[b] = opts.breakStrain ?? 0.55;
    }
    this.damage = 0;
    this.impact = 0; // accumulated impact energy this frame (for sound/fx)
    this.buildSurface();
  }

  // outward-facing triangles on the lattice hull, used for body-vs-body contact
  buildSurface() {
    const { nx, ny, nz } = this;
    const tris = [];
    const cx = (this.min[0] + this.max[0]) / 2, cy = (this.min[1] + this.max[1]) / 2, cz = (this.min[2] + this.max[2]) / 2;
    const R = this.rest;
    const quad = (a, b, c, d) => {
      for (const t of [[a, b, c], [a, c, d]]) {
        const [i0, i1, i2] = t.map(q => q * 3);
        const e1 = [R[i1] - R[i0], R[i1 + 1] - R[i0 + 1], R[i1 + 2] - R[i0 + 2]];
        const e2 = [R[i2] - R[i0], R[i2 + 1] - R[i0 + 1], R[i2 + 2] - R[i0 + 2]];
        const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const mx = (R[i0] + R[i1] + R[i2]) / 3 - cx, my = (R[i0 + 1] + R[i1 + 1] + R[i2 + 1]) / 3 - cy, mz = (R[i0 + 2] + R[i1 + 2] + R[i2 + 2]) / 3 - cz;
        if (n[0] * mx + n[1] * my + n[2] * mz < 0) tris.push(t[0], t[2], t[1]); else tris.push(t[0], t[1], t[2]);
      }
    };
    const I = (i, j, k) => this.idx(i, j, k);
    for (const i of [0, nx - 1]) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) quad(I(i, j, k), I(i, j + 1, k), I(i, j + 1, k + 1), I(i, j, k + 1));
    for (const j of [0, ny - 1]) for (let i = 0; i < nx - 1; i++) for (let k = 0; k < nz - 1; k++) quad(I(i, j, k), I(i + 1, j, k), I(i + 1, j, k + 1), I(i, j, k + 1));
    for (const k of [0, nz - 1]) for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) quad(I(i, j, k), I(i + 1, j, k), I(i + 1, j + 1, k), I(i, j + 1, k));
    this.tris = Int32Array.from(tris);
    // surface nodes only (interior nodes never touch other bodies first)
    const surf = new Set(tris);
    this.surfNodes = Int32Array.from([...surf]);
  }

  bounds(out) {
    let a = Infinity, b = Infinity, c = Infinity, d = -Infinity, e = -Infinity, f = -Infinity;
    const x = this.x;
    for (let i = 0; i < this.n; i++) {
      const o = i * 3;
      if (x[o] < a) a = x[o]; if (x[o] > d) d = x[o];
      if (x[o + 1] < b) b = x[o + 1]; if (x[o + 1] > e) e = x[o + 1];
      if (x[o + 2] < c) c = x[o + 2]; if (x[o + 2] > f) f = x[o + 2];
    }
    out[0] = a; out[1] = b; out[2] = c; out[3] = d; out[4] = e; out[5] = f;
    return out;
  }

  idx(i, j, k) { return i + this.nx * (j + this.ny * k); }

  // place body in the world with rotation (quaternion) and translation
  place(pos, quat, vel) {
    const [qx, qy, qz, qw] = quat;
    for (let i = 0; i < this.n; i++) {
      const x = this.rest[i * 3], y = this.rest[i * 3 + 1], z = this.rest[i * 3 + 2];
      // rotate by quaternion
      const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
      const rx = ix * qw + iw * -qx + iy * -qz - iz * -qy;
      const ry = iy * qw + iw * -qy + iz * -qx - ix * -qz;
      const rz = iz * qw + iw * -qz + ix * -qy - iy * -qx;
      this.x[i * 3] = rx + pos[0]; this.x[i * 3 + 1] = ry + pos[1]; this.x[i * 3 + 2] = rz + pos[2];
      this.v[i * 3] = vel ? vel[0] : 0; this.v[i * 3 + 1] = vel ? vel[1] : 0; this.v[i * 3 + 2] = vel ? vel[2] : 0;
    }
    this.p.set(this.x);
  }

  repair() {
    this.bRest.set(this.bOrig);
    this.bAlive.fill(1);
    this.damage = 0;
  }

  integrate(h, gravity) {
    const { x, p, v, n } = this;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      v[o + 1] += gravity * h;
      p[o] = x[o]; p[o + 1] = x[o + 1]; p[o + 2] = x[o + 2];
      x[o] += v[o] * h; x[o + 1] += v[o + 1] * h; x[o + 2] += v[o + 2] * h;
    }
    this.contact.fill(0);
  }

  solveBeams(h) {
    const { x, w, ba, bb, bRest, bOrig, bComp, bAlive, bYieldC, bYieldT, bBreak } = this;
    const ih2 = 1 / (h * h), H = this.hard ?? 1; // only an impact makes metal flow; otherwise old stresses would creep
    let dmg = 0;
    for (let b = 0; b < this.nb; b++) {
      if (!bAlive[b]) continue;
      const ia = ba[b] * 3, ib = bb[b] * 3;
      const dx = x[ia] - x[ib], dy = x[ia + 1] - x[ib + 1], dz = x[ia + 2] - x[ib + 2];
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (L < 1e-9) continue;
      const r = bRest[b];
      const C = L - r;
      const wa = w[ba[b]], wb = w[bb[b]];
      const alpha = bComp[b] * ih2;
      // metal that is giving way pushes back with its yield force and no more
      const yo = bOrig[b], F = C < 0 ? (r > yo * 0.32 ? Math.max(C, -bYieldC[b] * yo * 1.6 * H * (1 + 3 * Math.max(0, 1 - r / yo))) : C) : C;
      const lam = -F / (wa + wb + alpha);
      const nx_ = dx / L, ny_ = dy / L, nz_ = dz / L;
      x[ia] += wa * lam * nx_; x[ia + 1] += wa * lam * ny_; x[ia + 2] += wa * lam * nz_;
      x[ib] -= wb * lam * nx_; x[ib + 1] -= wb * lam * ny_; x[ib + 2] -= wb * lam * nz_;

      // plasticity: strain beyond yield becomes permanent
      const o = bOrig[b];
      const strain = C / o;
      const yc = bYieldC[b] * H * (1 + 3 * Math.max(0, 1 - r / o)), yt = bYieldT[b] * H;
      if (strain < -yc) {
        const nr = L + yc * o;
        if (nr < r) { dmg += r - nr; bRest[b] = Math.max(nr, o * 0.3); }
      } else if (strain > yt && r < o * 1.03) {
        // stretching only yields a little (metal tears rather than grows) — prevents cars inflating
        const nr = Math.min(L - yt * o, o * 1.03);
        if (nr > r) { dmg += nr - r; bRest[b] = nr; }
      }
    }
    this.damage += dmg;
  }

  // velocity update + per-beam damping
  updateVelocities(h, damping) {
    const { x, p, v, n } = this;
    const ih = 1 / h;
    for (let i = 0; i < n * 3; i++) v[i] = (x[i] - p[i]) * ih;
    // relative velocity damping along beams (cheap, kills jitter)
    const { ba, bb, w, bAlive } = this;
    const kd = damping;
    for (let b = 0; b < this.nb; b++) {
      if (!bAlive[b]) continue;
      const ia = ba[b] * 3, ib = bb[b] * 3;
      let dx = x[ia] - x[ib], dy = x[ia + 1] - x[ib + 1], dz = x[ia + 2] - x[ib + 2];
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      dx /= L; dy /= L; dz /= L;
      const rv = (v[ia] - v[ib]) * dx + (v[ia + 1] - v[ib + 1]) * dy + (v[ia + 2] - v[ib + 2]) * dz;
      const wa = w[ba[b]], wb = w[bb[b]];
      const imp = -rv * kd / (wa + wb);
      v[ia] += imp * wa * dx; v[ia + 1] += imp * wa * dy; v[ia + 2] += imp * wa * dz;
      v[ib] -= imp * wb * dx; v[ib + 1] -= imp * wb * dy; v[ib + 2] -= imp * wb * dz;
    }
  }

  applyForceAll(fx, fy, fz, h) {
    // uniform acceleration from total force
    const ax = fx / this.totalMass * h, ay = fy / this.totalMass * h, az = fz / this.totalMass * h;
    const v = this.v;
    for (let i = 0; i < this.n; i++) { v[i * 3] += ax; v[i * 3 + 1] += ay; v[i * 3 + 2] += az; }
  }

  // ---- trilinear (FFD) helpers on rest-space coordinates ----
  cellCoords(rx, ry, rz) {
    const { nx, ny, nz, min, spacing } = this;
    let fx = (rx - min[0]) / spacing[0], fy = (ry - min[1]) / spacing[1], fz = (rz - min[2]) / spacing[2];
    let i = Math.min(nx - 2, Math.max(0, Math.floor(fx)));
    let j = Math.min(ny - 2, Math.max(0, Math.floor(fy)));
    let k = Math.min(nz - 2, Math.max(0, Math.floor(fz)));
    return [i, j, k, fx - i, fy - j, fz - k];
  }

  // weights + node ids for a rest-space point
  binding(rx, ry, rz) {
    const [i, j, k, u, vv, ww] = this.cellCoords(rx, ry, rz);
    const ids = new Int32Array(8), wts = new Float64Array(8);
    let c = 0;
    for (let dk = 0; dk < 2; dk++) for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
      ids[c] = this.idx(i + di, j + dj, k + dk);
      wts[c] = (di ? u : 1 - u) * (dj ? vv : 1 - vv) * (dk ? ww : 1 - ww);
      c++;
    }
    return { ids, wts, i, j, k, u, v: vv, w: ww };
  }

  evalPoint(bind, out) {
    let X = 0, Y = 0, Z = 0;
    for (let c = 0; c < 8; c++) {
      const o = bind.ids[c] * 3, wt = bind.wts[c];
      X += this.x[o] * wt; Y += this.x[o + 1] * wt; Z += this.x[o + 2] * wt;
    }
    out[0] = X; out[1] = Y; out[2] = Z;
    return out;
  }

  evalVel(bind, out) {
    let X = 0, Y = 0, Z = 0;
    for (let c = 0; c < 8; c++) {
      const o = bind.ids[c] * 3, wt = bind.wts[c];
      X += this.v[o] * wt; Y += this.v[o + 1] * wt; Z += this.v[o + 2] * wt;
    }
    out[0] = X; out[1] = Y; out[2] = Z;
    return out;
  }

  // local axes of the deformed cell at the binding (columns of the FFD jacobian, normalized)
  evalFrame(bind, right, up, fwd) {
    const { i, j, k, u, v: vv, w: ww } = bind;
    const P = (a, b, c) => this.idx(i + a, j + b, k + c) * 3;
    const x = this.x;
    for (let d = 0; d < 3; d++) {
      // derivative along x (i)
      right[d] = ((x[P(1, 0, 0) + d] - x[P(0, 0, 0) + d]) * (1 - vv) * (1 - ww) + (x[P(1, 1, 0) + d] - x[P(0, 1, 0) + d]) * vv * (1 - ww)
        + (x[P(1, 0, 1) + d] - x[P(0, 0, 1) + d]) * (1 - vv) * ww + (x[P(1, 1, 1) + d] - x[P(0, 1, 1) + d]) * vv * ww);
      up[d] = ((x[P(0, 1, 0) + d] - x[P(0, 0, 0) + d]) * (1 - u) * (1 - ww) + (x[P(1, 1, 0) + d] - x[P(1, 0, 0) + d]) * u * (1 - ww)
        + (x[P(0, 1, 1) + d] - x[P(0, 0, 1) + d]) * (1 - u) * ww + (x[P(1, 1, 1) + d] - x[P(1, 0, 1) + d]) * u * ww);
      fwd[d] = ((x[P(0, 0, 1) + d] - x[P(0, 0, 0) + d]) * (1 - u) * (1 - vv) + (x[P(1, 0, 1) + d] - x[P(1, 0, 0) + d]) * u * (1 - vv)
        + (x[P(0, 1, 1) + d] - x[P(0, 1, 0) + d]) * (1 - u) * vv + (x[P(1, 1, 1) + d] - x[P(1, 1, 0) + d]) * u * vv);
    }
    norm(right); norm(up); norm(fwd);
  }

  // apply impulse (force*h) at a bound point, distributed to cell nodes
  applyImpulse(bind, ix, iy, iz) {
    // distribute so total momentum change == impulse
    for (let c = 0; c < 8; c++) {
      const id = bind.ids[c], wt = bind.wts[c];
      if (wt <= 0) continue;
      const s = wt * this.w[id];
      this.v[id * 3] += ix * s; this.v[id * 3 + 1] += iy * s; this.v[id * 3 + 2] += iz * s;
    }
  }

  // angular velocity of the whole body for angular momentum T about the centre of mass c
  spinFrom(c, tx, ty, tz, out) {
    const { n, x, m, loose } = this;
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (let i = 0; i < n; i++) {
      if (loose && loose[i]) continue; // pieces that came off
      const o = i * 3, a = x[o] - c[0], b = x[o + 1] - c[1], d = x[o + 2] - c[2], q = m[i];
      xx += q * (b * b + d * d); yy += q * (a * a + d * d); zz += q * (a * a + b * b);
      xy -= q * a * b; xz -= q * a * d; yz -= q * b * d;
    }
    const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C;
    if (!(det > 1e-6)) return false;
    const D = xy * xz - xx * yz;
    out[0] = (A * tx + B * ty + C * tz) / det;
    out[1] = (B * tx + (xx * zz - xz * xz) * ty + D * tz) / det;
    out[2] = (C * tx + D * ty + (xx * yy - xy * xy) * tz) / det;
    return true;
  }
  // push the whole body as if it were rigid: impulse J at world point P (no beam is strained by it)
  rigidImpulse(P, jx, jy, jz) {
    const c = this.centerOfMass([0, 0, 0]), w = [0, 0, 0];
    const ax = P[0] - c[0], ay = P[1] - c[1], az = P[2] - c[2];
    if (!this.spinFrom(c, ay * jz - az * jy, az * jx - ax * jz, ax * jy - ay * jx, w)) return;
    this.addMotion(c, jx / this.totalMass, jy / this.totalMass, jz / this.totalMass, w);
  }
  addMotion(c, lx, ly, lz, [wx, wy, wz]) {
    const { n, x, v, loose } = this;
    for (let i = 0; i < n; i++) {
      if (loose && loose[i]) continue; // pieces that came off
      const o = i * 3, a = x[o] - c[0], b = x[o + 1] - c[1], d = x[o + 2] - c[2];
      v[o] += lx + wy * d - wz * b; v[o + 1] += ly + wz * a - wx * d; v[o + 2] += lz + wx * b - wy * a;
    }
  }
  // remove a fraction k of the pitching and rolling, leaving spin about `up` alone
  dampTumble(up, k) {
    const { n, x, v, m, loose } = this, c = this.centerOfMass([0, 0, 0]), w = [0, 0, 0];
    let tx = 0, ty = 0, tz = 0;
    for (let i = 0; i < n; i++) {
      if (loose && loose[i]) continue; // pieces that came off
      const o = i * 3, a = x[o] - c[0], b = x[o + 1] - c[1], d = x[o + 2] - c[2], q = m[i];
      tx += q * (b * v[o + 2] - d * v[o + 1]); ty += q * (d * v[o] - a * v[o + 2]); tz += q * (a * v[o + 1] - b * v[o]);
    }
    if (!this.spinFrom(c, tx, ty, tz, w)) return;
    const s = w[0] * up.x + w[1] * up.y + w[2] * up.z;
    this.addMotion(c, 0, 0, 0, [-k * (w[0] - s * up.x), -k * (w[1] - s * up.y), -k * (w[2] - s * up.z)]);
  }

  centerOfMass(out) {
    let X = 0, Y = 0, Z = 0;
    for (let i = 0; i < this.n; i++) { const m = this.m[i]; X += this.x[i * 3] * m; Y += this.x[i * 3 + 1] * m; Z += this.x[i * 3 + 2] * m; }
    out[0] = X / this.totalMass; out[1] = Y / this.totalMass; out[2] = Z / this.totalMass;
    return out;
  }

  velocity(out) {
    let X = 0, Y = 0, Z = 0;
    for (let i = 0; i < this.n; i++) { const m = this.m[i]; X += this.v[i * 3] * m; Y += this.v[i * 3 + 1] * m; Z += this.v[i * 3 + 2] * m; }
    out[0] = X / this.totalMass; out[1] = Y / this.totalMass; out[2] = Z / this.totalMass;
    return out;
  }

  // best-fit rigid rotation (shape matching) as quaternion [x,y,z,w]
  bestRotation(q) {
    const c = this.centerOfMass([0, 0, 0]);
    // rest COM
    if (!this._rc) {
      let X = 0, Y = 0, Z = 0;
      for (let i = 0; i < this.n; i++) { const m = this.m[i]; X += this.rest[i * 3] * m; Y += this.rest[i * 3 + 1] * m; Z += this.rest[i * 3 + 2] * m; }
      this._rc = [X / this.totalMass, Y / this.totalMass, Z / this.totalMass];
    }
    const rc = this._rc;
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < this.n; i++) {
      const m = this.m[i];
      const px = this.x[i * 3] - c[0], py = this.x[i * 3 + 1] - c[1], pz = this.x[i * 3 + 2] - c[2];
      const qx = this.rest[i * 3] - rc[0], qy = this.rest[i * 3 + 1] - rc[1], qz = this.rest[i * 3 + 2] - rc[2];
      A[0] += m * px * qx; A[1] += m * px * qy; A[2] += m * px * qz;
      A[3] += m * py * qx; A[4] += m * py * qy; A[5] += m * py * qz;
      A[6] += m * pz * qx; A[7] += m * pz * qy; A[8] += m * pz * qz;
    }
    extractRotation(A, q, 12);
    return { com: c, restCom: rc };
  }
}

export function norm(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  a[0] /= l; a[1] /= l; a[2] /= l;
  return a;
}

// Müller et al. 2016, "A Robust Method to Extract the Rotational Part of Deformations"
function extractRotation(A, q, iters) {
  for (let it = 0; it < iters; it++) {
    const R = quatToMat(q);
    // columns of R
    const r0 = [R[0], R[3], R[6]], r1 = [R[1], R[4], R[7]], r2 = [R[2], R[5], R[8]];
    const a0 = [A[0], A[3], A[6]], a1 = [A[1], A[4], A[7]], a2 = [A[2], A[5], A[8]];
    const om = add3(add3(cross(r0, a0), cross(r1, a1)), cross(r2, a2));
    const den = Math.abs(dot(r0, a0) + dot(r1, a1) + dot(r2, a2)) + 1e-9;
    const wx = om[0] / den, wy = om[1] / den, wz = om[2] / den;
    const wl = Math.hypot(wx, wy, wz);
    if (wl < 1e-9) break;
    const s = Math.sin(wl / 2) / wl, cq = Math.cos(wl / 2);
    const dq = [wx * s, wy * s, wz * s, cq];
    // q = dq * q
    const nq = [
      dq[3] * q[0] + dq[0] * q[3] + dq[1] * q[2] - dq[2] * q[1],
      dq[3] * q[1] - dq[0] * q[2] + dq[1] * q[3] + dq[2] * q[0],
      dq[3] * q[2] + dq[0] * q[1] - dq[1] * q[0] + dq[2] * q[3],
      dq[3] * q[3] - dq[0] * q[0] - dq[1] * q[1] - dq[2] * q[2],
    ];
    const l = Math.hypot(nq[0], nq[1], nq[2], nq[3]);
    q[0] = nq[0] / l; q[1] = nq[1] / l; q[2] = nq[2] / l; q[3] = nq[3] / l;
  }
}
export function quatToMat(q) {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
