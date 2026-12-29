// Exploded view: what each piece of the rocket is, where it sits, and how to build it.
// No dependencies and safe to load in any order. Uses window.RocketBuilder (builder.js) only to lay out
// a rocket whose parts have no positions yet, and window.builder.wood.unit() for the units on screen.
//
//   ExplodeInfo.order(spec)           -> [{ part, id, section, sectionLabel, step, derived, of, x_mm, end_mm }]
//   ExplodeInfo.sections(spec)        -> [{ id, label, from_mm, to_mm, partIds }]
//   ExplodeInfo.describe(part, spec)  -> { id, kind, kindLabel, name, section, sectionLabel, derived, note,
//                                          measurements: [{ label, value, unit, text, mm? }],
//                                          help: { what, how: [..], mistakes: [..], tips: [..] }, guide: { label, tab } }
//
// spec: the Build tab's analysed view (window.builder.wood.view(): { components, motors, summary }), an exported
// design, a saved spec ({ components, ... }) or a plain array of parts. Lengths in the data are mm, weights g.
// The motor and a few pieces that are part of another part (a nose cone's shoulder, fin tabs, a printed nose's
// weight-bay cap, transition shoulders) appear as extra entries with derived: true and of: <id of the part>.
(function (root) {
  "use strict";

  // ---------------------------------------------------------------- sections, nose to tail
  const SECTIONS = {
    nose:     { rank: 0, label: "Nose cone" },
    upper:    { rank: 1, label: "Upper body" },
    payload:  { rank: 2, label: "Payload bay" },
    avionics: { rank: 3, label: "Coupler and altimeter bay" },
    recovery: { rank: 4, label: "Recovery" },
    booster:  { rank: 5, label: "Booster tube" },
    motor:    { rank: 6, label: "Motor mount" },
    fins:     { rank: 7, label: "Fin can" },
    tail:     { rank: 8, label: "Tail cone" },
    other:    { rank: 9, label: "Other parts" },
    launch:   { rank: 10, label: "Launch hardware" },
  };
  const KIND_RANK = { NoseCone: 0, NoseShoulder: 1, WeightBayCap: 2, BodyTube: 3, Transition: 4, TransitionShoulder: 5, TubeCoupler: 6,
    Bulkhead: 7, MassComponent: 8, ShockCord: 9, Parachute: 10, Streamer: 11, InnerTube: 12, EngineBlock: 13, CenteringRing: 14, Motor: 15,
    TrapezoidFinSet: 16, EllipticalFinSet: 16, FreeformFinSet: 16, FinTabs: 17, RailButton: 18, LaunchLug: 19 };
  const TYPE = { NoseCone: "Nose cone", BodyTube: "Body tube", Transition: "Transition", InnerTube: "Inner tube", TubeCoupler: "Coupler",
    CenteringRing: "Centering ring", Bulkhead: "Bulkhead", EngineBlock: "Engine block", MassComponent: "Weight", Parachute: "Parachute",
    Streamer: "Streamer", ShockCord: "Shock cord", TrapezoidFinSet: "Trapezoidal fins", EllipticalFinSet: "Elliptical fins",
    FreeformFinSet: "Freeform fins", RailButton: "Rail button", LaunchLug: "Launch lug", Motor: "Motor", NoseShoulder: "Nose cone shoulder",
    TransitionShoulder: "Transition shoulder", FinTabs: "Fin tabs", WeightBayCap: "Weight bay cap" };
  const SHAPE = { CONICAL: "Conical", OGIVE: "Ogive", ELLIPSOID: "Ellipsoid", POWER: "Power series", PARABOLIC: "Parabolic", HAACK: "Haack series" };
  const TUBES = { "BT-5": 13.82, "BT-20": 18.73, "BT-50": 24.8, "BT-55": 33.7, "BT-60": 41.6, "BT-70": 56.32, "BT-80": 66.04 };
  const DEFAULT_MATERIAL = { NoseCone: "Plastic (polystyrene)", BodyTube: "Paper (spiral tube)", Transition: "Plastic (polystyrene)",
    InnerTube: "Cardboard", TubeCoupler: "Cardboard", CenteringRing: "Birch plywood", Bulkhead: "Birch plywood", EngineBlock: "Cardboard",
    TrapezoidFinSet: "Balsa", EllipticalFinSet: "Balsa", FreeformFinSet: "Balsa", LaunchLug: "Cardboard", Parachute: "Ripstop nylon" };
  const isFins = (c) => /FinSet$/.test(c && c.type || "");
  const num = (v) => typeof v === "number" && isFinite(v);
  const S = (v) => String(v);

  // ---------------------------------------------------------------- units (as the Build tab shows them)
  const UNITS = { in: { len: "in", per: 25.4, dec: 2 }, mm: { len: "mm", per: 1, dec: 1 }, cm: { len: "cm", per: 10, dec: 2 }, m: { len: "m", per: 1000, dec: 3 } };
  function unitNow(opts) {
    const want = opts && opts.units;
    if (want && UNITS[want]) return UNITS[want];
    try { const u = root.builder && root.builder.wood && root.builder.wood.unit && root.builder.wood.unit(); if (u && UNITS[u.len]) return UNITS[u.len]; } catch (e) { /* no builder */ }
    try { const s = root.localStorage && root.localStorage.getItem("athens-units"); if (s && UNITS[s]) return UNITS[s]; } catch (e) { /* no storage */ }
    return UNITS.in;
  }
  const fmt = (n, d) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: 0 });

  // A measurement list that skips anything unknown, so no "NaN", "undefined" or "null" reaches the page.
  function Meas(U) {
    const list = [];
    const push = (label, value, unit, extra) => {
      if (value == null || value === "" || /NaN|undefined|null|Infinity/.test(S(value))) return;
      list.push({ label, value: S(value), unit: unit || "", text: !unit ? S(value) : unit === "°" ? `${value}°` : `${value} ${unit}`, ...(extra || {}) });
    };
    return {
      list,
      len(label, mm, dec) {
        if (!num(mm)) return;
        const v = mm / U.per;
        const d = dec ?? (Math.abs(v) < (U.len === "mm" ? 10 : 1) && v !== 0 ? U.dec + 1 : U.dec);
        push(label, fmt(v, d), U.len, { mm: Math.round(mm * 100) / 100 });
      },
      dia(label, r) { if (num(r) && r > 0) this.len(label, 2 * r); },
      g(label, g) { if (num(g)) push(label, fmt(g, g < 10 ? 1 : 0), "g"); },
      n(label, v, unit, d) { if (num(v)) push(label, fmt(v, d ?? 1), unit); },
      t(label, v) { if (v != null && S(v).trim() !== "") push(label, S(v).trim(), ""); },
    };
  }

  // ---------------------------------------------------------------- reading the spec
  const cloneJSON = (o) => JSON.parse(JSON.stringify(o));
  function placeX(c, parent, prevEnd) {
    const m = c.axial_method || (parent ? "TOP" : "AFTER"), off = num(c.axial_offset_mm) ? c.axial_offset_mm : 0;
    if (!parent) return m === "ABSOLUTE" ? off : prevEnd + (m === "AFTER" ? off : 0);
    const L = c.length_mm || 0, px = parent.x_mm || 0, pl = parent.length_mm || 0;
    switch (m) {
      case "BOTTOM": return px + pl - L + off;
      case "MIDDLE": return px + (pl - L) / 2 + off;
      case "ABSOLUTE": return off;
      default: return px + off;
    }
  }
  // -> { comps (laid out, with x_mm), motors, byId }
  function read(spec) {
    if (!spec) return { comps: [], motors: [], byId: {} };
    let comps = Array.isArray(spec) ? spec : Array.isArray(spec.components) ? spec.components : [];
    comps = comps.filter(c => c && typeof c === "object" && c.type);
    let motors = Array.isArray(spec.motors) ? spec.motors : [];
    if (comps.some(c => !num(c.x_mm))) {
      const RB = root.RocketBuilder;
      let done = false;
      if (RB && RB.analyze) {
        try {
          const v = RB.analyze({ components: cloneJSON(comps).map(c => ({ ...c, id: S(c.id), parent: c.parent == null ? null : S(c.parent) })),
            motor: spec.motor || null, delay_s: spec.delay_s, liftoff_mass_g: spec.liftoff_mass_g });
          comps = v.components; if (!motors.length) motors = v.motors; done = true;
        } catch (e) { done = false; }
      }
      if (!done) {
        comps = cloneJSON(comps);
        const ids = Object.fromEntries(comps.map(c => [S(c.id), c]));
        let cursor = 0;
        for (const c of comps) {
          const p = c.parent == null ? null : ids[S(c.parent)];
          c.x_mm = placeX(c, p, cursor);
          if (!p) cursor = c.x_mm + (c.length_mm || 0);
        }
      }
    }
    const byId = Object.fromEntries(comps.map(c => [S(c.id), c]));
    return { comps, motors, byId };
  }
  const parentOf = (R, c) => c && c.parent != null ? R.byId[S(c.parent)] || null : null;
  function stageOf(R, c) { let p = c, guard = 0; while (p && p.parent != null && guard++ < 50) p = parentOf(R, p) || null; return p; }
  function insideCoupler(R, c) { let p = parentOf(R, c), guard = 0; while (p && guard++ < 50) { if (p.type === "TubeCoupler") return p; p = parentOf(R, p); } return null; }
  function inMount(R, c) { let p = parentOf(R, c), guard = 0; while (p && guard++ < 50) { if (p.type === "InnerTube" && p.motor_mount) return p; p = parentOf(R, p); } return null; }

  // What a weight (MassComponent) is, from its name.
  function massRole(c) {
    const n = (c.name || c.label || "").toLowerCase();
    if (/ballast|nose weight|nose mass/.test(n)) return "ballast";
    if (/protector|cradle|egg (foam|holder|sleeve|case|casing)|foam/.test(n)) return "protector";
    if (/egg/.test(n)) return "egg";
    if (/altimeter|avionic|flight computer|battery|tracker|gps/.test(n)) return "altimeter";
    if (/wadding|nomex|blanket|chute protector|deployment bag/.test(n)) return "wadding";
    if (/swivel|quick ?link|eye ?bolt|u-?bolt|screw eye/.test(n)) return "hardware";
    return "weight";
  }

  // The tube that carries the motor (or the fins, or the last tube): everything else is upper body.
  function boosterOf(R) {
    const tubes = R.comps.filter(c => c.type === "BodyTube" && c.parent == null);
    const mount = R.comps.find(c => c.type === "InnerTube" && c.motor_mount);
    const fins = R.comps.find(isFins);
    return (mount && stageOf(R, mount)) || (fins && stageOf(R, fins)) || tubes[tubes.length - 1] || null;
  }

  function sectionFor(R, c, booster) {
    const t = c.type, stage = stageOf(R, c);
    const behindBooster = (x) => booster && num(x) && num(booster.x_mm) && x >= booster.x_mm + (booster.length_mm || 0) - 0.5;
    if (t === "NoseCone") return c.flipped ? "tail" : "nose";
    if (t === "BodyTube" && c.parent == null) return c === booster ? "booster" : behindBooster(c.x_mm) ? "tail" : "upper";
    if (t === "Transition" && c.parent == null) return behindBooster(c.x_mm) ? "tail" : "upper";
    if (isFins(c) || t === "FinTabs") return "fins";
    if (t === "RailButton" || t === "LaunchLug") return "launch";
    if (t === "Parachute" || t === "Streamer" || t === "ShockCord") return "recovery";
    if (t === "Motor" || t === "CenteringRing" || t === "EngineBlock") return "motor";
    if (t === "InnerTube") return c.motor_mount || (stage && stage === booster) ? "motor" : "payload";
    if (inMount(R, c)) return "motor";
    if (t === "TubeCoupler" || insideCoupler(R, c)) return "avionics";
    if (stage && stage.type === "NoseCone" && !stage.flipped) return "nose";
    if (t === "MassComponent") {
      const role = massRole(c);
      if (role === "wadding" || role === "hardware") return "recovery";
      if (role === "ballast") return stage && stage === booster ? "booster" : "nose";
      if (stage && stage === booster && role === "weight") return "booster";
      return "payload";
    }
    if (t === "Bulkhead") return stage && stage === booster ? "booster" : stage && stage.type === "BodyTube" ? "upper" : "other";
    if (stage && stage !== c) return stage === booster ? "booster" : stage.type === "NoseCone" ? "nose" : "upper";
    return "other";
  }

  // Pieces that are physically there but are part of another part in the data.
  function derivedOf(R, c) {
    const out = [], x = num(c.x_mm) ? c.x_mm : 0, L = c.length_mm || 0;
    const mk = (type, suffix, name, xs, len, extra) => out.push({ id: `${c.id}:${suffix}`, type, name, derived: true, of: c.id, x_mm: xs, length_mm: len, ...extra });
    if (c.type === "NoseCone") {
      const end = c.flipped ? "fore" : "aft", sl = c[end + "_shoulder_length_mm"], sr = c[end + "_shoulder_radius_mm"];
      if (num(sl) && sl > 0 && num(sr) && sr > 0)
        mk("NoseShoulder", "shoulder", `${c.name || "Nose cone"}: shoulder`, c.flipped ? x - sl : x + L, sl,
          { radius_mm: sr, thickness_mm: c[end + "_shoulder_thickness_mm"], filled: c.filled, material: c.material });
      if (c.print3d && c.print3d.kind === "nose")
        mk("WeightBayCap", "cap", `${c.name || "Nose cone"}: weight bay cap`, x + L * 0.55, Math.min(15, L * 0.1), { material: c.material });
    }
    if (c.type === "Transition") for (const [end, xs] of [["fore", (sl) => x - sl], ["aft", () => x + L]]) {
      const sl = c[end + "_shoulder_length_mm"], sr = c[end + "_shoulder_radius_mm"];
      if (num(sl) && sl > 0 && num(sr) && sr > 0)
        mk("TransitionShoulder", end + "-shoulder", `${c.name || "Transition"}: ${end === "fore" ? "front" : "back"} shoulder`, xs(sl), sl,
          { radius_mm: sr, thickness_mm: c[end + "_shoulder_thickness_mm"], end, material: c.material });
    }
    if (isFins(c) && num(c.tab_height_mm) && c.tab_height_mm > 0 && num(c.tab_length_mm) && c.tab_length_mm > 0) {
      const rootLen = c.root_chord_mm || L, off = c.tab_offset_mm || 0, m = c.tab_offset_method || "TOP";
      const tx = m === "MIDDLE" ? x + (rootLen - c.tab_length_mm) / 2 + off : m === "BOTTOM" ? x + rootLen - c.tab_length_mm + off : x + off;
      mk("FinTabs", "tabs", `${c.name || "Fins"}: tabs`, tx, c.tab_length_mm,
        { tab_height_mm: c.tab_height_mm, tab_length_mm: c.tab_length_mm, fin_count: c.fin_count, thickness_mm: c.thickness_mm, material: c.material });
    }
    return out;
  }
  function motorParts(R) {
    return R.motors.filter(m => m && (num(m.x_mm) || num(m.length_mm))).map((m, i) => ({
      id: i ? `motor-${i}` : "motor", type: "Motor", name: m.designation ? `Motor: ${m.designation}` : "Motor", derived: true, of: m.mount_id != null ? S(m.mount_id) : null,
      x_mm: m.x_mm, length_mm: m.length_mm, diameter_mm: m.diameter_mm, launch_mass_g: m.launch_mass_g, total_impulse_ns: m.total_impulse_ns,
      delay_s: m.delay_s, designation: m.designation, fits: m.fits }));
  }

  // All entries with their section, unsorted.
  function entries(spec) {
    const R = read(spec);
    if (!R.comps.length) return { R, list: [] };
    const booster = boosterOf(R);
    const list = [];
    for (const c of R.comps) {
      const sec = sectionFor(R, c, booster);
      list.push({ part: c, section: sec });
      // a piece of another part sits in its owner's section (fin tabs in the fin can)
      for (const d of derivedOf(R, c)) list.push({ part: d, section: d.type === "FinTabs" ? "fins" : sec });
    }
    for (const m of motorParts(R)) list.push({ part: m, section: "motor" });
    return { R, list, booster };
  }
  function labelsFor(present) {
    const lab = {};
    for (const id of Object.keys(SECTIONS)) lab[id] = SECTIONS[id].label;
    if (!present.has("upper")) lab.booster = "Body tube";
    if (!present.has("booster")) lab.upper = "Body tube";
    return lab;
  }
  function grouped(spec) {
    const { list, R } = entries(spec);
    const by = {};
    for (const e of list) (by[e.section] = by[e.section] || []).push(e);
    const start = (e) => num(e.part.x_mm) ? e.part.x_mm : 0;
    const end = (e) => start(e) + (num(e.part.length_mm) ? e.part.length_mm : 0);
    // a part inside a tube never comes before that tube: what is in the upper body follows the upper body tube
    const key = (e) => {
      const own = e.part.derived && e.part.of != null ? R.byId[S(e.part.of)] : e.part;
      const st = own && own.parent != null ? stageOf(R, own) : null;
      return st && num(st.x_mm) ? Math.max(start(e), st.x_mm + 0.01) : start(e);
    };
    const secs = Object.keys(by).map(id => ({ id, from: Math.min(...by[id].map(start)), to: Math.max(...by[id].map(end)), key: Math.min(...by[id].map(key)), items: by[id] }));
    // nose to tail by where each section starts; launch hardware (outside, along the whole rocket) last
    secs.sort((a, b) => (a.id === "launch") - (b.id === "launch") || a.key - b.key || SECTIONS[a.id].rank - SECTIONS[b.id].rank);
    for (const s of secs) s.items.sort((a, b) => start(a) - start(b) || (KIND_RANK[a.part.type] ?? 30) - (KIND_RANK[b.part.type] ?? 30) || S(a.part.id).localeCompare(S(b.part.id)));
    return { secs, labels: labelsFor(new Set(secs.map(s => s.id))) };
  }

  function order(spec) {
    try {
      const { secs, labels } = grouped(spec);
      const out = [];
      for (const s of secs) for (const e of s.items) {
        const p = e.part, x = num(p.x_mm) ? p.x_mm : 0;
        out.push({ part: p, id: S(p.id), section: s.id, sectionLabel: labels[s.id], step: out.length + 1,
          derived: !!p.derived, of: p.derived ? (p.of == null ? null : S(p.of)) : null, x_mm: round1(x), end_mm: round1(x + (num(p.length_mm) ? p.length_mm : 0)) });
      }
      return out;
    } catch (e) { return []; }
  }
  function sections(spec) {
    try {
      const { secs, labels } = grouped(spec);
      return secs.map(s => ({ id: s.id, label: labels[s.id], from_mm: round1(s.from), to_mm: round1(s.to), partIds: s.items.map(e => S(e.part.id)) }));
    } catch (e) { return []; }
  }
  const round1 = (v) => Math.round(v * 10) / 10;

  // ---------------------------------------------------------------- help text
  const GUIDE = {
    cut: "Weigh and cut", slots: "Mark the tube and cut the fin slots", mount: "Build the motor mount", mountIn: "Glue the motor mount in",
    rails: "Fit the rail buttons", nose: "Nose and payload", recovery: "Recovery", balance: "Weigh and balance check", field: "Launch day: At the field",
  };
  const HELP = {
    NoseCone: {
      what: "Cuts through the air at the front and holds the front end of the recovery harness. It is the part that pops off at ejection so the parachute can come out.",
      how: ["Check that the shoulder slides into the body tube snugly: firm enough not to fall out, loose enough to pop off.",
        "If it is loose, add a turn of masking tape to the shoulder; if it is tight, sand the shoulder lightly.",
        "Fit any nose weight inside before the last check of the balance point.",
        "Tie or clip the shock cord to the nose (screw eye or the printed loop).",
        "Do not glue the nose cone to the tube."],
      mistakes: ["Gluing the nose on: the parachute can't come out and the rocket crashes.", "A shoulder so tight that the ejection charge can't push it off.", "A nose so loose it falls off on the rail or in flight."],
      tips: ["Weigh it and type the real weight in on the Build tab: the nose has a big effect on the balance point."],
      guide: GUIDE.nose },
    NoseShoulder: {
      what: "The narrow part at the back of the nose cone that slides inside the body tube and keeps the nose centred.",
      how: ["Slide it into the tube without glue.", "Sand it if it binds, or add a turn of tape if it rattles.", "Twist the nose as you push it in to check it goes all the way."],
      mistakes: ["Sanding too much at once: go slowly and keep checking the fit.", "Gluing it in: this joint must come apart at ejection."],
      tips: ["It is part of the nose cone, not a separate piece to buy."], guide: GUIDE.nose },
    WeightBayCap: {
      what: "The printed cap that closes the weight bay inside a 3D-printed nose cone, so the nose weight can't move.",
      how: ["Pour in the nose weight (lead shot or steel BBs).", "Put tissue on top so nothing rattles.", "Screw the cap in firmly.", "Weigh the nose with its weight and update the Build tab."],
      mistakes: ["Loose weight that shifts in flight and moves the balance point.", "Forgetting to weigh the nose after adding the weight."],
      tips: ["Its size comes from the 3D print tab, printed with the nose."], guide: GUIDE.nose },
    BodyTube: {
      what: "The main tube of the rocket: everything else is glued to it or goes inside it.",
      how: ["Mark the length on a longer tube and cut it with a sharp knife, turning the tube against the blade in a cutting guide.",
        "Sand the cut end flat and square with a sanding block.",
        "Draw the fin lines and the rail line along it before you glue anything to it.",
        "Weigh it and type the real weight in on the Build tab."],
      mistakes: ["A crooked cut end: the nose or transition won't sit straight.", "Crushing the tube while cutting: use a fresh blade and many light passes."],
      tips: ["ARC 2027 needs a BT-80 (66 mm) tube at least 12 in long, and the rocket at least 650 mm long."],
      guide: GUIDE.cut },
    Transition: {
      what: "Joins two body tubes of different sizes with a smooth cone so the air flows from one to the other.",
      how: ["Check both shoulders fit their tubes snugly.", "Glue it into the tube that should stay attached, with a thin ring of glue on the shoulder.",
        "Leave the joint that opens for the parachute unglued.", "Wipe off glue that squeezes out before it sets."],
      mistakes: ["Gluing the joint the parachute needs to come out through.", "A transition set at an angle: twist it as you push it in so it seats fully."],
      tips: ["You can print one on the 3D print tab."], guide: GUIDE.nose },
    TransitionShoulder: {
      what: "The narrow end of the transition that slides inside a body tube.",
      how: ["Dry-fit it in its tube.", "Sand it if it binds, add tape if it is loose.", "Glue it only if this is a joint that stays closed."],
      mistakes: ["Gluing the shoulder on the joint that has to open at ejection."], tips: ["It is part of the transition, not a separate piece."], guide: GUIDE.nose },
    InnerTube: {
      what: "The motor mount: a small tube inside the body that holds the motor straight and takes its push.",
      how: ["Cut it to length and sand the ends square.", "Fit the motor block or motor hook at the front so the motor can't slide forward.",
        "Tie the Kevlar shock cord round it before it goes in.", "Glue the centering rings at their marks, square to the tube.",
        "Dry-fit it in the body tube, then glue it in with slow epoxy."],
      mistakes: ["No motor stop: the motor shoots forward through the rocket.", "Rings glued crooked, so the motor points off to one side.", "Forgetting the shock cord before the mount is glued in."],
      tips: ["The 3D print tab has a ring gluing jig that holds the rings square."], guide: GUIDE.mount },
    PayloadTube: {
      what: "A small inner tube that holds part of the payload (for example the altimeter) in place inside the body.",
      how: ["Cut it to length and sand the ends square.", "Check what it holds slides in and out easily.", "Glue it in at its mark or hold it with foam so it can't move."],
      mistakes: ["Blocking the path the parachute needs to come out.", "Leaving it loose so it shifts the balance point in flight."],
      tips: [], guide: GUIDE.nose },
    TubeCoupler: {
      what: "A short tube that joins two body tubes from the inside; with bulkheads at each end it becomes a sealed bay for the altimeter.",
      how: ["Mark the middle of the coupler.", "Glue half of it into one body tube with a ring of glue.", "Fit bulkheads at the ends if it is an altimeter bay.",
        "Leave the other half unglued if this joint has to open, and check it slides apart easily."],
      mistakes: ["A coupler so tight the joint can't open at ejection.", "Gluing the wrong half in, so the bay can't be opened."],
      tips: ["Drill 3 to 4 small vent holes (about 1/16 in) next to the altimeter so it can read the air pressure."], guide: GUIDE.nose },
    CenteringRing: {
      what: "A flat ring that holds the motor mount in the middle of the body tube.",
      how: ["Cut it from the Wood tab files or buy one that fits; check it slides onto the mount and into the tube.",
        "Mark its position on the motor mount.", "Glue it on square to the mount with slow epoxy and a fillet on both sides.",
        "Glue the back ring after the fins are on so you can reach the tab joints."],
      mistakes: ["Rings glued at an angle.", "Gluing the back ring too early, so you can't reach the fin tabs.", "A ring that's too tight and dents the tube."],
      tips: ["The ring gluing jig on the 3D print tab holds rings square while the glue sets."], guide: GUIDE.mount },
    Bulkhead: {
      what: "A solid disc that closes a tube or bay: it protects the payload from ejection gas and can carry a screw eye for the shock cord.",
      how: ["Cut it from the Wood tab files or buy one to fit.", "Fit a screw eye or U-bolt first if the shock cord ties to it.",
        "Glue it in at its mark with slow epoxy and a fillet all round.", "Check it is flat and square in the tube."],
      mistakes: ["Gaps round the edge that let hot gas through.", "Forgetting the screw eye before gluing it in."],
      tips: [], guide: GUIDE.nose },
    EngineBlock: {
      what: "A ring glued inside the front of the motor mount that stops the motor sliding forward when it fires.",
      how: ["Mark how far in it goes (the motor length from the back).", "Spread glue inside the mount just behind the mark.",
        "Push the block in to the mark with a dowel or an old motor casing, in one smooth push.", "Let it set before anything else."],
      mistakes: ["Stopping halfway when pushing it in: the glue grabs and it sticks in the wrong place.", "Putting it where the motor can't go all the way in."],
      tips: ["A motor hook does the same job and also stops the motor falling out."], guide: GUIDE.mount },
    Fins: {
      what: "Keep the rocket flying straight, like the feathers on an arrow, by moving the centre of pressure behind the balance point.",
      how: ["Cut the fins from the Wood tab files with the grain along the leading edge.",
        "Sand the leading and trailing edges round (not the root) and keep all fins the same.",
        "Glue each fin on its line (through its slot onto the motor mount if it has a tab) with slow epoxy.",
        "Hold them with fin alignment guides front and back while the epoxy sets.",
        "Run a smooth epoxy fillet along both sides of every fin root."],
      mistakes: ["Fins not straight or not evenly spaced: the rocket spins or veers.", "Grain running across the fin, so it snaps.", "No fillets: fins break off on landing."],
      tips: ["The fin-line marking ring and fin alignment guide on the 3D print tab make this much easier."], guide: null },
    FinTabs: {
      what: "The part of each fin that goes through a slot in the body tube and glues onto the motor mount. This is what makes the fins strong.",
      how: ["Mark the fin lines with the marking ring.", "Cut one slot per fin line at the position shown, a little narrower than marked.",
        "Widen with sandpaper until the tab slides in.", "Glue the tab to the motor mount with slow epoxy, then add fillets inside from the back."],
      mistakes: ["Cutting the slots too wide, so fins wobble.", "Slots not on the fin lines, so fins end up crooked."],
      tips: ["The builder sizes the tabs to fit between the centering rings."], guide: GUIDE.slots },
    RailButton: {
      what: "Slides in the launch rail and guides the rocket straight for the first moment of flight.",
      how: ["Mark the rail line (the wide slot on the marking ring).", "Put each button on that line at its distance from the back of the tube.",
        "Fix it with a screw into a block or with epoxy.", "Slide the rocket on a rail or a straight edge to check it moves freely."],
      mistakes: ["Buttons not on the same straight line: the rocket binds on the rail.", "Buttons that pull out because they were only glued to the thin tube skin."],
      tips: ["The buttons fit a 1010 rail."], guide: GUIDE.rails },
    LaunchLug: {
      what: "A small straw-like tube that slides over a launch rod to guide the rocket at liftoff.",
      how: ["Draw a straight line along the tube.", "Glue the lug on the line, parallel to the tube.", "Add a small fillet each side.", "Check it slides freely on the rod."],
      mistakes: ["A lug that is not parallel to the rocket.", "Glue inside the lug that catches on the rod."], tips: [], guide: GUIDE.rails },
    Parachute: {
      what: "Slows the rocket so it lands without damage and the eggs survive. Its size sets how long the flight lasts (37 to 40 s for ARC 2027).",
      how: ["Check the lines are tied firmly and not tangled.", "Clip it to the shock cord with a quick link and a swivel, about a third of the way from the nose.",
        "Fold it neatly: lines down the middle, then roll loosely.", "Put wadding or a Nomex protector between it and the motor.",
        "Check it slides out of the tube without force."],
      mistakes: ["Packing it too tight, so it doesn't open.", "No protection from the hot ejection gas: the chute melts.", "Changing the chute size without simulating again: it changes the flight time."],
      tips: ["ARC 2027 recovery needs one or more parachutes with every part tethered."], guide: GUIDE.recovery },
    Streamer: {
      what: "A long strip that flutters to slow the rocket a little. It slows the rocket much less than a parachute.",
      how: ["Attach it to the shock cord with a quick link.", "Roll it loosely.", "Protect it from the ejection gas with wadding."],
      mistakes: ["Relying on a streamer for an egg-lofting rocket: ARC 2027 needs a parachute."], tips: [], guide: GUIDE.recovery },
    ShockCord: {
      what: "The strong cord that ties the nose, the body and the parachute together so nothing falls off at ejection.",
      how: ["Use Kevlar for the first 12 in (30 cm) at the motor end, where it gets hot.", "Anchor it to the motor mount (tied round it) or a screw eye before the mount goes in.",
        "Tie the other end to the nose cone.", "Clip the parachute on about a third of the way from the nose.", "Make it 2 to 3 times as long as the rocket."],
      mistakes: ["Anchoring it after the mount is glued in, when you can't reach.", "A cord too short, so the nose snaps back into the body.", "Weak knots: use a bowline or a figure-eight."],
      tips: [], guide: GUIDE.recovery },
    Motor: {
      what: "Pushes the rocket up, then its delay charge fires to push the nose off and deploy the parachute.",
      how: ["Set the delay with the delay tool before loading, if it is adjustable.", "Slide it into the motor mount until it touches the motor block.",
        "Retain it with a motor hook, a screw-on retainer or tape.", "Insert the igniter last, at the pad."],
      mistakes: ["No retention: the motor is pushed out at ejection and the chute doesn't come out.", "The wrong delay, so the chute opens too early or too late."],
      tips: ["Only ARC-approved motors, 80 N·s or less. An adult handles motor purchases."], guide: GUIDE.field },
  };
  const MASS_HELP = {
    egg: { what: "One of the two raw large eggs the ARC 2027 rocket carries. They have to come back unbroken for the flight to count.",
      how: ["Weigh the egg (55 to 63 g) and type the real weight in.", "Put it in its protector.", "Pack it so it can't move inside the bay.", "Check it after every flight for cracks."],
      mistakes: ["Eggs that can move: they crack on the ejection jolt.", "Using a different egg weight from the one simulated."], tips: ["Bring spares to the launch."], guide: GUIDE.nose },
    protector: { what: "Padding around the eggs (foam cradle, sleeve or printed holder) so they survive liftoff, ejection and landing.",
      how: ["Fit the eggs in it snugly.", "Check it slides into the body tube.", "Pack it so it can't slide in the tube.", "Weigh it and type the weight in."],
      mistakes: ["Too loose: the eggs rattle and crack.", "Too tight in the tube, so it can't come out to check the eggs."], tips: [], guide: GUIDE.nose },
    altimeter: { what: "Measures how high the rocket flew. ARC needs one on board; its reading is the height that counts.",
      how: ["Charge or fit a fresh battery.", "Put it in a sealed bay or with the eggs, held so it can't move.", "Drill 3 to 4 small vent holes (about 1/16 in) in the tube next to it.",
        "Turn it on just before the rocket goes on the rail."],
      mistakes: ["No vent holes: it can't read the air pressure.", "Putting it where the ejection gas hits it.", "Forgetting to turn it on."], tips: [], guide: GUIDE.nose },
    ballast: { what: "Nose weight: moves the balance point forward so the rocket is stable, and tunes how high it flies.",
      how: ["Weigh out the amount shown.", "Fix it inside the nose: lead shot in epoxy, clay pressed in firmly, or in the printed weight bay.",
        "Weigh the nose again and update the Build tab.", "Check the balance point on the CG stand."],
      mistakes: ["Loose weight that moves in flight.", "Adding weight without simulating again: the height changes."], tips: ["The Data tab suggests how much to change it after each flight."], guide: GUIDE.nose },
    wadding: { what: "Protects the parachute from the hot ejection gas.",
      how: ["Put it in after the motor end, before the parachute.", "Pack it loosely.", "Use new wadding every flight, or check the Nomex protector."],
      mistakes: ["Forgetting it: the chute melts."], tips: [], guide: GUIDE.recovery },
    hardware: { what: "Recovery hardware that joins the shock cord, chute and rocket.",
      how: ["Check it is rated for the load.", "Close quick links fully.", "Check it before each flight."],
      mistakes: ["A quick link left open."], tips: [], guide: GUIDE.recovery },
    weight: { what: "A weight in the design. It may stand for a real part (an egg, the altimeter, glue) or be weight added to tune the flight.",
      how: ["Find out what it stands for and rename it on the Build tab (for example Large egg or Altimeter).", "Weigh the real thing and type the weight in.",
        "Fix it where the design puts it so it can't move."],
      mistakes: ["Leaving it unnamed, so the app can't tell what it is.", "A weight that moves in flight and shifts the balance point."], tips: [], guide: GUIDE.balance },
  };
  const GENERIC = { what: "A part of the rocket.", how: ["Check its size against the measurements here.", "Weigh it and type the real weight in on the Build tab.", "Fit it where the design puts it."],
    mistakes: ["Fitting it without checking the weight: the predictions get worse."], tips: [], guide: GUIDE.cut };

  // ---------------------------------------------------------------- describe
  function describe(part, spec, opts) {
    const U = unitNow(opts);
    let R = { comps: [], motors: [], byId: {} }, list = [], booster = null;
    try { ({ R, list, booster } = entries(spec)); } catch (e) { /* bad spec: describe the part alone */ }
    const id = part == null ? null : typeof part === "object" ? S(part.id) : S(part);
    const hit = list.find(e => S(e.part.id) === id);
    const c = hit ? hit.part : (part && typeof part === "object" ? part : { id, type: "Unknown" });
    let section = hit ? hit.section : "other";
    if (!hit) { try { const own = c.of != null && R.byId[S(c.of)]; section = c.type === "Motor" ? "motor" : c.type === "FinTabs" ? "fins" : sectionFor(R, own || c, booster); } catch (e) { section = "other"; } }
    const present = new Set(list.map(e => e.section));
    const sectionLabel = labelsFor(present)[section] || SECTIONS.other.label;
    const M = Meas(U), t = c.type || "Unknown";
    const tube = parentOf(R, c) || (c.of != null ? R.byId[S(c.of)] : null);
    const mat = c.material || DEFAULT_MATERIAL[t] || null;
    const fromAft = () => {
      const p = parentOf(R, c);
      if (!p || !num(p.x_mm) || !num(p.length_mm) || !num(c.x_mm)) return null;
      return p.x_mm + p.length_mm - (c.x_mm + (c.length_mm || 0));
    };
    const pos = () => { M.len("From nose tip", c.x_mm); const d = fromAft(); if (d != null && c.parent != null) M.len(`From back of ${parentOf(R, c).name || "its tube"}`, d); };
    const weight = (g, label) => { if (num(g)) M.g(label || (c.weighed || c.mass_measured ? "Weight (weighed)" : "Weight (estimated)"), g); };
    let help = HELP[t], note = null, kindLabel = TYPE[t] || (t === "Unknown" ? "Part" : t.replace(/([a-z])([A-Z])/g, "$1 $2"));

    switch (t) {
      case "NoseCone":
        M.t("Shape", SHAPE[c.shape] || c.shape);
        M.len("Length", c.length_mm); M.dia("Base diameter", c.flipped ? c.fore_radius_mm : c.aft_radius_mm);
        if (c.filled) M.t("Wall", "solid"); else M.len("Wall", c.thickness_mm, 2);
        { const e = c.flipped ? "fore" : "aft"; M.len("Shoulder length", c[e + "_shoulder_length_mm"]); M.dia("Shoulder diameter", c[e + "_shoulder_radius_mm"]); }
        pos(); weight(c.mass_g); M.t("Material", mat); if (c.print3d) M.t("Made by", "3D printing");
        if (c.flipped) { kindLabel = "Tail cone"; help = { ...help, what: "A nose cone turned round at the back of the rocket: it smooths the air leaving the tail and cuts drag.",
          how: ["Check its shoulder fits the tube.", "Leave room for the motor to come out the back.", "Glue it on with a ring of glue on the shoulder."],
          mistakes: ["Blocking the motor's exhaust.", "Making the rocket too long to fit the motor."] }; }
        break;
      case "NoseShoulder": case "TransitionShoulder":
        M.len("Length", c.length_mm); M.dia("Diameter", c.radius_mm);
        if (!c.filled && num(c.thickness_mm) && c.thickness_mm < c.radius_mm) M.len("Wall", c.thickness_mm, 2);
        M.len("From nose tip", c.x_mm); M.t("Material", mat);
        note = "Part of the " + (tube ? tube.name || TYPE[tube.type] : "part in front of it") + ", shown on its own so you can see the fit.";
        break;
      case "WeightBayCap":
        M.len("Fits nose", tube ? tube.length_mm : null); M.t("Material", mat);
        note = "Printed with the nose cone on the 3D print tab; its weight is counted in the nose.";
        break;
      case "BodyTube": {
        const od = 2 * c.outer_radius_mm, size = num(od) ? (Object.entries(TUBES).find(([, d]) => Math.abs(d - od) < 0.6) || [null])[0] : null;
        if (size) M.t("Size", size);
        M.len("Length", c.length_mm); M.dia("Outside diameter", c.outer_radius_mm);
        if (num(c.thickness_mm)) { M.dia("Inside diameter", c.outer_radius_mm - c.thickness_mm); M.len("Wall", c.thickness_mm, 2); }
        M.len("From nose tip", c.x_mm); weight(c.mass_g); M.t("Material", mat);
        if (section === "booster") help = { ...help, what: "The tube that holds the motor mount and the fins, and usually the parachute. It takes the motor's push." };
        break; }
      case "Transition":
        M.t("Shape", SHAPE[c.shape] || c.shape); M.len("Length", c.length_mm);
        M.dia("Front diameter", c.fore_radius_mm); M.dia("Back diameter", c.aft_radius_mm);
        M.len("Front shoulder", c.fore_shoulder_length_mm > 0 ? c.fore_shoulder_length_mm : null); M.len("Back shoulder", c.aft_shoulder_length_mm > 0 ? c.aft_shoulder_length_mm : null);
        if (c.filled) M.t("Wall", "solid"); else M.len("Wall", c.thickness_mm, 2);
        M.len("From nose tip", c.x_mm); weight(c.mass_g); M.t("Material", mat); if (c.print3d) M.t("Made by", "3D printing");
        break;
      case "InnerTube": case "TubeCoupler": case "EngineBlock": case "CenteringRing": case "Bulkhead": {
        const ring = t === "CenteringRing" || t === "Bulkhead" || t === "EngineBlock";
        if (!ring) M.len("Length", c.length_mm);
        M.dia(t === "Bulkhead" ? "Diameter" : "Outside diameter", c.outer_radius_mm);
        if (t !== "Bulkhead") M.dia("Inside diameter", c.inner_radius_mm);
        if (ring) M.len("Thickness", c.length_mm, 2);
        else if (num(c.outer_radius_mm) && num(c.inner_radius_mm)) M.len("Wall", c.outer_radius_mm - c.inner_radius_mm, 2);
        if (t === "InnerTube" && c.motor_mount) {
          const m = R.motors[0]; if (m && num(m.diameter_mm)) M.n("Motor diameter", m.diameter_mm, "mm", 0);
          if (num(c.motor_overhang_mm) && c.motor_overhang_mm !== 0) M.len("Motor sticks out", c.motor_overhang_mm);
        }
        pos(); weight(c.mass_g); M.t("Material", mat);
        if (t === "InnerTube" && !c.motor_mount) { help = HELP.PayloadTube; kindLabel = "Inner tube"; }
        if (t === "InnerTube" && c.motor_mount) kindLabel = "Motor mount tube";
        if (t === "Bulkhead" && section === "booster") help = { ...help, guide: GUIDE.mount };
        break; }
      case "TrapezoidFinSet": case "EllipticalFinSet": case "FreeformFinSet": {
        let s = null;
        try { const RB = root.RocketBuilder; if (RB && RB.finShape && (t !== "FreeformFinSet" || Array.isArray(c.points_mm))) s = RB.finShape(c); } catch (e) { s = null; }
        s = s || { root: c.root_chord_mm, tip: c.tip_chord_mm, span: c.span_mm, sweep: c.sweep_mm };
        M.n("Fins", c.fin_count, "", 0);
        if (num(c.fin_count) && c.fin_count > 0) M.n("Spacing", 360 / c.fin_count, "°", 0);
        M.len("Root (along the tube)", s.root);
        if (t === "TrapezoidFinSet") { M.len("Tip", s.tip); M.len("Sweep", s.sweep); }
        M.len("Height (span)", s.span); M.len("Thickness", c.thickness_mm, 2);
        if (num(c.tab_height_mm) && c.tab_height_mm > 0) { M.len("Tab length", c.tab_length_mm); M.len("Tab height", c.tab_height_mm); }
        pos(); weight(c.mass_g, (c.weighed || c.mass_measured ? "Weight, whole set (weighed)" : "Weight, whole set (estimated)")); M.t("Material", mat);
        help = { ...HELP.Fins, guide: `Glue on the ${c.name || "fins"}` };
        break; }
      case "FinTabs":
        M.n("Tabs", c.fin_count, "", 0); M.len("Tab length (slot length)", c.tab_length_mm); M.len("Tab height", c.tab_height_mm);
        if (num(c.thickness_mm)) M.len("Slot width", c.thickness_mm + 0.3, 2);
        M.len("From nose tip", c.x_mm);
        if (tube) { const bt = parentOf(R, tube); if (bt && num(bt.x_mm) && num(bt.length_mm) && num(c.x_mm)) M.len(`Slot ends from back of ${bt.name || "tube"}`, bt.x_mm + bt.length_mm - (c.x_mm + c.length_mm)); }
        note = "Part of each fin: it goes through a slot in the tube and glues to the motor mount.";
        break;
      case "RailButton":
        M.dia("Diameter", num(c.outer_diameter_mm) ? c.outer_diameter_mm / 2 : null); M.len("Height", c.height_mm);
        if (num(c.standoff_mm) && c.standoff_mm > 0) M.len("Standoff", c.standoff_mm);
        M.n("Angle round the tube", c.angle_deg, "°", 0); pos(); weight(c.mass_g); M.t("Material", mat);
        break;
      case "LaunchLug":
        M.len("Length", c.length_mm); M.dia("Outside diameter", c.outer_radius_mm);
        if (num(c.thickness_mm)) M.dia("Inside diameter", c.outer_radius_mm - c.thickness_mm);
        M.n("Angle round the tube", c.angle_deg, "°", 0); pos(); weight(c.mass_g); M.t("Material", mat);
        break;
      case "Parachute":
        M.len("Canopy diameter", c.canopy_diameter_mm, 1); M.n("Lines", c.line_count, "", 0); M.len("Line length", c.line_length_mm);
        M.n("Drag coefficient", c.cd, "", 2); M.len("Packed length", c.length_mm); pos(); weight(c.mass_g, "Weight"); M.t("Material", mat);
        break;
      case "Streamer":
        M.len("Streamer length", c.strip_length_mm ?? c.streamer_length_mm); M.len("Streamer width", c.strip_width_mm ?? c.streamer_width_mm);
        M.len("Packed length", c.length_mm); pos(); weight(c.mass_g, "Weight"); M.t("Material", mat);
        break;
      case "ShockCord":
        M.len("Cord length", c.cord_length_mm, 1); M.len("Packed length", c.length_mm); pos(); weight(c.mass_g, "Weight"); M.t("Material", mat);
        break;
      case "MassComponent": {
        const role = massRole(c);
        help = MASS_HELP[role];
        kindLabel = { egg: "Egg", protector: "Egg protector", altimeter: "Altimeter", ballast: "Nose weight", wadding: "Recovery wadding", hardware: "Recovery hardware", weight: "Weight" }[role];
        weight(c.mass_g, "Weight"); M.len("Length", c.length_mm); M.dia("Diameter", c.radius_mm); pos();
        if (role === "weight") note = "This weight has no name that says what it is. Rename it on the Build tab.";
        break; }
      case "Motor":
        M.t("Motor", c.designation); M.n("Diameter", c.diameter_mm, "mm", 0); M.len("Length", c.length_mm);
        M.n("Total impulse", c.total_impulse_ns, "N·s", 1); M.n("Delay", c.delay_s, "s", 0); M.g("Weight loaded", c.launch_mass_g); M.len("From nose tip", c.x_mm);
        if (c.fits === false) note = "This motor is wider than the motor mount: pick another motor or mount.";
        else note = "Bought for each flight, not built. Shown so you can see where it sits.";
        break;
      default:
        help = GENERIC;
        M.len("Length", c.length_mm); M.dia("Diameter", c.outer_radius_mm ?? c.radius_mm); pos(); weight(c.mass_g, "Weight"); M.t("Material", mat);
    }
    if (!M.list.length) M.t("Type", kindLabel);
    help = help || GENERIC;
    const name = (c.name || c.label || kindLabel || "Part").toString();
    return {
      id, kind: t, kindLabel, name, section, sectionLabel, derived: !!c.derived, note,
      measurements: M.list,
      help: { what: help.what, how: help.how.slice(0, 6), mistakes: help.mistakes.slice(0, 3), tips: (help.tips || []).slice() },
      guide: { label: help.guide || GUIDE.cut, tab: "guide" },
    };
  }

  root.ExplodeInfo = { order, sections, describe, SECTIONS: Object.fromEntries(Object.entries(SECTIONS).map(([k, v]) => [k, v.label])) };
  if (typeof module !== "undefined" && module.exports) module.exports = root.ExplodeInfo;
})(typeof window !== "undefined" ? window : globalThis);
