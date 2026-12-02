// Print tab: rocket parts worth 3D printing (a nose cone with a screw-in ballast bay, transitions,
// fin alignment guides), why each one helps this rocket, options that change the rocket straight
// away, and STL files ready for the slicer (millimetres, already standing the way they print).
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const RB = window.RocketBuilder, G = window.Print3D;
  const SVGNS = "http://www.w3.org/2000/svg";
  const W = () => window.builder.wood;
  const r1 = (v) => Math.round(v * 10) / 10;
  const FILAMENT = { PLA: 1.24, PETG: 1.27, ABS: 1.05 };
  const SHOT = { lead: 6.7, steel: 4.6 };                   // g/cm³ packed: lead shot, steel BBs
  const FIT = 0.15;                                         // shoulder slip fit, mm under the tube's inside radius
  const BED = 250;
  const CALS = [2, 2.5, 3];
  const isFins = (c) => /FinSet$/.test(c.type);

  const prefs = { material: "PLA", noseKey: null, wall: 1.2 };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem("athens-print") || "{}")); } catch {}
  const savePrefs = () => { try { localStorage.setItem("athens-print", JSON.stringify(prefs)); } catch {} };
  const dens = () => FILAMENT[prefs.material] || 1.24;
  const grams = (tris) => G.volumeOf(tris) / 1000 * dens();

  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const button = (label, cls, onClick) => { const b = h("button", cls, label); b.type = "button"; b.addEventListener("click", onClick); return b; };
  function svg(name, attrs, parent) {
    const e = document.createElementNS(SVGNS, name);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (parent) parent.append(e);
    return e;
  }
  const L = (mm, d) => W().len(mm, d);
  const fmt = (n, d) => W().fmt(n, d);
  const g1 = (g) => `${fmt(g, 0)} g`;
  const signed = (g) => `${g >= 0 ? "+" : "−"}${fmt(Math.abs(g), 0)} g`;
  const card = (title, sub) => { const c = h("section", "card panel-pad wood print"); c.append(h("h2", "", title)); if (sub) c.append(h("p", "note", sub)); return c; };
  function facts(list) { const dl = h("dl", "wfacts"); for (const [k, v, cls] of list) dl.append(h("div", cls || "", h("dt", "", k), h("dd", "", v))); return dl; }
  function opt(label, why, action, cls) {
    const li = h("li", "wopt" + (cls ? " " + cls : ""));
    const t = h("div", "", h("strong", "", label));
    if (why) t.append(h("span", "why", why));
    li.append(t);
    if (action) li.append(action);
    return li;
  }
  const whyBox = (...ps) => { const b = h("div", "why-box"); b.append(h("strong", "", "Why print it")); for (const p of ps) if (p) b.append(h("p", "", p)); return b; };
  const commit = (fn, id) => W().commit(fn, id);
  function save(name, data, type = "model/stl") {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const a = h("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const fileName = (s) => s.replace(/[^\w\- .()]+/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

  // ---------------------------------------------------------------- section sketch
  // Half section at angle 0 mirrored to a full section; part standing as it prints (bed at the bottom).
  function sectionSketch(section, dims) {
    const pts = section.map(v => [v.axis ? 0 : (typeof v.r === "function" ? v.r(0) : v.r), v.z]);
    const R = Math.max(...pts.map(p => p[0])), H = Math.max(...pts.map(p => p[1]));
    const pad = Math.max(R, H) * 0.16, fs = Math.max(R, H) * 0.055;
    const s = svg("svg", { class: "sketch", viewBox: `${-R - 1.4 * pad} ${-pad * 0.4} ${2 * R + 3 * pad} ${H + 1.9 * pad}`, role: "img" });
    const Y = (z) => H - z;
    const path = (sign) => "M" + pts.map(([r, z]) => `${(sign * r).toFixed(2)},${Y(z).toFixed(2)}`).join("L") + "Z";
    svg("path", { d: path(1) + path(-1), fill: "var(--print)", stroke: "var(--fg)", "stroke-width": fs * 0.07, "fill-rule": "evenodd", "stroke-linejoin": "round" }, s);
    svg("line", { x1: 0, y1: -pad * 0.3, x2: 0, y2: H + pad * 0.3, stroke: "var(--muted)", "stroke-width": fs * 0.05, "stroke-dasharray": `${fs * 0.6} ${fs * 0.3} ${fs * 0.1} ${fs * 0.3}` }, s);
    svg("line", { x1: -R - pad * 0.5, y1: H, x2: R + pad * 0.5, y2: H, stroke: "var(--muted)", "stroke-width": fs * 0.12 }, s);
    const t = svg("text", { x: R + pad * 0.1, y: H + fs * 1.2, "font-size": fs * 0.8, fill: "var(--muted)" }, s); t.textContent = "print bed";
    const dim = (x1, y1, x2, y2, label, vertical) => {
      svg("line", { x1, y1, x2, y2, stroke: "var(--accent)", "stroke-width": fs * 0.07 }, s);
      for (const [x, y] of [[x1, y1], [x2, y2]]) svg("line", vertical ? { x1: x - fs * 0.35, y1: y, x2: x + fs * 0.35, y2: y } : { x1: x, y1: y - fs * 0.35, x2: x, y2: y + fs * 0.35 },
        s).setAttribute("style", `stroke:var(--accent);stroke-width:${fs * 0.07}`);
      const tx = svg("text", { "font-size": fs, fill: "var(--fg)", "text-anchor": "middle" }, s);
      if (vertical) { tx.setAttribute("transform", `translate(${x1 + fs * 1.1},${(y1 + y2) / 2}) rotate(-90)`); }
      else { tx.setAttribute("x", (x1 + x2) / 2); tx.setAttribute("y", y1 - fs * 0.45); }
      tx.textContent = label;
    };
    dim(-R, H + pad * 0.95, R, H + pad * 0.95, `⌀ ${L(2 * R)}`);
    dim(R + pad * 0.55, Y(H), R + pad * 0.55, Y(0), L(H), true);
    for (const [ra, za, rb, zb, label] of dims || []) dim(ra, Y(za), rb, Y(zb), label, true);
    const wrap = h("div", "sketch-wrap small"); wrap.append(s); return wrap;
  }
  function guideSketch(outline, info) {
    const R = info.diameter / 2, pad = R * 0.12, fs = R * 0.07;
    const s = svg("svg", { class: "sketch", viewBox: `${-R - pad} ${-R - pad * 2} ${2 * R + 2 * pad} ${2 * R + 3 * pad}`, role: "img" });
    const ring = (i) => "M" + outline.map(o => `${(o[i] * Math.cos(o[0])).toFixed(2)},${(-o[i] * Math.sin(o[0])).toFixed(2)}`).join("L") + "Z";
    svg("path", { d: ring(2) + ring(1), fill: "var(--print)", stroke: "var(--fg)", "stroke-width": fs * 0.08, "fill-rule": "evenodd" }, s);
    const t = svg("text", { x: 0, y: -R - pad * 0.7, "font-size": fs, "text-anchor": "middle", fill: "var(--fg)" }, s);
    t.textContent = `⌀ ${L(info.diameter)} · ${L(info.height)} thick`;
    const wrap = h("div", "sketch-wrap small"); wrap.append(s); return wrap;
  }

  // ---------------------------------------------------------------- rocket context
  const view = () => W().view();
  const vc = (id) => view().components.find(c => c.id === id);
  function stageAfter(c) {
    const comps = view().components.filter(x => x.parent == null);
    const i = comps.findIndex(x => x.id === c.id);
    return i >= 0 ? comps[i + 1] : null;
  }
  function stageBefore(c) {
    const comps = view().components.filter(x => x.parent == null);
    const i = comps.findIndex(x => x.id === c.id);
    return i > 0 ? comps[i - 1] : null;
  }
  const innerR = (t) => t && t.type === "BodyTube" ? t.outer_radius_mm - t.thickness_mm : null;
  const ballastIn = (nose) => W().parts().filter(p => p.type === "MassComponent" && p.parent === nose.id && /ballast/i.test(p.name || ""));
  const ballastG = (nose) => ballastIn(nose).reduce((a, p) => a + (p.mass_g || 0), 0);

  // ---------------------------------------------------------------- nose cone
  // Options: the same outline as the nose on the rocket (the foam nose's shape, printed with a bay),
  // and tangent ogives of 2, 2.5 and 3 calibers.
  const SHAPE_NAME = { OGIVE: "ogive", ELLIPSOID: "elliptical", CONICAL: "conical", PARABOLIC: "parabolic", POWER: "power-series", HAACK: "Haack" };
  function origOf(nose) {
    const o = nose.print3d && nose.print3d.orig;
    return o || { name: nose.name, shape: nose.shape, shape_param: nose.shape_param, length_mm: nose.length_mm, mass_g: (vc(nose.id) || nose).mass_g };
  }
  function noseChoices(nose) {
    const o = origOf(nose);
    return [{ key: "same", label: `Same shape as ${o.name}`, shape: o.shape, param: o.shape_param, length: o.length_mm },
      ...CALS.map(c => ({ key: String(c), label: `${c}-caliber ogive`, shape: "OGIVE", param: 1, length: null, cal: c }))];
  }
  function noseOpts(nose, ch) {
    const tube = stageAfter(nose), R = nose.aft_radius_mm || (tube && tube.outer_radius_mm) || 33.02;
    const shoulderR = (innerR(tube) || R - 0.6) - FIT;
    const length = ch.length || r1(ch.cal * 2 * R);
    const shape = { shape: ch.shape, shape_param: ch.param, length_mm: length, fore_radius_mm: 0, aft_radius_mm: R };
    return { R, length, shoulderR, shoulderLen: 30, wall: prefs.wall, shape };
  }
  const cache = new Map();
  function noseModel(nose, ch) {
    const o = noseOpts(nose, ch), key = JSON.stringify(o) + prefs.material;
    if (!cache.has(key)) {
      const n = G.nose({ ...o, profile: (x) => RB.profileRadius(o.shape, x) }), cap = G.bayCap();
      cache.set(key, { o, n, cap, mass: grams(n.tris), capMass: grams(cap.tris) });
    }
    return cache.get(key);
  }
  // Put the printed nose on a part list (the live one through commit, or a trial copy).
  function applyNose(list, noseId, m, ch, orig) {
    const p = list.find(x => x.id === noseId), prevMass = p.mass_g || 0;
    Object.assign(p, { type: "NoseCone", name: `Printed ${ch.key === "same" ? (SHAPE_NAME[ch.shape] || "") : ch.cal + "-caliber ogive"} nose (${prefs.material}, weight bay)`.replace("  ", " "),
      shape: ch.shape, shape_param: ch.param, length_mm: m.o.length, fore_radius_mm: 0, aft_radius_mm: m.o.R, auto_radius: false, filled: false, thickness_mm: m.o.wall,
      aft_shoulder_length_mm: m.o.shoulderLen, aft_shoulder_radius_mm: r1(m.o.shoulderR * 100) / 100, aft_shoulder_thickness_mm: m.o.wall, aft_shoulder_capped: false,
      material: prefs.material, mass_g: r1(m.mass + m.capMass), weighed: true, mass_measured: false, print3d: { kind: "nose", key: ch.key, wall: m.o.wall, orig } });
    // ballast goes in the bay, packed from its forward end back toward the cap; the printed nose's extra
    // weight replaces ballast gram for gram (as much as there is), so the rocket weighs what it did
    const bayR = m.n.info.bayR, top = m.n.info.bayTopFromTip;
    let extra = Math.max(0, m.mass + m.capMass - prevMass);
    for (const b of list.filter(x => x.type === "MassComponent" && x.parent === noseId && /ballast/i.test(x.name || ""))) {
      const take = Math.min(b.mass_g || 0, extra); b.mass_g = r1((b.mass_g || 0) - take); extra -= take;
      const len = Math.max(5, (b.mass_g || 0) / SHOT.lead / (Math.PI * bayR * bayR / 1000));
      Object.assign(b, { axial_method: "TOP", axial_offset_mm: r1(top), length_mm: r1(len), radius_mm: bayR });
    }
  }
  function noseCard(nose) {
    const printed = nose.print3d && nose.print3d.kind === "nose";
    const orig = origOf(nose), ball = ballastG(nose);
    const choices = noseChoices(nose);
    const trials = choices.map(ch => {
      const m = noseModel(nose, ch);
      const v = W().trial(t => applyNose(t, nose.id, m, ch, orig));
      return { ch, m, v, extra: m.mass + m.capMass - orig.mass_g };
    });
    // suggest the lightest that keeps the rocket stable (drag barely differs at ARC speeds; weight does)
    const ok = trials.filter(t => (t.v.summary.stability_cal ?? 0) >= 1 && t.v.summary.mass_with_motor_g <= 650);
    const best = (ok.length ? ok : trials).slice().sort((a, b) => a.extra - b.extra)[0];
    const showKey = printed ? nose.print3d.key : (choices.some(c => c.key === prefs.noseKey) ? prefs.noseKey : best.ch.key);
    const T = trials.find(t => t.ch.key === showKey) || best, m = T.m;
    const out = card(printed ? "Printed nose cone with weight bay (on the rocket)" : "Nose cone with a weight bay",
      `${T.ch.label} · ${L(m.o.length)} long + ${L(m.o.shoulderLen)} shoulder · ${prefs.material}, ${m.o.wall} mm walls · prints tip up, no supports`);
    const bayMl = Math.PI * m.n.info.bayR ** 2 * m.n.info.bayLen / 1000 + Math.PI * m.cap.info.cavityR ** 2 * m.cap.info.cavityLen / 1000;
    const zTop = m.o.shoulderLen + m.o.length - m.n.info.bayTopFromTip;
    out.append(sectionSketch(m.n.section, [[-m.o.R - 8, zTop, -m.o.R - 8, m.n.info.mouthZ, `bay ${L(m.n.info.bayLen)}`]]));
    out.append(facts([
      ["Printed nose + cap", `${g1(m.mass)} + ${g1(m.capMass)}`],
      [printed ? "Rocket stability" : "Stability with it", `${fmt(T.v.summary.stability_cal, 2)} cal`, T.v.summary.stability_cal < 1 ? "bad" : ""],
      [printed ? "Liftoff mass" : "Liftoff with it", `${g1(T.v.summary.mass_with_motor_g)}`, T.v.summary.mass_with_motor_g > 650 ? "bad" : ""],
      ["Weight bay holds", `${fmt(bayMl, 0)} mL: ${fmt(bayMl * SHOT.lead, 0)} g lead shot, ${fmt(bayMl * SHOT.steel, 0)} g steel BBs`],
    ]));
    // why: honest about weight, which is what decides apogee here
    const net = Math.max(0, T.extra - ball);      // grams the rocket gains after taking out ballast
    out.append(whyBox(
      `It gives the nose a bay for nose weight: fill it with lead shot or steel BBs, pack tissue on top so nothing rattles, and screw in the hex cap. You can change the weight at the field without glue or tape, and it can't come loose in flight. The bay starts ${L(m.n.info.bayTopFromTip)} behind the tip, at the base of the cone and well ahead of the CG.`,
      `Weight is what matters, more than shape. In OpenRocket, at ARC speeds (about Mach 0.3), a pointed ogive changes apogee by only about 1 ft against the foam nose at the same weight, while every extra gram costs about 1 ft. So the best printed nose is the lightest one, ${best.ch.key === "same" ? `the same shape as your ${orig.name}` : `the ${best.ch.label}`} (${g1(best.m.mass + best.m.capMass)} with cap), for this rocket.`,
      T.extra <= 0.5 ? `This one is no heavier than ${orig.name}.` :
        ball >= T.extra ? `It is ${g1(T.extra)} heavier than ${orig.name}, but this rocket carries ${g1(ball)} of ballast: Use takes ${g1(T.extra)} of it out, so the rocket weighs the same as now, you lose no apogee, and the rest of the ballast goes in the bay.`
        : ball > 0 ? `It is ${g1(T.extra)} heavier than ${orig.name}. Use takes out all ${g1(ball)} of ballast and the rocket is still ${g1(net)} heavier: roughly ${fmt(net, 0)} ft less apogee, so use a stronger motor or the lightest option, then Simulate.`
        : `It is ${g1(T.extra)} heavier than ${orig.name} and this rocket carries no ballast to take out, so expect roughly ${fmt(T.extra, 0)} ft less apogee. Worth it if you want adjustable nose weight (with a stronger motor, or a design the Auto tab tunes with ballast); otherwise keep the foam nose.`,
      T.v.summary.mass_with_motor_g > 650 ? `With it the rocket is over 650 g: use 0.8 mm walls or a lighter option, or take out ballast.` : null,
    ));
    // options
    const list = h("ul", "wopts");
    for (const t of trials) {
      const s = t.v.summary, on = printed && t.ch.key === nose.print3d.key && Math.abs(nose.thickness_mm - prefs.wall) < 0.05;
      const isBest = t === best;
      const note = t.ch.key === "same" ? "Same outside as yours, so the same drag; the lightest print." : t.ch.cal === 2 ? "Pointed; a little heavier." : t.ch.cal === 3 ? "Longest and heaviest; no real drag gain at ARC speeds." : "Classic look; heavier than the same-shape print.";
      list.append(opt(`${t.ch.label}${isBest && !printed ? " ★ suggested" : ""}${on ? " (on the rocket)" : ""}`,
        `${L(t.m.o.length)} long · ${g1(t.m.mass + t.m.capMass)} with cap (${signed(t.extra)}) · ${fmt(s.stability_cal, 2)} cal · liftoff ${g1(s.mass_with_motor_g)}${t.m.o.length + t.m.o.shoulderLen > BED - 10 ? " · tall: check it fits your printer" : ""}. ${note}`,
        on ? null : button("Use", isBest ? "btn primary" : "btn", () => { prefs.noseKey = t.ch.key; savePrefs(); commit(() => applyNose(W().parts(), nose.id, t.m, t.ch, orig), nose.id); }),
        isBest ? "best" : ""));
    }
    list.append(opt(prefs.wall > 1 ? "Lighter: 0.8 mm walls" : "Tougher: 1.2 mm walls",
      prefs.wall > 1 ? "Two perimeters instead of three: about a third lighter (so about that much more apogee), still fine under a parachute, but the tip dents more easily on hard ground."
        : "Three perimeters: about half again heavier, survives hard landings and handling better.",
      button(prefs.wall > 1 ? "Use 0.8 mm" : "Use 1.2 mm", "btn plain", () => {
        prefs.wall = prefs.wall > 1 ? 0.8 : 1.2; savePrefs();
        if (printed) { const ch = choices.find(c => c.key === nose.print3d.key) || choices[0]; const mm = noseModel(nose, ch); commit(() => applyNose(W().parts(), nose.id, mm, ch, orig), nose.id); } else render();
      })));
    out.append(h("h3", "", "Options"), h("p", "note", "Each nose is checked on this rocket as it is. Use puts it on the rocket straight away (Undo on the Build tab brings yours back); then Simulate for the apogee."), list);
    out.append(printNotes([
      `Nose: tip up, shoulder on the bed, no supports, brim 5 mm. ${prefs.wall > 1 ? "3" : "2"} walls (${prefs.wall} mm), 0.2 mm layers, 15% infill (only the tip and bulkhead use it).`,
      "Cap: hex head on the bed, no supports, 0.2 mm layers or finer so the thread is clean.",
      `Sand the shoulder until it slides into the tube snugly; tape it if it's loose. The thread is ${fmt(m.n.info.pitch, 0)} mm pitch, right-handed: turn the cap clockwise to close. The cap's head sits inside the shoulder.`,
    ]));
    const tag = T.ch.key === "same" ? "same shape" : `${T.ch.cal} cal`;
    const dl = h("div", "actions");
    dl.append(button("Download nose STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - nose cone ${tag} ${prefs.material}.stl`), G.stl(m.n.tris, "nose cone"))),
      button("Download cap STL", "btn", () => save(fileName(`${window.builder.rocketName()} - weight bay cap.stl`), G.stl(m.cap.tris, "weight bay cap"))));
    out.append(dl);
    return { el: out, files: () => [{ name: `nose cone ${tag}.stl`, data: G.stl(m.n.tris, "nose cone") }, { name: "weight bay cap.stl", data: G.stl(m.cap.tris, "weight bay cap") }] };
  }

  // ---------------------------------------------------------------- transitions
  function transOpts(c) {
    const before = stageBefore(c), after = stageAfter(c);
    const fs = c.fore_shoulder_length_mm > 0 ? ((innerR(before) || c.fore_shoulder_radius_mm) - FIT) : 0;
    const as = c.aft_shoulder_length_mm > 0 ? ((innerR(after) || c.aft_shoulder_radius_mm) - FIT) : 0;
    // cap the end that faces the motor when the next tube holds the parachute or the motor mount (the joint that separates)
    const comps = view().components;
    const sep = after && comps.some(x => x.parent === after.id && (x.type === "Parachute" || x.motor_mount));
    return { foreR: c.fore_radius_mm, aftR: c.aft_radius_mm, length: c.length_mm, foreShoulderR: fs, foreShoulderLen: c.fore_shoulder_length_mm || 0,
      aftShoulderR: as, aftShoulderLen: c.aft_shoulder_length_mm || 0, wall: prefs.wall, capFore: false, capAft: !!sep,
      rAt: (x) => RB.profileRadius(c, x) };
  }
  function transCard(c) {
    const o = transOpts(c), t = G.transition(o), mass = grams(t.tris), cur = vc(c.id);
    const printed = c.print3d && c.print3d.kind === "transition";
    const up = c.aft_radius_mm > c.fore_radius_mm;
    const twin = view().components.filter(x => x.type === "Transition").length > 1;
    const out = card(printed ? `${c.name} (printed, on the rocket)` : `Transition: ${c.name}`,
      `${L(2 * o.foreR)} to ${L(2 * o.aftR)}, ${L(o.length)} long with ${L(o.foreShoulderLen)} and ${L(o.aftShoulderLen)} shoulders · hollow ${prefs.material}, ${o.wall} mm walls` +
      (o.capAft ? " · closed at the back with a screw-eye boss" : " · open"));
    out.append(sectionSketch(t.section, []));
    const diff = mass - (cur ? cur.mass_g : c.mass_g);
    out.append(facts([
      ["Printed", g1(mass)],
      [printed ? "On the rocket" : "Yours now", g1(cur ? cur.mass_g : c.mass_g)],
      ["Difference", signed(printed ? 0 : diff), !printed && diff < -1 ? "good" : ""],
      ["Prints", `${t.info.upsideDown ? "back end" : "front end"} down, no supports`],
    ]));
    out.append(whyBox(
      up && twin ? `This design needs a second transition turned the other way (BT-70 back up to BT-80). You have one BT-80 to BT-70 transition; printing this one is the quickest way to get the second, and it matches the tubes exactly.` : null,
      !printed && diff < -1 ? `Hollow ${prefs.material} with ${o.wall} mm walls is ${g1(-diff)} lighter than the transition on the rocket now. Lighter here means less ballast to take out at the nose or a little more apogee.` :
        !printed && !(up && twin) ? `Printed hollow it weighs ${g1(mass)}, ${signed(diff)} against yours. Keep yours unless it's damaged or you want shoulders that fit these tubes exactly.` : null,
      o.capAft ? `The back is closed so ejection gas can't reach the eggs, with a boss and pilot hole for a #10 screw eye to tie the shock cord to. Epoxy the eye in.` :
        `It's open at both ends, so ejection gas passes through; it doesn't need a cap here because the parachute isn't behind it.`,
    ));
    const list = h("ul", "wopts");
    if (!printed) list.append(opt("Use the printed transition", `Sets this part to the printed weight (${g1(mass)}) on the rocket.`,
      button("Use", diff < -1 || (up && twin) ? "btn primary" : "btn", () => commit(() => { Object.assign(W().byId(c.id), { mass_g: r1(mass), weighed: true, mass_measured: false, filled: false,
        thickness_mm: o.wall, material: prefs.material, print3d: { kind: "transition", wall: o.wall } }); }, c.id)), diff < -1 || (up && twin) ? "best" : ""));
    out.append(h("h3", "", "Options"), list);
    out.append(printNotes([`${t.info.upsideDown ? "Back" : "Front"} end on the bed${o.capAft ? " (the closed end, so there's nothing to bridge)" : ""}, no supports. ${prefs.wall > 1 ? "3" : "2"} walls, 0.2 mm layers, 15% infill.`,
      "Sand the shoulders until they slide into the tubes snugly; glue the one that stays (the end that doesn't separate)."]));
    const name = `transition ${L(2 * o.foreR)} to ${L(2 * o.aftR)}`.replace(/[^\w .-]/g, "");
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - ${name}.stl`), G.stl(t.tris, "transition")))));
    return { el: out, files: () => [{ name: `${name} (${c.id}).stl`, data: G.stl(t.tris, "transition") }] };
  }

  // ---------------------------------------------------------------- fin alignment guide
  function guideCard(f) {
    const tube = vc(f.parent), cur = vc(f.id);
    if (!tube || tube.type !== "BodyTube") return null;
    const span = (cur && cur.span_mm) || f.span_mm || Math.max(...RB.finPoints(f).map(p => p[1]));
    const o = { tubeR: tube.outer_radius_mm, count: f.fin_count, finThick: f.thickness_mm, span, rotation: 0 };
    const gd = G.finGuide(o), mass = grams(gd.tris);
    const fits = gd.info.diameter <= BED - 10;
    const out = card(`Fin alignment guide: ${f.name}`, `${f.fin_count} slots, ${fmt(360 / f.fin_count, 0)}° apart, for ${L(f.thickness_mm, 2)} fins on the ${tube.name} · ${g1(mass)} · prints flat`);
    out.append(guideSketch(gd.outline, gd.info));
    out.append(facts([["Across", L(gd.info.diameter)], ["Bore", `${L(gd.info.bore)} (tube ${L(2 * tube.outer_radius_mm)})`], ["Slot", L(gd.info.slot)],
      ["Fits a 250 mm bed", fits ? "yes" : "no: print the fins' half at a time", fits ? "good" : "bad"]]));
    out.append(whyBox(
      `Fins glued a degree or two off make the rocket spin and weathercock, which costs apogee and makes the flight harder to predict. This guide holds every fin exactly ${fmt(360 / f.fin_count, 0)}° from the next and square to the tube while the glue sets, with the tabs in their slots.`,
      `Print two. Slide one over the tube near the front of the fin roots and one near the back, push the fins in through the slots, glue, and slide the guides off when it's dry. Keep them for repairs.`,
    ));
    out.append(printNotes(["Flat on the bed, no supports, 0.2 mm layers, 3 walls, 20% infill.",
      `The slots are ${L(gd.info.slot, 2)} wide for ${L(f.thickness_mm, 2)} fins: if your balsa is thicker, sand the slot or reprint after changing the thickness on the Build or Wood tab.`]));
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - fin guide ${f.fin_count} fins.stl`), G.stl(gd.tris, "fin guide")))));
    return { el: out, files: () => [{ name: `fin guide ${f.fin_count} fins.stl`, data: G.stl(gd.tris, "fin guide") }] };
  }

  function printNotes(lines) {
    const d = h("details", "more"); d.append(h("summary", "", "How to print and fit it"));
    const ul = h("ul", "choice"); for (const l of lines) ul.append(h("li", "", l)); d.append(ul); return d;
  }

  // ---------------------------------------------------------------- render
  let built = [];
  function render() {
    if ($("pane-print").hidden) return;
    const b = window.builder; if (!b || !b.wood || !view()) return;
    const parts = W().parts(), scroll = window.scrollY;
    built = [];
    const nose = parts.find(p => p.type === "NoseCone" && !p.flipped);
    if (nose) built.push(noseCard(nose));
    for (const t of parts.filter(p => p.type === "Transition")) built.push(transCard(t));
    for (const f of parts.filter(isFins)) { const g = guideCard(f); if (g) built.push(g); }
    const cards = built.map(x => x.el);
    if (!cards.length) cards.push(h("div", "card panel-pad", h("p", "note", "Nothing to print yet. Add a nose cone, transitions or fins on the Build tab (or start from the team rocket).")));
    $("print-list").replaceChildren(...cards);
    $("print-all").disabled = !built.length;
    window.scrollTo(0, scroll);
  }
  addEventListener("builder-updated", () => render());
  $("print-material").value = prefs.material;
  $("print-material").addEventListener("change", () => { prefs.material = $("print-material").value; savePrefs(); cache.clear(); render(); });
  $("print-all").addEventListener("click", () => {
    const files = built.flatMap(x => x.files());
    save(fileName(`${window.builder.rocketName()} - 3D print parts.zip`), G.zip(files), "application/zip");
    $("print-saved").textContent = `Saved ${files.length} STL files in one ZIP: ${files.map(f => f.name.replace(/\.stl$/, "")).join(", ")}. Millimetres, each standing the way it prints.`;
  });
  window.print3dTest = { noseModel, render };
})();
