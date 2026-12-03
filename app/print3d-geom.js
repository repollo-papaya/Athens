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
  function angles(n, corners = []) {
    const eps = 1e-5, set = [];
    for (let i = 0; i < n; i++) set.push(i * TAU / n);
    for (const c of corners) { const a = ((c % TAU) + TAU) % TAU; set.push((a - eps + TAU) % TAU, (a + eps) % TAU); }
    return [...new Set(set.map(a => Math.round(a * 1e9) / 1e9))].sort((a, b) => a - b);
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
    const zb = 5;                                         // bay mouth up inside the shoulder, so the cap's head sits in it
    const thread = (z) => (t) => bay.r + bay.depth * groove(z, t, bay.pitch);
    const prof = [{ r: 0, z: Zt, axis: true }];
    const nOut = P ? 24 : 70;
    for (let i = 1; i <= nOut; i++) { const z = Zt - (Zt - Ls) * Math.pow(i / nOut, 1.5); prof.push({ r: rOut(Math.max(Ls, z)), z: Math.max(Ls, z) }); }
    prof.push({ r: shoulderR, z: Ls }, { r: shoulderR, z: 0 }, { r: shoulderR - w, z: 0 }, { r: shoulderR - w, z: Ls - tb },
      { r: rbo, z: Ls - tb }, { r: rbo, z: zb });
    for (let z = zb; z <= zb + bay.threadLen + 1e-9; z += P ? 0.75 : 0.25) prof.push({ r: thread(z), z });
    prof.push({ r: bay.r, z: zb + bay.threadLen }, { r: bay.r, z: zTop }, { r: 0, z: zTop, axis: true }, { r: 0, z: zTop + bay.top, axis: true },
      { r: rbo, z: zTop + bay.top }, { r: rbo, z: Ls });
    const innerFromBase = inner.filter(([z]) => z >= Ls);
    prof.push({ r: innerFromBase[0][1], z: Ls });
    for (const [z, r] of innerFromBase.slice(1)) prof.push({ r, z });
    prof.push({ r: 0, z: zTipIn + 0.01, axis: true });
    const tris = sweep(prof, angles(P ? 40 : 120));
    const bayLen = zTop - zb - bay.threadLen;                    // smooth part above the thread
    return { tris, info: { height: Zt, diameter: 2 * R, shoulderLen: Ls, bayR: bay.r, bayTopFromTip: r1(Zt - zTop), bayLen: r1(zTop - zb), mouthZ: zb, smoothBayLen: r1(bayLen),
      threadLen: bay.threadLen, pitch: bay.pitch }, section: prof };
  }
  // Hex-head cap that screws into the bay. Printed head down; hollow, so it holds ballast too.
  function bayCap(o = {}) {
    const bay = { ...BAY, ...(o.bay || {}) }, P = !!o.preview;
    const flats = o.flats || 15, Th = 4, top = Th + bay.threadLen - 1, floor = 1.6;
    const hex = (t) => flats / Math.cos(((t % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6);
    const male = (z) => (t) => bay.r - bay.clearance + bay.depth * groove(z - Th, t, bay.pitch);
    const ri = bay.r - bay.clearance - 1.2;
    const prof = [{ r: 0, z: 0, axis: true }, { r: hex, z: 0 }, { r: hex, z: Th }];
    for (let z = Th; z <= top + 1e-9; z += P ? 0.75 : 0.25) prof.push({ r: male(z), z });
    prof.push({ r: ri, z: top }, { r: ri, z: floor }, { r: 0, z: floor, axis: true });
    const corners = [0, 1, 2, 3, 4, 5].map(k => k * Math.PI / 3);
    return { tris: sweep(prof, angles(P ? 42 : 120, corners)), info: { height: top, acrossFlats: 2 * flats, cavityR: ri, cavityLen: top - floor }, section: prof };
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
    if (capAft) [[hole, x1], [hole, x1 - tcap - boss], [bossR, x1 - tcap - boss], [bossR, x1 - tcap], [aftIn, x1 - tcap]].forEach(add);
    else add([aftIn, x1]);
    if (La > 0) add([aftIn, xe]);
    ins.forEach(add);
    if (Lf > 0) add([foreIn, xb]);
    if (capFore) [[foreIn, x0 + tcap], [bossR, x0 + tcap], [bossR, x0 + tcap + boss], [hole, x0 + tcap + boss], [hole, x0]].forEach(add);
    else add([foreIn, x0]);
    // print orientation: capped end down, else the bigger end down
    const flip = capAft || (!capFore && aftR > foreR);
    const Q = prof.map(v => ({ r: v.r, z: flip ? x1 - v.z : v.z }));
    return { tris: sweep(Q, angles(P ? 40 : 120)), info: { height: x1, diameter: 2 * Math.max(foreR, aftR), capped: capFore || capAft, upsideDown: flip }, section: Q };
  }

  // ---------------------------------------------------------------- fin alignment guide
  // A flat ring that slides over the fin tube with a slot for each fin; arms hold the fins square to
  // the tube and evenly spaced while the glue sets. Printed flat.
  function finGuide(o) {
    const { tubeR, count: n, finThick, span, height: H = 12, rotation = 0 } = o;
    const bore = tubeR + 0.25, ring = bore + 4, s = finThick / 2 + 0.15, a = s + 3;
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
    return { tris: sweep(prof, th), info: { height: H, diameter: 2 * armEnd, bore: 2 * bore, slot: 2 * s }, outline: th.map(t => [t, rIn(t), rOut(t)]) };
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
    const bore = tubeR + 0.25, Ro = bore + 7, depth = 3.5;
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
    return { tris: sweep(prof, th), info: { height: H, diameter: 2 * Ro, bore: 2 * bore, notchDepth: depth }, outline: th.map(t => [t, rIn(t), Ro]) };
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
    return { tris: sweep(prof, angles(o.preview ? 60 : 240)), info: { height: H, diameter: 2 * (Ro + 3), bore: 2 * bore }, section: prof };
  }
  // CG balance stand: a narrow ridge to balance the finished rocket on (motor in) and find its CG.
  function cgStand(o = {}) {
    const W0 = 70, H = 55, top = 3, depth = o.depth || 40;
    const poly = [[-W0 / 2, 0], [W0 / 2, 0], [W0 / 2, 6], [top / 2 + 4, H - 14], [top / 2, H], [-top / 2, H], [-top / 2 - 4, H - 14], [-W0 / 2, 6]];
    return { tris: extrude(poly, depth), info: { height: depth, width: W0, ridge: top, standHeight: H }, outline: poly };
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
  function zip(files) {          // files: [{ name, data: Uint8Array }]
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
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/zip" });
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

  const api = { sweep, angles, groove, ogive, nose, bayCap, transition, finGuide, markRing, lineGuide, cutGuide, cgStand, extrude, triangulate, stl, zip, check, volumeOf, bounds, BAY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Print3D = api;
})(typeof window !== "undefined" ? window : globalThis);
