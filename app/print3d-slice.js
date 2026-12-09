// A small slicer for the Print tab: cuts a part's mesh into layers the way a slicer does, then estimates
// time, filament and grams for a set of print settings, finds where the part overhangs or bridges (and
// whether a support could even reach there), and estimates its strength across the layers.
// Pure functions (no DOM). Units: millimetres, seconds, grams, newtons. Estimates, not slicer output.
(function (root) {
  "use strict";
  // Filament: density (g/cm³), a conservative strength ACROSS layers (MPa; layer adhesion is the weak
  // direction of a print), and starting temperatures. Published tensile tests of printed specimens
  // pulled across the layers give roughly 20–35 MPa for PLA, 15–30 for PETG and 10–25 for ABS/ASA;
  // these values sit at or below the bottom of those ranges, before the safety factor.
  const MAT = {
    PLA: { name: "PLA", dens: 1.24, zMPa: 15, nozzle: 210, bed: 60, fan: "100%", bridge: 30 },
    PETG: { name: "PETG", dens: 1.27, zMPa: 12, nozzle: 240, bed: 80, fan: "30–50%", bridge: 20 },
    ABS: { name: "ABS / ASA", dens: 1.05, zMPa: 10, nozzle: 250, bed: 100, fan: "off, in an enclosure", bridge: 20 },
  };
  const SAFETY = 2;
  const FIL_AREA = Math.PI * 0.875 * 0.875;                // 1.75 mm filament
  // Speeds for a typical printer at its standard profile (mm/s); fast printers run about twice this.
  const SPEED = { wall: 40, skin: 50, infill: 80, first: 0.5, travel: 1.15, perLayer: 1.0, minLayer: 5 };
  const STEEP = 0.6, BRIDGE = 3;                            // per-layer unsupported reach (mm): steep overhang, bridge

  function bounds(tris) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) for (const p of t) for (let i = 0; i < 3; i++) { if (p[i] < lo[i]) lo[i] = p[i]; if (p[i] > hi[i]) hi[i] = p[i]; }
    return { lo, hi, size: hi.map((h, i) => h - lo[i]) };
  }

  // ---------------------------------------------------------------- cut into layers
  function slice(tris, layerH = 0.2) {
    const b = bounds(tris), z0 = b.lo[2], H = b.size[2];
    const n = Math.max(1, Math.round(H / layerH)), off = 0.00137;     // planes a hair off round heights
    const zc = (i) => z0 + (i + 0.5) * layerH + off;
    const segs = Array.from({ length: n }, () => []);
    const cut = (p, q, z) => { if (p[2] > q[2] || (p[2] === q[2] && (p[0] > q[0] || (p[0] === q[0] && p[1] > q[1])))) { const x = p; p = q; q = x; }
      const t = (z - p[2]) / (q[2] - p[2]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    for (const [a, bb, c] of tris) {
      const zmin = Math.min(a[2], bb[2], c[2]), zmax = Math.max(a[2], bb[2], c[2]);
      if (zmax - zmin < 1e-9) continue;
      const i0 = Math.max(0, Math.floor((zmin - z0) / layerH - 0.5)), i1 = Math.min(n - 1, Math.ceil((zmax - z0) / layerH));
      const ux = bb[0] - a[0], uy = bb[1] - a[1], uz = bb[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz;
      for (let i = i0; i <= i1; i++) {
        const z = zc(i);
        if (z <= zmin || z >= zmax) continue;
        const pts = [];
        for (const [p, q] of [[a, bb], [bb, c], [c, a]]) if ((p[2] < z) !== (q[2] < z)) pts.push(cut(p, q, z));
        if (pts.length !== 2) continue;
        let [p, q] = pts;
        if ((q[0] - p[0]) * -ny + (q[1] - p[1]) * nx < 0) { const x = p; p = q; q = x; }   // inside on the left
        segs[i].push([p, q]);
      }
    }
    const layers = segs.map((list, i) => layerOf(list, zc(i) - off));
    return { layerH, n, z0, H, bounds: b, layers };
  }
  // Join a layer's segments into closed loops; area, perimeter and bending stiffness of the section.
  function layerOf(list, z) {
    const key = (p) => p[0] + "," + p[1];
    const from = new Map();
    list.forEach((s, i) => { const k = key(s[0]); if (!from.has(k)) from.set(k, []); from.get(k).push(i); });
    const used = new Uint8Array(list.length), loops = [];
    for (let s = 0; s < list.length; s++) {
      if (used[s]) continue;
      const start = key(list[s][0]), pts = [];
      let cur = s, closed = false;
      while (cur != null && !used[cur]) {
        used[cur] = 1; pts.push(list[cur][0]);
        const k = key(list[cur][1]);
        if (k === start) { closed = true; break; }
        cur = (from.get(k) || []).find(j => !used[j]);
      }
      if (closed && pts.length >= 3) loops.push(pts);
    }
    let A = 0, P = 0, Sx = 0, Sy = 0, Ixx = 0, Iyy = 0, Ixy = 0;
    for (const L of loops) for (let i = 0; i < L.length; i++) {
      const [x1, y1] = L[i], [x2, y2] = L[(i + 1) % L.length], cr = x1 * y2 - x2 * y1;
      A += cr / 2; P += Math.hypot(x2 - x1, y2 - y1);
      Sx += (x1 + x2) * cr / 6; Sy += (y1 + y2) * cr / 6;
      Ixx += (y1 * y1 + y1 * y2 + y2 * y2) * cr / 12; Iyy += (x1 * x1 + x1 * x2 + x2 * x2) * cr / 12;
      Ixy += (x1 * y2 + 2 * x1 * y1 + 2 * x2 * y2 + x2 * y1) * cr / 24;
    }
    let I = 0, c = 0, cx = 0, cy = 0;
    if (A > 1e-6) {
      cx = Sx / A; cy = Sy / A;
      const ixx = Ixx - A * cy * cy, iyy = Iyy - A * cx * cx, ixy = Ixy - A * cx * cy;
      I = Math.max(0, (ixx + iyy) / 2 - Math.sqrt(((ixx - iyy) / 2) ** 2 + ixy * ixy));
      for (const L of loops) for (const [x, y] of L) c = Math.max(c, Math.hypot(x - cx, y - cy));
    }
    return { z, loops, area: Math.max(0, A), perim: P, I, c, cx, cy };
  }

  // ---------------------------------------------------------------- voxels (for skins, overhangs, enclosure)
  // bits: 1 = plastic, 2 = air a support could reach from outside, 4 = top/bottom skin, 8 = unsupported
  function voxels(sl) {
    if (sl.vox) return sl.vox;
    const b = sl.bounds, n = sl.n;
    let cs = Math.max(0.4, Math.max(b.size[0], b.size[1]) / 150);
    let nx, ny;
    for (;;) { nx = Math.ceil(b.size[0] / cs) + 2; ny = Math.ceil(b.size[1] / cs) + 2; if (nx * ny * n <= 12e6) break; cs *= 1.2; }
    const ox = b.lo[0] - cs, oy = b.lo[1] - cs, N = nx * ny, v = new Uint8Array(N * n), count = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const edges = [];
      for (const L of sl.layers[i].loops) for (let k = 0; k < L.length; k++) edges.push([L[k], L[(k + 1) % L.length]]);
      for (let j = 0; j < ny; j++) {
        const y = oy + (j + 0.5) * cs, xs = [];
        for (const [p, q] of edges) if ((p[1] <= y) !== (q[1] <= y)) xs.push(p[0] + (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]));
        xs.sort((a, c) => a - c);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const a = Math.max(0, Math.ceil((xs[k] - ox) / cs - 0.5)), c = Math.min(nx - 1, Math.floor((xs[k + 1] - ox) / cs - 0.5));
          for (let x = a; x <= c; x++) { v[i * N + j * nx + x] = 1; count[i]++; }
        }
      }
    }
    // air reachable from outside (the sides, the top, and from below once it's off the bed)
    const q = new Int32Array(v.length); let h = 0, t = 0;
    const seed = (idx) => { if (!(v[idx] & 3)) { v[idx] |= 2; q[t++] = idx; } };
    for (let i = 0; i < n; i++) for (let j = 0; j < ny; j++) for (let x = 0; x < nx; x++) if (i === 0 || i === n - 1 || j === 0 || j === ny - 1 || x === 0 || x === nx - 1) seed(i * N + j * nx + x);
    while (h < t) {
      const idx = q[h++], i = Math.floor(idx / N), r = idx % N, j = Math.floor(r / nx), x = r % nx;
      if (x > 0) seed(idx - 1); if (x < nx - 1) seed(idx + 1); if (j > 0) seed(idx - nx); if (j < ny - 1) seed(idx + nx);
      if (i > 0) seed(idx - N); if (i < n - 1) seed(idx + N);
    }
    // unsupported reach on each layer: how far plastic sticks out past the layer below it
    const dist = new Float32Array(N), reachOut = new Float32Array(n), reachIn = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      const L = i * N, B = (i - 1) * N; let qh = 0, qt = 0, any = false;
      for (let c = 0; c < N; c++) {
        dist[c] = Infinity;
        if (!(v[L + c] & 1)) continue;
        if (v[B + c] & 1) dist[c] = 0; else any = true;
      }
      if (!any) continue;
      for (let c = 0; c < N; c++) if (dist[c] === 0) {
        const x = c % nx;
        if ((x > 0 && dist[c - 1] === Infinity && v[L + c - 1] & 1) || (x < nx - 1 && dist[c + 1] === Infinity && v[L + c + 1] & 1) ||
            (c >= nx && dist[c - nx] === Infinity && v[L + c - nx] & 1) || (c + nx < N && dist[c + nx] === Infinity && v[L + c + nx] & 1)) q[qt++] = c;
      }
      while (qh < qt) {
        const c = q[qh++], x = c % nx, d = dist[c] + 1;
        for (const nb of [x > 0 ? c - 1 : -1, x < nx - 1 ? c + 1 : -1, c >= nx ? c - nx : -1, c + nx < N ? c + nx : -1]) {
          if (nb < 0 || !(v[L + nb] & 1) || dist[nb] <= d) continue;
          dist[nb] = d; q[qt++] = nb;
        }
      }
      for (let c = 0; c < N; c++) {
        if (!(v[L + c] & 1) || dist[c] === 0) continue;
        const r = dist[c] === Infinity ? 999 : dist[c] * cs;
        if (r <= STEEP) continue;
        v[L + c] |= 8;
        if (v[B + c] & 2) reachOut[i] = Math.max(reachOut[i], r); else reachIn[i] = Math.max(reachIn[i], r);
      }
    }
    sl.vox = { v, nx, ny, N, cs, ox, oy, count, reachOut, reachIn, skinFor: null };
    return sl.vox;
  }
  // Mark top and bottom skin for a number of solid layers.
  function skins(sl, top, bottom) {
    const X = voxels(sl), { v, N, count } = X, n = sl.n, key = top + "/" + bottom;
    if (X.skinFor === key) return X.skinCount;
    const run = new Uint16Array(N), sc = new Uint32Array(n);
    for (let k = 0; k < v.length; k++) v[k] &= ~4;
    for (let i = 0; i < n; i++) for (let c = 0; c < N; c++) { const k = i * N + c; if (v[k] & 1) { run[c]++; if (run[c] <= bottom) v[k] |= 4; } else run[c] = 0; }
    run.fill(0);
    for (let i = n - 1; i >= 0; i--) for (let c = 0; c < N; c++) { const k = i * N + c; if (v[k] & 1) { run[c]++; if (run[c] <= top) v[k] |= 4; } else run[c] = 0; }
    for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < N; c++) if (v[i * N + c] & 4) s++; sc[i] = s; }
    X.skinFor = key; X.skinCount = sc; void count;
    return sc;
  }

  // Support columns (bit 16) under each unsupported cell a support can reach: down to the bed only
  // ("buildplate"), or also onto the part ("everywhere"). Returns cells per layer.
  // Bridges short enough to print on their own get no support (as slicers do by default).
  function supportCells(sl, mode, bridgeMax = 30) {
    const X = voxels(sl), { v, N } = X, n = sl.n, key = "sup:" + mode + ":" + bridgeMax;
    if (X.supFor === key) return X.supCount;
    for (let k = 0; k < v.length; k++) v[k] &= ~16;
    const cnt = new Uint32Array(n);
    if (mode === "buildplate" || mode === "everywhere") for (let i = 1; i < n; i++) {
      const r = X.reachOut[i];
      if (r > BRIDGE && r < 999 && 2 * r <= bridgeMax) continue;
      for (let c = 0; c < N; c++) {
      const k = i * N + c;
      if (!(v[k] & 8) || !(v[k - N] & 2)) continue;                 // only outside air can hold a support
      let j = i - 1;
      while (j >= 0 && !(v[j * N + c] & 1)) j--;
      if (j >= 0 && mode === "buildplate") continue;                // it would stand on the part
      for (let m = j + 1; m < i; m++) { if (!(v[m * N + c] & 16)) { v[m * N + c] |= 16; cnt[m]++; } }
    } }
    X.supFor = key; X.supCount = cnt;
    return cnt;
  }

  // ---------------------------------------------------------------- estimates
  // set: { layer, walls, infill (0–1), top, bottom, lineW }
  function estimate(sl, set, matKey) {
    const mat = MAT[matKey] || MAT.PLA, X = voxels(sl), sc = skins(sl, set.top, set.bottom), lw = set.lineW || 0.42;
    let vol = 0, sec = 0, supVol = 0;
    const sup = supportCells(sl, set.supports || "off", mat.bridge), cell = X.cs * X.cs;
    const eff = new Float32Array(sl.n), parts = [];
    sl.layers.forEach((L, i) => {
      const A = L.area, wallA = Math.min(A, L.perim * set.walls * lw), interior = A - wallA;
      const frac = X.count[i] ? sc[i] / X.count[i] : 0, skinA = interior * frac, infA = interior - skinA;
      vol += sl.layerH * (wallA + skinA + set.infill * infA);
      eff[i] = wallA + skinA + set.infill * infA;
      const slow = i === 0 ? SPEED.first : 1;
      let t = (wallA / lw / SPEED.wall + skinA / lw / SPEED.skin + set.infill * infA / lw / SPEED.infill) / slow * SPEED.travel + SPEED.perLayer;
      const sA = sup[i] * cell * 0.15;                               // supports: about 15% dense
      supVol += sl.layerH * sA; t += sA / lw / SPEED.infill * SPEED.travel;
      if (A > 0) t = Math.max(t, SPEED.minLayer);
      sec += t;
      parts.push([wallA, skinA, infA]);
    });
    vol += supVol;
    return { volume: vol, grams: vol / 1000 * mat.dens, meters: vol / FIL_AREA / 1000, seconds: sec, layers: sl.n, eff, parts,
      supportGrams: supVol / 1000 * mat.dens, partGrams: (vol - supVol) / 1000 * mat.dens };
  }

  // ---------------------------------------------------------------- strength
  // Across the layers only (the weak way), on the plastic each layer really has (walls, skins and the
  // infill fraction). Along the part: the smallest layer carries all of it. Sideways: the part held at
  // one end and pushed at the other, the worst way round. The last 5% at each end, where the load goes
  // in, isn't counted.
  function strength(sl, est, matKey) {
    const S = (MAT[matKey] || MAT.PLA).zMPa, n = sl.n, H = sl.H;
    const a = Math.floor(n * 0.05), b = Math.max(a + 1, Math.ceil(n * 0.95));
    let ax = Infinity, axZ = 0, side = Infinity, sideZ = 0;
    for (let i = a; i < b; i++) {
      const L = sl.layers[i], e = est.eff[i];
      if (L.area <= 1e-6) continue;
      const z = L.z - sl.z0, fa = S * e;
      if (fa < ax) { ax = fa; axZ = z; }
      const lever = Math.max(z, H - z, 1), Ie = L.I * e / L.area;
      const fs = L.c > 0 ? S * Ie / (lever * L.c) : Infinity;
      if (fs < side) { side = fs; sideZ = z; }
    }
    return { axial: isFinite(ax) ? ax : 0, side: isFinite(side) ? side : 0, axialZ: axZ, sideZ, mpa: S, safety: SAFETY };
  }

  // ---------------------------------------------------------------- supports
  // Groups of layers that overhang: steep overhangs (a little more each layer) and bridges (a big jump on
  // one layer, held at both sides: span about twice the reach). Inside ones can't have supports anyway.
  function supports(sl, matKey) {
    const mat = MAT[matKey] || MAT.PLA, X = voxels(sl), ev = [];
    for (let i = 1; i < sl.n; i++) for (const inside of [false, true]) {
      const r = (inside ? X.reachIn : X.reachOut)[i];
      if (!r) continue;
      const kind = r >= 999 ? "floating" : r > BRIDGE ? "bridge" : "steep";
      const last = ev.find(e => e.inside === inside && e.kind === kind && e.to >= i - 2);
      if (last) { last.to = i; last.reach = Math.max(last.reach, r); }
      else ev.push({ from: i, to: i, inside, kind, reach: r });
    }
    for (const e of ev) {
      e.span = e.kind === "bridge" ? 2 * e.reach : e.reach;
      e.ok = e.kind === "bridge" && e.span <= mat.bridge;
      e.z = sl.layers[e.from].z - sl.z0; e.z1 = sl.layers[e.to].z - sl.z0;
    }
    const keep = ev.filter(e => !(e.kind === "steep" && e.to - e.from < 3)).sort((x, y) => x.from - y.from);
    const bad = keep.filter(e => !e.inside && !e.ok);
    return { events: keep, needed: bad.length > 0, bad, mat };
  }

  const api = { MAT, SAFETY, SPEED, slice, voxels, skins, supportCells, estimate, strength, supports };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PrintSlice = api;
})(typeof window !== "undefined" ? window : globalThis);
