// Exploded view: the Build tab's rocket in 3D, shaded like the real thing, with its parts pulled apart along
// the axis. Step through the parts (buttons, arrow keys, a click on a part or on the minimap); the panel says
// what each one is, its measurements, and how to build it in.
//
// Reads the rocket from window.builder.wood.view() (build-ui.js). Part names, sections, measurements and
// help come from window.ExplodeInfo (explode-info.js) when it is loaded; otherwise a short built-in
// description is used. Meshes use Print3D.sweep / Print3D.extrude (print3d-geom.js). No libraries.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const dlg = $("xv"), openBtn = $("xv-open");
  if (!dlg || !openBtn) return;
  const G = () => window.Print3D;
  const RB = () => window.RocketBuilder;
  const W = () => window.builder && window.builder.wood;
  const Info = () => (window.ExplodeInfo && typeof window.ExplodeInfo.describe === "function") ? window.ExplodeInfo : null;
  const S = (v) => String(v);
  const num = (v) => typeof v === "number" && isFinite(v);
  const TAU = 2 * Math.PI;
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  }

  // ---------------------------------------------------------------- built-in fallback (no explode-info.js)
  const TYPE = { NoseCone: "Nose cone", BodyTube: "Body tube", Transition: "Transition", InnerTube: "Inner tube", TubeCoupler: "Coupler",
    CenteringRing: "Centering ring", Bulkhead: "Bulkhead", EngineBlock: "Engine block", MassComponent: "Weight", Parachute: "Parachute",
    Streamer: "Streamer", ShockCord: "Shock cord", TrapezoidFinSet: "Trapezoidal fins", EllipticalFinSet: "Elliptical fins",
    FreeformFinSet: "Freeform fins", RailButton: "Rail button", LaunchLug: "Launch lug", Motor: "Motor" };
  const HELP = {
    NoseCone: "Cuts through the air at the front. Push the shoulder into the top tube; it should be snug but come out when the parachute deploys.",
    BodyTube: "The main airframe tube that everything fits in or on. Cut it square and sand the ends smooth.",
    Transition: "Joins two tubes of different sizes. Glue its shoulders into both tubes.",
    InnerTube: "A tube inside the body. As a motor mount it holds the motor in line with the rocket.",
    TubeCoupler: "Joins two tubes, or forms the altimeter bay. Glue half into one tube; the other half slides into the next.",
    CenteringRing: "Holds the motor tube in the centre of the body tube. Glue it square on the motor tube first.",
    Bulkhead: "A solid disc that closes a tube, often with an eye bolt for the shock cord.",
    EngineBlock: "A ring at the front of the motor tube that stops the motor sliding forward under thrust.",
    MassComponent: "A weight carried inside: a payload, an altimeter or nose weight. Fix it so it cannot move in flight.",
    Parachute: "Opens after the motor's ejection charge and brings the rocket down slowly. Fold it loosely and protect it with wadding.",
    Streamer: "A long ribbon that slows a light rocket's fall.",
    ShockCord: "Ties the parts together when the rocket separates. Anchor it firmly; leave it long.",
    TrapezoidFinSet: "Fins keep the rocket pointing straight. Glue them square to the tube and evenly spaced.",
    EllipticalFinSet: "Fins keep the rocket pointing straight. Glue them square to the tube and evenly spaced.",
    FreeformFinSet: "Fins keep the rocket pointing straight. Glue them square to the tube and evenly spaced.",
    RailButton: "Guides the rocket up the launch rail. Fit two, in a straight line along the tube.",
    LaunchLug: "A small tube that slides on the launch rod. Glue it straight along the body.",
    Motor: "Gives the thrust. It slides into the motor mount and is held by the engine block or a retainer.",
  };
  function fallbackOrder(spec) {
    const comps = spec.components, byId = Object.fromEntries(comps.map(c => [S(c.id), c]));
    const stageOf = (c) => { let p = c, g = 0; while (p && p.parent != null && g++ < 50) p = byId[S(p.parent)]; return p || c; };
    const out = comps.map(c => ({ part: c, id: S(c.id), sectionLabel: (stageOf(c).name || TYPE[stageOf(c).type] || "Rocket"), derived: false, of: null }));
    (spec.motors || []).forEach((m, i) => out.push({ part: { id: i ? "motor-" + i : "motor", type: "Motor", name: "Motor: " + (m.designation || ""), x_mm: m.x_mm,
      length_mm: m.length_mm, diameter_mm: m.diameter_mm, launch_mass_g: m.launch_mass_g, derived: true, of: S(m.mount_id) },
      id: i ? "motor-" + i : "motor", sectionLabel: "Motor mount", derived: true, of: S(m.mount_id) }));
    return out;
  }
  function fallbackDescribe(e) {
    const c = e.part, w = W(), L = (mm) => w ? w.len(mm) : Math.round(mm) + " mm", M = [];
    const add = (label, text) => { if (text != null && !/NaN|undefined/.test(text)) M.push({ label, text }); };
    if (c.length_mm > 0) add("Length", L(c.length_mm));
    const od = c.type === "Motor" ? c.diameter_mm : 2 * (c.outer_radius_mm || c.aft_radius_mm || c.radius_mm || 0);
    if (od > 0) add("Outer diameter", L(od));
    if (c.inner_radius_mm > 0) add("Inner diameter", L(2 * c.inner_radius_mm));
    if (c.thickness_mm > 0) add("Thickness", L(c.thickness_mm));
    if (/FinSet$/.test(c.type)) { add("Fins", S(c.fin_count)); if (c.root_chord_mm) add("Root chord", L(c.root_chord_mm)); if (c.tip_chord_mm != null) add("Tip chord", L(c.tip_chord_mm)); if (c.span_mm) add("Span", L(c.span_mm)); if (c.sweep_mm != null) add("Sweep", L(c.sweep_mm)); }
    if (c.canopy_diameter_mm) add("Canopy diameter", L(c.canopy_diameter_mm));
    if (c.material) add("Material", c.material);
    const g = c.type === "Motor" ? c.launch_mass_g : c.mass_g;
    if (num(g)) add("Weight", (Math.round(g * 10) / 10) + " g");
    if (num(c.x_mm)) add("From the nose tip", L(c.x_mm));
    return { name: c.name || TYPE[c.type] || "Part", kindLabel: TYPE[c.type] || c.type, sectionLabel: e.sectionLabel, note: null, measurements: M,
      help: { what: HELP[c.type] || "A part of the rocket.", how: [], mistakes: [], tips: [] }, guide: null };
  }

  // ---------------------------------------------------------------- the model: parts, meshes, explode layout
  const OUTSIDE = new Set(["TrapezoidFinSet", "EllipticalFinSet", "FreeformFinSet", "RailButton", "LaunchLug"]);
  const STAGE = new Set(["NoseCone", "BodyTube", "Transition"]);
  let M = null;              // { parts, pieces, byId, empty, gap, ... }
  let sel = -1;              // index into M.parts (navigation order)

  // A (z, r) profile swept round the axis, turned so the axis is world X. pts: [[z, r], ...]; r 0 = on the axis.
  const thetas = (n) => Array.from({ length: n }, (_, i) => i * TAU / n);
  function revolve(pts, n = 36) {
    const prof = [];
    for (const [z, r] of pts) {
      const v = r <= 1e-6 ? { r: 0, z, axis: true } : { r, z };
      const last = prof[prof.length - 1];
      if (last && last.z === v.z && last.r === v.r) continue;
      prof.push(v);
    }
    if (prof.length < 3) return [];
    return G().sweep(prof, thetas(n)).map(t => t.map(v => [v[2], v[0], v[1]]));
  }
  const tubeMesh = (L, ro, ri, n) => ri > 0.05 ? revolve([[0, ro], [L, ro], [L, ri], [0, ri]], n) : revolve([[0, 0], [0, ro], [L, ro], [L, 0]], n);
  function capsule(L, R, n) {
    const rr = Math.min(R, L / 2) * 0.7, pts = [[0, 0]];
    for (let i = 1; i <= 4; i++) { const a = i / 4 * Math.PI / 2; pts.push([rr - rr * Math.cos(a), R - rr + rr * Math.sin(a)]); }
    for (let i = 0; i <= 4; i++) { const a = i / 4 * Math.PI / 2; pts.push([L - rr + rr * Math.sin(a), R - rr + rr * Math.cos(a)]); }
    pts.push([L, 0]);
    return revolve(pts, n);
  }
  function ellipsoid(L, R, n) {
    const pts = [];
    for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; pts.push([L / 2 * (1 - Math.cos(a)), R * Math.sin(a)]); }
    return revolve(pts, n);
  }
  // Nose cone or transition outside (and shoulders unless drawn as their own pieces).
  function bodyOfRevolution(c, withFore, withAft) {
    const L = c.length_mm || 0, fore = c.fore_radius_mm || 0, aft = c.aft_radius_mm || 0, rb = RB();
    const prof = { ...c, fore_radius_mm: fore, aft_radius_mm: aft, shape: c.shape || "CONICAL", shape_param: num(c.shape_param) ? c.shape_param : 0 };
    const pts = [];
    const fsl = withFore ? c.fore_shoulder_length_mm || 0 : 0, fsr = c.fore_shoulder_radius_mm || 0;
    const asl = withAft ? c.aft_shoulder_length_mm || 0 : 0, asr = c.aft_shoulder_radius_mm || 0;
    if (fsl > 0 && fsr > 0) pts.push([-fsl, 0], [-fsl, fsr], [0, fsr]); else pts.push([0, 0]);
    const n = 32;
    for (let i = 0; i <= n; i++) {
      const x = L * i / n;
      let r = rb && rb.profileRadius ? rb.profileRadius(prof, x) : fore + (aft - fore) * x / L;
      if (!num(r)) r = 0;
      pts.push([x, r]);
    }
    if (asl > 0 && asr > 0) pts.push([L, asr], [L + asl, asr], [L + asl, 0]); else pts.push([L, 0]);
    return revolve(pts, 40);
  }
  function finPolys(c) {
    const rb = RB();
    let pts = c.points_mm;
    if (rb && rb.finPoints) { try { pts = rb.finPoints(c) || pts; } catch (e) { /* keep points_mm */ } }
    return (pts || []).filter(p => Array.isArray(p) && num(p[0]) && num(p[1]));
  }
  // Put a flat outline (x along the axis, y outward) on the tube at angle th, thickness t.
  function onTube(poly, t, bodyR, th) {
    if (poly.length < 3) return [];
    const ct = Math.cos(th), st = Math.sin(th);
    return G().extrude(poly, t).map(tri => tri.map(([px, py, pz]) => {
      const rad = bodyR + py, tan = pz - t / 2;
      return [px, rad * ct - tan * st, rad * st + tan * ct];
    }));
  }
  const rotX = (tris, th) => { const c = Math.cos(th), s = Math.sin(th); return tris.map(t => t.map(([x, y, z]) => [x, y * c - z * s, y * s + z * c])); };

  // A part's material colour (light, as the real thing looks). CSS can override with --xv-<key>.
  const COLORS = { plastic: "#eef0f5", kraft: "#c9a477", card: "#b48a5c", balsa: "#e8cf9c", ply: "#d2ae74", chute: "#d8452f", cord: "#f0c043",
    payload: "#8c98b8", egg: "#f4ecdc", motor: "#5f6b86", button: "#2d3140", foam: "#f2f2ea", glass: "#9fc0a6", metal: "#b9c0cc" };
  function colorKey(c) {
    const m = (c.material || "").toLowerCase();
    if (/balsa|basswood|spruce|pine/.test(m)) return "balsa";
    if (/plywood/.test(m)) return "ply";
    if (/fiberglass/.test(m)) return "glass";
    if (/aluminum|carbon/.test(m)) return "metal";
    switch (c.type) {
      case "NoseCone": case "Transition": case "NoseShoulder": case "TransitionShoulder": case "WeightBayCap": return /foam/.test(m) ? "foam" : "plastic";
      case "BodyTube": case "LaunchLug": return "kraft";
      case "InnerTube": case "TubeCoupler": case "EngineBlock": return "card";
      case "CenteringRing": case "Bulkhead": return "ply";
      case "Parachute": case "Streamer": return "chute";
      case "ShockCord": return "cord";
      case "Motor": return "motor";
      case "RailButton": return "button";
      case "FinTabs": return "balsa";
      case "MassComponent": return /egg/i.test(c.name || "") && !/protector|foam/i.test(c.name || "") ? "egg" : /protector|foam/i.test(c.name || "") ? "foam" : "payload";
      default: return /FinSet$/.test(c.type) ? "balsa" : "plastic";
    }
  }
  function hexRgb(v, fb) { const m = /^#([0-9a-f]{6})$/i.exec((v || "").trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : fb; }
  function cssVar(name) { return getComputedStyle(dlg).getPropertyValue(name).trim(); }

  function buildModel() {
    const w = W(), view = w && w.view && w.view();
    const comps = (view && view.components) || [];
    if (!comps.length) return { empty: true, parts: [], pieces: [] };
    const info = Info();
    let order = null;
    if (info && info.order) { try { order = info.order(view); } catch (e) { order = null; } }
    if (!order || !order.length) order = fallbackOrder(view);
    const byComp = Object.fromEntries(comps.map(c => [S(c.id), c]));
    const ids = new Set(order.map(e => S(e.id)));
    for (const c of comps) if (!ids.has(S(c.id))) order.push({ part: c, id: S(c.id), sectionLabel: "Other parts", derived: false, of: null });

    const parts = order.map((e, i) => ({ i, id: S(e.id), c: e.part, entry: e, derived: !!e.derived, of: e.of != null ? S(e.of) : null,
      sectionLabel: e.sectionLabel || "", section: e.section || e.sectionLabel || "", pieces: [], x: num(e.part.x_mm) ? e.part.x_mm : 0 }));
    const pById = Object.fromEntries(parts.map(p => [p.id, p]));
    const has = (id) => !!pById[id];
    const maxR = Math.max(10, ...comps.filter(c => STAGE.has(c.type)).map(c => Math.max(c.outer_radius_mm || 0, c.aft_radius_mm || 0, c.fore_radius_mm || 0)));
    const bodyROf = (c) => { const p = byComp[S(c.parent)]; return (p && (p.outer_radius_mm || p.aft_radius_mm)) || c.body_radius_mm || maxR; };
    const pieces = [];
    const add = (p, tris, dir) => { if (tris && tris.length) { const pc = { part: p, tris, dir: dir || null }; p.pieces.push(pc); pieces.push(pc); } };

    for (const p of parts) {
      const c = p.c, L = c.length_mm || 0;
      try {
        switch (c.type) {
          case "NoseCone": case "Transition": {
            const ownFore = has(p.id + ":fore-shoulder") || (c.type === "NoseCone" && c.flipped && has(p.id + ":shoulder"));
            const ownAft = has(p.id + ":aft-shoulder") || (c.type === "NoseCone" && !c.flipped && has(p.id + ":shoulder"));
            add(p, bodyOfRevolution(c, !ownFore, !ownAft)); break;
          }
          case "NoseShoulder": case "TransitionShoulder": {
            const r = c.radius_mm || 10, t = c.filled ? 0 : (c.thickness_mm || 2);
            add(p, tubeMesh(L, r, t > 0 ? Math.max(0, r - t) : 0, 40)); break;
          }
          case "WeightBayCap": { const owner = byComp[p.of]; add(p, capsule(Math.max(4, L), Math.max(4, ((owner && owner.aft_radius_mm) || 20) * 0.3), 24)); break; }
          case "BodyTube": add(p, tubeMesh(L, c.outer_radius_mm, c.outer_radius_mm - (c.thickness_mm || 0.5), 48)); break;
          case "InnerTube": case "TubeCoupler": case "CenteringRing": case "EngineBlock":
            add(p, tubeMesh(Math.max(L, 0.8), c.outer_radius_mm || 10, c.inner_radius_mm || 0, 40)); break;
          case "Bulkhead": add(p, tubeMesh(Math.max(L, 0.8), c.outer_radius_mm || 10, 0, 40)); break;
          case "LaunchLug": {
            const R = c.outer_radius_mm || 3, th = (c.angle_deg || 0) * Math.PI / 180, br = bodyROf(c);
            const t = tubeMesh(L, R, Math.max(0, R - (c.thickness_mm || 0.4)), 16).map(tri => tri.map(([x, y, z]) => [x, y + br + R, z]));
            add(p, rotX(t, th), [Math.cos(th), Math.sin(th)]); break;
          }
          case "RailButton": {
            const od = (c.outer_diameter_mm || 9.7) / 2, id = (c.inner_diameter_mm || 8) / 2, H = c.height_mm || 9.7;
            const base = c.base_height_mm || 2, fl = c.flange_height_mm || 1.5, th = (c.angle_deg || 0) * Math.PI / 180, br = bodyROf(c);
            const sw = G().sweep([{ r: 0, z: 0, axis: true }, { r: od, z: 0 }, { r: od, z: base }, { r: id * 0.75, z: base }, { r: id * 0.75, z: H - fl },
              { r: od, z: H - fl }, { r: od, z: H }, { r: 0, z: H, axis: true }], thetas(20));
            // button axis = outward: local z -> radial
            const t = sw.map(tri => [tri[0], tri[2], tri[1]].map(([x, y, z]) => [x + od, br + z, y]));
            add(p, rotX(t, th), [Math.cos(th), Math.sin(th)]); break;
          }
          case "Parachute": case "Streamer": add(p, capsule(Math.max(L, 10), c.radius_mm || 12, 28)); break;
          case "ShockCord": add(p, capsule(Math.max(L, 10), (c.radius_mm || 10) * 0.85, 24)); break;
          case "MassComponent": {
            const R = c.radius_mm || 10, k = colorKey(c);
            add(p, k === "egg" ? ellipsoid(Math.max(L, 10), R, 28) : capsule(Math.max(L, 4), R, 28)); break;
          }
          case "Motor": {
            const R = (c.diameter_mm || 29) / 2;
            add(p, revolve([[0, 0], [0, R], [Math.max(1, L - 4), R], [L, R * 0.55], [L, 0]], 32)); break;
          }
          case "FinTabs": {
            const owner = byComp[p.of]; if (!owner) break;
            const n = owner.fin_count || c.fin_count || 3, rot = (owner.base_rotation_deg || 0) * Math.PI / 180, br = bodyROf(owner);
            const tl = c.tab_length_mm || L, th = c.tab_height_mm || 3, t = owner.thickness_mm || c.thickness_mm || 2;
            for (let k = 0; k < n; k++) {
              const a = rot + k * TAU / n;
              add(p, onTube([[0, -th], [tl, -th], [tl, 0], [0, 0]], t, br, a), [Math.cos(a), Math.sin(a)]);
            }
            break;
          }
          default:
            if (/FinSet$/.test(c.type)) {
              const poly = finPolys(c), n = c.fin_count || 3, rot = (c.base_rotation_deg || 0) * Math.PI / 180, br = bodyROf(c), t = c.thickness_mm || 2;
              // without separate tab pieces, draw the tabs with the fins
              const tabs = !has(p.id + ":tabs") && c.tab_height_mm > 0 && c.tab_length_mm > 0;
              for (let k = 0; k < n; k++) {
                const a = rot + k * TAU / n;
                let tri = onTube(poly, t, br, a);
                if (tabs) { const o = c.tab_offset_mm || 0; tri = tri.concat(onTube([[o, -c.tab_height_mm], [o + c.tab_length_mm, -c.tab_height_mm], [o + c.tab_length_mm, 0], [o, 0]], t, br, a)); }
                add(p, tri, [Math.cos(a), Math.sin(a)]);
              }
            } else if (L > 0) add(p, capsule(L, c.radius_mm || c.outer_radius_mm || 8, 20));
        }
      } catch (err) { /* a part we cannot draw is still listed */ }
      p.color = colorKey(c);
    }
    // flatten each piece: assembled world positions, normals, local bounds along X
    for (const pc of pieces) {
      const x0 = pc.part.x, n = pc.tris.length, v = new Float32Array(n * 9), nn = new Float32Array(n * 3);
      let lo = Infinity, hi = -Infinity, rmax = 0;
      pc.tris.forEach((t, i) => {
        for (let j = 0; j < 3; j++) { v[i * 9 + j * 3] = t[j][0] + x0; v[i * 9 + j * 3 + 1] = t[j][1]; v[i * 9 + j * 3 + 2] = t[j][2];
          lo = Math.min(lo, t[j][0] + x0); hi = Math.max(hi, t[j][0] + x0); rmax = Math.max(rmax, Math.hypot(t[j][1], t[j][2])); }
        const a = t[0], b = t[1], c = t[2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const nx = u[1] * q[2] - u[2] * q[1], ny = u[2] * q[0] - u[0] * q[2], nz = u[0] * q[1] - u[1] * q[0], l = Math.hypot(nx, ny, nz) || 1;
        nn[i * 3] = nx / l; nn[i * 3 + 1] = ny / l; nn[i * 3 + 2] = nz / l;
      });
      Object.assign(pc, { v, n: nn, count: n, lo, hi, rmax });
      delete pc.tris;
    }
    for (const p of parts) {
      p.lo = Math.min(...p.pieces.map(q => q.lo), p.x); p.hi = Math.max(...p.pieces.map(q => q.hi), p.x + (p.c.length_mm || 0));
      p.rmax = Math.max(1, ...p.pieces.map(q => q.rmax));
      if (!isFinite(p.lo)) { p.lo = p.x; p.hi = p.x; }
    }
    layout(parts, byComp, maxR);
    return { empty: false, parts, pieces, byId: pById, maxR, name: (window.builder && window.builder.rocketName && window.builder.rocketName()) || "Rocket" };
  }

  // Exploded positions: the airframe pieces and everything inside them are laid one after another along the
  // axis, nose to tail, a gap apart; fins, lugs and rail buttons move out from the tube they are glued to; a
  // shoulder or fin tab stays with the part it belongs to.
  function layout(parts, byComp, maxR) {
    const gap = Math.max(14, maxR * 0.9);
    const pById = Object.fromEntries(parts.map(p => [p.id, p]));
    const compPart = (id) => pById[S(id)];
    const followOf = (p) => {
      const t = p.c.type;
      if (p.derived && t !== "Motor" && t !== "WeightBayCap" && p.of && pById[p.of]) return pById[p.of];
      if (!p.derived && OUTSIDE.has(t) && p.c.parent != null && compPart(p.c.parent)) return compPart(p.c.parent);
      return null;
    };
    const stageOf = (p) => {
      let c = p.derived ? byComp[p.of] : p.c, g = 0;
      while (c && c.parent != null && g++ < 50) c = byComp[S(c.parent)];
      return c ? compPart(c.id) : null;
    };
    for (const p of parts) { p.follow = followOf(p); p.radial = 0; p.dx = 0; }
    // axial items grouped by airframe piece, in the airframe order
    const stages = parts.filter(p => !p.derived && STAGE.has(p.c.type) && p.c.parent == null).sort((a, b) => a.x - b.x);
    const blocks = new Map(stages.map(s => [s, []]));
    const loose = [];
    for (const p of parts) {
      if (p.follow || blocks.has(p)) continue;
      const s = stageOf(p);
      if (s && blocks.has(s)) blocks.get(s).push(p); else loose.push(p);
    }
    // a part's axial extent includes the shoulders that move with it
    const extent = (p) => { let lo = p.lo, hi = p.hi; for (const q of parts) if (q.follow === p && !OUTSIDE.has(q.c.type) && q.c.type !== "FinTabs") { lo = Math.min(lo, q.lo); hi = Math.max(hi, q.hi); } return [lo, hi]; };
    let cursor = null;
    const place = (p) => {
      const [lo, hi] = extent(p);
      if (cursor == null) cursor = lo;
      p.dx = cursor - lo;
      cursor = cursor + (hi - lo) + gap;
    };
    for (const s of stages) { place(s); blocks.get(s).sort((a, b) => a.lo - b.lo).forEach(place); }
    loose.sort((a, b) => a.lo - b.lo).forEach(place);
    for (const p of parts) if (p.follow) {
      let f = p.follow, g = 0; while (f.follow && g++ < 10) f = f.follow;
      p.dx = f.dx;
      const t = p.c.type;
      if (OUTSIDE.has(t)) p.radial = /FinSet$/.test(t) ? gap * 1.1 : gap * 0.8;
      else if (t === "FinTabs") p.radial = p.follow.radial || gap * 1.1;
    }
    for (const p of parts) if (p.c.type === "FinTabs" && p.follow) p.radial = p.follow.radial;
  }

  // ---------------------------------------------------------------- view state and drawing
  const cv = $("xv-canvas"), mini = $("xv-mini");
  const st = { t: 0, target: 0, yaw: -0.25, pitch: 0.28, zoom: 1, zoomT: 1, fx: 0, fy: 0, fz: 0, k: 1, ready: false };
  let raf = 0, lastFrame = 0, hits = null, lastSize = "";
  const ease = (t) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const offsetOf = (p, pc, e) => [p.dx * e, pc.dir ? pc.dir[0] * p.radial * e : 0, pc.dir ? pc.dir[1] * p.radial * e : 0];
  function partBox(p, e) {   // current world box of a part: [xlo, xhi, r]
    const lo = p.lo + p.dx * e, hi = p.hi + p.dx * e;
    return [lo, hi, p.rmax + p.radial * e];
  }
  function sceneBox(e) {
    let lo = Infinity, hi = -Infinity, r = 1;
    for (const p of M.parts) if (p.pieces.length) { const b = partBox(p, e); lo = Math.min(lo, b[0]); hi = Math.max(hi, b[1]); r = Math.max(r, b[2]); }
    if (!isFinite(lo)) { lo = 0; hi = 100; }
    return [lo, hi, r];
  }
  const rotator = (yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    return (x, y, z) => { const a = x * cy - y * sy, b = x * sy + y * cy; return [a, b * cp - z * sp, b * sp + z * cp]; }; };

  // where the camera wants to be: the selected part (or the whole rocket) in the middle
  function cameraTarget(e) {
    const [lo, hi, r] = sceneBox(e);
    if (!st.whole && sel >= 0 && M.parts[sel] && M.parts[sel].pieces.length) {
      const p = M.parts[sel], b = partBox(p, e), c = (b[0] + b[1]) / 2;
      let fy = 0, fz = 0;
      if (p.radial && p.pieces.length === 1 && p.pieces[0].dir) { fy = p.pieces[0].dir[0] * (p.radial * e + p.rmax * 0.6); fz = p.pieces[0].dir[1] * (p.radial * e + p.rmax * 0.6); }
      const size = Math.max(b[1] - b[0], 2 * b[2], 10), whole = Math.max(hi - lo, 2 * r);
      return { fx: c, fy, fz, zoom: Math.max(1, Math.min(6, whole / size / 2.4)) };
    }
    return { fx: (lo + hi) / 2, fy: 0, fz: 0, zoom: 1 };
  }

  function frame(now) {
    raf = 0;
    if (!dlg.open || !M || M.empty) return;
    const dt = Math.min(64, now - (lastFrame || now)); lastFrame = now;
    let moving = false;
    // explode animation
    if (st.t !== st.target) {
      const step = reduceMotion() ? 1 : dt / 650;
      st.t = st.t < st.target ? Math.min(st.target, st.t + step) : Math.max(st.target, st.t - step);
      $("xv-explode").value = String(Math.round(st.t * 100));
      moving = true;
    }
    const e = ease(st.t);
    // camera eases to the target
    const tg = cameraTarget(e), f = reduceMotion() || !st.ready ? 1 : 1 - Math.pow(0.82, dt / 16);
    const zt = tg.zoom * st.zoomT;
    const near = (a, b, tol) => Math.abs(a - b) < tol;
    st.fx += (tg.fx - st.fx) * f; st.fy += (tg.fy - st.fy) * f; st.fz += (tg.fz - st.fz) * f; st.zoom += (zt - st.zoom) * f;
    if (!near(st.fx, tg.fx, 0.05) || !near(st.zoom, zt, 0.002) || !near(st.fy, tg.fy, 0.05) || !near(st.fz, tg.fz, 0.05)) moving = true;
    st.ready = true;
    render(e);
    drawMini(e);
    if (moving) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf) { lastFrame = 0; raf = requestAnimationFrame(frame); } }

  function render(e) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W0 = cv.clientWidth, H0 = cv.clientHeight;
    if (!W0 || !H0) return;
    if (cv.width !== Math.round(W0 * dpr) || cv.height !== Math.round(H0 * dpr)) { cv.width = Math.round(W0 * dpr); cv.height = Math.round(H0 * dpr); }
    const ctx = cv.getContext("2d"), w = cv.width, hgt = cv.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, hgt);
    const rot = rotator(st.yaw, st.pitch);
    // fit: the whole (current) rocket's box, turned, fills the canvas; zoom and focus act on top of that
    const [lo, hi, r] = sceneBox(e), cx = (lo + hi) / 2;
    let sx0 = Infinity, sx1 = -Infinity, sz0 = Infinity, sz1 = -Infinity;
    for (const X of [lo, hi]) for (const Y of [-r, r]) for (const Z of [-r, r]) { const q = rot(X - cx, Y, Z); sx0 = Math.min(sx0, q[0]); sx1 = Math.max(sx1, q[0]); sz0 = Math.min(sz0, q[2]); sz1 = Math.max(sz1, q[2]); }
    const fit = Math.min(w * 0.9 / Math.max(1, sx1 - sx0), hgt * 0.8 / Math.max(1, sz1 - sz0));
    const k = fit * st.zoom; st.k = k;
    const ox = w / 2, oy = hgt / 2;
    const base = {}, act = hexRgb(cssVar("--act"), [31, 63, 191]), bg = hexRgb(cssVar("--canvas"), [255, 255, 255]);
    const dark = (bg[0] + bg[1] + bg[2]) / 3 < 110;
    for (const key of Object.keys(COLORS)) base[key] = hexRgb(cssVar("--xv-" + key), hexRgb(COLORS[key]));
    const L0 = [-0.45, -0.7, 0.55], Ll = Math.hypot(...L0), L = L0.map(v => v / Ll), H = [L[0], L[1] - 1, L[2]], Hl = Math.hypot(...H), Hn = H.map(v => v / Hl);
    const selP = sel >= 0 ? M.parts[sel] : null;
    const inside = selP && !OUTSIDE.has(selP.c.type) && !STAGE.has(selP.c.type) && !/Shoulder$/.test(selP.c.type);
    const xray = inside && e < 0.6 ? 0.22 + 0.78 * (e / 0.6) : 1;
    const list = [];
    let sb = null;   // selected part's screen box
    for (const pc of M.pieces) {
      const p = pc.part, off = offsetOf(p, pc, e), v = pc.v, n = pc.n;
      const isSel = p === selP;
      for (let i = 0; i < pc.count; i++) {
        const nr = rot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
        if (nr[1] > 0.05) continue;
        const q = new Array(6); let d = 0;
        for (let j = 0; j < 3; j++) {
          const o = i * 9 + j * 3, pr = rot(v[o] + off[0] - st.fx, v[o + 1] + off[1] - st.fy, v[o + 2] + off[2] - st.fz);
          q[j * 2] = ox + k * pr[0]; q[j * 2 + 1] = oy - k * pr[2]; d += pr[1];
          if (isSel) { if (!sb) sb = [q[j * 2], q[j * 2 + 1], q[j * 2], q[j * 2 + 1]]; sb[0] = Math.min(sb[0], q[j * 2]); sb[1] = Math.min(sb[1], q[j * 2 + 1]); sb[2] = Math.max(sb[2], q[j * 2]); sb[3] = Math.max(sb[3], q[j * 2 + 1]); }
        }
        const diff = Math.max(0, nr[0] * L[0] + nr[1] * L[1] + nr[2] * L[2]);
        const spec = Math.pow(Math.max(0, nr[0] * Hn[0] + nr[1] * Hn[1] + nr[2] * Hn[2]), 28);
        list.push({ q, d: d / 3, p, s: 0.36 + 0.64 * diff, spec });
      }
    }
    list.sort((a, b) => b.d - a.d);
    ctx.lineJoin = "round";
    for (const t of list) {
      const p = t.p, isSel = p === selP;
      let c = base[p.color] || [200, 200, 200];
      if (isSel) c = c.map((v, i) => v * 0.35 + act[i] * 0.65);
      const shade = c.map(v => Math.min(255, Math.round(v * t.s + 255 * t.spec * 0.35)));
      const col = `rgb(${shade[0]},${shade[1]},${shade[2]})`;
      ctx.globalAlpha = isSel ? 1 : xray;
      ctx.beginPath(); ctx.moveTo(t.q[0], t.q[1]); ctx.lineTo(t.q[2], t.q[3]); ctx.lineTo(t.q[4], t.q[5]); ctx.closePath();
      ctx.fillStyle = col; ctx.fill();
      if (xray === 1) { ctx.strokeStyle = col; ctx.lineWidth = 0.6; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    hits = list;
    // the selected part's name, above it
    if (selP && sb) {
      const fs = Math.round(13 * dpr), pad = 6 * dpr, text = labelOf(selP);
      ctx.font = `600 ${fs}px Archivo, "Helvetica Neue", Arial, sans-serif`;
      const tw = Math.min(ctx.measureText(text).width, w - 4 * pad), bw = tw + 2 * pad, bh = fs + 2 * pad;
      let x = Math.max(pad, Math.min(w - bw - pad, (sb[0] + sb[2]) / 2 - bw / 2)), y = sb[1] - bh - 10 * dpr;
      if (y < pad) y = Math.min(hgt - bh - pad, sb[3] + 10 * dpr);
      ctx.fillStyle = `rgb(${act.join(",")})`;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, 4 * dpr); else ctx.rect(x, y, bw, bh); ctx.fill();
      ctx.fillStyle = cssVar("--act-fg") || (dark ? "#0b1535" : "#fff");
      ctx.textBaseline = "middle"; ctx.fillText(text, x + pad, y + bh / 2, tw);
    }
  }
  const labelOf = (p) => (p.desc && p.desc.name) || p.c.name || TYPE[p.c.type] || "Part";

  function pickAt(clientX, clientY) {
    if (!hits) return -1;
    const r = cv.getBoundingClientRect(), dpr = cv.width / r.width, x = (clientX - r.left) * dpr, y = (clientY - r.top) * dpr;
    for (let i = hits.length - 1; i >= 0; i--) {
      const q = hits[i].q;
      const s1 = (q[2] - q[0]) * (y - q[1]) - (q[3] - q[1]) * (x - q[0]), s2 = (q[4] - q[2]) * (y - q[3]) - (q[5] - q[3]) * (x - q[2]), s3 = (q[0] - q[4]) * (y - q[5]) - (q[1] - q[5]) * (x - q[4]);
      if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return hits[i].p.i;
    }
    // a near miss (a finger, a thin fin seen edge-on): the closest corner within a few pixels
    let best = -1, bd = (r.width < 500 ? 14 : 8) * dpr;
    for (let i = hits.length - 1; i >= 0; i--) {
      const q = hits[i].q;
      for (let j = 0; j < 6; j += 2) { const d = Math.hypot(q[j] - x, q[j + 1] - y); if (d < bd) { bd = d; best = hits[i].p.i; } }
    }
    return best;
  }

  // ---------------------------------------------------------------- minimap: side silhouette, as exploded now
  const SVGNS = "http://www.w3.org/2000/svg";
  function svgEl(name, attrs, parent) { const e = document.createElementNS(SVGNS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.append(e); return e; }
  function outline2d(p, pc, e) {   // side outline of a piece: projected on the X-Z plane (the view from the side)
    const v = pc.v, off = offsetOf(p, pc, e);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < v.length; i += 3) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); z0 = Math.min(z0, v[i + 2]); z1 = Math.max(z1, v[i + 2]); }
    return [x0 + off[0], x1 + off[0], z0 + off[2], z1 + off[2]];
  }
  function drawMini(e) {
    if (!mini) return;
    const Wpx = mini.clientWidth || 300, Hpx = mini.clientHeight || 60;
    mini.replaceChildren();
    const [lo, hi, r] = sceneBox(e);
    const span = hi - lo, pad = span * 0.02;
    // the side view, stretched up to 2.5x across so a long thin rocket still reads on a phone
    const vbH = Math.max(2.4 * r, (span + 2 * pad) * Hpx / Wpx / 2.5);
    mini.setAttribute("viewBox", `${lo - pad} ${-vbH / 2} ${span + 2 * pad} ${vbH}`);
    mini.setAttribute("preserveAspectRatio", "none");
    const g = svgEl("g", { class: "xv-mini-parts" }, mini);
    const selP = sel >= 0 ? M.parts[sel] : null;
    // draw the airframe first, the inside on top (so a click inside a tube finds the inside part)
    const rank = (p) => STAGE.has(p.c.type) ? 0 : OUTSIDE.has(p.c.type) || p.c.type === "FinTabs" ? 1 : 2;
    for (const p of [...M.parts].sort((a, b) => rank(a) - rank(b))) {
      for (const pc of p.pieces) {
        const [x0, x1, z0, z1] = outline2d(p, pc, e);
        if (pc.dir && Math.abs(pc.dir[1]) < 0.3 && p.radial) continue;   // fins seen edge-on: skip
        const el = svgEl("rect", { x: x0, y: -z1, width: Math.max(x1 - x0, span * 0.004), height: Math.max(z1 - z0, 0.5), class: "xv-mini-part xv-mini-" + (["shell", "out", "in"][rank(p)]) + (p === selP ? " sel" : ""), "data-i": p.i }, g);
        const tt = svgEl("title", {}, el); tt.textContent = labelOf(p);
      }
    }
    // what the big view shows now
    const r2 = cv.getBoundingClientRect();
    if (r2.width && st.k) {
      const halfW = cv.width / 2 / st.k / Math.max(0.2, Math.abs(Math.cos(st.yaw)));
      const vx0 = Math.max(lo - pad, st.fx - halfW), vx1 = Math.min(hi + pad, st.fx + halfW);
      if (vx1 - vx0 < span * 0.97) svgEl("rect", { x: vx0, y: -vbH / 2 + vbH * 0.04, width: vx1 - vx0, height: vbH * 0.92, class: "xv-mini-win", "vector-effect": "non-scaling-stroke" }, mini);
    }
  }
  function miniClick(ev) {
    const t = ev.target.closest && ev.target.closest("[data-i]");
    if (t) { select(Number(t.getAttribute("data-i"))); return; }
    // anywhere else: the nearest part along the rocket
    const r = mini.getBoundingClientRect(), vb = mini.viewBox.baseVal, x = vb.x + (ev.clientX - r.left) / r.width * vb.width;
    const e = ease(st.t);
    let best = -1, bd = Infinity;
    for (const p of M.parts) { if (!p.pieces.length) continue; const b = partBox(p, e), d = x < b[0] ? b[0] - x : x > b[1] ? x - b[1] : 0; if (d < bd) { bd = d; best = p.i; } }
    if (best >= 0) select(best);
  }

  // ---------------------------------------------------------------- info panel
  function describe(p) {
    if (p.desc) return p.desc;
    const info = Info(), w = W(), view = w && w.view && w.view();
    let d = null;
    if (info) { try { const u = w && w.unit && w.unit(); d = info.describe(p.c, view, u ? { units: u.len } : undefined); } catch (err) { d = null; } }
    if (!d || !d.name) d = fallbackDescribe(p.entry);
    p.desc = d;
    return d;
  }
  function list(tag, items, cls) { const l = h(tag, cls); for (const s of items) l.append(h("li", "", s)); return l; }
  function renderInfo() {
    const box = $("xv-info"), p = M.parts[sel];
    box.replaceChildren();
    $("xv-count").textContent = M.parts.length ? `${sel + 1} of ${M.parts.length}` : "";
    $("xv-prev").disabled = sel <= 0; $("xv-next").disabled = sel >= M.parts.length - 1;
    if (!p) { box.append(h("p", "note", "Choose a part: tap it, use Next, or tap the strip below.")); return; }
    const d = describe(p);
    const head = h("div", "xv-info-head", h("p", "xv-section", d.sectionLabel || p.sectionLabel || ""), h("h3", "xv-name", d.name));
    if (d.kindLabel && d.kindLabel !== d.name) head.append(h("p", "xv-kind", d.kindLabel));
    box.append(head);
    if (d.note) box.append(h("p", "xv-note note", d.note));
    if (d.measurements && d.measurements.length) {
      const dl = h("dl", "xv-meas");
      for (const m of d.measurements) {
        const text = m.text != null ? m.text : [m.value, m.unit].filter(x => x != null && x !== "").join(" ");
        dl.append(h("div", "", h("dt", "", m.label), h("dd", "", text)));
      }
      box.append(h("h4", "xv-h", "Measurements"), dl);
    }
    const hp = d.help || {};
    if (hp.what) box.append(h("h4", "xv-h", "What it does"), h("p", "xv-what", hp.what));
    if (hp.how && hp.how.length) box.append(h("h4", "xv-h", "How to build it in"), list("ol", hp.how, "xv-how"));
    if (hp.mistakes && hp.mistakes.length) box.append(h("h4", "xv-h", "Common mistakes"), list("ul", hp.mistakes, "xv-mistakes"));
    if (hp.tips && hp.tips.length) box.append(h("h4", "xv-h", "Tips"), list("ul", hp.tips, "xv-tips"));
    if (d.guide && d.guide.label && window.builder && window.builder.openTab) {
      const b = h("button", "btn plain xv-guide", `Open the Guide: ${d.guide.label}`); b.type = "button";
      b.addEventListener("click", () => { close(); window.builder.openTab(d.guide.tab || "guide"); });
      box.append(b);
    }
    $("xv-status").textContent = `${d.name}, part ${sel + 1} of ${M.parts.length}`;
    cv.setAttribute("aria-label", `3D exploded view of the rocket. Selected: ${d.name}. Drag to turn, pinch or scroll to zoom.`);
  }

  // ---------------------------------------------------------------- actions
  function select(i) {
    if (!M || M.empty) return;
    sel = Math.max(0, Math.min(M.parts.length - 1, i));
    st.whole = false; st.zoomT = 1;
    renderInfo();
    kick();
  }
  function setExplode(v, animate) {
    st.target = v;
    if (!animate) { st.t = v; $("xv-explode").value = String(Math.round(v * 100)); }
    $("xv-toggle").textContent = v >= 0.5 ? "Put together" : "Pull apart";
    $("xv-toggle").setAttribute("aria-pressed", String(v >= 0.5));
    kick();
  }
  function rebuild(keep) {
    const keepId = keep && M && !M.empty && M.parts[sel] ? M.parts[sel].id : null;
    try { M = buildModel(); } catch (err) { console.warn("Exploded view:", err); M = { empty: true, parts: [], pieces: [] }; }
    const empty = M.empty;
    dlg.classList.toggle("xv-is-empty", empty);
    $("xv-empty").hidden = !empty;
    for (const id of ["xv-prev", "xv-next", "xv-explode", "xv-toggle", "xv-fit", "xv-zin", "xv-zout"]) $(id).disabled = empty;
    $("xv-title").textContent = empty ? "Exploded view" : `Exploded view: ${M.name}`;
    if (empty) { sel = -1; $("xv-info").replaceChildren(h("p", "note", "There is nothing to show yet.")); $("xv-count").textContent = ""; mini.replaceChildren(); const c = cv.getContext("2d"); c.clearRect(0, 0, cv.width, cv.height); return; }
    let i = keepId ? M.parts.findIndex(p => p.id === keepId) : -1;
    if (i < 0) i = keep && sel >= 0 ? Math.min(sel, M.parts.length - 1) : 0;
    sel = i;
    renderInfo();
    st.ready = !!keep;
    kick();
  }

  let opener = null;
  function open() {
    opener = document.activeElement;
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
    document.documentElement.classList.add("xv-lock");
    st.zoomT = 1; st.ready = false;
    rebuild(false);
    st.whole = true;
    if (!M.empty) setExplode(0, false), setTimeout(() => setExplode(1, true), reduceMotion() ? 0 : 250);
    $("xv-close").focus();
  }
  function close() {
    if (dlg.open) { if (typeof dlg.close === "function") dlg.close(); else dlg.removeAttribute("open"); }
  }
  dlg.addEventListener("close", () => {
    document.documentElement.classList.remove("xv-lock");
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (opener && opener.focus) opener.focus();
  });

  openBtn.addEventListener("click", open);
  $("xv-close").addEventListener("click", close);
  $("xv-prev").addEventListener("click", () => select(sel - 1));
  $("xv-next").addEventListener("click", () => select(sel + 1));
  $("xv-toggle").addEventListener("click", () => setExplode(st.target >= 0.5 ? 0 : 1, true));
  $("xv-explode").addEventListener("input", () => { const v = Number($("xv-explode").value) / 100; st.t = st.target = v; $("xv-toggle").textContent = v >= 0.5 ? "Put together" : "Pull apart"; $("xv-toggle").setAttribute("aria-pressed", String(v >= 0.5)); kick(); });
  const zoomBy = (f) => { st.zoomT = Math.max(0.5, Math.min(8, st.zoomT * f)); kick(); };
  $("xv-zin").addEventListener("click", () => zoomBy(1.4));
  $("xv-zout").addEventListener("click", () => zoomBy(1 / 1.4));
  // Fit: the whole rocket, square on; the next part picked brings the camera back to it
  $("xv-fit").addEventListener("click", () => { st.whole = true; st.zoomT = 1; st.yaw = -0.25; st.pitch = 0.28; kick(); });
  if (mini) mini.addEventListener("click", miniClick);
  $("xv-empty-team").addEventListener("click", () => {
    const b = document.querySelector('[data-start="team29"]');
    close();
    if (b) b.click();
  });

  // pointer: drag to turn, pinch or wheel to zoom, tap to pick
  const ptrs = new Map();
  let drag = null, pinch = null;
  cv.addEventListener("pointerdown", (e) => {
    if (!M || M.empty) return;
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, yaw: st.yaw, pitch: st.pitch, moved: false };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: st.zoomT }; drag = null; }
  });
  cv.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; st.zoomT = Math.max(0.5, Math.min(8, pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(10, pinch.d))); kick(); return; }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    st.yaw = drag.yaw - dx * 0.008;
    st.pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + dy * 0.008));
    kick();
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (drag && !drag.moved && e.type === "pointerup") { const i = pickAt(e.clientX, e.clientY); if (i >= 0) select(i); }
    if (ptrs.size < 2) pinch = null;
    drag = null;
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("wheel", (e) => { if (!M || M.empty) return; e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

  dlg.addEventListener("keydown", (e) => {
    if (!M || M.empty || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea") return;
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") { e.preventDefault(); select(sel + 1); }
    else if (k === "ArrowLeft" || k === "ArrowUp") { e.preventDefault(); select(sel - 1); }
    else if (k === "Home") { e.preventDefault(); select(0); }
    else if (k === "End") { e.preventDefault(); select(M.parts.length - 1); }
    else if (k === "+" || k === "=") { e.preventDefault(); zoomBy(1.4); }
    else if (k === "-" || k === "_") { e.preventDefault(); zoomBy(1 / 1.4); }
    else if ((k === "e" || k === "E") && tag !== "button") { e.preventDefault(); setExplode(st.target >= 0.5 ? 0 : 1, true); }
  });

  // keep up with the Build tab and the window
  addEventListener("builder-updated", () => { if (dlg.open) rebuild(true); });
  if (window.ResizeObserver) new ResizeObserver(() => { if (dlg.open && M && !M.empty) { const s = cv.clientWidth + "x" + cv.clientHeight; if (s !== lastSize) { lastSize = s; kick(); } } }).observe(cv);
  // theme changes (system or the page's switch) repaint with the new colours
  const mq = matchMedia("(prefers-color-scheme: dark)");
  (mq.addEventListener ? mq.addEventListener.bind(mq, "change") : mq.addListener.bind(mq))(() => { if (dlg.open) kick(); });
  new MutationObserver(() => { if (dlg.open) kick(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // for tests and other tabs
  window.ExplodedView = { open, close, select: (i) => select(i), pick: (x, y) => pickAt(x, y), hits: () => hits ? hits.length : 0, explode: (v) => setExplode(v, false), state: () => ({ sel, t: st.t, target: st.target, parts: M ? M.parts.map(p => ({ id: p.id, name: labelOf(p), pieces: p.pieces.length, dx: p.dx, radial: p.radial })) : [] }) };
})();
