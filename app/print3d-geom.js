// 3D-print geometry for the Print tab: watertight meshes of the rocket parts worth printing, built
// by sweeping a closed (radius, height) profile once around the axis. A profile vertex's radius can
// depend on the angle, which gives screw threads, hex heads and slotted rings from the same code.
// Units: millimetres; z is up as the part sits on the print bed. Pure functions (no DOM).
(function (root) {
  "use strict";
  const TAU = 2 * Math.PI;
  const r1 = (v) => Math.round(v * 10) / 10;

  // ---------------------------------------------------------------- mesher
  // profile: closed loop of vertices { r: number | (theta) => number, z: number, axis?: true }.
  // Axis vertices (r = 0) collapse to one point. thetas: sorted angles in [0, 2π), no wrap duplicate.
  function sweep(profile, thetas) {
    const K = thetas.length, J = profile.length;
    const rings = profile.map(v => {
      if (v.axis) return [[0, 0, v.z]];
      return thetas.map(t => { const r = typeof v.r === "function" ? v.r(t) : v.r; return [r * Math.cos(t), r * Math.sin(t), v.z]; });
    });
    const P = (j, k) => rings[j].length === 1 ? rings[j][0] : rings[j][k % K];
    const tris = [];
    for (let j = 0; j < J; j++) {
      const jn = (j + 1) % J;
      if (rings[j].length === 1 && rings[jn].length === 1) continue;   // along the axis: nothing
      for (let k = 0; k < K; k++) {
        const a = P(j, k), b = P(jn, k), c = P(jn, k + 1), d = P(j, k + 1);
        if (b !== c && area2(a, b, c) > 1e-12) tris.push([a, b, c]);
        if (a !== d && area2(a, c, d) > 1e-12) tris.push([a, c, d]);
      }
    }
    // orient outward (positive volume)
    if (volumeOf(tris) < 0) for (const t of tris) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    return tris;
  }
  function area2(a, b, c) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return (u[1] * v[2] - u[2] * v[1]) ** 2 + (u[2] * v[0] - u[0] * v[2]) ** 2 + (u[0] * v[1] - u[1] * v[0]) ** 2;
  }
  function volumeOf(tris) {
    let v = 0;
    for (const [a, b, c] of tris) v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    return v;
  }
  function bounds(tris) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) for (const p of t) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
    return { lo, hi, size: hi.map((h, i) => h - lo[i]) };
  }
  // Even angles plus exact corner angles (each corner twice, a hair either side, for sharp walls).
  // exact: extra angles used once each (ends of a ramp), with even angles too close to them left out.
  function angles(n, corners = [], exact = []) {
    const eps = 1e-5, set = [], ex = exact.map(c => ((c % TAU) + TAU) % TAU);
    const near = (a) => ex.some(c => Math.abs(((a - c + Math.PI) % TAU + TAU) % TAU - Math.PI) < 2e-3);
    for (let i = 0; i < n; i++) if (!near(i * TAU / n)) set.push(i * TAU / n);
    set.push(...ex);
    for (const c of corners) { const a = ((c % TAU) + TAU) % TAU; set.push((a - eps + TAU) % TAU, (a + eps) % TAU); }
    return [...new Set(set.map(a => Math.round(a * 1e9) / 1e9))].sort((a, b) => a - b);
  }

  // Ribs: n strips of thickness t standing h proud of a wall, evenly round the axis. Returns the depth
  // at angle theta (h on the rib, 0 between, with a 0.3 mm ramp each side) and the angles where it bends,
  // for angles(..., exact); rRef sets the angular width.
  function ribber(ribs, rRef) {
    if (!ribs || !(ribs.n > 0) || !(ribs.h > 0)) return { at: () => 0, corners: [] };
    const R = Math.max(1, rRef), half = Math.min(Math.PI / ribs.n * 0.6, (ribs.t || 1.6) / 2 / R), ramp = 0.3 / R;
    const phis = Array.from({ length: ribs.n }, (_, k) => (ribs.at ?? Math.PI / ribs.n) + k * TAU / ribs.n);
    const rel = (t, phi) => { let d = t - phi; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI; return Math.abs(d); };
    return { at: (t) => { let d = Infinity; for (const phi of phis) d = Math.min(d, rel(t, phi)); return d <= half ? ribs.h : d >= half + ramp ? 0 : ribs.h * (half + ramp - d) / ramp; },
      corners: phis.flatMap(phi => [phi - half - ramp, phi - half, phi + half, phi + half + ramp]) };
  }

  // ---------------------------------------------------------------- threads
  // Trapezoidal thread groove depth (0..1) at height z and angle t. Right-handed: the groove rises
  // one pitch per turn. Nut (female) and screw (male) use the same function, so they mate.
  function groove(z, t, pitch) {
    const u = z / pitch - t / TAU, f = u - Math.floor(u);
    return Math.max(0, Math.min(1, 1.7 * (1 - Math.abs(2 * f - 1)) - 0.35));
  }

  // ---------------------------------------------------------------- shapes (as app/builder.js)
  function ogive(x, R, L) {           // tangent ogive radius at distance x from the tip
    if (x <= 0) return 0;
    if (x >= L) return R;
    const rho = (R * R + L * L) / (2 * R);
    return Math.sqrt(Math.max(0, rho * rho - (L - x) * (L - x))) + R - rho;
  }
  // Inner surface of a shell: the outer radius moved in by the wall measured square to the surface.
  function insetProfile(fn, x0, x1, wall, n) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, d = (x1 - x0) / n / 2;
      const slope = (fn(Math.min(x1, x + d)) - fn(Math.max(x0, x - d))) / (2 * d);
      pts.push([x, fn(x) - wall * Math.sqrt(1 + slope * slope)]);
    }
    return pts;
  }

  // ---------------------------------------------------------------- nose cone with ballast bay
  // Printed tip up, shoulder on the bed. The bay is a tube in the middle of the shoulder that runs up
  // into the cone; ballast (lead shot, steel BBs, nuts) goes in from the back and a hex-head cap
  // screws into the bay's threaded mouth. A bulkhead at the top of the shoulder closes the cone.
  const BAY = { r: 10, pitch: 3, depth: 1.2, threadLen: 10, wall: 1.2, top: 1.2, clearance: 0.4, maxLen: 45 };
  function nose(o) {
    const { R, length: L, shoulderR, shoulderLen: Ls, wall: w } = o;
    const bay = { ...BAY, ...(o.bay || {}) }, P = !!o.preview;   // preview: a light mesh for the on-screen 3D view
    const shape = o.profile || ((x) => ogive(x, R, L));     // radius at distance x from the tip
    const Zt = Ls + L, rOut = (z) => Math.min(R, Math.max(0, shape(Zt - z)));
    const rbo = bay.r + bay.depth + bay.wall;               // bay tube outside
    const tb = 2;                                          // bulkhead thickness
    // shell inside, from the base up until it reaches the axis (solid tip above)
    const inner = insetProfile(rOut, Ls, Zt, w, P ? 24 : 70).filter(([, r]) => r > 0.4);
    const zTipIn = inner.length ? inner[inner.length - 1][0] : Ls;
    // bay top: as far forward as the shell leaves 1.5 mm round it
    let zTop = Ls + 5;
    for (const [z, r] of inner) if (r >= rbo + 1.5) zTop = z; else if (z > Ls + 5) break;
    zTop = Math.min(bay.maxLen, Math.max(Ls + 5, zTop - bay.top));
    const zb = o.mouthZ ?? 5;                             // bay mouth up inside the shoulder, so the cap's head sits in it (0: on the bed)
    const thread = (z) => (t) => bay.r + bay.depth * groove(z, t, bay.pitch);
    const prof = [{ r: 0, z: Zt, axis: true }];
    const nOut = P ? 24 : 70;
    for (let i = 1; i <= nOut; i++) { const z = Zt - (Zt - Ls) * Math.pow(i / nOut, 1.5); prof.push({ r: rOut(Math.max(Ls, z)), z: Math.max(Ls, z) }); }
    // optional: ribs inside the shoulder, and 45° fillets where the shoulder and the bay tube meet the bulkhead
    const rib = ribber(o.ribs, shoulderR - w), f = Math.max(0, Math.min(o.fillet || 0, (shoulderR - w - rbo) / 3, Ls - tb - zb - 2));
    if (!o.ribs && !f) prof.push({ r: shoulderR, z: Ls }, { r: shoulderR, z: 0 }, { r: shoulderR - w, z: 0 }, { r: shoulderR - w, z: Ls - tb },
      { r: rbo, z: Ls - tb }, { r: rbo, z: zb });
    else {
      const rIn = (d) => (t) => shoulderR - w - Math.max(d, rib.at(t));
      prof.push({ r: shoulderR, z: Ls }, { r: shoulderR, z: 0 }, { r: rIn(0), z: 0 });
      if (f) prof.push({ r: rIn(0), z: Ls - tb - f }, { r: rIn(f), z: Ls - tb }, { r: rbo + f, z: Ls - tb }, { r: rbo, z: Ls - tb - f }, { r: rbo, z: zb });
      else prof.push({ r: rIn(0), z: Ls - tb }, { r: rbo, z: Ls - tb }, { r: rbo, z: zb });
    }
    for (let z = zb; z <= zb + bay.threadLen + 1e-9; z += P ? 0.75 : 0.25) prof.push({ r: thread(z), z });
    prof.push({ r: bay.r, z: zb + bay.threadLen }, { r: bay.r, z: zTop }, { r: 0, z: zTop, axis: true }, { r: 0, z: zTop + bay.top, axis: true },
      { r: rbo, z: zTop + bay.top }, { r: rbo, z: Ls });
    const innerFromBase = inner.filter(([z]) => z >= Ls);
    prof.push({ r: innerFromBase[0][1], z: Ls });
    for (const [z, r] of innerFromBase.slice(1)) prof.push({ r, z });
    prof.push({ r: 0, z: zTipIn + 0.01, axis: true });
    const tris = sweep(prof, angles(P ? 40 : 120, [], rib.corners));
    const bayLen = zTop - zb - bay.threadLen;                    // smooth part above the thread
    return { tris, info: { height: Zt, diameter: 2 * R, shoulderLen: Ls, bayR: bay.r, bayTopFromTip: r1(Zt - zTop), bayLen: r1(zTop - zb), mouthZ: zb, smoothBayLen: r1(bayLen),
      threadLen: bay.threadLen, pitch: bay.pitch, wall: w, ribs: o.ribs || null, fillet: f, shoulderInR: shoulderR - w }, section: prof };
  }
  // Hex-head cap that screws into the bay. Printed head down; hollow, so it holds ballast too.
  function bayCap(o = {}) {
    const bay = { ...BAY, ...(o.bay || {}) }, P = !!o.preview;
    const flats = o.flats || 15, Th = 4, top = Th + bay.threadLen - 1, floor = 1.6;
    const hex = (t) => flats / Math.cos(((t % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6);
    const male = (z) => (t) => bay.r - bay.clearance + bay.depth * groove(z - Th, t, bay.pitch);
    const ri = bay.r - bay.clearance - Math.max(0.8, Math.min(o.capWall || 1.2, bay.r - bay.clearance - 2));
    const prof = [{ r: 0, z: 0, axis: true }, { r: hex, z: 0 }, { r: hex, z: Th }];
    for (let z = Th; z <= top + 1e-9; z += P ? 0.75 : 0.25) prof.push({ r: male(z), z });
    prof.push({ r: ri, z: top }, { r: ri, z: floor }, { r: 0, z: floor, axis: true });
    const corners = [0, 1, 2, 3, 4, 5].map(k => k * Math.PI / 3);
    return { tris: sweep(prof, angles(P ? 42 : 120, corners)), info: { height: top, acrossFlats: 2 * flats, cavityR: ri, cavityLen: top - floor, wall: bay.r - bay.clearance - ri }, section: prof };
  }

  // ---------------------------------------------------------------- transition
  // Hollow, with shoulders that slip into the tubes. The capped end (if any) prints on the bed and
  // gets a boss with a pilot hole for a screw eye (shock cord); otherwise the big end goes down.
  function transition(o) {
    const { foreR, aftR, length: L, foreShoulderR, foreShoulderLen: Lf, aftShoulderR, aftShoulderLen: La, wall: w, capFore, capAft } = o;
    const rAt = o.rAt || ((x) => foreR + (aftR - foreR) * x / L);
    const tcap = 2.4, boss = 10, bossR = 6, hole = 1.6, P = !!o.preview, nS = P ? 12 : 40;
    // outline in the part's own frame: x from the fore shoulder's end (0) to the aft shoulder's end
    const x0 = 0, xb = Lf, xe = Lf + L, x1 = Lf + L + La;
    const outer = [], innerPts = [];
    outer.push([Lf > 0 ? foreShoulderR : foreR, x0]);
    if (Lf > 0) outer.push([foreShoulderR, xb], [foreR, xb]);
    for (let i = 1; i < nS; i++) { const x = L * i / nS; outer.push([rAt(x), xb + x]); }
    outer.push([aftR, xe]);
    if (La > 0) outer.push([aftShoulderR, xe], [aftShoulderR, x1]);
    // inside, aft to fore
    const ins = insetProfile(rAt, 0, L, w, nS).map(([x, r]) => [Math.max(r, 1), xb + x]).reverse();
    const aftIn = (La > 0 ? aftShoulderR : aftR) - w, foreIn = (Lf > 0 ? foreShoulderR : foreR) - w;
    const prof = [];
    const add = ([r, z]) => prof.push({ r, z });
    outer.forEach(add);
    let corners = [], fillet = 0;
    if (!o.ribs && !o.fillet) {
      if (capAft) [[hole, x1], [hole, x1 - tcap - boss], [bossR, x1 - tcap - boss], [bossR, x1 - tcap], [aftIn, x1 - tcap]].forEach(add);
      else add([aftIn, x1]);
      if (La > 0) add([aftIn, xe]);
      ins.forEach(add);
      if (Lf > 0) add([foreIn, xb]);
      if (capFore) [[foreIn, x0 + tcap], [bossR, x0 + tcap], [bossR, x0 + tcap + boss], [hole, x0 + tcap + boss], [hole, x0]].forEach(add);
      else add([foreIn, x0]);
    } else {
      // the inside wall from the back end to the front end (z falling), then thickened rings at the
      // shoulder joints (fillets, 45° both sides so they print without support), then ribs along it
      let chain = [[aftIn, capAft ? x1 - tcap : x1]];
      if (La > 0) chain.push([aftIn, xe]);
      chain.push(...ins);
      if (Lf > 0) chain.push([foreIn, xb]);
      chain.push([foreIn, capFore ? x0 + tcap : x0]);
      const top = chain[0][1], bot = chain[chain.length - 1][1];
      const rI = (c, z) => { for (let i = 0; i + 1 < c.length; i++) { const [ra, za] = c[i], [rb, zb] = c[i + 1]; if (za > zb && za >= z && z >= zb) return ra + (rb - ra) * (za - z) / (za - zb); } return c[0][0]; };
      const thicken = (c, zj, f) => {
        for (let k = 0; k < 6 && f > 0.2; k++, f /= 2) {
          const rUp = rI(c, zj + 1e-6), rDn = rI(c, zj - 1e-6), rr = Math.min(rUp, rDn) - f;
          const zU = zj + f + (rUp - rr), zD = zj - f - (rDn - rr);
          if (zU > top - 1 || zD < bot + 1 || rr < (capAft || capFore ? bossR + 2 : 3)) continue;
          fillet = Math.max(fillet, f);
          return [...c.filter(p => p[1] > zU), [rI(c, zU), zU], [rr, zj + f], [rr, zj - f], [rI(c, zD), zD], ...c.filter(p => p[1] < zD)];
        }
        return c;
      };
      if (o.fillet > 0) { if (La > 0) chain = thicken(chain, xe, o.fillet); if (Lf > 0) chain = thicken(chain, xb, o.fillet); }
      const rMin = Math.min(...chain.map(p => p[0]));
      const ribs = o.ribs ? { ...o.ribs, h: Math.max(0, Math.min(o.ribs.h, rMin - (capAft || capFore ? bossR + 1.5 : 3))) } : null;
      const rib = ribber(ribs, rMin); corners = rib.corners;
      const R = (r) => rib.corners.length ? (t) => r - rib.at(t) : r;
      if (capAft) [[hole, x1], [hole, x1 - tcap - boss], [bossR, x1 - tcap - boss], [bossR, x1 - tcap]].forEach(add);
      for (const [r, z] of chain) prof.push({ r: R(r), z });
      if (capFore) [[bossR, x0 + tcap], [bossR, x0 + tcap + boss], [hole, x0 + tcap + boss], [hole, x0]].forEach(add);
    }
    // print orientation: capped end down, else the bigger end down
    const flip = o.flip ?? (capAft || (!capFore && aftR > foreR));
    const Q = prof.map(v => ({ r: v.r, z: flip ? x1 - v.z : v.z }));
    return { tris: sweep(Q, angles(P ? 40 : 120, [], corners)), info: { height: x1, diameter: 2 * Math.max(foreR, aftR), capped: capFore || capAft, upsideDown: flip,
      wall: w, ribs: o.ribs || null, fillet }, section: Q };
  }

  // ---------------------------------------------------------------- fin alignment guide
  // A flat ring that slides over the fin tube with a slot for each fin; arms hold the fins square to
  // the tube and evenly spaced while the glue sets. Printed flat.
  function finGuide(o) {
    const { tubeR, count: n, finThick, span, height: H = 12, rotation = 0 } = o;
    const bore = tubeR + 0.25, ring = bore + (o.ringW || 4), s = finThick / 2 + (o.slotPlay ?? 0.15), a = s + 3;
    const slotEnd = tubeR + span + 3, armEnd = slotEnd + 3;
    const arms = Array.from({ length: n }, (_, k) => rotation + k * TAU / n);
    // distance from the centre to the far side of a box |y| <= half, 0 <= x <= len, along a ray at d
    const boxExit = (d, half, len) => {
      if (Math.cos(d) <= 0) return 0;
      const ad = Math.abs(d);
      return Math.tan(ad) * len <= half ? len / Math.cos(ad) : half / Math.sin(ad);
    };
    const rel = (t, phi) => { let d = t - phi; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI; return d; };
    const rOut = (t) => Math.max(ring, ...arms.map(phi => boxExit(rel(t, phi), a, armEnd)));
    const rIn = (t) => Math.max(bore, ...arms.map(phi => boxExit(rel(t, phi), s, slotEnd)));
    const corners = arms.flatMap(phi => [a, -a].flatMap(y => [phi + Math.atan2(y, armEnd), phi + Math.asin(y / ring)])
      .concat([s, -s].flatMap(y => [phi + Math.atan2(y, slotEnd), phi + Math.asin(y / bore)])));
    const prof = [{ r: rIn, z: 0 }, { r: rOut, z: 0 }, { r: rOut, z: H }, { r: rIn, z: H }];
    const th = angles(o.preview ? 240 : 1440, corners);
    return { tris: sweep(prof, th), info: { height: H, diameter: 2 * armEnd, bore: 2 * bore, slot: 2 * s, ringW: ring - bore }, outline: th.map(t => [t, rIn(t), rOut(t)]) };
  }

  // ---------------------------------------------------------------- prisms (flat outlines pushed straight up)
  // Ear-clipping triangulation of a simple polygon given as [[x, y], ...] in either winding.
  function triangulate(poly) {
    let a2 = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a2 += p[0] * q[1] - q[0] * p[1]; }
    const idx = poly.map((_, i) => i);
    if (a2 < 0) idx.reverse();                                   // work counter-clockwise
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const inside = (p, a, b, c) => cross(a, b, p) > 1e-12 && cross(b, c, p) > 1e-12 && cross(c, a, p) > 1e-12;
    const out = [];
    let guard = idx.length * idx.length + 10;
    while (idx.length > 3 && guard-- > 0) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        const a = poly[ia], b = poly[ib], c = poly[ic];
        if (cross(a, b, c) <= 1e-12) continue;                   // reflex or flat corner
        if (idx.some(j => j !== ia && j !== ib && j !== ic && inside(poly[j], a, b, c))) continue;
        out.push([ia, ib, ic]); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) { idx.splice(0, 1); }                            // degenerate leftovers: drop a point
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
    return out;
  }
  // Prism: the outline in the x-y plane pushed up to height h along z. Watertight, outward facing.
  function extrude(poly, h) {
    const faces = triangulate(poly), tris = [];
    const B = poly.map(([x, y]) => [x, y, 0]), T = poly.map(([x, y]) => [x, y, h]);
    for (const [a, b, c] of faces) { tris.push([B[a], B[c], B[b]]); tris.push([T[a], T[b], T[c]]); }
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      tris.push([B[i], B[j], T[j]]); tris.push([B[i], T[j], T[i]]);
    }
    if (volumeOf(tris) < 0) for (const t of tris) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    return tris;
  }
  const mapTris = (tris, f) => tris.map(t => t.map(f));

  // ---------------------------------------------------------------- shop tools
  // Fin-line marking ring: slides over a body tube; a V notch in the bore at each fin line and a square
  // notch on the rail-button line leave the tube showing, so a pencil marks exactly where each goes.
  function markRing(o) {
    const { tubeR, finAngles, railAngle, height: H = 8 } = o;
    const bore = tubeR + 0.25, Ro = bore + (o.ringW || 7), depth = 3.5;
    const fHalf = 1.0 / bore, rHalf = 2.2 / bore;              // slots 2 mm wide for fins, 4.4 mm for the rail line
    const rel = (t, phi) => { let d = t - phi; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI; return d; };
    const rIn = (t) => {
      for (const phi of finAngles) if (Math.abs(rel(t, phi)) < fHalf) return bore + depth;
      if (railAngle != null && Math.abs(rel(t, railAngle)) < rHalf) return bore + depth;
      return bore;
    };
    const corners = finAngles.flatMap(p => [p - fHalf, p + fHalf]).concat(railAngle != null ? [railAngle - rHalf, railAngle + rHalf] : []);
    const prof = [{ r: rIn, z: 0 }, { r: Ro, z: 0 }, { r: Ro, z: H }, { r: rIn, z: H }];
    const th = angles(o.preview ? 180 : 720, corners);
    return { tris: sweep(prof, th), info: { height: H, diameter: 2 * Ro, bore: 2 * bore, notchDepth: depth, ringW: Ro - bore }, outline: th.map(t => [t, rIn(t), Ro]) };
  }
  // Line and square guide: a long bar whose bottom is curved to sit on the tube and whose flat face
  // stands exactly square to the tube (it points at the tube's centre). Draw the fin lines along that
  // face, then hold each fin against it while the glue sets. Prints lying on the square face.
  function lineGuide(o) {
    const { tubeR, length: Lg, width: Wd = 14, height: Hd = 20 } = o;
    const n = o.preview ? 10 : 30, relief = 1.2, arc = (x) => Math.sqrt(Math.max(0, tubeR * tubeR - x * x)) - tubeR;
    // a small notch at the corner where the fin meets the tube leaves room for the glue fillet
    const poly = [[0, Hd], [0, relief], [relief, relief]];
    for (let i = 0; i <= n; i++) { const x = relief + (Wd - relief) * i / n; poly.push([x, arc(x)]); }
    poly.push([Wd, Hd]);
    const tris = mapTris(extrude(poly, Lg), ([x, y, z]) => [z, y, x]);   // the square face (x = 0) goes on the bed
    if (volumeOf(tris) < 0) for (const t of tris) { const x = t[1]; t[1] = t[2]; t[2] = x; }
    return { tris, info: { length: Lg, width: Wd, height: Hd, sizeY: Hd - (Math.sqrt(tubeR * tubeR - Wd * Wd) - tubeR) }, outline: poly };
  }
  // Tube cutting guide: a snug collar; run the knife round the tube along its flat, square end.
  function cutGuide(o) {
    const { tubeR, height: H = 30, wall = 4 } = o;
    const bore = tubeR + 0.3, Ro = bore + wall, lip = 6;
    // a thicker band at the cutting end keeps that face true and gives the blade a wide rest
    const prof = [{ r: bore, z: 0 }, { r: Ro + 3, z: 0 }, { r: Ro + 3, z: lip }, { r: Ro, z: lip + 2 }, { r: Ro, z: H }, { r: bore, z: H }];
    return { tris: sweep(prof, angles(o.preview ? 60 : 240)), info: { height: H, diameter: 2 * (Ro + 3), bore: 2 * bore, wall }, section: prof };
  }
  // CG balance stand: a narrow ridge to balance the finished rocket on (motor in) and find its CG.
  function cgStand(o = {}) {
    const W0 = 70, H = 55, top = 3, depth = o.depth || 40;
    const poly = [[-W0 / 2, 0], [W0 / 2, 0], [W0 / 2, 6], [top / 2 + 4, H - 14], [top / 2, H], [-top / 2, H], [-top / 2 - 4, H - 14], [-W0 / 2, 6]];
    return { tris: extrude(poly, depth), info: { height: depth, width: W0, ridge: top, standHeight: H }, outline: poly };
  }

  // Ring gluing jig for the motor mount. The motor tube lies in a half-round channel along x; each
  // centering ring slides over the tube and stands upright in a thin slot whose half-round bottom is
  // centred on the channel's axis, so the ring sits square to the tube and centred on it while the glue
  // cures. An end stop at x = 0 puts the tube's back end at a known place (the datum). Beside each slot
  // the channel is cut wider (glue relief), so a fillet round the ring/tube joint can't glue the jig on.
  // Printed base down: the channel and slots open upward, every other face is vertical: no supports.
  // Built as cross-section cells (y-z) switched on and off along x, so it is one watertight solid.
  //   o: { ringR, tubeR, clearance, thick, aft, fwd (ring back faces from the tube's back end), wall, relief, maxLen, preview }
  const MOTOR_JIG = { clearance: 0.25, thick: 3, wall: 4, relief: 2.5, floor: 2.5, side: 4, stop: 4, tail: 6, spine: 2, minRing: 10, maxLen: 240 };
  function motorJigFit(bodyIR, mmtR) {
    const ring = bodyIR - mmtR;                                   // centering ring width
    if (!(mmtR > 3)) return { ok: false, ring, why: "a motor tube that small isn't a size I know" };
    if (ring < MOTOR_JIG.minRing) return { ok: false, ring, why: ring <= 0 ? "it's wider than the inside of the tube" : `the centering rings would be only ${r1(ring)} mm wide; under ${MOTOR_JIG.minRing} mm they are too thin to cut and glue well` };
    return { ok: true, ring };
  }
  function motorJigPlan(o) {
    const J = MOTOR_JIG, c = o.clearance ?? J.clearance, t = o.thick ?? J.thick, wt = o.wall ?? J.wall, g = o.relief ?? J.relief;
    const fit = motorJigFit(o.ringR, o.tubeR);
    if (!fit.ok) return { error: fit.why, ring: fit.ring };
    const a = o.tubeR + c, a2 = a + g, b = o.ringR + c, sh = a2 + J.spine, Wh = b + J.side, zA = b + J.floor;
    const aft = o.aft, fwd = o.fwd;
    if (!(aft >= 0)) return { error: "the aft ring can't be behind the tube's back end" };
    if (!(fwd - aft >= t + 2 * c + 3)) return { error: `the rings would be closer than ${r1(t + 2 * c + 3)} mm, so the slots would run into each other` };
    const slots = [aft, fwd].map(p => [J.stop + p - c, J.stop + p + t + c]);
    const L = slots[1][1] + wt + J.tail, max = o.maxLen ?? J.maxLen;
    let pieces = [[0, L]], cut = null;
    if (L > max) {                                               // too long for the bed: two pieces, cut in the spine between the slots
      const s0 = slots[0][1] + wt, s1 = slots[1][0] - wt;
      cut = (s0 + s1) / 2;
      if (!(s1 - s0 >= 10) || cut > max || L - cut > max) return { error: `it would be ${Math.round(L)} mm long, too long for a ${max + 10} mm bed even in two pieces` };
      pieces = [[0, cut], [cut, L]];
    }
    return { c, t, wt, g, a, a2, b, sh, Wh, zA, slots, L, pieces, cut, ring: fit.ring };
  }
  function motorJig(o) {
    const P = motorJigPlan(o);
    if (P.error) return { tris: [], pieces: [], info: { error: P.error, ring: P.ring } };
    const { a, a2, b, sh, Wh, zA, slots, wt } = P, J = MOTOR_JIG, ts = J.stop;
    // ---- the cross-section, cut into cells that share their edges (one vertex pool)
    const V = [], vid = (y, z) => { V.push([y, z]); return V.length - 1; };
    const n = o.preview ? 10 : 40;                                // points per quarter circle
    const arc = (r, p0, p1, k) => { const out = []; for (let i = 0; i <= k; i++) { const p = p0 + (p1 - p0) * i / k; out.push(vid(r * Math.sin(p), zA - r * Math.cos(p))); } return out; };
    const H = Math.PI / 2, ps = Math.asin(sh / b), kb = (p) => Math.max(2, Math.ceil(n * p / H));
    const A = arc(a, -H, H, 2 * n), A2 = arc(a2, -H, H, 2 * n);
    const Bl = arc(b, -H, -ps, kb(H - ps)), Bm = arc(b, -ps, ps, kb(2 * ps)).slice(1, -1), Br = arc(b, ps, H, kb(H - ps));
    const bsL = Bl[Bl.length - 1], bsR = Br[0];
    Bm.unshift(bsL); Bm.push(bsR);                                // Bm runs bsL .. bsR
    const TL = vid(-sh, zA), TR = vid(sh, zA), F0L = vid(-sh, 0), F0R = vid(sh, 0), WL0 = vid(-Wh, 0), WR0 = vid(Wh, 0), WLt = vid(-Wh, zA), WRt = vid(Wh, zA);
    const rev = (x) => x.slice().reverse();
    const cells = {
      D: A,                                                       // the channel itself (filled only in the end stop)
      B1: [...A2, ...rev(A)],                                     // glue relief band round the channel
      C: [bsR, TR, ...rev(A2), TL, bsL, ...Bm.slice(1, -1)],      // spine above the slot bottoms
      F: [bsR, ...rev(Bm).slice(1, -1), bsL, F0L, F0R],           // floor under everything
      ObR: [...Br, TR], ObL: [...rev(Bl), TL],                    // slot walls inside the ring's radius
      OaR: [F0R, WR0, WRt, ...rev(Br)], OaL: [F0L, ...rev(Bl), WLt, WL0],   // outer blocks round each slot
    };
    const names = Object.keys(cells);
    for (const k of names) { const p = cells[k]; let s = 0; for (let i = 0; i < p.length; i++) { const u = V[p[i]], w = V[p[(i + 1) % p.length]]; s += u[0] * w[1] - w[0] * u[1]; } if (s < 0) cells[k] = rev(p); }
    const capTris = {}; for (const k of names) capTris[k] = triangulate(cells[k].map(i => V[i])).map(t => t.map(j => cells[k][j]));
    const edges = new Map();                                      // "i,j" (unordered) -> [{ cell, u, v }]
    for (const k of names) { const p = cells[k]; for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length], key = u < v ? u + "," + v : v + "," + u; if (!edges.has(key)) edges.set(key, []); edges.get(key).push({ cell: k, u, v }); } }
    // ---- which cells are filled at x
    const state = (x) => {
      const inSlot = slots.some(([s0, s1]) => x > s0 && x < s1), inWall = !inSlot && slots.some(([s0, s1]) => (x > s0 - wt && x < s0) || (x > s1 && x < s1 + wt)), stop = x < ts;
      return { D: stop, B1: !inSlot && (!inWall || stop), C: !inSlot, F: true, ObR: inWall, ObL: inWall, OaR: inWall || inSlot, OaL: inWall || inSlot };
    };
    const P3 = (i, x) => [x, V[i][0], V[i][1]];
    const push = (out, tri, want) => {                            // orient each triangle by the normal it should have
      const [p, q, r] = tri, u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      out.push(nn[0] * want[0] + nn[1] * want[1] + nn[2] * want[2] >= 0 ? tri : [p, r, q]);
    };
    const mesh = (x0, x1) => {
      const bp = [x0, x1, ts, ...slots.flatMap(([s0, s1]) => [s0 - wt, s0, s1, s1 + wt])].filter(x => x >= x0 - 1e-9 && x <= x1 + 1e-9).map(x => Math.round(x * 1e6) / 1e6);
      const X = [...new Set(bp)].sort((p, q) => p - q), out = [];
      const st = X.slice(0, -1).map((x, i) => state((x + X[i + 1]) / 2));
      for (let i = 0; i < X.length; i++) {
        const before = i > 0 ? st[i - 1] : null, after = i < st.length ? st[i] : null;
        for (const k of names) { const on0 = !!(before && before[k]), on1 = !!(after && after[k]); if (on0 === on1) continue;
          for (const t of capTris[k]) push(out, t.map(j => P3(j, X[i])), [on1 ? -1 : 1, 0, 0]); }
        if (!after) continue;
        for (const list of edges.values()) {
          const f = list.filter(e => after[e.cell]);
          if (f.length !== 1 || (list.length === 2 && list.every(e => after[e.cell]))) continue;
          const { u, v } = f[0], dy = V[v][0] - V[u][0], dz = V[v][1] - V[u][1], want = [0, dz, -dy];
          const q = [P3(u, X[i]), P3(v, X[i]), P3(v, X[i + 1]), P3(u, X[i + 1])];
          push(out, [q[0], q[1], q[2]], want); push(out, [q[0], q[2], q[3]], want);
        }
      }
      return out;
    };
    const pieces = P.pieces.map(([x0, x1]) => mesh(x0, x1));
    // shown (and sliced) with the pieces 8 mm apart when it is split
    const tris = pieces.length === 1 ? pieces[0] : [...pieces[0], ...pieces[1].map(t => t.map(p => [p[0] + 8, p[1], p[2]]))];
    return { tris, pieces, info: { length: P.L, width: 2 * Wh, height: zA, axis: zA - P.c, channel: 2 * a, relief: 2 * a2, slotR: b, slotW: P.t + 2 * P.c, slots,
      datum: ts, ringOD: 2 * o.ringR, ringID: 2 * o.tubeR, thick: P.t, clearance: P.c, wall: wt, ring: P.ring, cut: P.cut, spineW: 2 * sh, floor: J.floor } };
  }

  // ---------------------------------------------------------------- files
  function stl(tris, name = "part") {
    const buf = new ArrayBuffer(84 + 50 * tris.length), dv = new DataView(buf);
    const head = `Athens ARC rocket: ${name}`.slice(0, 79);
    for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 0x7f);
    dv.setUint32(80, tris.length, true);
    let o = 84;
    for (const [a, b, c] of tris) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
      const nl = Math.hypot(nx, ny, nz) || 1;
      for (const x of [nx / nl, ny / nl, nz / nl, ...a, ...b, ...c]) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return new Uint8Array(buf);
  }
  // Minimal ZIP (stored, no compression) so several STLs download as one file.
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (d) => { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files, type = "application/zip") {          // files: [{ name, data: Uint8Array }]
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true);
      h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true);
      c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + n;
    }
    const csize = central.reduce((a, p) => a + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type });
  }

  // 3MF (the 3D Manufacturing Format): a ZIP with the mesh in millimetres, already standing the way it
  // prints and centred at (cx, cy) on the bed. Every slicer opens it. PrusaSlicer also reads per-object
  // settings from Metadata/Slic3r_PE_model.config; everyone gets the settings as a text file and in the
  // model's description. objects: [{ name, tris, settings: { layer_height, perimeters, ... }, notes }]
  const xmlEsc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function threemf(objects, meta = {}) {
    const enc = new TextEncoder(), f6 = (v) => (Math.round(v * 1e5) / 1e5).toString();
    const cx = meta.cx ?? 110, cy = meta.cy ?? 110, gap = 8;
    // lay several objects side by side along x, centred as a group
    const boxes = objects.map(o => bounds(o.tris));
    const total = boxes.reduce((a, b) => a + b.size[0], 0) + gap * (objects.length - 1);
    let x = cx - total / 2;
    const res = [], items = [], cfg = [];
    objects.forEach((o, i) => {
      const b = boxes[i], id = i + 1, dx = x - b.lo[0], dy = cy - (b.lo[1] + b.hi[1]) / 2, dz = -b.lo[2];
      x += b.size[0] + gap;
      const index = new Map(), verts = [], tri = [];
      for (const t of o.tris) {
        const ids = t.map(p => { const k = p[0] + "," + p[1] + "," + p[2]; let n = index.get(k); if (n == null) { n = verts.length; index.set(k, n); verts.push(p); } return n; });
        if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) tri.push(ids);
      }
      const v = verts.map(p => `<vertex x="${f6(p[0])}" y="${f6(p[1])}" z="${f6(p[2])}"/>`).join("");
      const tr = tri.map(t => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`).join("");
      res.push(`<object id="${id}" name="${xmlEsc(o.name)}" type="model"><mesh><vertices>${v}</vertices><triangles>${tr}</triangles></mesh></object>`);
      items.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f6(dx)} ${f6(dy)} ${f6(dz)}" printable="1"/>`);
      const st = o.settings || {};
      cfg.push(` <object id="${id}" instances_count="1">\n  <metadata type="object" key="name" value="${xmlEsc(o.name)}"/>\n` +
        Object.entries(st).map(([k, val]) => `  <metadata type="object" key="${xmlEsc(k)}" value="${xmlEsc(val)}"/>\n`).join("") +
        `  <volume firstid="0" lastid="${tri.length - 1}">\n   <metadata type="volume" key="name" value="${xmlEsc(o.name)}"/>\n  </volume>\n </object>\n`);
    });
    const desc = meta.description || objects.map(o => o.notes || "").join(" ");
    const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n` +
      `<metadata name="Title">${xmlEsc(meta.title || objects[0].name)}</metadata>\n<metadata name="Designer">Athens Rocket Designer</metadata>\n` +
      `<metadata name="Description">${xmlEsc(desc)}</metadata>\n<metadata name="Application">Athens Rocket Designer</metadata>\n` +
      `<resources>${res.join("")}</resources>\n<build>${items.join("")}</build>\n</model>\n`;
    const types = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>` +
      `<Default Extension="config" ContentType="text/xml"/><Default Extension="txt" ContentType="text/plain"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
    const files = [{ name: "[Content_Types].xml", data: enc.encode(types) }, { name: "_rels/.rels", data: enc.encode(rels) },
      { name: "3D/3dmodel.model", data: enc.encode(model) },
      { name: "Metadata/Slic3r_PE_model.config", data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${cfg.join("")}</config>\n`) }];
    if (meta.text) files.push({ name: "Metadata/Athens print settings.txt", data: enc.encode(meta.text) });
    return zip(files, "model/3mf");
  }

  // Every edge used exactly twice, in opposite directions: a closed, consistently oriented surface.
  function check(tris) {
    const key = (p) => p.map(v => Math.round(v * 1e4)).join(",");
    const edges = new Map();
    let degenerate = 0;
    for (const t of tris) {
      const k = t.map(key);
      if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) { degenerate++; continue; }
      for (let i = 0; i < 3; i++) { const e = k[i] + ">" + k[(i + 1) % 3]; edges.set(e, (edges.get(e) || 0) + 1); }
    }
    let open = 0, dup = 0;
    for (const [e, n] of edges) { const [a, b] = e.split(">"); const back = edges.get(b + ">" + a) || 0; if (back !== n) open++; if (n > 1) dup++; }
    return { triangles: tris.length, degenerate, open, dup, volume: volumeOf(tris) };
  }

  const api = { sweep, angles, groove, ogive, nose, bayCap, transition, finGuide, markRing, lineGuide, cutGuide, cgStand, motorJig, motorJigFit, motorJigPlan, MOTOR_JIG, extrude, triangulate, stl, zip, threemf, ribber, check, volumeOf, bounds, BAY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Print3D = api;
})(typeof window !== "undefined" ? window : globalThis);
