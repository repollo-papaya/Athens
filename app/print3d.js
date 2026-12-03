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

  // ---------------------------------------------------------------- 3D view
  // A light software renderer (no libraries): flat-shaded triangles sorted back to front. Drag to turn
  // the part; "Cut in half" removes the near half so the bay, thread and walls inside show.
  function prepMesh(tris) {
    const b = G.bounds(tris), c = b.lo.map((l, i) => (l + b.hi[i]) / 2);
    const out = tris.map(t => {
      const p = t.map(v => [v[0] - c[0], v[1] - c[1], v[2] - c[2]]);
      const u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
      return { p, n: n.map(x => x / l), cy: (p[0][1] + p[1][1] + p[2][1]) / 3 };
    });
    return { tris: out, radius: Math.hypot(...b.size) / 2 };
  }
  function cssColor(name, fallback) {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    const m = /^#([0-9a-f]{6})$/i.exec(v);
    return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : fallback;
  }
  function drawMesh(cv, mesh, yaw, pitch, cut) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W0 = cv.clientWidth || cv.width, H0 = cv.clientHeight || cv.height;
    if (cv.width !== Math.round(W0 * dpr)) { cv.width = Math.round(W0 * dpr); cv.height = Math.round(H0 * dpr); }
    const ctx = cv.getContext("2d"), w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);
    const base = cssColor("--print", [185, 215, 240]), edge = cssColor("--fg", [22, 32, 42]);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // model z is up; view: x right, z up, y into the screen
    const rot = (v) => { const x = v[0] * cy - v[1] * sy, y = v[0] * sy + v[1] * cy; return [x, y * cp - v[2] * sp, y * sp + v[2] * cp]; };
    const k = 0.46 * Math.min(w, h) / mesh.radius, ox = w / 2, oy = h / 2;
    const light = [-0.35, -0.75, 0.55], ll = Math.hypot(...light);
    const list = [];
    for (const t of mesh.tris) {
      if (cut && t.cy < 0) continue;
      const n = rot(t.n);
      if (n[1] > 0.02 && !cut) continue;                     // facing away
      const q = t.p.map(rot);
      const shade = Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / ll;
      list.push({ q, d: (q[0][1] + q[1][1] + q[2][1]) / 3, s: 0.35 + 0.65 * shade });
    }
    list.sort((a, b) => b.d - a.d);
    for (const t of list) {
      ctx.beginPath();
      ctx.moveTo(ox + k * t.q[0][0], oy - k * t.q[0][2]); ctx.lineTo(ox + k * t.q[1][0], oy - k * t.q[1][2]); ctx.lineTo(ox + k * t.q[2][0], oy - k * t.q[2][2]);
      ctx.closePath();
      const c = base.map((v, i) => Math.round(v * t.s + edge[i] * (1 - t.s) * 0.25));
      ctx.fillStyle = ctx.strokeStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.lineWidth = 0.6; ctx.fill(); ctx.stroke();
    }
  }
  function viewer(tris, label) {
    const mesh = prepMesh(tris);
    const wrap = h("div", "view3d");
    const cv = h("canvas", "view3d-canvas"); cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `3D view of the ${label}; drag to turn it`);
    const state = { yaw: -0.6, pitch: 0.35, cut: false };
    const redraw = () => drawMesh(cv, mesh, state.yaw, state.pitch, state.cut);
    let drag = null, raf = 0;
    cv.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, state.yaw, state.pitch]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return;
      state.yaw = drag[2] - (e.clientX - drag[0]) * 0.01;
      state.pitch = Math.max(-1.5, Math.min(1.5, drag[3] + (e.clientY - drag[1]) * 0.01));
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); });
    });
    const end = () => { drag = null; };
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    const cutBtn = button("Cut in half", "btn plain", () => { state.cut = !state.cut; cutBtn.textContent = state.cut ? "Show whole" : "Cut in half"; cutBtn.classList.toggle("on", state.cut); redraw(); });
    const reset = button("Reset view", "btn plain", () => { state.yaw = -0.6; state.pitch = 0.35; redraw(); });
    wrap.append(cv, h("div", "view3d-bar", h("span", "note", "Drag to turn"), cutBtn, reset));
    cv.addEventListener("redraw", () => requestAnimationFrame(redraw));
    requestAnimationFrame(redraw);
    return wrap;
  }
  function thumb(tris) {
    const cv = h("canvas", "tile-thumb"); cv.setAttribute("aria-hidden", "true");
    requestAnimationFrame(() => drawMesh(cv, prepMesh(tris), -0.6, 0.35, false));
    return cv;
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
    const prev = G.nose({ ...m.o, profile: (x) => RB.profileRadius(m.o.shape, x), preview: true }).tris;
    out.append(viewer(prev, "nose cone"));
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
    return [{ key: "nose", title: "Nose cone", sub: `${T.ch.key === "same" ? "same shape" : T.ch.cal + " cal ogive"} · ${g1(m.mass)}`, preview: prev, el: out,
               files: () => [{ name: `nose cone ${tag}.stl`, data: G.stl(m.n.tris, "nose cone") }] },
            capCard(m)];
  }
  // The weight bay's cap: its own print, shown with the nose's numbers.
  function capCard(m) {
    const cap = m.cap, prev = G.bayCap({ preview: true }).tris;
    const out = card("Weight bay cap", `Screws into the nose's weight bay · hex head ${L(cap.info.acrossFlats)} across flats · ${g1(m.capMass)} · prints head down, no supports`);
    out.append(viewer(prev, "weight bay cap"));
    out.append(sectionSketch(cap.section, []));
    out.append(facts([["Weight", g1(m.capMass)], ["Thread", `${fmt(m.n.info.pitch, 0)} mm pitch, right-handed`], ["Also holds", `${fmt(Math.PI * cap.info.cavityR ** 2 * cap.info.cavityLen / 1000, 1)} mL of weight inside`],
      ["Turn", "clockwise to close"]]));
    out.append(whyBox(`It closes the weight bay so the lead shot or BBs can't move or fall out in flight or under the parachute. It's hollow, so it holds weight too, and the head sits inside the nose's shoulder, out of the way of the eggs.`,
      `Print it with the nose: they're made to fit each other (0.4 mm clearance on the thread). If it's tight, run it in and out a few times; if it's loose, a turn of tape on the thread holds it.`));
    out.append(printNotes(["Hex head on the bed, no supports, 0.2 mm layers or finer so the thread is clean, 3 walls, 20% infill."]));
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - weight bay cap.stl`), G.stl(cap.tris, "weight bay cap")))));
    return { key: "cap", title: "Weight bay cap", sub: g1(m.capMass), preview: prev, el: out, files: () => [{ name: "weight bay cap.stl", data: G.stl(cap.tris, "weight bay cap") }] };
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
    const prev = G.transition({ ...o, preview: true }).tris;
    out.append(viewer(prev, "transition"));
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
    return { key: "trans-" + c.id, title: up ? "Transition, small to big" : "Transition, big to small", sub: `${L(2 * o.foreR)} → ${L(2 * o.aftR)} · ${g1(mass)}`, preview: prev, el: out,
      files: () => [{ name: `${name} (${c.id}).stl`, data: G.stl(t.tris, "transition") }] };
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
    const prev = G.finGuide({ ...o, preview: true }).tris;
    out.append(viewer(prev, "fin guide"));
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
    return { key: "guide-" + f.id, group: "tool", title: "Fin alignment guide", sub: `${f.fin_count} fins · ${g1(mass)}`, preview: prev, el: out,
      files: () => [{ name: `fin guide ${f.fin_count} fins.stl`, data: G.stl(gd.tris, "fin guide") }] };
  }

  // ---------------------------------------------------------------- shop tools
  // Printed helpers for building the rocket: they don't fly, so their weight doesn't matter.
  const toolCard = (title, sub) => { const c = card(title, sub); c.classList.add("tool"); return c; };
  const howTo = (title, steps) => { const b = h("div", "why-box steps"); b.append(h("strong", "", title)); const ol = h("ol", ""); for (const s of steps) ol.append(h("li", "", s)); b.append(ol); return b; };
  const size3 = (tris) => { const s = G.bounds(tris).size; return s.map(v => L(v)).join(" × "); };
  const rad = (deg) => (deg || 0) * Math.PI / 180;

  // Fin-line marking ring for the tube the fins are on.
  function markCard(f) {
    const tube = vc(f.parent);
    if (!tube || tube.type !== "BodyTube") return null;
    const rails = W().parts().filter(p => (p.type === "RailButton" || p.type === "LaunchLug") && p.parent === tube.id);
    const rail = rails[0] || W().parts().find(p => p.type === "RailButton" || p.type === "LaunchLug");
    const base = rad(f.base_rotation_deg), n = f.fin_count;
    const finAngles = Array.from({ length: n }, (_, k) => base + k * 2 * Math.PI / n);
    const o = { tubeR: tube.outer_radius_mm, finAngles, railAngle: rail ? rad(rail.angle_deg ?? 0) : null };
    const g = G.markRing(o), prev = G.markRing({ ...o, preview: true }).tris;
    const between = rail && finAngles.every(a => Math.abs(Math.cos(a - o.railAngle) - 1) > 1e-3);
    const out = toolCard(`Fin-line marking ring: ${tube.name}`, `Slides over the ${L(2 * tube.outer_radius_mm)} tube · ${n} fin slots ${fmt(360 / n, 0)}° apart${rail ? " + one wide slot for the rail buttons" : ""} · prints flat`);
    out.append(viewer(prev, "marking ring"));
    out.append(facts([["Across", L(g.info.diameter)], ["Bore", L(g.info.bore)], ["Fin slots", `${n}, 2 mm wide`], ["Rail slot", rail ? (between ? "4.4 mm wide, halfway between two fins" : "4.4 mm wide") : "none (no rail buttons on the rocket)"]]));
    out.append(whyBox(`Fins have to be glued on lines exactly ${fmt(360 / n, 0)}° apart, and the rail buttons on a line between two fins. Measuring that round a tube with a ruler is hard; this ring does it for you.`,
      rail && between ? `The wide slot is the rail-button line: it sits halfway between two fins so the rail clears them.` : null));
    out.append(howTo("How to use it", [
      "Slide the ring onto the tube near the back end.",
      "Put a sharp pencil in each slot and make a tick on the tube. The wide slot is the rail-button line.",
      "Slide the ring to the front of where the fins go and tick again.",
      "Join each pair of ticks with a straight line (the line-and-square guide below, a door frame, or a piece of aluminium angle).",
    ]));
    out.append(printNotes(["Flat on the bed, no supports, 0.2 mm layers, 3 walls, 20% infill.", "If it's tight on the tube, sand the bore lightly; it should slide with a little friction."]));
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - fin marking ring.stl`), G.stl(g.tris, "fin marking ring")))));
    return { key: "mark-" + f.id, group: "tool", title: "Fin-line marking ring", sub: `${n} fins${rail ? " + rail" : ""} · ${L(2 * tube.outer_radius_mm)} tube`, preview: prev, el: out,
      files: () => [{ name: `fin marking ring ${n} fins.stl`, data: G.stl(g.tris, "fin marking ring") }] };
  }

  // Line-and-square guide: draws the fin lines and holds each fin square while it dries.
  function lineCard(f) {
    const tube = vc(f.parent);
    if (!tube || tube.type !== "BodyTube") return null;
    const root = RB.rootOf ? RB.rootOf(f) : 100;
    const length = Math.round(Math.min(BED - 30, Math.max(120, root + 60)));
    const o = { tubeR: tube.outer_radius_mm, length };
    const g = G.lineGuide(o), prev = G.lineGuide({ ...o, preview: true }).tris;
    const out = toolCard(`Line-and-square guide: ${tube.name}`, `${L(length)} long, curved underneath to sit on the ${L(2 * tube.outer_radius_mm)} tube · one face exactly square to the tube · prints lying on that face`);
    out.append(viewer(prev, "line and square guide"));
    out.append(facts([["Length", L(length)], ["Fin root", L(root)], ["Square face", `${L(g.info.height)} tall`], ["Prints", "on its square face, no supports"]]));
    out.append(whyBox(`A fin that leans even a few degrees off square pushes the rocket into a slow roll or a curve, and that costs apogee. The flat face of this guide stands straight out from the tube's centre, so a fin pressed against it is square.`,
      `It also works as a ruler for the fin lines: its edge sits on the tube, so the pencil line stays straight and parallel to the rocket.`));
    out.append(howTo("How to use it", [
      "Mark the fin ticks with the marking ring first.",
      "Lay the guide on the tube with its square face on the ticks and draw the line along that face.",
      "Glue a fin on its line, then press the guide against the fin (square face to the fin) and tape the guide to the tube until the glue sets.",
      "The little notch at the bottom corner keeps glue off the guide. Do one fin at a time, or print one guide per fin.",
    ]));
    out.append(printNotes(["Square face on the bed (it comes out flattest there), no supports, 0.2 mm layers, 3 walls, 15% infill.", `It is ${L(length)} long: check it fits your bed diagonally if your printer is smaller than 250 mm.`]));
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - line and square guide.stl`), G.stl(g.tris, "line and square guide")))));
    return { key: "line-" + f.id, group: "tool", title: "Line-and-square guide", sub: `${L(length)} · ${L(2 * tube.outer_radius_mm)} tube`, preview: prev, el: out,
      files: () => [{ name: `line and square guide.stl`, data: G.stl(g.tris, "line and square guide") }] };
  }

  // Tube cutting guides: one collar per tube size on the rocket.
  function cutCard() {
    const tubes = W().parts().filter(p => p.type === "BodyTube" || (p.type === "InnerTube" && p.motor_mount));
    const sizes = [...new Map(tubes.map(t => [Math.round(t.outer_radius_mm * 10), t])).values()].sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
    if (!sizes.length) return null;
    const models = sizes.map(t => ({ t, g: G.cutGuide({ tubeR: t.outer_radius_mm }), p: G.cutGuide({ tubeR: t.outer_radius_mm, preview: true }).tris }));
    const out = toolCard("Tube cutting guides", `${models.length} collar${models.length === 1 ? "" : "s"}, one for each tube size on the rocket · slide on, cut along the flat end`);
    out.append(viewer(models[0].p, "tube cutting guide"));
    out.append(facts(models.map(m => [m.t.name, `bore ${L(m.g.info.bore)} · ${L(m.g.info.diameter)} across`])));
    out.append(whyBox(`Tubes cut at a slant leave gaps at the joints and make the rocket bend. The flat end of this collar is square to the tube, so a knife run round it gives a square cut every time.`));
    out.append(howTo("How to use it", [
      "Measure and mark the length on the tube.",
      "Slide the collar on with the wide band toward the part you keep, and line its flat end up with the mark.",
      "Hold the collar and run a new hobby blade round the tube against the flat end, turning the tube; go round several times lightly rather than once hard.",
      "Sand the cut end flat on sandpaper laid on a table.",
    ]));
    out.append(printNotes(["Wide band on the bed, no supports, 0.2 mm layers, 3 walls, 20% infill.", "The bore is 0.3 mm bigger than the tube so it slides; wrap a turn of tape round the tube if it's loose."]));
    out.append(h("div", "actions", ...models.map((m, i) => button(`Download ${L(2 * m.t.outer_radius_mm)} STL`, i ? "btn" : "btn primary", () => save(fileName(`${window.builder.rocketName()} - cutting guide ${L(2 * m.t.outer_radius_mm)}.stl`), G.stl(m.g.tris, "tube cutting guide"))))));
    return { key: "cut", group: "tool", title: "Tube cutting guides", sub: models.map(m => L(2 * m.t.outer_radius_mm)).join(", "), preview: models[0].p, el: out,
      files: () => models.map(m => ({ name: `cutting guide ${L(2 * m.t.outer_radius_mm).replace(/[^\w.]+/g, " ").trim()}.stl`, data: G.stl(m.g.tris, "tube cutting guide") })) };
  }

  // CG balance stand, with where the rocket should balance.
  function cgCard() {
    const s = view().summary;
    if (s.cp_mm == null || !s.length_mm) return null;
    const g = G.cgStand(), prev = g.tris;
    const D = s.reference_diameter_mm, minCg = s.cp_mm - D;      // CG must be at least 1 caliber ahead of the CP
    const out = toolCard("CG balance stand", `A narrow ridge to balance the finished rocket on · ${size3(g.tris)} · prints on its side`);
    out.append(viewer(prev, "balance stand"));
    out.append(facts([
      ["Should balance at", `${L(s.cg_mm)} from the tip`],
      ["Must balance ahead of", `${L(minCg)} from the tip`, s.cg_mm > minCg ? "bad" : ""],
      ["CP (from this app)", `${L(s.cp_mm)} from the tip`],
      ["Stability", `${fmt(s.stability_cal, 2)} cal`, s.stability_cal < 1 ? "bad" : "good"],
    ]));
    out.append(whyBox(`The balance point is the rocket's centre of gravity (CG). It has to be at least one body width (1 caliber) ahead of the centre of pressure (CP), or the rocket won't fly straight. Checking it on the real rocket catches parts that weigh more than planned.`,
      `For this design, ready to fly (motor, parachute, eggs and altimeter in), it should balance about ${L(s.cg_mm)} from the nose tip. If it balances behind ${L(minCg)}, it is unsafe: add nose weight in the weight bay until it balances ahead of that point.`));
    out.append(howTo("How to use it", [
      "Load the rocket exactly as it will fly: motor, wadding, parachute, eggs, altimeter.",
      "Lay it across the ridge and slide it until it balances level.",
      "Mark the balance point and measure from the nose tip.",
      `Compare with ${L(s.cg_mm)}. Within about ${L(6)} is fine; if it balances behind ${L(minCg)}, add nose weight before it flies.`,
    ]));
    out.append(printNotes(["On its side (the flat triangle face down), no supports, 0.2 mm layers, 3 walls, 15% infill.", "Stand it on a flat table; hold the rocket lightly so it doesn't roll off the ridge."]));
    out.append(h("div", "actions", button("Download STL", "btn primary", () => save(fileName(`${window.builder.rocketName()} - CG balance stand.stl`), G.stl(g.tris, "CG balance stand")))));
    return { key: "cg", group: "tool", title: "CG balance stand", sub: `balance at ${L(s.cg_mm)}`, preview: prev, el: out,
      files: () => [{ name: "CG balance stand.stl", data: G.stl(g.tris, "CG balance stand") }] };
  }

  function printNotes(lines) {
    const d = h("details", "more"); d.append(h("summary", "", "How to print and fit it"));
    const ul = h("ul", "choice"); for (const l of lines) ul.append(h("li", "", l)); d.append(ul); return d;
  }

  // ---------------------------------------------------------------- render
  // ---------------------------------------------------------------- render: pick a part, see it, download
  let built = [], selKey = null;
  const skip = new Set();
  try { for (const k of JSON.parse(localStorage.getItem("athens-print-skip") || "[]")) skip.add(k); } catch {}
  const saveSkip = () => { try { localStorage.setItem("athens-print-skip", JSON.stringify([...skip])); } catch {} };
  const chosen = () => built.filter(x => !skip.has(x.key));
  const GROUPS = [["part", "Rocket parts", "These fly on the rocket."], ["tool", "Tools for building", "Shop helpers: they make the rocket straight and square, and stay on the bench."]];
  function picker() {
    const wrap = h("div", "");
    for (const [g, title, note] of GROUPS) {
      const items = built.filter(x => (x.group || "part") === g);
      if (!items.length) continue;
      wrap.append(h("h3", "picker-head", title), h("p", "note", note), tiles(items));
    }
    return wrap;
  }
  function tiles(items) {
    const grid = h("div", "picker"); grid.setAttribute("role", "list");
    for (const x of items) {
      const tile = h("div", "tile" + (x.key === selKey ? " on" : "") + (skip.has(x.key) ? " off" : "")); tile.setAttribute("role", "listitem"); tile.dataset.key = x.key;
      const open = h("button", "tile-open"); open.type = "button"; open.setAttribute("aria-pressed", String(x.key === selKey));
      open.append(thumb(x.preview), h("span", "tile-name", x.title), h("span", "tile-sub", x.sub));
      open.addEventListener("click", () => { selKey = x.key; showSelected(); });
      const lab = h("label", "tile-check"), cb = h("input"); cb.type = "checkbox"; cb.checked = !skip.has(x.key);
      cb.addEventListener("change", () => { if (cb.checked) skip.delete(x.key); else skip.add(x.key); saveSkip(); tile.classList.toggle("off", !cb.checked); updateAll(); });
      lab.append(cb, " Print");
      tile.append(open, lab);
      grid.append(tile);
    }
    return grid;
  }
  function updateAll() {
    const n = chosen().length;
    $("print-all").disabled = !n;
    $("print-all").textContent = n === built.length ? `Download all ${n} parts (ZIP of STLs)` : `Download ${n} selected part${n === 1 ? "" : "s"} (ZIP of STLs)`;
  }
  function showSelected() {
    document.querySelectorAll("#print-picker .tile").forEach((t) => { const on = t.dataset.key === selKey; t.classList.toggle("on", on); t.querySelector(".tile-open").setAttribute("aria-pressed", String(on)); });
    const x = built.find(b => b.key === selKey);
    $("print-list").replaceChildren(...(x ? [x.el] : []));
    // canvases are sized on first paint; redraw now that the card is in the page
    if (x) x.el.querySelectorAll(".view3d-canvas").forEach(cv => cv.dispatchEvent(new Event("redraw")));
  }
  function render() {
    if ($("pane-print").hidden) return;
    const b = window.builder; if (!b || !b.wood || !view()) return;
    const parts = W().parts(), scroll = window.scrollY;
    built = [];
    const nose = parts.find(p => p.type === "NoseCone" && !p.flipped);
    if (nose) built.push(...noseCard(nose));
    for (const t of parts.filter(p => p.type === "Transition")) built.push(transCard(t));
    // tools for building: marking ring and line guide for each fin set, alignment guide, cutting guides, CG stand
    for (const f of parts.filter(isFins)) for (const mk of [markCard, lineCard, guideCard]) { const g = mk(f); if (g) built.push(g); }
    for (const mk of [cutCard, cgCard]) { const g = mk(); if (g) built.push(g); }
    if (!built.some(x => x.key === selKey)) selKey = built.length ? built[0].key : null;
    $("print-picker").replaceChildren(...(built.length ? [picker()] : [h("p", "note", "Nothing to print yet. Add a nose cone, transitions or fins on the Build tab (or start from the team rocket).")]));
    showSelected();
    updateAll();
    window.scrollTo(0, scroll);
  }
  addEventListener("builder-updated", () => render());
  $("print-material").value = prefs.material;
  $("print-material").addEventListener("change", () => { prefs.material = $("print-material").value; savePrefs(); cache.clear(); render(); });
  $("print-all").addEventListener("click", () => {
    const files = chosen().flatMap(x => x.files());
    if (!files.length) return;
    save(fileName(`${window.builder.rocketName()} - 3D print parts.zip`), G.zip(files), "application/zip");
    $("print-saved").textContent = `Saved ${files.length} STL file${files.length === 1 ? "" : "s"} in one ZIP: ${files.map(f => f.name.replace(/\.stl$/, "")).join(", ")}. Millimetres, each standing the way it prints.`;
  });
  window.print3dTest = { noseModel, render };
})();
