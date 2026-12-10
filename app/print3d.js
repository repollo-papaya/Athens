// Print tab: rocket parts worth 3D printing (a nose cone with a screw-in ballast bay, transitions,
// fin alignment guides) and shop tools, why each one helps this rocket, options that change the rocket
// straight away, how each part prints (layer by layer, supports, time, filament, settings), files for
// the slicer (3MF with settings, STL) and paper drawings, and a chat that changes a part from plain
// requests ("add 4 ribs", "will it hold 30 N sideways?"). Feedback is kept on the rocket's parts
// (print3d_mods, print3d_chat, print3d_notes), so it is saved with the design and undone with Undo.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const RB = window.RocketBuilder, G = window.Print3D, S = window.PrintSlice, C = window.PrintChat;
  const SVGNS = "http://www.w3.org/2000/svg";
  const W = () => window.builder.wood;
  const r1 = (v) => Math.round(v * 10) / 10;
  const FILAMENT = { PLA: 1.24, PETG: 1.27, ABS: 1.05 };
  const SHOT = { lead: 6.7, steel: 4.6 };                   // g/cm³ packed: lead shot, steel BBs
  const FIT = 0.15;                                         // shoulder slip fit, mm under the tube's inside radius
  const BED = 250;
  const CALS = [2, 2.5, 3];
  const isFins = (c) => /FinSet$/.test(c.type);
  const MODS = "print3d_mods", CHAT = "print3d_chat", NOTES = "print3d_notes";
  const SET0 = { layer: 0.2, walls: 3, infill: 0.15, brim: 0, supports: "off", lineW: 0.42 };
  const SUP_NAME = { off: "Off", buildplate: "On, touching the build plate only", everywhere: "On, everywhere" };

  const prefs = { material: "PLA", noseKey: null, wall: 1.2, slicer: "bambu" };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem("athens-print") || "{}")); } catch {}
  const savePrefs = () => { try { localStorage.setItem("athens-print", JSON.stringify(prefs)); } catch {} };
  const dens = () => FILAMENT[prefs.material] || 1.24;
  const grams = (tris) => G.volumeOf(tris) / 1000 * dens();
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  const fmtN = (n) => `${fmt(n >= 1000 ? Math.round(n / 100) * 100 : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n), 0)} N`;
  const fmtTime = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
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
  const whyBox = (...ps) => { const b = h("div", "why-box"); b.append(h("h3", "", "Why print it")); for (const p of ps) if (p) b.append(h("p", "", p)); return b; };
  const commit = (fn, id) => W().commit(fn, id);
  // a note on the parts that is saved with the design but isn't an undo step (chat replies, notes)
  const keep = (fn) => { if (W().note) W().note(fn); else fn(); };
  function save(name, data, type = "model/stl") {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const a = h("a"); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const fileName = (s) => s.replace(/[^\w\- .()]+/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));

  // ---------------------------------------------------------------- section sketch
  // Half section at angle 0 mirrored to a full section; part standing as it prints (bed at the bottom).
  function sectionSketch(section, dims) {
    const pts = section.map(v => [v.axis ? 0 : (typeof v.r === "function" ? v.r(0) : v.r), v.z]);
    const R = Math.max(...pts.map(p => p[0])), H = Math.max(...pts.map(p => p[1]));
    const pad = Math.max(R, H) * 0.16, fs = Math.max(R, H) * 0.055;
    const s = svg("svg", { class: "sketch", viewBox: `${-R - 1.4 * pad} ${-pad * 0.4} ${2 * R + 3 * pad} ${H + 1.9 * pad}`, role: "img", "aria-label": "Drawing of the part cut in half, standing as it prints" });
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
    const s = svg("svg", { class: "sketch", viewBox: `${-R - pad} ${-R - pad * 2} ${2 * R + 2 * pad} ${2 * R + 3 * pad}`, role: "img", "aria-label": "Drawing of the part from above" });
    const ring = (i) => "M" + outline.map(o => `${(o[i] * Math.cos(o[0])).toFixed(2)},${(-o[i] * Math.sin(o[0])).toFixed(2)}`).join("L") + "Z";
    svg("path", { d: ring(2) + ring(1), fill: "var(--print)", stroke: "var(--fg)", "stroke-width": fs * 0.08, "fill-rule": "evenodd" }, s);
    const t = svg("text", { x: 0, y: -R - pad * 0.7, "font-size": fs, "text-anchor": "middle", fill: "var(--fg)" }, s);
    t.textContent = `⌀ ${L(info.diameter)}, ${L(info.height)} thick`;
    const wrap = h("div", "sketch-wrap small"); wrap.append(s); return wrap;
  }
  // a flat outline (x, y in mm), for the paper drawing of the tools that are prisms
  function polySketch(poly, label) {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), pad = Math.max(x1 - x0, y1 - y0) * 0.14, fs = Math.max(x1 - x0, y1 - y0) * 0.06;
    const s = svg("svg", { class: "sketch", viewBox: `${x0 - pad} ${-y1 - pad * 1.6} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2.6 * pad}`, role: "img", "aria-label": "Outline of the part" });
    svg("path", { d: "M" + poly.map(([x, y]) => `${x.toFixed(2)},${(-y).toFixed(2)}`).join("L") + "Z", fill: "var(--print)", stroke: "var(--fg)", "stroke-width": fs * 0.07 }, s);
    const t = svg("text", { x: (x0 + x1) / 2, y: -y1 - pad * 0.5, "font-size": fs, "text-anchor": "middle", fill: "var(--fg)" }, s); t.textContent = label;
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
    return { tris: out, radius: Math.hypot(...b.size) / 2, c };
  }
  function cssColor(name, fallback) {
    const v = getComputedStyle(document.body).getPropertyValue(name).trim();
    const m = /^#([0-9a-f]{6})$/i.exec(v);
    return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : fallback;
  }
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  function sizeCanvas(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W0 = cv.clientWidth || cv.width, H0 = cv.clientHeight || cv.height;
    if (cv.width !== Math.round(W0 * dpr)) { cv.width = Math.round(W0 * dpr); cv.height = Math.round(H0 * dpr); }
    const ctx = cv.getContext("2d"); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    return ctx;
  }
  const rotator = (yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    return (v) => { const x = v[0] * cy - v[1] * sy, y = v[0] * sy + v[1] * cy; return [x, y * cp - v[2] * sp, y * sp + v[2] * cp]; }; };
  // clipZ (model z, bed at 0): draw only what has printed up to there, the rest as a faint ghost, and the
  // newest layer (loops) on top in a deeper colour.
  function drawMesh(cv, mesh, yaw, pitch, cut, clip) {
    const ctx = sizeCanvas(cv), w = cv.width, h = cv.height;
    const base = cssColor("--print", [185, 215, 240]), edge = cssColor("--fg", [22, 32, 42]);
    const rot = rotator(yaw, pitch);
    const k = 0.46 * Math.min(w, h) / mesh.radius, ox = w / 2, oy = h / 2;
    const light = [-0.35, -0.75, 0.55], ll = Math.hypot(...light);
    const zc = clip ? clip.z - mesh.c[2] : Infinity;
    const list = [], ghost = [];
    for (const t of mesh.tris) {
      if (cut && t.cy < 0) continue;
      const n = rot(t.n);
      if (n[1] > 0.02 && !cut) continue;                     // facing away
      let poly = t.p;
      if (clip) {
        const zs = poly.map(p => p[2]);
        if (Math.min(...zs) > zc) { ghost.push(poly.map(rot)); continue; }
        if (Math.max(...zs) > zc) {
          const out = [];
          for (let i = 0; i < 3; i++) {
            const a = poly[i], b = poly[(i + 1) % 3], ia = a[2] <= zc, ib = b[2] <= zc;
            if (ia) out.push(a);
            if (ia !== ib) { const f = (zc - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, zc]); }
          }
          poly = out;
        }
      }
      const q = poly.map(rot);
      const shade = Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / ll;
      list.push({ q, d: q.reduce((a, p) => a + p[1], 0) / q.length, s: 0.35 + 0.65 * shade });
    }
    const path = (q) => { ctx.beginPath(); q.forEach((p, i) => i ? ctx.lineTo(ox + k * p[0], oy - k * p[2]) : ctx.moveTo(ox + k * p[0], oy - k * p[2])); ctx.closePath(); };
    if (ghost.length) { ctx.fillStyle = rgb(edge, 0.07); for (const q of ghost) { path(q); ctx.fill(); } }
    list.sort((a, b) => b.d - a.d);
    for (const t of list) {
      path(t.q);
      const c = base.map((v, i) => Math.round(v * t.s + edge[i] * (1 - t.s) * 0.25));
      ctx.fillStyle = ctx.strokeStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.lineWidth = 0.6; ctx.fill(); ctx.stroke();
    }
    if (clip && clip.loops && clip.loops.length) {
      ctx.beginPath();
      for (const Lp of clip.loops) Lp.forEach(([x, y], i) => { const p = rot([x - mesh.c[0], y - mesh.c[1], zc]); i ? ctx.lineTo(ox + k * p[0], oy - k * p[2]) : ctx.moveTo(ox + k * p[0], oy - k * p[2]); });
      ctx.closePath();
      ctx.fillStyle = rgb(cssColor("--airframe", [31, 63, 191]), 0.85); ctx.fill("evenodd");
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
  // a small cut-in-half picture, for before and after in the chat
  function snap(tris, label) {
    const cv = h("canvas", "pchat-snap"); cv.setAttribute("role", "img"); cv.setAttribute("aria-label", label);
    const mesh = prepMesh(tris);
    const draw = () => drawMesh(cv, mesh, -0.6, 0.3, true);
    cv.addEventListener("redraw", () => requestAnimationFrame(draw));
    requestAnimationFrame(draw);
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
  const accelG = () => { const f = view() && view().flight; return (f && f.predicted && f.predicted.max_acceleration_g) || 12; };

  // ---------------------------------------------------------------- feedback kept on the parts
  // part[MODS][key]: { wall, ribs: { n, h, t }, fillet, mouth, flip, dims: {...}, set: { layer, walls, infill, supports } }
  // part[CHAT][key]: [{ who: "you" | "athens", text, at, chips?, change?: { rows, before, after, undone } }]
  // part[NOTES][key]: [{ text, at }]
  const hostPart = (id) => W().parts().find(p => p.id === id);
  const modsOf = (key, host) => { const p = hostPart(host); return clone(p && p[MODS] && p[MODS][key]); };
  const listOf = (field, key, host) => { const p = hostPart(host); return (p && p[field] && p[field][key]) || []; };
  function setMods(key, host, mods) {
    const p = hostPart(host); if (!p) return;
    const m = { ...(p[MODS] || {}) };
    if (mods && Object.keys(mods).length) m[key] = mods; else delete m[key];
    if (Object.keys(m).length) p[MODS] = m; else delete p[MODS];
  }
  function pushTo(field, key, host, entry, cap = 40) {
    const p = hostPart(host); if (!p) return;
    const all = { ...(p[field] || {}) }, list = (all[key] || []).slice();
    list.push(entry); all[key] = list.slice(-cap); p[field] = all;
  }
  function settingsOf(item, md) {
    const s = { ...SET0, ...(item.set0 || {}), ...((md && md.set) || {}) };
    s.top = Math.max(3, Math.ceil(1.0 / s.layer - 1e-9)); s.bottom = Math.max(3, Math.ceil(0.8 / s.layer - 1e-9));
    return s;
  }
  // slice the part (cached by its geometry) and estimate it for the settings
  const acache = new Map();
  function analysis(item, md) {
    const set = settingsOf(item, md), key = item.key + "|" + item.gkey(md) + "|" + set.layer;
    let a = acache.get(key);
    if (!a) {
      const tris = item.prev(md), sl = S.slice(tris, set.layer);
      a = { tris, sl, sup: S.supports(sl, prefs.material) };
      acache.set(key, a); if (acache.size > 30) acache.delete(acache.keys().next().value);
    }
    const est = S.estimate(a.sl, set, prefs.material), str = S.strength(a.sl, est, prefs.material);
    return { ...a, set, est, str, sup: S.supports(a.sl, prefs.material) };
  }
  // grams a settings change adds to the printed part (the rocket's weights are worked out printed solid)
  function setDelta(item) {
    const md = modsOf(item.key, item.host);
    if (!md.set) return 0;
    const base = { ...md }; delete base.set;
    return analysis(item, md).est.partGrams - analysis(item, base).est.partGrams;
  }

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
  function noseOpts(nose, ch, md = modsOf("nose", nose.id)) {
    const tube = stageAfter(nose), R = nose.aft_radius_mm || (tube && tube.outer_radius_mm) || 33.02;
    const shoulderR = (innerR(tube) || R - 0.6) - FIT;
    const length = ch.length || r1(ch.cal * 2 * R);
    const shape = { shape: ch.shape, shape_param: ch.param, length_mm: length, fore_radius_mm: 0, aft_radius_mm: R };
    return { R, length, shoulderR, shoulderLen: (md.dims && md.dims.shoulderLen) || 30, wall: md.wall ?? prefs.wall, shape,
      ribs: md.ribs || undefined, fillet: md.fillet || undefined, mouthZ: md.mouth ?? undefined };
  }
  const cache = new Map();
  function noseModel(nose, ch) {
    const o = noseOpts(nose, ch), mc = modsOf("cap", nose.id), key = JSON.stringify(o) + JSON.stringify(mc) + prefs.material;
    if (!cache.has(key)) {
      const n = G.nose({ ...o, profile: (x) => RB.profileRadius(o.shape, x) }), cap = G.bayCap(mc.wall ? { capWall: mc.wall } : {});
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
  // After a change from the chat, keep the printed nose on the rocket in step (inside commit).
  function syncNose(noseId) {
    const p = hostPart(noseId);
    if (!p || !p.print3d || p.print3d.kind !== "nose") return;
    const ch = noseChoices(p).find(c => c.key === p.print3d.key) || noseChoices(p)[0], m = noseModel(p, ch);
    const extra = built.filter(b => b.host === noseId && (b.key === "nose" || b.key === "cap")).reduce((a, b) => a + setDelta(b), 0);
    Object.assign(p, { mass_g: r1(m.mass + m.capMass + extra), thickness_mm: m.o.wall, aft_shoulder_length_mm: m.o.shoulderLen, aft_shoulder_thickness_mm: m.o.wall, weighed: true });
    p.print3d = { ...p.print3d, wall: m.o.wall };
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
    const md = modsOf("nose", nose.id), wallSet = md.wall != null;
    const out = card(printed ? "Printed nose cone with weight bay (on the rocket)" : "Nose cone with a weight bay",
      `${T.ch.label}, ${L(m.o.length)} long + ${L(m.o.shoulderLen)} shoulder, ${prefs.material}, ${m.o.wall} mm walls${m.o.ribs ? `, ${m.o.ribs.n} ribs` : ""}${m.o.fillet ? ", fillets" : ""}, prints tip up`);
    const bayMl = Math.PI * m.n.info.bayR ** 2 * m.n.info.bayLen / 1000 + Math.PI * m.cap.info.cavityR ** 2 * m.cap.info.cavityLen / 1000;
    const zTop = m.o.shoulderLen + m.o.length - m.n.info.bayTopFromTip;
    const prevOf = (mm) => G.nose({ ...noseOpts(nose, T.ch, mm), profile: (x) => RB.profileRadius(m.o.shape, x), preview: true }).tris;
    const prev = prevOf(md);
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
      const s = t.v.summary, on = printed && t.ch.key === nose.print3d.key && Math.abs(nose.thickness_mm - t.m.o.wall) < 0.05;
      const isBest = t === best;
      const note = t.ch.key === "same" ? "Same outside as yours, so the same drag; the lightest print." : t.ch.cal === 2 ? "Pointed; a little heavier." : t.ch.cal === 3 ? "Longest and heaviest; no real drag gain at ARC speeds." : "Classic look; heavier than the same-shape print.";
      list.append(opt(`${t.ch.label}${isBest && !printed ? " ★ suggested" : ""}${on ? " (on the rocket)" : ""}`,
        `${L(t.m.o.length)} long, ${g1(t.m.mass + t.m.capMass)} with cap (${signed(t.extra)}), ${fmt(s.stability_cal, 2)} cal, liftoff ${g1(s.mass_with_motor_g)}${t.m.o.length + t.m.o.shoulderLen > BED - 10 ? ", tall: check it fits your printer" : ""}. ${note}`,
        on ? null : button("Use", isBest ? "btn primary" : "btn", () => { prefs.noseKey = t.ch.key; savePrefs(); commit(() => { applyNose(W().parts(), nose.id, t.m, t.ch, orig); syncNose(nose.id); }, nose.id); }),
        isBest ? "best" : ""));
    }
    if (!wallSet) list.append(opt(prefs.wall > 1 ? "Lighter: 0.8 mm walls" : "Tougher: 1.2 mm walls",
      prefs.wall > 1 ? "Two perimeters instead of three: about a third lighter (so about that much more apogee), still fine under a parachute, but the tip dents more easily on hard ground."
        : "Three perimeters: about half again heavier, survives hard landings and handling better.",
      button(prefs.wall > 1 ? "Use 0.8 mm" : "Use 1.2 mm", "btn plain", () => {
        prefs.wall = prefs.wall > 1 ? 0.8 : 1.2; savePrefs();
        if (printed) { const ch = choices.find(c => c.key === nose.print3d.key) || choices[0]; const mm = noseModel(nose, ch); commit(() => { applyNose(W().parts(), nose.id, mm, ch, orig); syncNose(nose.id); }, nose.id); } else render();
      })));
    out.append(h("h3", "", "Options"), h("p", "note", "Each nose is checked on this rocket as it is. Use puts it on the rocket straight away (Undo on the Build tab brings yours back); then Simulate for the apogee."), list);
    const tag = T.ch.key === "same" ? "same shape" : `${T.ch.cal} cal`;
    const item = {
      key: "nose", kind: "nose", name: "nose cone", host: nose.id, title: "Nose cone", el: out, preview: prev,
      sub: `${T.ch.key === "same" ? "same shape" : T.ch.cal + " cal ogive"}, ${g1(m.mass)}`,
      set0: { walls: m.o.wall > 1 ? 3 : 2, infill: 0.15, brim: 5, supports: (md.mouth === 0) ? "off" : "buildplate" },
      prev: prevOf, gkey: (mm) => JSON.stringify(noseOpts(nose, T.ch, mm)),
      full: (mm) => G.nose({ ...noseOpts(nose, T.ch, mm), profile: (x) => RB.profileRadius(m.o.shape, x) }).tris,
      caps: (mm) => { const o = noseOpts(nose, T.ch, mm); return { shell: true, wall: { cur: o.wall, min: 0.8, max: 3, step: 0.4, label: "wall" }, ribs: { cur: mm.ribs || null }, fillet: { cur: mm.fillet || 0 }, mouth: { cur: mm.mouth ?? 5 },
        dims: [{ id: "shoulderLen", label: "shoulder length", words: /\bshoulder\b/, cur: o.shoulderLen, min: 15, max: 60, why: "it has to hold in the tube and fit your printer" }] }; },
      onRocket: () => printed, sync: () => syncNose(nose.id),
      region: (z) => z < m.o.shoulderLen ? "in the shoulder" : "in the cone",
      orient: "standing tip up, shoulder on the bed",
      orientWhy: "Tip up, every outside surface rises straight up or leans in, so the outside needs no support and comes out smooth. On its side it would need supports all along the cone.",
      fit: [`Sand the shoulder until it slides into the tube snugly; tape it if it's loose. The thread is ${fmt(m.n.info.pitch, 0)} mm pitch, right-handed: turn the cap clockwise to close. The cap's head sits inside the shoulder.`],
      fileBase: `nose cone ${tag}`,
      fixes: (mm) => mm.mouth === 0 ? [] : [{ label: "Move the bay mouth down to the bed", changes: { mouth: 0 }, why: "the bay tube then starts on the bed instead of in mid-air, and the cap's head sits 5 mm lower, just past the end of the shoulder" }],
    };
    finish(item);
    return [item, capCard(m, nose, printed)];
  }
  // The weight bay's cap: its own print, shown with the nose's numbers.
  function capCard(m, nose, printed) {
    const cap = m.cap, md = modsOf("cap", nose.id);
    const prevOf = (mm) => G.bayCap({ preview: true, ...(mm.wall ? { capWall: mm.wall } : {}) }).tris, prev = prevOf(md);
    const out = card("Weight bay cap", `Screws into the nose's weight bay, hex head ${L(cap.info.acrossFlats)} across flats, ${g1(m.capMass)}, prints head down`);
    out.append(viewer(prev, "weight bay cap"));
    out.append(sectionSketch(cap.section, []));
    out.append(facts([["Weight", g1(m.capMass)], ["Thread", `${fmt(m.n.info.pitch, 0)} mm pitch, right-handed`], ["Also holds", `${fmt(Math.PI * cap.info.cavityR ** 2 * cap.info.cavityLen / 1000, 1)} mL of weight inside`],
      ["Turn", "clockwise to close"]]));
    out.append(whyBox(`It closes the weight bay so the lead shot or BBs can't move or fall out in flight or under the parachute. It's hollow, so it holds weight too, and the head sits inside the nose's shoulder, out of the way of the eggs.`,
      `Print it with the nose: they're made to fit each other (0.4 mm clearance on the thread). If it's tight, run it in and out a few times; if it's loose, a turn of tape on the thread holds it.`));
    const item = {
      key: "cap", kind: "cap", name: "weight bay cap", host: nose.id, title: "Weight bay cap", sub: g1(m.capMass), preview: prev, el: out,
      set0: { layer: 0.16, walls: 3, infill: 0.2 },
      prev: prevOf, gkey: (mm) => String(mm.wall || 1.2), full: (mm) => G.bayCap(mm.wall ? { capWall: mm.wall } : {}).tris,
      caps: (mm) => ({ shell: true, wall: { cur: mm.wall || 1.2, min: 0.8, max: 3, step: 0.4, label: "cavity wall" }, ribs: null, fillet: null, mouth: null, dims: [] }),
      onRocket: () => printed, sync: () => syncNose(nose.id), region: (z) => z < cap.info.height - cap.info.cavityLen ? "in the head" : "in the thread",
      orient: "hex head on the bed", orientWhy: "Head down, the thread rises straight up from a wide, flat base, so it needs no support and the thread comes out clean.",
      fit: ["If the thread is tight, run the cap in and out a few times; if it's loose, a turn of tape on the thread holds it."],
      fileBase: "weight bay cap", fixes: () => [],
    };
    finish(item);
    return item;
  }

  // ---------------------------------------------------------------- transitions
  function transOpts(c, md = modsOf("trans-" + c.id, c.id)) {
    const before = stageBefore(c), after = stageAfter(c), dm = md.dims || {};
    const fl = dm.foreShoulderLen ?? (c.fore_shoulder_length_mm || 0), al = dm.aftShoulderLen ?? (c.aft_shoulder_length_mm || 0);
    const fs = fl > 0 ? ((innerR(before) || c.fore_shoulder_radius_mm) - FIT) : 0;
    const as = al > 0 ? ((innerR(after) || c.aft_shoulder_radius_mm) - FIT) : 0;
    // cap the end that faces the motor when the next tube holds the parachute or the motor mount (the joint that separates)
    const comps = view().components;
    const sep = after && comps.some(x => x.parent === after.id && (x.type === "Parachute" || x.motor_mount));
    return { foreR: c.fore_radius_mm, aftR: c.aft_radius_mm, length: c.length_mm, foreShoulderR: fs, foreShoulderLen: fl,
      aftShoulderR: as, aftShoulderLen: al, wall: md.wall ?? prefs.wall, capFore: false, capAft: !!sep,
      ribs: md.ribs || undefined, fillet: md.fillet || undefined, flip: md.flip ?? undefined,
      rAt: (x) => RB.profileRadius(c, x) };
  }
  const okey = (o) => JSON.stringify(o);                       // rAt is a function, so JSON leaves it out
  function transCard(c) {
    const key = "trans-" + c.id, md = modsOf(key, c.id);
    const o = transOpts(c, md), t = G.transition(o), mass = grams(t.tris), cur = vc(c.id);
    const printed = c.print3d && c.print3d.kind === "transition";
    const up = c.aft_radius_mm > c.fore_radius_mm;
    const twin = view().components.filter(x => x.type === "Transition").length > 1;
    const out = card(printed ? `${c.name} (printed, on the rocket)` : `Transition: ${c.name}`,
      `${L(2 * o.foreR)} to ${L(2 * o.aftR)}, ${L(o.length)} long with ${L(o.foreShoulderLen)} and ${L(o.aftShoulderLen)} shoulders, hollow ${prefs.material}, ${o.wall} mm walls` +
      (o.ribs ? `, ${o.ribs.n} ribs` : "") + (o.fillet ? ", fillets" : "") + (o.capAft ? ", closed at the back with a screw-eye boss" : ", open"));
    const prevOf = (mm) => G.transition({ ...transOpts(c, mm), preview: true }).tris, prev = prevOf(md);
    out.append(viewer(prev, "transition"));
    out.append(sectionSketch(t.section, []));
    const diff = mass - (cur ? cur.mass_g : c.mass_g);
    out.append(facts([
      ["Printed", g1(mass)],
      [printed ? "On the rocket" : "Yours now", g1(cur ? cur.mass_g : c.mass_g)],
      ["Difference", signed(printed ? 0 : diff), !printed && diff < -1 ? "good" : ""],
      ["Prints", `${t.info.upsideDown ? "back end" : "front end"} down`],
    ]));
    out.append(whyBox(
      up && twin ? `This design needs a second transition turned the other way (BT-70 back up to BT-80). You have one BT-80 to BT-70 transition; printing this one is the quickest way to get the second, and it matches the tubes exactly.` : null,
      !printed && diff < -1 ? `Hollow ${prefs.material} with ${o.wall} mm walls is ${g1(-diff)} lighter than the transition on the rocket now. Lighter here means less ballast to take out at the nose or a little more apogee.` :
        !printed && !(up && twin) ? `Printed hollow it weighs ${g1(mass)}, ${signed(diff)} against yours. Keep yours unless it's damaged or you want shoulders that fit these tubes exactly.` : null,
      o.capAft ? `The back is closed so ejection gas can't reach the eggs, with a boss and pilot hole for a #10 screw eye to tie the shock cord to. Epoxy the eye in.` :
        `It's open at both ends, so ejection gas passes through; it doesn't need a cap here because the parachute isn't behind it.`,
    ));
    const list = h("ul", "wopts");
    const item = {
      key, kind: "trans", name: "transition", host: c.id, el: out, preview: prev,
      title: up ? "Transition, small to big" : "Transition, big to small", sub: `${L(2 * o.foreR)} → ${L(2 * o.aftR)}, ${g1(mass)}`,
      set0: { walls: o.wall > 1 ? 3 : 2, infill: 0.15 },
      prev: prevOf, gkey: (mm) => okey(transOpts(c, mm)), full: (mm) => G.transition(transOpts(c, mm)).tris,
      caps: (mm) => { const q = transOpts(c, mm), dims = [];
        if (q.foreShoulderLen > 0) dims.push({ id: "foreShoulderLen", label: "front shoulder", words: /\b(front|fore|forward|upper|top)\b[a-z ]{0,12}shoulder|shoulder[a-z ]{0,12}\b(front|fore|forward|top)\b/, generic: /\bshoulders?\b/, side: /\b(front|fore|forward|upper|top)\b/, cur: q.foreShoulderLen, min: 10, max: 60 });
        if (q.aftShoulderLen > 0) dims.push({ id: "aftShoulderLen", label: "back shoulder", words: /\b(back|aft|rear|lower|bottom)\b[a-z ]{0,12}shoulder|shoulder[a-z ]{0,12}\b(back|aft|rear|bottom)\b/, generic: /\bshoulders?\b/, side: /\b(back|aft|rear|lower|bottom)\b/, cur: q.aftShoulderLen, min: 10, max: 60 });
        return { shell: true, wall: { cur: q.wall, min: 0.8, max: 3, step: 0.4, label: "wall" }, ribs: { cur: mm.ribs || null }, fillet: { cur: mm.fillet || 0 }, mouth: null, dims }; },
      onRocket: () => printed,
      sync: () => { const p = hostPart(c.id); if (!p || !p.print3d || p.print3d.kind !== "transition") return;
        const mm = modsOf(key, c.id), q = transOpts(p, mm); Object.assign(p, { mass_g: r1(grams(G.transition(q).tris) + setDelta(item)), thickness_mm: q.wall, weighed: true }); p.print3d = { ...p.print3d, wall: q.wall }; },
      region: () => "",
      orient: `${t.info.upsideDown ? "back" : "front"} end on the bed`,
      orientWhy: o.capAft && t.info.upsideDown ? "The closed end goes on the bed, so the cap is printed first, flat on the bed, with nothing to bridge, and the walls rise from it." : "The wider end goes down, so the walls lean inward as they rise and need no support.",
      canFlip: true,
      fit: ["Sand the shoulders until they slide into the tubes snugly; glue the one that stays (the end that doesn't separate)."],
      fileBase: `transition ${L(2 * o.foreR)} to ${L(2 * o.aftR)}`.replace(/[^\w .-]/g, ""),
      fixes: (mm) => { const flipped = { ...mm, flip: !(mm.flip ?? t.info.upsideDown) }; return analysis(item, flipped).sup.needed ? [] : [{ label: "Flip it over", changes: { flip: flipped.flip }, why: "the other end goes on the bed" }]; },
    };
    if (!printed) list.append(opt("Use the printed transition", `Sets this part to the printed weight (${g1(mass)}) on the rocket.`,
      button("Use", diff < -1 || (up && twin) ? "btn primary" : "btn", () => commit(() => { Object.assign(W().byId(c.id), { mass_g: r1(mass), weighed: true, mass_measured: false, filled: false,
        thickness_mm: o.wall, material: prefs.material, print3d: { kind: "transition", wall: o.wall } }); item.sync(); }, c.id)), diff < -1 || (up && twin) ? "best" : ""));
    out.append(h("h3", "", "Options"), list);
    finish(item);
    return item;
  }

  // ---------------------------------------------------------------- fin alignment guide
  function guideCard(f) {
    const tube = vc(f.parent), cur = vc(f.id);
    if (!tube || tube.type !== "BodyTube") return null;
    const key = "guide-" + f.id, md = modsOf(key, f.id);
    const span = (cur && cur.span_mm) || f.span_mm || Math.max(...RB.finPoints(f).map(p => p[1]));
    const optsOf = (mm) => { const d = mm.dims || {}; return { tubeR: tube.outer_radius_mm, count: f.fin_count, finThick: f.thickness_mm, span, rotation: 0,
      ringW: mm.wall || undefined, height: d.height || undefined, slotPlay: d.slot != null ? (d.slot - f.thickness_mm) / 2 : undefined }; };
    const gd = G.finGuide(optsOf(md)), mass = grams(gd.tris);
    const fits = gd.info.diameter <= BED - 10;
    const out = card(`Fin alignment guide: ${f.name}`, `${f.fin_count} slots, ${fmt(360 / f.fin_count, 0)}° apart, for ${L(f.thickness_mm, 2)} fins on the ${tube.name}, ${g1(mass)}, prints flat`);
    const prevOf = (mm) => G.finGuide({ ...optsOf(mm), preview: true }).tris, prev = prevOf(md);
    out.append(viewer(prev, "fin guide"));
    out.append(guideSketch(gd.outline, gd.info));
    out.append(facts([["Across", L(gd.info.diameter)], ["Bore", `${L(gd.info.bore)} (tube ${L(2 * tube.outer_radius_mm)})`], ["Slot", L(gd.info.slot)],
      ["Fits a 250 mm bed", fits ? "yes" : "no: print the fins' half at a time", fits ? "good" : "bad"]]));
    out.append(whyBox(
      `Fins glued a degree or two off make the rocket spin and weathercock, which costs apogee and makes the flight harder to predict. This guide holds every fin exactly ${fmt(360 / f.fin_count, 0)}° from the next and square to the tube while the glue sets, with the tabs in their slots.`,
      `Print two. Slide one over the tube near the front of the fin roots and one near the back, push the fins in through the slots, glue, and slide the guides off when it's dry. Keep them for repairs.`,
    ));
    const item = {
      key, kind: "guide", group: "tool", name: "fin alignment guide", host: f.id, title: "Fin alignment guide", sub: `${f.fin_count} fins, ${g1(mass)}`, preview: prev, el: out,
      set0: { infill: 0.2 }, prev: prevOf, gkey: (mm) => JSON.stringify(optsOf(mm)), full: (mm) => G.finGuide(optsOf(mm)).tris,
      caps: (mm) => { const i = G.finGuide({ ...optsOf(mm), preview: true }).info; return { shell: false, wall: { cur: i.ringW, min: 3, max: 10, step: 1, label: "ring width" }, ribs: null, fillet: null, mouth: null,
        dims: [{ id: "height", label: "height", words: /\b(height|tall(er)?|higher|shorter|deeper)\b/, cur: i.height, min: 6, max: 30 },
          { id: "slot", label: "slot width", words: /\bslots?\b/, cur: i.slot, min: r1(f.thickness_mm + 0.1), max: r1(f.thickness_mm + 1.5), why: "the slots have to hold the fins snugly" }] }; },
      region: () => "", orient: "flat on the bed", orientWhy: "Flat, it's one wide, low shape with no overhangs, and the slots come out square.",
      fit: [`The slots are ${L(gd.info.slot, 2)} wide for ${L(f.thickness_mm, 2)} fins: if your balsa is thicker, sand the slot or ask for wider slots here.`],
      fileBase: `fin guide ${f.fin_count} fins`, fixes: () => [],
    };
    finish(item);
    return item;
  }

  // ---------------------------------------------------------------- shop tools
  // Printed helpers for building the rocket: they don't fly, so their weight doesn't matter.
  const toolCard = (title, sub) => { const c = card(title, sub); c.classList.add("tool"); return c; };
  const howTo = (title, steps) => { const b = h("div", "why-box steps"); b.append(h("strong", "", title)); const ol = h("ol", ""); for (const s of steps) ol.append(h("li", "", s)); b.append(ol); return b; };
  const size3 = (tris) => { const s = G.bounds(tris).size; return s.map(v => L(v)).join(" × "); };
  const rad = (deg) => (deg || 0) * Math.PI / 180;
  const firstStage = () => (W().parts().find(p => p.parent == null) || {}).id;

  // Fin-line marking ring for the tube the fins are on.
  function markCard(f) {
    const tube = vc(f.parent);
    if (!tube || tube.type !== "BodyTube") return null;
    const key = "mark-" + f.id, md = modsOf(key, f.id);
    const rails = W().parts().filter(p => (p.type === "RailButton" || p.type === "LaunchLug") && p.parent === tube.id);
    const rail = rails[0] || W().parts().find(p => p.type === "RailButton" || p.type === "LaunchLug");
    const base = rad(f.base_rotation_deg), n = f.fin_count;
    const finAngles = Array.from({ length: n }, (_, k) => base + k * 2 * Math.PI / n);
    const optsOf = (mm) => ({ tubeR: tube.outer_radius_mm, finAngles, railAngle: rail ? rad(rail.angle_deg ?? 0) : null, ringW: mm.wall || undefined, height: (mm.dims && mm.dims.height) || undefined });
    const o = optsOf(md), g = G.markRing(o), prevOf = (mm) => G.markRing({ ...optsOf(mm), preview: true }).tris, prev = prevOf(md);
    const between = rail && finAngles.every(a => Math.abs(Math.cos(a - o.railAngle) - 1) > 1e-3);
    const out = toolCard(`Fin-line marking ring: ${tube.name}`, `Slides over the ${L(2 * tube.outer_radius_mm)} tube, ${n} fin slots ${fmt(360 / n, 0)}° apart${rail ? " + one wide slot for the rail buttons" : ""}, prints flat`);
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
    const item = {
      key, kind: "mark", group: "tool", name: "marking ring", host: f.id, title: "Fin-line marking ring", sub: `${n} fins${rail ? " + rail" : ""}, ${L(2 * tube.outer_radius_mm)} tube`, preview: prev, el: out,
      set0: { infill: 0.2 }, prev: prevOf, gkey: (mm) => JSON.stringify(optsOf(mm)), full: (mm) => G.markRing(optsOf(mm)).tris,
      caps: (mm) => { const i = G.markRing({ ...optsOf(mm), preview: true }).info; return { shell: false, wall: { cur: i.ringW, min: 4, max: 15, step: 1, label: "ring width" }, ribs: null, fillet: null, mouth: null,
        dims: [{ id: "height", label: "height", words: /\b(height|tall(er)?|higher|shorter|deeper)\b/, cur: i.height, min: 4, max: 25 }] }; },
      region: () => "", orient: "flat on the bed", orientWhy: "Flat, the slots run straight up through it, so it needs no support and the notches come out sharp.",
      fit: ["If it's tight on the tube, sand the bore lightly; it should slide with a little friction."],
      fileBase: `fin marking ring ${n} fins`, fixes: () => [], sketch: () => guideSketch(g.outline, g.info),
    };
    finish(item);
    return item;
  }

  // Line-and-square guide: draws the fin lines and holds each fin square while it dries.
  function lineCard(f) {
    const tube = vc(f.parent);
    if (!tube || tube.type !== "BodyTube") return null;
    const key = "line-" + f.id, md = modsOf(key, f.id);
    const root = RB.rootOf ? RB.rootOf(f) : 100;
    const length0 = Math.round(Math.min(BED - 30, Math.max(120, root + 60)));
    const optsOf = (mm) => { const d = mm.dims || {}; return { tubeR: tube.outer_radius_mm, length: d.length || length0, width: d.width || undefined, height: d.height || undefined }; };
    const o = optsOf(md), length = o.length, g = G.lineGuide(o), prevOf = (mm) => G.lineGuide({ ...optsOf(mm), preview: true }).tris, prev = prevOf(md);
    const out = toolCard(`Line-and-square guide: ${tube.name}`, `${L(length)} long, curved underneath to sit on the ${L(2 * tube.outer_radius_mm)} tube, one face exactly square to the tube, prints lying on that face`);
    out.append(viewer(prev, "line and square guide"));
    out.append(facts([["Length", L(length)], ["Fin root", L(root)], ["Square face", `${L(g.info.height)} tall`], ["Prints", "on its square face"]]));
    out.append(whyBox(`A fin that leans even a few degrees off square pushes the rocket into a slow roll or a curve, and that costs apogee. The flat face of this guide stands straight out from the tube's centre, so a fin pressed against it is square.`,
      `It also works as a ruler for the fin lines: its edge sits on the tube, so the pencil line stays straight and parallel to the rocket.`));
    out.append(howTo("How to use it", [
      "Mark the fin ticks with the marking ring first.",
      "Lay the guide on the tube with its square face on the ticks and draw the line along that face.",
      "Glue a fin on its line, then press the guide against the fin (square face to the fin) and tape the guide to the tube until the glue sets.",
      "The little notch at the bottom corner keeps glue off the guide. Do one fin at a time, or print one guide per fin.",
    ]));
    const item = {
      key, kind: "line", group: "tool", name: "line-and-square guide", host: f.id, title: "Line-and-square guide", sub: `${L(length)}, ${L(2 * tube.outer_radius_mm)} tube`, preview: prev, el: out,
      set0: { infill: 0.15 }, prev: prevOf, gkey: (mm) => JSON.stringify(optsOf(mm)), full: (mm) => G.lineGuide(optsOf(mm)).tris,
      caps: (mm) => { const q = optsOf(mm), i = G.lineGuide({ ...q, preview: true }).info; return { shell: false, wall: null, ribs: null, fillet: null, mouth: null,
        dims: [{ id: "length", label: "length", words: /\b(length|long(er)?|short(er)?)\b/, cur: q.length, min: 60, max: BED - 20, why: "it has to fit a 250 mm bed" },
          { id: "width", label: "width", words: /\b(width|wide(r)?|narrow(er)?|thick(er|ness)?)\b/, cur: i.width, min: 8, max: 30 },
          { id: "height", label: "face height", words: /\b(height|tall(er)?|higher|face)\b/, cur: i.height, min: 10, max: 40 }] }; },
      region: () => "", orient: "lying on its square face", orientWhy: "The square face is the one that has to be flat, and the face on the bed comes out flattest. It has no overhangs this way.",
      fit: [`It is ${L(length)} long: check it fits your bed diagonally if your printer is smaller than 250 mm.`],
      fileBase: "line and square guide", fixes: () => [], sketch: () => polySketch(g.outline, `${L(g.info.width)} × ${L(g.info.height)} section`),
    };
    finish(item);
    return item;
  }

  // Tube cutting guides: one collar per tube size on the rocket.
  function cutCard() {
    const tubes = W().parts().filter(p => p.type === "BodyTube" || (p.type === "InnerTube" && p.motor_mount));
    const sizes = [...new Map(tubes.map(t => [Math.round(t.outer_radius_mm * 10), t])).values()].sort((a, b) => b.outer_radius_mm - a.outer_radius_mm);
    if (!sizes.length) return null;
    const host = firstStage(), md = modsOf("cut", host);
    const optsOf = (t, mm) => ({ tubeR: t.outer_radius_mm, wall: mm.wall || undefined, height: (mm.dims && mm.dims.height) || undefined });
    const models = sizes.map(t => ({ t, g: G.cutGuide(optsOf(t, md)), p: G.cutGuide({ ...optsOf(t, md), preview: true }).tris }));
    const out = toolCard("Tube cutting guides", `${models.length} collar${models.length === 1 ? "" : "s"}, one for each tube size on the rocket, slide on, cut along the flat end`);
    out.append(viewer(models[0].p, "tube cutting guide"));
    out.append(facts(models.map(m => [m.t.name, `bore ${L(m.g.info.bore)}, ${L(m.g.info.diameter)} across`])));
    out.append(whyBox(`Tubes cut at a slant leave gaps at the joints and make the rocket bend. The flat end of this collar is square to the tube, so a knife run round it gives a square cut every time.`));
    out.append(howTo("How to use it", [
      "Measure and mark the length on the tube.",
      "Slide the collar on with the wide band toward the part you keep, and line its flat end up with the mark.",
      "Hold the collar and run a new hobby blade round the tube against the flat end, turning the tube; go round several times lightly rather than once hard.",
      "Sand the cut end flat on sandpaper laid on a table.",
    ]));
    const item = {
      key: "cut", kind: "cut", group: "tool", name: "cutting guide", host, title: "Tube cutting guides", sub: models.map(m => L(2 * m.t.outer_radius_mm)).join(", "), preview: models[0].p, el: out,
      set0: { infill: 0.2 }, prev: (mm) => G.cutGuide({ ...optsOf(sizes[0], mm), preview: true }).tris, gkey: (mm) => JSON.stringify(optsOf(sizes[0], mm)),
      full: (mm) => G.cutGuide(optsOf(sizes[0], mm)).tris,
      many: (mm) => sizes.map(t => ({ name: `cutting guide ${L(2 * t.outer_radius_mm).replace(/[^\w.]+/g, " ").trim()}`, tris: G.cutGuide(optsOf(t, mm)).tris })),
      caps: (mm) => { const i = G.cutGuide({ ...optsOf(sizes[0], mm), preview: true }).info; return { shell: false, wall: { cur: i.wall, min: 2, max: 10, step: 1, label: "wall" }, ribs: null, fillet: null, mouth: null,
        dims: [{ id: "height", label: "height", words: /\b(height|tall(er)?|higher|long(er)?|length|short(er)?)\b/, cur: i.height, min: 15, max: 80 }] }; },
      region: () => "", orient: "wide band on the bed", orientWhy: "The wide band gives it a big, flat footing, and the collar rises straight up from it with no overhangs.",
      fit: ["The bore is 0.3 mm bigger than the tube so it slides; wrap a turn of tape round the tube if it's loose."],
      fileBase: "tube cutting guide", fixes: () => [], sketch: () => sectionSketch(models[0].g.section, []),
    };
    finish(item);
    return item;
  }

  // Ring gluing jig for the motor mount: the motor tube lies in a channel and each centering ring stands
  // in a slot that holds it square and centred while the glue cures.
  // Body tubes as the Build tab has them (outside diameter, wall); motor tubes: BT-20, BT-50 and the 29 mm
  // mount from the Build tab, and a typical 38 mm motor tube (LOC / Apogee, 40.6 mm across).
  const MJ_BODY = { "BT-80": { od: 66.04, wall: 0.53 }, "BT-70": { od: 56.32, wall: 0.47 } };
  const MJ_MMT = { 18: { od: 18.73, name: "BT-20" }, 24: { od: 24.8, name: "BT-50" }, 29: { od: 30.7, name: "29 mm mount tube" }, 38: { od: 40.64, name: "38 mm motor tube" } };
  const MJ_SIZES = ["18", "24", "29", "38"];
  const mjBodyIR = (b) => MJ_BODY[b].od / 2 - MJ_BODY[b].wall;
  const mjOD = (mm) => mm.mmt === "custom" ? mm.od : MJ_MMT[mm.mmt].od;
  const mjMmtLabel = (mm) => mm.mmt === "custom" ? `${fmt(mm.od, 2)} mm motor tube` : `${mm.mmt} mm motor tube`;
  const mm2 = (v) => `${fmt(v, 2)} mm`;
  // why a body and motor tube pair can't make a jig, or null when it can
  const mjWhyNot = (body, mmt, od) => {
    if (!MJ_BODY[body]) return `I only know BT-80 and BT-70 body tubes.`;
    const d = mmt === "custom" ? od : (MJ_MMT[mmt] || {}).od;
    if (!(d > 0)) return `pick a motor tube size: 18, 24, 29 or 38 mm.`;
    if (d < 8 || d > 60) return `a ${fmt(d, 2)} mm motor tube isn't a size I'll make (8 to 60 mm across).`;
    const f = G.motorJigFit(mjBodyIR(body), d / 2);
    return f.ok ? null : `A ${mmt === "custom" ? fmt(d, 2) + " mm" : mmt + " mm"} motor tube doesn't fit a ${body}: ${f.why}.`;
  };
  let mjFocus = null;
  function motorCard() {
    const tubes = W().parts().filter(p => p.type === "BodyTube");
    if (!tubes.length) return null;
    // the rocket's own motor mount, its tube and its centering rings, for the defaults
    const mount = W().parts().find(p => p.type === "InnerTube" && p.motor_mount);
    const mTube = mount && vc(mount.parent), mv = mount && vc(mount.id);
    const host = mount ? mount.id : firstStage(), md = modsOf("motor", host);
    const near = (a, b, tol) => Math.abs(a - b) < tol;
    const rBody = mTube && mTube.type === "BodyTube" ? Object.keys(MJ_BODY).find(k => near(2 * mTube.outer_radius_mm, MJ_BODY[k].od, 0.6)) : null;
    const rMmt = mount ? (MJ_SIZES.find(k => near(2 * mount.outer_radius_mm, MJ_MMT[k].od, 0.6)) || "custom") : null;
    const base = { body: rBody || (tubes.some(t => near(2 * t.outer_radius_mm, 66.04, 0.6)) ? "BT-80" : "BT-70"), mmt: rMmt || "29", od: mount ? r1(2 * mount.outer_radius_mm * 100) / 100 : 30.7 };
    if (base.mmt === "custom" && mjWhyNot(base.body, "custom", base.od)) Object.assign(base, { mmt: "29", od: 30.7 });
    // where the rings sit on the rocket's motor tube: the back face of each, from the tube's back end
    let place = null;
    const rings = mTube ? view().components.filter(c => c.type === "CenteringRing" && c.parent === mTube.id) : [];
    if (mv && mv.x_mm != null && rings.length >= 2 && rings.every(r => r.x_mm != null)) {
      const s = rings.slice().sort((a, b) => a.x_mm - b.x_mm), end = mv.x_mm + mv.length_mm, back = (r) => r1((end - (r.x_mm + r.length_mm)) * 100) / 100;
      place = { aft: back(s[s.length - 1]), fwd: back(s[0]), over: r1((end - (mTube.x_mm + mTube.length_mm)) * 10) / 10 };
      if (!(place.aft >= 0 && place.fwd > place.aft)) place = null;
    }
    const thick0 = rings.length ? r1(rings[0].length_mm * 100) / 100 : G.MOTOR_JIG.thick;
    const D0 = { aft: place ? place.aft : 6, fwd: place ? place.fwd : 70, thick: thick0, clearance: G.MOTOR_JIG.clearance, relief: G.MOTOR_JIG.relief };
    const cur = (mm) => ({ body: mm.body || base.body, mmt: mm.mmt || base.mmt, od: mm.mmt === "custom" ? mm.od : mm.mmt ? MJ_MMT[mm.mmt].od : base.mmt === "custom" ? base.od : MJ_MMT[base.mmt].od });
    const dimsOf = (mm) => ({ ...D0, ...(mm.dims || {}) });
    const optsOf = (mm) => { const s = cur(mm), d = dimsOf(mm);
      return { ringR: mjBodyIR(s.body), tubeR: mjOD(s) / 2, clearance: d.clearance, thick: d.thick, aft: d.aft, fwd: d.fwd, relief: d.relief, wall: mm.wall ?? G.MOTOR_JIG.wall }; };
    const planWhy = (mm) => G.motorJigPlan(optsOf(mm)).error || null;
    let md0 = md;                                                  // a saved size that no longer fits: back to the rocket's
    if (planWhy(md0)) { md0 = { ...md }; delete md0.body; delete md0.mmt; delete md0.od; }
    if (planWhy(md0)) md0 = {};
    const S0 = cur(md0), o = optsOf(md0), g = G.motorJig(o), I = g.info;
    const prevOf = (mm) => G.motorJig({ ...optsOf(mm), preview: true }).tris, prev = prevOf(md0);
    const split = g.pieces.length > 1;
    const out = toolCard(`Ring gluing jig: ${S0.body}, ${mjMmtLabel(S0)}`,
      `The motor tube lies in a channel and each centering ring stands in a slot, square and centred, while the glue cures. ${fmt(I.length, 0)} × ${fmt(I.width, 0)} × ${fmt(I.height, 0)} mm, prints base down${split ? ", in two pieces" : ""}`);
    out.append(mjPicker(md0, S0, base, host, dimsOf(md0), (mm) => planWhy(mm), D0));
    out.append(viewer(prev, "ring gluing jig"));
    const sk = () => jigSketch(I);
    out.append(sk());
    out.append(facts([
      ["Rings to cut", `${mm2(I.ringOD)} across, ${mm2(I.ringID)} hole, ${mm2(I.thick)} thick`],
      ["Slots", `${mm2(I.slotW)} wide; ring backs ${mm2(o.aft)} and ${mm2(o.fwd)} from the end stop`],
      ["Clearance", `${mm2(I.clearance)} each side, in the slots and the channel`],
      ["Fits a 250 mm bed", split ? `in two pieces (${fmt(I.cut, 0)} + ${fmt(I.length - I.cut, 0)} mm)` : `yes, ${fmt(I.length, 0)} mm long`, split ? "bad" : "good"],
    ]));
    out.append(whyBox(`A centering ring glued on tilted or off centre tilts the motor tube inside the body tube, so the motor pushes the rocket off to one side: it arcs over, loses height and lands farther away. Each slot holds its ring square to the tube and centred on it while the glue cures, and the end stop puts both rings exactly where this rocket needs them.`,
      `It holds the rings, not the glue: beside each slot the channel is cut ${mm2(o.relief)} deeper, so the glue fillet round the ring can't stick the jig to the mount. Keep it for repairs and the next rocket.`));
    const steps = [
      `Cut (or buy) two centering rings: ${mm2(I.ringOD)} across so they fit inside the ${S0.body}, with a ${mm2(I.ringID)} hole for the motor tube, ${mm2(I.thick)} thick. Each should slide onto the motor tube without forcing.`,
      ...(split ? [`Stand the two pieces end to end on a flat table. The tube lying in both channels lines them up; a strip of tape across the joint keeps them together.`] : []),
      `Slide both rings onto the motor tube, roughly where they go.`,
      `Lower the tube into the channel so each ring drops into its slot, then slide the tube back until its back end touches the end stop. The rings' back faces are now ${mm2(o.aft)} and ${mm2(o.fwd)} from the tube's end${place && S0.body === rBody && S0.mmt === rMmt && Math.abs(o.aft - place.aft) < 0.01 && Math.abs(o.fwd - place.fwd) < 0.01 ? ", as on this rocket" : ""}.`,
      `Run a small bead of glue round the tube on both sides of each ring and smooth it into a fillet. Keep glue off the slot walls.`,
      `Leave it until the glue is hard, then lift the tube and rings out together. Glue the finished mount into the ${S0.body}${place && S0.body === rBody && place.over > 0.5 ? ` with ${mm2(place.over)} of motor tube sticking out the back` : ""}.`,
    ];
    out.append(howTo("How to use it", steps));
    const relW = (mm) => { const d = dimsOf(mm); return d.fwd - d.aft; };
    const item = {
      key: "motor", kind: "motor", group: "tool", name: "ring gluing jig", host, title: "Ring gluing jig", sub: `${S0.body}, ${S0.mmt === "custom" ? fmt(S0.od, 1) + " mm" : S0.mmt + " mm"} tube`, preview: prev, el: out,
      set0: { infill: 0.15 }, prev: prevOf, gkey: (mm) => JSON.stringify(optsOf(mm)), full: (mm) => G.motorJig(optsOf(mm)).tris,
      many: split ? (mm) => G.motorJig(optsOf(mm)).pieces.map((tris, i, all) => ({ name: `ring gluing jig ${S0.body} ${S0.mmt === "custom" ? fmt(S0.od, 1) : S0.mmt} mm${all.length > 1 ? ` part ${i + 1}` : ""}`, tris })) : null,
      caps: (mm) => { const q = optsOf(mm), s = cur(mm), d = dimsOf(mm), gap = q.thick + 2 * q.clearance + 3;
        return { shell: false, wall: { cur: q.wall, min: 2.4, max: 8, step: 0.8, label: "slot wall" }, ribs: null, fillet: null, mouth: null,
          dims: [{ id: "aft", label: "aft ring position", mm: true, words: /\b(aft|back|rear|lower|bottom|first)\b[a-z ]{0,12}\bring\b|\bring\b[a-z ]{0,12}\b(aft|rear)\b/, cur: d.aft, min: 0, max: r1((d.fwd - gap) * 100) / 100, why: "it has to stay behind the forward ring, with room for both slots" },
            { id: "fwd", label: "forward ring position", mm: true, words: /\b(forward|front|fore|upper|top|second)\b[a-z ]{0,12}\bring\b|\bring\b[a-z ]{0,12}\b(forward|front)\b/, cur: d.fwd, min: r1((d.aft + gap) * 100) / 100, max: 400, why: "it has to stay ahead of the aft ring, with room for both slots" },
            { id: "spacing", label: "ring spacing", mm: true, words: /\b(spacing|apart|between the rings|distance between)\b/, cur: relW(mm), min: r1(gap * 100) / 100, max: r1((400 - d.aft) * 100) / 100, why: "the slots can't run into each other" },
            { id: "thick", label: "ring thickness", mm: true, words: /\bthickness\b|\brings?\b[\w .]{0,16}\bthick|\bthick\w*\b[a-z ]{0,12}\brings?\b/, cur: d.thick, min: 1, max: 8, why: "measure your rings and type that" },
            { id: "clearance", label: "clearance", mm: true, words: /\b(clearance|tolerance|play|gap|slots?|channel)\b/, cur: d.clearance, min: 0.05, max: 0.8, why: "less won't slide in, more lets the rings lean" },
            { id: "relief", label: "glue relief", mm: true, words: /\b(relief|notch(es)?|glue (gap|room|space)|fillet room)\b/, cur: d.relief, min: 1, max: 5, why: "it has to leave the channel some grip" }],
          mount: { body: s.body, mmt: s.mmt, od: mjOD(s), sizes: MJ_SIZES, odOf: (k) => MJ_MMT[k].od, bodies: Object.keys(MJ_BODY), whyNot: (b, m, dd) => mjWhyNot(b, m, dd) } }; },
      // "ring spacing 80 mm" moves the forward ring; anything that makes a jig that can't be built is refused
      mapChange: (ch, mm) => { if (ch.dims && ch.dims.spacing != null) { const d = dimsOf(mm); ch.dims = { ...ch.dims, fwd: r1((d.aft + ch.dims.spacing) * 100) / 100 }; delete ch.dims.spacing; } return ch; },
      check: (mm) => planWhy(mm),
      region: (z) => z < G.MOTOR_JIG.floor ? "in the base" : "in the slot walls and the channel", orient: "base down, channel and slots open at the top",
      orientWhy: "Base down, the channel and the slots open upward and every other face is straight up and down, so nothing overhangs and the slots come out square.",
      fit: [`The slots are ${mm2(I.slotW)} wide for ${mm2(I.thick)} rings, and the channel and slot bottoms are ${mm2(I.clearance)} bigger each side, so the rings drop in and the tube slides. If a ring is loose, ask for less clearance; if it's tight, more, or sand the slot.`,
        `The ring and the tube sink by the same clearance, so the ring stays centred on the tube.`, `If your motor tube has an engine hook, glue the rings on first and the hook after, or file a notch in the channel for it.`],
      fileBase: `ring gluing jig ${S0.body} ${S0.mmt === "custom" ? fmt(S0.od, 1) : S0.mmt} mm`, fixes: () => [], sketch: sk,
    };
    finish(item);
    return item;
  }
  // Paper drawing: a cut along the centre line (side) and an end view through a slot, in millimetres.
  function jigSketch(I) {
    const Lx = I.length, Hh = I.height, ax = I.axis, R = I.ringOD / 2, r = I.ringID / 2, Wd = I.width;
    const top = ax + R + 9, fs = 4.2;                  // side view on top, end view under it
    const vbW = Math.max(Lx + 8, Wd + 40) + 30, vbH = top + 22 + Hh + 14;
    const s = svg("svg", { class: "sketch", viewBox: `-15 -6 ${vbW} ${vbH}`, role: "img", "aria-label": "Drawing of the jig: a cut along its centre line, and an end view through a slot" });
    const Y1 = (z) => top - z, Y2 = (z) => top + 22 + Hh - z;
    // side: the top edge along the centre line drops into the channel, the relief and each slot
    const zAt = (x) => { if (x < I.datum) return Hh; if (I.slots.some(([a, b]) => x > a && x < b)) return Hh - I.slotR;
      if (I.slots.some(([a, b]) => (x > a - I.wall && x < a) || (x > b && x < b + I.wall))) return Hh - I.relief / 2; return Hh - I.channel / 2; };
    const xs = [...new Set([0, I.datum, ...I.slots.flatMap(([a, b]) => [a - I.wall, a, b, b + I.wall]), Lx].filter(x => x >= 0 && x <= Lx))].sort((a, b) => a - b);
    let d = `M0,${Y1(0)}`;
    for (let i = 0; i + 1 < xs.length; i++) { const z = zAt((xs[i] + xs[i + 1]) / 2); d += `L${xs[i]},${Y1(z)}L${xs[i + 1]},${Y1(z)}`; }
    d += `L${Lx},${Y1(0)}Z`;
    svg("path", { d, fill: "var(--print)", stroke: "var(--fg)", "stroke-width": 0.35, "stroke-linejoin": "round" }, s);
    const ghost = { fill: "none", stroke: "var(--muted)", "stroke-width": 0.3, "stroke-dasharray": "1.6 1" };
    svg("rect", { x: I.datum, y: Y1(ax + r), width: Lx - I.datum + 8, height: 2 * r, ...ghost }, s);           // the motor tube
    for (const [a, b] of I.slots) svg("rect", { x: (a + b) / 2 - I.thick / 2, y: Y1(ax + R), width: I.thick, height: 2 * R, ...ghost }, s);
    const text = (x, y, t, anchor = "middle", size = fs) => { const e = svg("text", { x, y, "font-size": size, fill: "var(--fg)", "text-anchor": anchor }, s); e.textContent = t; return e; };
    const dimH = (x1, x2, y, label) => { svg("line", { x1, y1: y, x2, y2: y, stroke: "var(--accent)", "stroke-width": 0.25 }, s);
      for (const x of [x1, x2]) svg("line", { x1: x, y1: y - 1.2, x2: x, y2: y + 1.2, stroke: "var(--accent)", "stroke-width": 0.25 }, s); text((x1 + x2) / 2, y - 1, label); };
    dimH(I.datum, (I.slots[0][0] + I.slots[0][1]) / 2 - I.thick / 2, Y1(ax + R) - 2, `${fmt(I.slots[0][0] + I.clearance - I.datum, 1)}`);
    dimH(I.datum, (I.slots[1][0] + I.slots[1][1]) / 2 - I.thick / 2, Y1(ax + R) - 7, `${fmt(I.slots[1][0] + I.clearance - I.datum, 1)} to the forward ring`);
    dimH(0, Lx, Y1(0) + 5, `${fmt(Lx, 1)} mm`);
    text(I.datum + 1, Y1(Hh) + 4, "end stop", "start", fs * 0.8);
    // end view through a slot
    const cx = Lx / 2, arcP = (rr) => `M${cx - rr},${Y2(Hh)}A${rr},${rr} 0 0 0 ${cx + rr},${Y2(Hh)}`;
    svg("path", { d: `M${cx - Wd / 2},${Y2(0)}L${cx + Wd / 2},${Y2(0)}L${cx + Wd / 2},${Y2(Hh)}L${cx + I.slotR},${Y2(Hh)}A${I.slotR},${I.slotR} 0 0 1 ${cx - I.slotR},${Y2(Hh)}L${cx - Wd / 2},${Y2(Hh)}Z`,
      fill: "var(--print)", stroke: "var(--fg)", "stroke-width": 0.35 }, s);
    svg("path", { d: arcP(I.channel / 2), ...ghost }, s);
    const half = (rr) => `M${cx - rr},${Y2(ax)}A${rr},${rr} 0 0 0 ${cx + rr},${Y2(ax)}`;          // the ring's lower half, in the slot
    svg("path", { d: half(R) + half(r), ...ghost }, s);
    dimH(cx - Wd / 2, cx + Wd / 2, Y2(0) + 5, `${fmt(Wd, 1)} mm`);
    text(cx, Y2(Hh) - 2.5, `ring ${fmt(I.ringOD, 2)} × ${fmt(I.ringID, 2)} mm, slot ${fmt(I.slotW, 2)} mm wide`);
    text(cx + Wd / 2 + 2, Y2(Hh / 2), `${fmt(Hh, 1)} mm`, "start");
    const wrap = h("div", "sketch-wrap jig"); wrap.append(s); return wrap;
  }
  // The size switch (body tube, motor tube) and the numbers (clearance, ring thickness, ring positions).
  // Each change is one undo step; anything that can't be built is refused with the reason.
  function mjPicker(md, S0, base, host, dims, planWhy, D0) {
    const box = h("div", "mj"), status = h("p", "mj-msg"); status.setAttribute("role", "status"); status.id = "mj-status";
    const save = (m, focus) => {
      const why = mjWhyNot((m.body || base.body), (m.mmt || base.mmt), m.mmt === "custom" ? m.od : null) || planWhy(m);
      if (why) { status.textContent = why.replace(/^./, c => c.toUpperCase()); return false; }
      mjFocus = focus;
      if (JSON.stringify(m) === JSON.stringify(md)) { render(); return true; }
      commit(() => setMods("motor", host, m));
      return true;
    };
    const setTo = (next, focus) => {
      const m = { ...md, body: next.body, mmt: next.mmt };
      if (next.mmt === "custom") m.od = next.od; else delete m.od;
      if (m.body === base.body && m.mmt === base.mmt && (m.mmt !== "custom" || m.od === base.od)) { delete m.body; delete m.mmt; delete m.od; }
      save(m, focus);
    };
    const group = (label, id, opts, curV, onPick) => {
      const lab = h("span", "mj-lab", label); lab.id = "mj-" + id;
      const seg = h("div", "seg mj-seg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-labelledby", lab.id);
      for (const [v, text, why] of opts) {
        const b = button(text, "", () => onPick(v));
        b.dataset.mj = id + ":" + v; b.setAttribute("aria-pressed", String(v === curV));
        if (why) { b.setAttribute("aria-disabled", "true"); b.title = why; b.setAttribute("aria-describedby", status.id); }
        seg.append(b);
      }
      return h("div", "mj-row", lab, seg);
    };
    box.append(group("Body tube", "body", Object.keys(MJ_BODY).map(k => [k, k, mjWhyNot(k, S0.mmt, S0.od)]), S0.body,
      (v) => setTo({ ...S0, body: v }, `[data-mj="body:${v}"]`)));
    box.append(group("Motor size (mm)", "mmt", [...MJ_SIZES.map(k => [k, k, mjWhyNot(S0.body, k, null)]), ["custom", "Other", null]], S0.mmt,
      (v) => v === "custom" ? setTo({ ...S0, mmt: "custom", od: S0.mmt === "custom" ? S0.od : r1(mjOD(S0) * 100) / 100 }, `#mj-od`) : setTo({ ...S0, mmt: v }, `[data-mj="mmt:${v}"]`)));
    const field = (id, label, value, min, max, hint, onSet) => {
      const f = h("label", "fld", label), bx = h("span", "box"), inp = h("input"); inp.type = "number"; inp.id = id; inp.min = min; inp.max = max; inp.step = "any"; inp.value = value; inp.inputMode = "decimal";
      bx.append(inp, h("span", "", "mm")); f.append(bx, h("span", "hint", hint));
      inp.addEventListener("change", () => { const v = Math.round(Number(inp.value) * 100) / 100;
        if (inp.value === "" || !(v >= min && v <= max)) { status.textContent = `${label} can be ${min} to ${max} mm.`; inp.value = value; return; }
        if (!onSet(v)) inp.value = value; });
      return f;
    };
    const setDim = (k, v) => { const dd = { ...(md.dims || {}), [k]: v }; if (v === D0[k]) delete dd[k]; const m = { ...md, dims: dd }; if (!Object.keys(dd).length) delete m.dims; return save(m, "#mj-" + k); };
    const fields = h("div", "mj-fields");
    if (S0.mmt === "custom") fields.append(field("mj-od", "Motor tube outside diameter", S0.od, 8, 60, "Measure it with calipers.", (v) => { setTo({ ...S0, mmt: "custom", od: v }, "#mj-od"); return true; }));
    fields.append(
      field("mj-aft", "Aft ring, from the tube's back end", dims.aft, 0, 400, "To the back face of the ring.", (v) => setDim("aft", v)),
      field("mj-fwd", "Forward ring, from the tube's back end", dims.fwd, 0, 400, "To the back face of the ring.", (v) => setDim("fwd", v)),
      field("mj-thick", "Ring thickness", dims.thick, 1, 8, "Measure your rings.", (v) => setDim("thick", v)),
      field("mj-clearance", "Clearance each side", dims.clearance, 0.05, 0.8, `${G.MOTOR_JIG.clearance} mm suits most printers.`, (v) => setDim("clearance", v)));
    box.append(fields, status);
    return box;
  }

  // CG balance stand, with where the rocket should balance.
  function cgCard() {
    const s = view().summary;
    if (s.cp_mm == null || !s.length_mm) return null;
    const host = firstStage(), md = modsOf("cg", host);
    const optsOf = (mm) => ({ depth: (mm.dims && mm.dims.depth) || undefined });
    const g = G.cgStand(optsOf(md)), prev = g.tris;
    const D = s.reference_diameter_mm, minCg = s.cp_mm - D;      // CG must be at least 1 caliber ahead of the CP
    const out = toolCard("CG balance stand", `A narrow ridge to balance the finished rocket on, ${size3(g.tris)}, prints on its side`);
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
    const item = {
      key: "cg", kind: "cg", group: "tool", name: "balance stand", host, title: "CG balance stand", sub: `balance at ${L(s.cg_mm)}`, preview: prev, el: out,
      set0: { infill: 0.15 }, prev: (mm) => G.cgStand(optsOf(mm)).tris, gkey: (mm) => JSON.stringify(optsOf(mm)), full: (mm) => G.cgStand(optsOf(mm)).tris,
      caps: (mm) => ({ shell: false, wall: null, ribs: null, fillet: null, mouth: null,
        dims: [{ id: "depth", label: "thickness", words: /\b(depth|deep(er)?|thick(er|ness)?|wide(r)?|width|sturdier)\b/, cur: G.cgStand(optsOf(mm)).info.height, min: 20, max: 80 }] }),
      region: () => "", orient: "on its side, the flat triangle face down", orientWhy: "On its side the whole outline is on the bed, so the ridge prints as a straight wall with no overhang.",
      fit: ["Stand it on a flat table; hold the rocket lightly so it doesn't roll off the ridge."],
      fileBase: "CG balance stand", fixes: () => [], sketch: () => polySketch(g.outline, `${L(g.info.width)} wide, ${L(g.info.standHeight)} tall`),
    };
    finish(item);
    return item;
  }

  // ---------------------------------------------------------------- the shared part of every card
  function finish(item) {
    const out = item.el;
    item.chatEl = chatSection(item);
    item.howEl = h("section", "howprint", h("h3", "", "How it prints"), h("p", "note", "Working out the layers…"));
    item.howEl.setAttribute("aria-label", `How the ${item.name} prints`);
    item.printEl = printSection(item);
    item.paperEl = h("div", "paper");
    out.append(item.chatEl, item.howEl, item.printEl, item.paperEl);
    if (Object.keys(modsOf(item.key, item.host)).length) item.sub += ", changed";
  }

  // ---------------------------------------------------------------- how it prints
  function fillHow(item) {
    if (item.howDone) return;
    item.howDone = true;
    setTimeout(() => {
      const md = modsOf(item.key, item.host);
      let a;
      try { a = analysis(item, md); } catch (err) { item.howEl.replaceChildren(h("h3", "", "How it prints"), h("p", "note", "Couldn't work out the layers: " + err.message)); return; }
      const set = a.set, est = a.est, sup = a.sup, mat = S.MAT[prefs.material] || S.MAT.PLA;
      const kids = [h("h3", "", "How it prints"),
        h("p", "note", `It prints ${item.orient}: ${est.layers} layers of ${set.layer} mm, each one a loop of walls with infill inside. ${item.orientWhy}`)];
      kids.push(layerViewer(item, a));
      kids.push(supportBox(item, a));
      kids.push(facts([
        ["Print time", `about ${fmtTime(est.seconds)}`],
        ["Filament", `${fmt(est.meters, 1)} m, ${g1(est.grams)}`],
        ["Part weighs", g1(est.partGrams)],
        [set.supports !== "off" ? "Supports" : "Layers", set.supports !== "off" ? `${g1(est.supportGrams)} (thrown away)` : `${est.layers} × ${set.layer} mm`],
      ]));
      kids.push(h("p", "note", `Estimates for ${mat.name} on a typical printer at its standard speed; fast printers such as a Bambu or a Prusa MK4 take about half the time. Your slicer gives the exact numbers; they should come out within about a third of these.`));
      kids.push(settingsTable(item, set));
      item.howEl.replaceChildren(...kids);
    }, 20);
  }
  function settingsRows(set) {
    const mat = S.MAT[prefs.material] || S.MAT.PLA;
    return [["Layer height", `${set.layer} mm`, "Layer height", "Layer height", "Layer Height"],
      ["Walls", `${set.walls} (${fmt(set.walls * 0.42, 1)} mm)`, "Wall loops", "Perimeters", "Wall Line Count"],
      ["Solid layers top / bottom", `${set.top} / ${set.bottom}`, "Top / Bottom shell layers", "Solid layers: Top / Bottom", "Top Layers / Bottom Layers"],
      ["Infill", `${Math.round(set.infill * 100)}%, grid or gyroid`, "Sparse infill density", "Fill density", "Infill Density"],
      ["Supports", SUP_NAME[set.supports] || "Off", "Enable support (On build plate only)", "Supports", "Generate Support (Touching Buildplate)"],
      ["Brim", set.brim ? `${set.brim} mm` : "None", "Brim type / width", "Brim width", "Build Plate Adhesion Type"],
      ["Nozzle / bed", `${mat.nozzle} °C / ${mat.bed} °C`, "Filament: Nozzle / Bed temperature", "Filament: Temperature / Bed", "Printing Temperature / Build Plate Temperature"],
      ["Cooling fan", mat.fan, "Filament: Cooling fan", "Filament: Cooling", "Fan Speed"]];
  }
  function settingsTable(item, set) {
    const rows = settingsRows(set);
    const wrap = h("div", "psettings");
    const t = h("table", "ptable"); t.append(h("caption", "", "Settings to use"));
    const tb = h("tbody", "");
    for (const r of rows) { const tr = h("tr", ""); tr.append(h("th", "", r[0]), h("td", "", r[1])); tb.append(tr); }
    t.append(tb); wrap.append(t);
    const d = h("details", "more"); d.append(h("summary", "", "What these are called in your slicer"));
    const t2 = h("table", "ptable names"), hd = h("thead", ""), hr = h("tr", "");
    for (const c of ["Setting", "Bambu Studio and OrcaSlicer", "PrusaSlicer", "Cura"]) hr.append(h("th", "", c));
    hd.append(hr); t2.append(hd);
    const b2 = h("tbody", "");
    for (const r of rows) { const tr = h("tr", ""); tr.append(h("th", "", r[0]), h("td", "", r[2]), h("td", "", r[3]), h("td", "", r[4])); b2.append(tr); }
    t2.append(b2);
    const sc = h("div", "table-scroll"); sc.append(t2); d.append(sc);
    wrap.append(d);
    return wrap;
  }
  function eventText(e, a, item, noHint) {
    const mat = a.sup.mat, where = e.inside ? " inside the part" : "", on = a.set.supports !== "off";
    if (e.kind === "floating") return e.inside ? `This layer starts in mid-air inside the part, where no support can reach. It will sag.` :
      `This layer starts in mid-air: nothing is under it. ${on ? "The support printed under it holds it up." : "It needs a support under it."}${item.key === "nose" && !on && !noHint ? " Or ask below to move the bay mouth to the bed." : ""}`;
    if (e.kind === "bridge") return e.ok ? `Bridge: the nozzle stretches plastic about ${L(e.span)} across open space${where}. ${mat.name} bridges up to about ${L(mat.bridge)} with the fan on, so no support.`
      : e.inside ? `A wide bridge (about ${L(e.span)})${where}: no support can reach it, so it sags a little, where no one sees it.`
      : `A bridge of about ${L(e.span)}, longer than ${mat.name} bridges well (${L(mat.bridge)}). ${on ? "Supports hold it up." : "It needs supports."}`;
    return e.inside ? `The inside closes over here, a little more each layer. It's sealed inside the part, so a support couldn't be removed; a little sag inside is fine.`
      : `Steep overhang: each layer sticks out more than about 45° past the one below. ${on ? "Supports hold it up." : "It needs supports."}`;
  }
  function layerNote(item, a, i) {
    const set = a.set, Lr = a.sl.layers[i], z = (i + 1) * set.layer;
    const ev = a.sup.events.find(e => i >= e.from && i <= e.to);
    const X = S.voxels(a.sl), sk = S.skins(a.sl, set.top, set.bottom)[i], frac = X.count[i] ? sk / X.count[i] : 0;
    const sc = S.supportCells(a.sl, set.supports, a.sup.mat.bridge)[i];
    const region = item.region ? item.region(z) : "";
    let txt;
    if (i === 0) txt = `First layer, printed slowly and pressed onto the bed${set.brim ? `; the ${set.brim} mm brim round it helps it stick` : ""}.`;
    else if (ev) txt = eventText(ev, a, item);
    else if (Lr.area < 1e-6) txt = "Nothing printed on this layer.";
    else if (frac > 0.5) txt = `Solid layer: near a top or bottom surface, so it is printed 100% solid${region ? " " + region : ""}.`;
    else txt = `${set.walls} wall loops round every edge${region ? " " + region : ""}, then ${Math.round(set.infill * 100)}% infill wherever there's room inside.`;
    if (sc && !(ev && /Supports hold/.test(txt))) txt += " Grey: support printed under something above, snapped off afterwards.";
    return txt;
  }
  function drawTop(cv, a, i) {
    const ctx = sizeCanvas(cv), w = cv.width, hh = cv.height, b = a.sl.bounds;
    const k = 0.9 * Math.min(w / Math.max(b.size[0], 1), hh / Math.max(b.size[1], 1)), cx = (b.lo[0] + b.hi[0]) / 2, cy = (b.lo[1] + b.hi[1]) / 2;
    const X0 = (x) => w / 2 + (x - cx) * k, Y0 = (y) => hh / 2 - (y - cy) * k;
    const Lr = a.sl.layers[i], set = a.set, X = S.voxels(a.sl);
    S.skins(a.sl, set.top, set.bottom); S.supportCells(a.sl, set.supports, a.sup.mat.bridge);
    const col = { print: cssColor("--print", [180, 205, 245]), wall: cssColor("--airframe", [31, 63, 191]), fill: cssColor("--internal", [63, 77, 120]),
      bad: cssColor("--bad", [184, 38, 43]), warn: cssColor("--warn-fg", [125, 79, 5]), sup: cssColor("--motor", [140, 153, 189]), fg: cssColor("--fg", [14, 28, 71]) };
    const path = () => { ctx.beginPath(); for (const Lp of Lr.loops) Lp.forEach(([x, y], j) => j ? ctx.lineTo(X0(x), Y0(y)) : ctx.moveTo(X0(x), Y0(y))); ctx.closePath(); };
    const cells = (bit, color, alpha, test) => {
      ctx.fillStyle = rgb(color, alpha); const s = X.cs * k + 0.6, base = i * X.N;
      for (let c = 0; c < X.N; c++) { const v = X.v[base + c]; if (!(v & bit) || (test && !test(c, v))) continue;
        const x = X.ox + (c % X.nx) * X.cs, y = X.oy + Math.floor(c / X.nx) * X.cs; ctx.fillRect(X0(x), Y0(y + X.cs), s, s); }
    };
    cells(16, col.sup, 0.55);                                    // supports first, under everything
    if (Lr.loops.length) {
      ctx.save(); path(); ctx.clip("evenodd");
      ctx.fillStyle = rgb(col.print, 1); ctx.fillRect(0, 0, w, hh);
      if (set.infill > 0) {                                      // infill: lines at ±45°, spacing from the density
        const sp = Math.max(1.5, 0.42 / set.infill * k * 2), dir = i % 2 ? 1 : -1;
        ctx.strokeStyle = rgb(col.fill, 0.55); ctx.lineWidth = Math.max(1, 0.42 * k * 0.8); ctx.beginPath();
        for (let x = -hh; x < w + hh; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x + dir * hh, hh); }
        ctx.stroke();
      }
      cells(4, col.fill, 0.75);                                  // solid top and bottom skin
      ctx.lineWidth = 2 * set.walls * 0.42 * k; ctx.strokeStyle = rgb(col.wall, 1); path(); ctx.stroke();
      ctx.restore();
      cells(8, col.bad, 0.85, (c) => i > 0 && X.v[(i - 1) * X.N + c] & 2);    // unsupported, outside
      cells(8, col.warn, 0.85, (c) => i > 0 && !(X.v[(i - 1) * X.N + c] & 2)); // unsupported, sealed inside
      ctx.lineWidth = 1; ctx.strokeStyle = rgb(col.fg, 0.7); path(); ctx.stroke();
    }
  }
  function layerViewer(item, a) {
    const n = a.sl.n, wrap = h("div", "lp"), id = "lp-" + item.key.replace(/\W/g, "");
    const mesh = prepMesh(a.tris);
    const side = h("canvas", "lp-canvas"), top = h("canvas", "lp-canvas");
    side.setAttribute("role", "img"); top.setAttribute("role", "img");
    const figs = h("div", "lp-figs",
      h("figure", "lp-fig", side, h("figcaption", "", "Printed so far")),
      h("figure", "lp-fig", top, h("figcaption", "", "This layer from above")));
    const range = h("input", "lp-range"); range.type = "range"; range.min = 1; range.max = n; range.step = 1; range.id = id;
    const first = a.sup.events[0], start = first ? first.from + 1 : Math.round(n * 0.4);
    range.value = start;
    const lab = h("label", "lp-label", "Layer"); lab.htmlFor = id;
    const outp = h("output", "lp-out"); outp.htmlFor = id;
    const note = h("p", "lp-note");
    let timer = 0;
    const play = button("Play", "btn plain", () => {
      if (timer) { stop(); return; }
      let i = Number(range.value) >= n ? 1 : Number(range.value);
      const step = Math.max(1, Math.round(n / (reduceMotion() ? 8 : 90)));
      play.textContent = "Stop"; play.setAttribute("aria-pressed", "true");
      timer = setInterval(() => { i = Math.min(n, i + step); range.value = i; draw(); if (i >= n) stop(); }, reduceMotion() ? 450 : 45);
    });
    play.setAttribute("aria-pressed", "false");
    const stop = () => { clearInterval(timer); timer = 0; play.textContent = "Play"; play.setAttribute("aria-pressed", "false"); };
    const draw = () => {
      const i = Number(range.value) - 1, z = (i + 1) * a.set.layer, txt = layerNote(item, a, i);
      outp.textContent = `${i + 1} of ${n}, ${L(z)} up`;
      range.setAttribute("aria-valuetext", `Layer ${i + 1} of ${n}, ${L(z)} up. ${txt}`);
      note.textContent = txt;
      side.setAttribute("aria-label", `The ${item.name} printed up to layer ${i + 1}`);
      top.setAttribute("aria-label", `Layer ${i + 1} from above: walls, infill and anything that overhangs`);
      drawMesh(side, mesh, -0.6, 0.55, false, { z, loops: a.sl.layers[i].loops });
      drawTop(top, a, i);
    };
    let raf = 0;
    range.addEventListener("input", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); });
    const jumps = h("div", "lp-jumps");
    const seen = new Set();
    for (const e of a.sup.events.slice(0, 5)) {
      const label = `${e.kind === "bridge" ? "Bridge" : e.kind === "floating" ? "Starts in mid-air" : e.inside ? "Closes over inside" : "Overhang"} at ${L(e.z)}`;
      if (seen.has(label)) continue; seen.add(label);
      jumps.append(button(label, "btn plain small", () => { stop(); range.value = e.from + 1; draw(); range.focus(); }));
    }
    jumps.prepend(button("First layer", "btn plain small", () => { stop(); range.value = 1; draw(); }));
    const legend = h("ul", "lp-legend");
    for (const [cls, t] of [["wall", "Walls"], ["fill", "Infill"], ["skin", "Solid layer"], ["bad", "Overhang outside"], ["warn", "Overhang inside"], ["sup", "Support"]]) legend.append(h("li", "", h("span", "sw " + cls), t));
    wrap.append(figs, h("div", "lp-controls", lab, range, outp, play), note, jumps, legend);
    wrap.addEventListener("redraw", () => requestAnimationFrame(draw));
    requestAnimationFrame(draw);
    return wrap;
  }
  function supportBox(item, a) {
    const sup = a.sup, on = a.set.supports !== "off", box = h("div", "why-box psup");
    const head = h("div", "psup-head", h("h3", "", "Supports"));
    const pill = sup.needed ? (on ? h("span", "pill done", "Supports on") : h("span", "pill failed", "Needs supports")) : on ? h("span", "pill open", "Supports on, not needed") : h("span", "pill done", "No supports needed");
    head.append(pill); box.append(head);
    if (!sup.events.length) box.append(h("p", "", `Every surface rises straight up or leans less than about 45°, so each layer sits on the one below. Leave supports off.`));
    const seen = new Set();
    for (const e of sup.events) { const t = eventText(e, a, item); if (seen.has(t)) continue; seen.add(t); box.append(h("p", "", `At ${L(e.z)}: ${t}`)); }
    if (sup.needed && !on) box.append(h("p", "", `Turn supports on, touching the build plate only, or ask in the chat for a way round it.`));
    if (sup.needed && on) box.append(h("p", "", `The supports add about ${g1(a.est.supportGrams)} of plastic you snap off after printing. ${item.key === "nose" ? "Or ask the chat to move the bay mouth to the bed, and print with no supports at all." : ""}`));
    return box;
  }

  // ---------------------------------------------------------------- print it: files, slicers, paper
  const SLICERS = {
    bambu: ["Bambu Studio", (s) => [
      "Open Bambu Studio and choose File > Import > Import 3MF/STL/STEP… (Ctrl+I), then pick the 3MF file.",
      "At the top left, choose your printer, the filament (Generic or Bambu " + prefs.material + ") and the 0.20 mm Standard process.",
      `In the process settings: Wall loops ${s.walls}, Top / Bottom shell layers ${s.top} / ${s.bottom}, Sparse infill density ${Math.round(s.infill * 100)}%${s.layer !== 0.2 ? `, Layer height ${s.layer} mm` : ""}.`,
      s.supports === "off" ? "Support: leave Enable support off." : `Support: tick Enable support${s.supports === "buildplate" ? " and set it to On build plate only" : ""}.`,
      "Leave the part standing the way it opens; don't auto-orient it.",
      "Press Slice plate and check the time and weight, then Print plate (over Wi-Fi or LAN), or Export G-code to the SD card."]],
    prusa: ["PrusaSlicer", (s) => [
      "Open PrusaSlicer and choose File > Import > Import STL/3MF/STEP/OBJ… (Ctrl+I), then pick the 3MF file.",
      "Pick your printer, the " + prefs.material + " filament and the 0.20mm QUALITY (or SPEED) print profile.",
      `The 3MF carries this part's settings (${s.walls} perimeters, ${Math.round(s.infill * 100)}% infill, ${s.top}/${s.bottom} solid layers${s.supports !== "off" ? ", supports" : ""}); check they show under the part in the list on the right. If they don't, set them in Print Settings.`,
      `Supports: ${s.supports === "off" ? "None" : s.supports === "buildplate" ? "Support on build plate only" : "Everywhere"}. Brim: ${s.brim ? s.brim + " mm" : "none"}.`,
      "Press Slice now, then Send to printer (PrusaLink or Prusa Connect), or Export G-code to a USB stick or SD card."]],
    cura: ["Cura", (s) => [
      "Open Cura and choose File > Open File(s)… (Ctrl+O), then pick the 3MF (or STL) file.",
      "Choose your printer and the " + prefs.material + " material, then open Print settings > Custom.",
      `Set Layer Height ${s.layer} mm, Wall Line Count ${s.walls}, Top Layers ${s.top}, Bottom Layers ${s.bottom}, Infill Density ${Math.round(s.infill * 100)}%.`,
      s.supports === "off" ? "Leave Generate Support unticked." : `Tick Generate Support${s.supports === "buildplate" ? " and set Support Placement to Touching Buildplate" : ""}.`,
      `Build Plate Adhesion Type: ${s.brim ? "Brim" : "Skirt"}. Don't rotate the part.`,
      "Press Slice, then Save to Disk (or to the removable drive), or Print over network if your printer is set up for it."]],
    orca: ["OrcaSlicer", (s) => [
      "Open OrcaSlicer and choose File > Import > Import 3MF/STL/STEP… (Ctrl+I), then pick the 3MF file.",
      "Choose your printer, the " + prefs.material + " filament and a 0.20 mm Standard process.",
      `On the Strength tab: Wall loops ${s.walls}, Top / Bottom shell layers ${s.top} / ${s.bottom}, Sparse infill density ${Math.round(s.infill * 100)}%${s.layer !== 0.2 ? `; Quality tab: Layer height ${s.layer} mm` : ""}.`,
      s.supports === "off" ? "Support tab: leave Enable support off." : `Support tab: tick Enable support${s.supports === "buildplate" ? " and On build plate only" : ""}.`,
      "Press Slice plate, then Print plate, or Export G-code to an SD card."]],
  };
  function printSection(item) {
    const sec = h("section", "printit"); sec.setAttribute("aria-label", `Print the ${item.name}`);
    sec.append(h("h3", "", "Print it"),
      h("p", "note", "The 3MF opens in every slicer with the part already standing the way it prints, on the middle of the bed, and carries the settings for PrusaSlicer. In the other slicers, set them from the table in How it prints."));
    const status = h("p", "note"); status.setAttribute("role", "status");
    const md = () => modsOf(item.key, item.host);
    sec.append(h("div", "actions",
      button("Download 3MF", "btn primary", () => { const f = filesFor(item, md()); save(fileName(`${window.builder.rocketName()} - ${item.fileBase}.3mf`), f.threemf(), "model/3mf"); status.textContent = "Saved the 3MF. Open it in your slicer as below."; }),
      button("Download STL", "btn", () => { const f = filesFor(item, md()); for (const o of f.objects) save(fileName(`${window.builder.rocketName()} - ${o.name}.stl`), G.stl(o.tris, o.name)); status.textContent = "Saved the STL: geometry only, so set the settings yourself."; }),
      button("Print drawing", "btn plain", () => printPaper(item))), status);
    const seg = h("div", "seg pslicers"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Your slicer");
    const steps = h("ol", "psteps");
    const show = () => {
      const s = settingsOf(item, md());
      seg.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.slicer === prefs.slicer)));
      steps.replaceChildren(...(SLICERS[prefs.slicer] || SLICERS.bambu)[1](s).map(t => h("li", "", t)));
    };
    for (const [k, [name]] of Object.entries(SLICERS)) { const b = button(name, "", () => { prefs.slicer = k; savePrefs(); show(); }); b.dataset.slicer = k; seg.append(b); }
    sec.append(h("p", "pslicer-lab", "Open it in your slicer"), seg, steps);
    show();
    sec.append(h("p", "note", "Sending straight to a printer: Athens can't. A web page isn't allowed to reach printers on your home or school network, so save the file and send it from your slicer, which can (Bambu, PrusaLink, OctoPrint) or use an SD card or USB stick."));
    const d = h("details", "more"); d.append(h("summary", "", "Fitting it"));
    const ul = h("ul", "choice"); for (const l of item.fit || []) ul.append(h("li", "", l)); d.append(ul);
    sec.append(d);
    return sec;
  }
  // the meshes and settings that go in the files
  function filesFor(item, md) {
    const s = settingsOf(item, md);
    const objects = item.many ? item.many(md) : [{ name: item.fileBase, tris: item.full(md) }];
    const prusa = { layer_height: s.layer, perimeters: s.walls, top_solid_layers: s.top, bottom_solid_layers: s.bottom, fill_density: Math.round(s.infill * 100) + "%",
      support_material: s.supports === "off" ? 0 : 1, support_material_buildplate_only: s.supports === "buildplate" ? 1 : 0, brim_width: s.brim || 0 };
    const text = [`Athens Rocket Designer: ${item.title} for ${window.builder.rocketName()}`, `Prints ${item.orient}. Filament: ${prefs.material}.`, "",
      ...settingsRows(s).map(r => `${r[0]}: ${r[1]}   (Bambu/Orca: ${r[2]}; PrusaSlicer: ${r[3]}; Cura: ${r[4]})`), "",
      ...listOf(NOTES, item.key, item.host).map(n => "Note: " + n.text)].join("\r\n");
    const desc = `${item.title}. Prints ${item.orient}. ${settingsRows(s).slice(0, 5).map(r => `${r[0]} ${r[1]}`).join("; ")}.`;
    return { objects, settings: s,
      threemf: () => G.threemf(objects.map(o => ({ ...o, settings: prusa })), { title: item.title, description: desc, text }) };
  }
  // Paper: the drawing at full size when it fits the page, with the settings and notes.
  function printPaper(item) {
    const md = modsOf(item.key, item.host), s = settingsOf(item, md);
    const src = item.sketch ? item.sketch().querySelector("svg") : item.el.querySelector(".sketch-wrap svg");
    const p = item.paperEl;
    p.replaceChildren(h("p", "paper-sub", `${window.builder.rocketName()}: ${item.title}, ${prefs.material}, prints ${item.orient}`));
    if (src) {
      const s2 = src.cloneNode(true), vb = s2.getAttribute("viewBox").split(/\s+/).map(Number), wmm = vb[2], hmm = vb[3];
      const k = Math.min(1, 175 / wmm, 200 / hmm);
      s2.setAttribute("width", `${(wmm * k).toFixed(2)}mm`); s2.setAttribute("height", `${(hmm * k).toFixed(2)}mm`);
      p.append(h("div", "paper-draw", s2));
      if (k < 1) p.append(h("p", "paper-sub", `Scaled to ${Math.round(k * 100)}% to fit the page: not full size. Use the numbers on the drawing.`));
      else {
        const bar = svg("svg", { width: "50mm", height: "6mm", viewBox: "0 0 50 6", class: "paper-bar" });
        svg("rect", { x: 0, y: 1, width: 50, height: 2.5, fill: "#000" }, bar);
        p.append(h("div", "paper-check", bar, h("span", "", "Full size. This bar should measure 50 mm; if it doesn't, print again at 100% (Actual size).")));
      }
    }
    const t = h("table", "ptable"), tb = h("tbody", "");
    for (const r of settingsRows(s)) { const tr = h("tr", ""); tr.append(h("th", "", r[0]), h("td", "", r[1])); tb.append(tr); }
    t.append(tb); p.append(t);
    const notes = listOf(NOTES, item.key, item.host);
    if (notes.length) { const ul = h("ul", "choice"); for (const n of notes) ul.append(h("li", "", n.text)); p.append(h("h3", "", "Notes"), ul); }
    document.body.classList.add("printing-part");
    const done = () => { document.body.classList.remove("printing-part"); removeEventListener("afterprint", done); };
    addEventListener("afterprint", done);
    window.print();
    setTimeout(() => { if (!matchMedia("print").matches) done(); }, 1500);
  }

  // ---------------------------------------------------------------- chat
  const pending = new Map(), lastChips = new Map();
  let focusChat = null;
  function chatSection(item) {
    const sec = h("section", "pchat"), id = "pchat-" + item.key.replace(/\W/g, "");
    sec.setAttribute("aria-labelledby", id + "-h");
    const head = h("h3", "", "Change this part"); head.id = id + "-h";
    sec.append(head, h("p", "note", `Ask in your own words: walls, ribs, fillets, infill, supports, a size, or a load such as "30 N sideways". Athens works it out in your browser and shows the change before and after; every change can be undone. Notes ("note: check the fit before gluing") are kept with the part.`));
    item.notesEl = h("div", "pnotes");
    item.logEl = h("div", "pchat-log"); item.logEl.setAttribute("role", "log"); item.logEl.setAttribute("aria-live", "polite"); item.logEl.setAttribute("aria-label", `Conversation about the ${item.name}`);
    item.chipsEl = h("div", "pchat-chips");
    const form = h("form", "pchat-form"), input = h("input", "pchat-input"), lab = h("label", "sr-only", `Ask for a change to the ${item.name}`);
    input.type = "text"; input.id = id + "-in"; input.maxLength = 300; input.autocomplete = "off"; lab.htmlFor = input.id;
    input.placeholder = item.kind === "trans" ? "e.g. add structural support to hold 30 N" : item.kind === "nose" ? "e.g. add 4 ribs inside the shoulder" : "e.g. make it 5 mm taller";
    form.append(lab, input, h("button", "btn primary", "Send"));
    form.querySelector("button").type = "submit";
    form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value; input.value = ""; send(item, v); });
    item.inputEl = input;
    sec.append(item.notesEl, item.logEl, item.chipsEl, form);
    refreshChat(item);
    return sec;
  }
  function refreshChat(item) {
    const log = listOf(CHAT, item.key, item.host), notes = listOf(NOTES, item.key, item.host);
    item.notesEl.replaceChildren();
    if (notes.length) {
      const ul = h("ul", "pnote-list");
      notes.forEach((n, i) => ul.append(h("li", "", h("span", "", n.text),
        button("Remove", "btn plain small", () => { keep(() => { const p = hostPart(item.host); const all = { ...(p[NOTES] || {}) }; all[item.key] = (all[item.key] || []).filter((_, j) => j !== i); if (!all[item.key].length) delete all[item.key]; if (Object.keys(all).length) p[NOTES] = all; else delete p[NOTES]; }); refreshChat(item); }))));
      item.notesEl.append(h("p", "pnote-head", "Notes for this part"), ul);
    }
    const lastChange = [...log].reverse().find(e => e.change && !e.change.undone);
    item.logEl.replaceChildren(...log.map(e => msgEl(item, e, e === lastChange)));
    item.logEl.hidden = !log.length;
    const last = log[log.length - 1];
    const chips = lastChips.has(item.key) ? lastChips.get(item.key) : !log.length ? starters(item) : (last && last.who === "athens" && last.chips) || [];
    item.chipsEl.replaceChildren(...chips.map(c => chipEl(item, c)));
    item.logEl.scrollTop = item.logEl.scrollHeight;
    item.logEl.querySelectorAll(".pchat-snap").forEach(cv => cv.dispatchEvent(new Event("redraw")));
  }
  function starters(item) {
    const caps = item.caps(modsOf(item.key, item.host));
    if (item.kind === "trans") return ["Add structural support to the transition to support 30 N of force", "Add 4 ribs", "Will it hold 30 N sideways?"];
    if (item.kind === "nose") return ["Add 4 ribs inside the shoulder", "Print it without supports", "How strong is it?"];
    if (item.kind === "motor") return [`For ${caps.mount.body === "BT-80" ? "BT-70" : "BT-80"}`, "Rings 3.2 mm thick", "Ring spacing 80 mm", "It's too tight"];
    return [caps.wall ? "Make it thicker" : "More infill", caps.dims[0] ? `Make the ${caps.dims[0].label} bigger` : "How strong is it?", "Note: print two of these"];
  }
  function chipEl(item, c) {
    const o = typeof c === "string" ? { label: c, send: c } : c;
    return button(o.label, "btn plain small chip", () => { if (o.open) { selKey = o.open; focusChat = o.open; showSelected(); return; } send(item, o.send || o.label); });
  }
  function msgEl(item, e, isLast) {
    const m = h("div", "pmsg " + (e.who === "you" ? "you" : "athens"));
    m.append(h("span", "pmsg-who", e.who === "you" ? "You" : "Athens"), h("p", "", e.text));
    if (e.change) {
      const ch = e.change;
      const t = h("table", "ptable diff"), hd = h("thead", ""), hr = h("tr", "");
      for (const c of ["", "Before", "After"]) hr.append(h("th", "", c));
      hd.append(hr); t.append(hd);
      const tb = h("tbody", "");
      for (const r of ch.rows) { const tr = h("tr", r[3] ? "moved" : ""); tr.append(h("th", "", r[0]), h("td", "", r[1]), h("td", "", r[2])); tb.append(tr); }
      t.append(tb);
      const sc = h("div", "table-scroll"); sc.append(t);
      const pics = h("div", "pchat-pics");
      try {
        pics.append(h("figure", "", snap(item.prev(ch.before || {}), `The ${item.name} before, cut in half`), h("figcaption", "", "Before")),
          h("figure", "", snap(item.prev(ch.after || {}), `The ${item.name} after, cut in half`), h("figcaption", "", "After")));
      } catch {}
      m.append(h("div", "pchat-change", pics, sc));
      if (ch.undone) m.append(h("p", "pmsg-undone", "Undone."));
      else if (isLast) m.append(h("div", "actions", button("Undo this change", "btn plain small", () => undo(item, null))));
    }
    return m;
  }
  // a reply that changes nothing: kept with the design, no undo step
  function reply(item, userText, text, chips = [], pend = null) {
    if (pend) pending.set(item.key, pend); else pending.delete(item.key);
    lastChips.delete(item.key);
    keep(() => { if (userText) pushTo(CHAT, item.key, item.host, { who: "you", text: userText, at: Date.now() });
      pushTo(CHAT, item.key, item.host, { who: "athens", text, at: Date.now(), ...(chips.length ? { chips } : {}) }); });
    refreshChat(item);
    item.inputEl.focus({ preventScroll: true });
  }
  function mergeMods(md, ch) {
    const out = clone(md);
    if ("wall" in ch) out.wall = ch.wall;
    if ("ribs" in ch) { if (ch.ribs) out.ribs = ch.ribs; else delete out.ribs; }
    if ("fillet" in ch) { if (ch.fillet) out.fillet = ch.fillet; else delete out.fillet; }
    if ("mouth" in ch) { if (ch.mouth === 0) out.mouth = 0; else delete out.mouth; }
    if ("flip" in ch) out.flip = ch.flip;
    if ("body" in ch) out.body = ch.body;
    if ("mmt" in ch) { out.mmt = ch.mmt; if (ch.mmt === "custom") out.od = ch.od; else delete out.od; }
    if (ch.set) out.set = { ...(out.set || {}), ...ch.set };
    if (ch.dims) out.dims = { ...(out.dims || {}), ...ch.dims };
    return out;
  }
  const ribTxt = (r) => r ? `${r.n} ribs, ${r.h} mm tall` : "none";
  function diffRows(item, before, after, A, B) {
    const rows = [], cb = item.caps(before), ca = item.caps(after), sb = A.set, sa = B.set;
    const add = (k, x, y) => { if (x !== y) rows.push([k, x, y, true]); };
    if (cb.wall && ca.wall) add(cb.wall.label[0].toUpperCase() + cb.wall.label.slice(1), `${cb.wall.cur} mm`, `${ca.wall.cur} mm`);
    if (cb.ribs) add("Ribs", ribTxt(before.ribs), ribTxt(after.ribs));
    if (cb.fillet) add("Fillets", before.fillet ? `${before.fillet} mm` : "none", after.fillet ? `${after.fillet} mm` : "none");
    if (cb.mouth) add("Bay mouth", (before.mouth ?? 5) === 0 ? "on the bed" : "5 mm up", (after.mouth ?? 5) === 0 ? "on the bed" : "5 mm up");
    if (before.flip !== after.flip && item.canFlip) add("On the bed", "as before", "flipped over");
    if (cb.mount && ca.mount) { add("Body tube", cb.mount.body, ca.mount.body); add("Motor tube", `${fmt(cb.mount.od, 2)} mm`, `${fmt(ca.mount.od, 2)} mm`); }
    const dimTxt = (d, v) => d.mm ? `${fmt(v, 2)} mm` : L(v);
    for (const d of cb.dims) { const e = ca.dims.find(x => x.id === d.id); if (e) add(d.label[0].toUpperCase() + d.label.slice(1), dimTxt(d, d.cur), dimTxt(d, e.cur)); }
    add("Walls (perimeters)", String(sb.walls), String(sa.walls));
    add("Infill", `${Math.round(sb.infill * 100)}%`, `${Math.round(sa.infill * 100)}%`);
    add("Layer height", `${sb.layer} mm`, `${sa.layer} mm`);
    add("Supports", SUP_NAME[sb.supports], SUP_NAME[sa.supports]);
    rows.push(["Printed weight", g1(A.est.partGrams), g1(B.est.partGrams)]);
    rows.push(["Breaks along the rocket", `about ${fmtN(A.str.axial)}`, `about ${fmtN(B.str.axial)}`]);
    rows.push(["Breaks sideways", `about ${fmtN(A.str.side)}`, `about ${fmtN(B.str.side)}`]);
    rows.push(["Print time", fmtTime(A.est.seconds), fmtTime(B.est.seconds)]);
    if (sa.supports !== "off" || sb.supports !== "off") rows.push(["Support plastic", g1(A.est.supportGrams), g1(B.est.supportGrams)]);
    return rows;
  }
  function rocketLine(item, dg) {
    if (item.onRocket && item.onRocket()) return ` The rocket's weight and stability are updated (${signed(dg)} on the rocket).`;
    if (item.kind === "nose" || item.kind === "cap" || item.kind === "trans") return " This print isn't on the rocket yet: press Use under Options to put it on.";
    return "";
  }
  function applyChange(item, userText, before, after, lead) {
    const A = analysis(item, before), B = analysis(item, after);
    const rows = diffRows(item, before, after, A, B), dg = B.est.partGrams - A.est.partGrams;
    const text = `${lead}${Math.abs(dg) >= 0.5 ? ` It prints ${signed(dg)} (${g1(B.est.partGrams)}).` : ""}${rocketLine(item, dg)}`;
    pending.delete(item.key); lastChips.delete(item.key);
    focusChat = item.key;
    commit(() => {
      setMods(item.key, item.host, after);
      if (userText) pushTo(CHAT, item.key, item.host, { who: "you", text: userText, at: Date.now() });
      pushTo(CHAT, item.key, item.host, { who: "athens", text, at: Date.now(), change: { rows, before, after } });
      if (item.sync) item.sync();
    });
  }
  function undo(item, userText) {
    const log = listOf(CHAT, item.key, item.host), idx = log.map(e => !!(e.change && !e.change.undone)).lastIndexOf(true);
    if (idx < 0) { reply(item, userText, "There's no change to undo on this part."); return; }
    const ch = log[idx].change, before = ch.before || {}, after = modsOf(item.key, item.host);
    const A = analysis(item, after), B = analysis(item, before), dg = B.est.partGrams - A.est.partGrams;
    pending.delete(item.key); lastChips.delete(item.key); focusChat = item.key;
    commit(() => {
      const p = hostPart(item.host), all = { ...(p[CHAT] || {}) }, list = (all[item.key] || []).slice();
      list[idx] = { ...list[idx], change: { ...ch, undone: true } }; all[item.key] = list; p[CHAT] = all;
      setMods(item.key, item.host, before);
      if (userText) pushTo(CHAT, item.key, item.host, { who: "you", text: userText, at: Date.now() });
      pushTo(CHAT, item.key, item.host, { who: "athens", text: `Undone: the ${item.name} is back as it was before that change (${g1(B.est.partGrams)}, ${signed(dg)}).${rocketLine(item, dg)}`, at: Date.now() });
      if (item.sync) item.sync();
    });
  }
  const modelNote = (a) => `This is an estimate: ${(S.MAT[prefs.material] || S.MAT.PLA).name} at ${a.str.mpa} MPa across the layers (layer bonding is the weak direction), on the plastic in the weakest layer, with a safety factor of ${S.SAFETY}. It isn't a guarantee: print one and test it before you trust it.`;
  const testTip = (F, dir) => dir === "axial" ? `To test: hang ${fmt(F * S.SAFETY / 9.81 * 1000, 0)} g (twice the load) from it for a minute, pulling along its length, and look for cracks between layers.` :
    `To test: clamp one end, hang ${fmt(F * S.SAFETY / 9.81 * 1000, 0)} g (twice the load) from the other end sideways for a minute, and look for cracks between layers.`;
  function candidates(item, md) {
    const caps = item.caps(md), out = [], W0 = caps.wall;
    const set = settingsOf(item, md);
    if (W0) for (let w = W0.cur + W0.step; w <= W0.max + 1e-9; w += W0.step) out.push({ m: mergeMods(md, { wall: r1(w) }), what: `${W0.label} ${W0.cur} → ${r1(w)} mm` });
    if (caps.ribs) {
      const wmax = W0 ? W0.max : null;
      for (const ribs of [{ n: 6, h: 3, t: 2 }, { n: 8, h: 4, t: 2.4 }]) {
        out.push({ m: mergeMods(md, { ribs }), what: `${ribs.n} ribs ${ribs.h} mm tall` });
        if (wmax) out.push({ m: mergeMods(md, { ribs, wall: wmax }), what: `${W0.label} ${wmax} mm and ${ribs.n} ribs ${ribs.h} mm tall` });
      }
    }
    if (!caps.shell) for (const inf of [0.4, 0.7, 1]) if (inf > set.infill) {
      out.push({ m: mergeMods(md, { set: { infill: inf } }), what: `infill ${Math.round(set.infill * 100)}% → ${Math.round(inf * 100)}%` });
      if (W0) out.push({ m: mergeMods(md, { set: { infill: inf }, wall: W0.max }), what: `infill ${Math.round(inf * 100)}% and ${W0.label} ${W0.max} mm` });
    }
    return out;
  }
  function loadCheck(item, userText, r, md) {
    const need = r.F * S.SAFETY, dirTxt = r.dir === "axial" ? "along the rocket" : "sideways (held at one end, pushed at the other)";
    const capOf = (a) => r.dir === "axial" ? a.str.axial : a.str.side;
    const A = analysis(item, md), c0 = capOf(A);
    if (c0 >= need) {
      reply(item, userText, `Yes, as it is. I estimate the ${item.name} breaks at about ${fmtN(c0)} ${dirTxt}, ${fmt(c0 / r.F, 0)} times your ${r.label}, so it clears the safety factor of ${S.SAFETY} and I didn't change anything. ${modelNote(A)} ${testTip(r.F, r.dir)}`,
        [item.caps(md).ribs ? "Add 4 ribs anyway" : null, "How strong is it?"].filter(Boolean));
      return;
    }
    let best = null;
    for (const c of candidates(item, md)) {
      const a = analysis(item, c.m), cap = capOf(a);
      if (!best || cap > best.cap) best = { ...c, cap };
      if (cap >= need) {
        applyChange(item, userText, md, c.m, `As it was, I estimate it breaks at about ${fmtN(c0)} ${dirTxt}: not enough for ${r.label} with a safety factor of ${S.SAFETY} (it needs ${fmtN(need)}). I changed the ${c.what}: now about ${fmtN(cap)}, ${fmt(cap / r.F, 1)} times the load. ${modelNote(a)} ${testTip(r.F, r.dir)}`);
        return;
      }
    }
    reply(item, userText, `I can't make the ${item.name} hold ${r.label} ${dirTxt} with a safety factor of ${S.SAFETY}. As it is, I estimate it breaks at about ${fmtN(c0)}${best ? `; the strongest I can make it (${best.what}) breaks at about ${fmtN(best.cap)}, so plan on no more than ${fmtN(best.cap / S.SAFETY)}` : ""}. I left it unchanged. ` +
      `A printed part this size isn't the right part for that load: carry it with something else (a plywood bulkhead, a coupler, the shock cord's mount), or ask me to check a smaller load. ${modelNote(A)}`,
      ["How strong is it?"]);
  }
  function strengthReply(item, userText, md) {
    const a = analysis(item, md), s = a.str;
    reply(item, userText, `I estimate the ${item.name} breaks at about ${fmtN(s.axial)} pulled or pushed along the rocket, and about ${fmtN(s.side)} pushed sideways at one end while the other is held. With the safety factor of ${S.SAFETY}, plan on at most ${fmtN(s.axial / S.SAFETY)} and ${fmtN(s.side / S.SAFETY)}. The weakest layer sideways is ${L(s.sideZ)} up from the bed${item.region && item.region(s.sideZ) ? ", " + item.region(s.sideZ) : ""}. ${modelNote(a)}`,
      ["Will it hold 30 N sideways?", item.caps(md).wall ? "Thicker walls" : "More infill"]);
  }
  function supportsReply(item, userText, r, md) {
    const a = analysis(item, md), set = a.set, need = a.sup.needed, outside = a.sup.events.some(e => !e.inside);
    const fixes = need ? item.fixes(md) : [];
    if (r.want === null) {
      const bits = a.sup.events.length ? [...new Set(a.sup.events.map(e => `At ${L(e.z)}: ${eventText(e, a, item, true)}`))].join(" ") : "Every surface rises straight up or leans less than about 45°.";
      reply(item, userText, `${need ? "Yes, it needs supports" : "No supports are needed"}${need && set.supports !== "off" ? ", and they're on" : ""}. ${bits}`,
        [...fixes.map(f => ({ label: f.label, send: f.label })), need && set.supports === "off" ? "Add print supports" : null].filter(Boolean));
      return;
    }
    if (r.want === "off") {
      if (!need) {
        if (set.supports === "off") reply(item, userText, `Supports are already off, and nothing on the ${item.name} needs them.`);
        else applyChange(item, userText, md, mergeMods(md, { set: { supports: "off" } }), `Supports off: nothing on the ${item.name} needs them.`);
        return;
      }
      if (fixes.length) {
        const f = fixes[0];
        reply(item, userText, `Without supports, ${eventText(a.sup.bad[0], { ...a, set: { ...set, supports: "off" } }, item, true).replace(/^./, c => c.toLowerCase())} To print it with no supports I can ${f.label.toLowerCase()}: ${f.why}. Shall I?`,
          ["Yes", "No"], { type: "confirm", changes: { ...f.changes, set: { supports: "off" } } });
      } else reply(item, userText, `I wouldn't: ${eventText(a.sup.bad[0], { ...a, set: { ...set, supports: "off" } }, item, true).replace(/^./, c => c.toLowerCase())} I don't have a way to reshape or turn this part so it avoids that, so keep supports on (touching the build plate only).`);
      return;
    }
    if (!need && !outside) {
      reply(item, userText, `Nothing on the ${item.name} needs supports: every layer sits on the one below${a.sup.events.length ? ", and the overhangs inside can't be reached by a support anyway" : ""}. Supports would only waste plastic and leave marks. Add them anyway?`,
        ["Yes", "No"], { type: "confirm", changes: { set: { supports: r.want } } });
      return;
    }
    if (set.supports === r.want) { reply(item, userText, `Supports are already ${SUP_NAME[r.want].toLowerCase()}.`); return; }
    applyChange(item, userText, md, mergeMods(md, { set: { supports: r.want } }), `Supports ${SUP_NAME[r.want].toLowerCase()}. They're in the 3MF settings and the layer preview (grey); snap them off after printing.`);
  }
  function orientReply(item, userText, md) {
    if (!item.canFlip) { reply(item, userText, `I can't turn the ${item.name}: it prints best ${item.orient}. ${item.orientWhy}`); return; }
    const cur = md.flip ?? null, A = analysis(item, md);
    const flipped = mergeMods(md, { flip: !(cur ?? G.transition(transOptsFor(item, md)).info.upsideDown) });
    const B = analysis(item, flipped);
    if (B.sup.needed && !A.sup.needed) {
      reply(item, userText, `Flipped over, ${eventText(B.sup.bad[0], B, item).replace(/^./, c => c.toLowerCase())} The way it is now needs no supports. Flip it anyway?`, ["Yes", "No"], { type: "confirm", changes: { flip: flipped.flip } });
      return;
    }
    applyChange(item, userText, md, flipped, `Flipped: the other end now goes on the bed.${B.sup.needed ? " It needs supports this way." : " It still needs no supports."}`);
  }
  const transOptsFor = (item, md) => transOpts(hostPart(item.host), md);
  function changeReply(item, userText, r, md) {
    const ch = r.changes, caps = item.caps(md);
    // more perimeters than a thin shell can hold do nothing: offer the wall that fits them
    if (ch.set && ch.set.walls && caps.shell && caps.wall) {
      const T = ch.wall ?? caps.wall.cur, fit = Math.max(1, Math.floor(T / 0.4 + 0.05));
      if (ch.set.walls > fit) {
        const need = r1(Math.min(caps.wall.max, ch.set.walls * 0.4));
        reply(item, userText, `The wall is ${T} mm, so ${fit} lines already fill it solid: ${ch.set.walls} perimeters would change nothing. ${need >= ch.set.walls * 0.4 - 1e-9 ? `Make the wall ${need} mm so ${ch.set.walls} lines fit?` : `Even the thickest wall I'll make (${caps.wall.max} mm) holds only ${Math.floor(caps.wall.max / 0.4)} lines.`}`,
          need >= ch.set.walls * 0.4 - 1e-9 ? ["Yes", "No"] : [], need >= ch.set.walls * 0.4 - 1e-9 ? { type: "confirm", changes: { wall: need, set: { walls: ch.set.walls } } } : null);
        return;
      }
    }
    if (item.mapChange) item.mapChange(ch, md);
    const after = mergeMods(md, ch);
    if (JSON.stringify(after) === JSON.stringify(md)) { reply(item, userText, "That's already how it is, so nothing changed."); return; }
    const bad = item.check && item.check(after);
    if (bad) { reply(item, userText, `I can't: ${bad}. I left it as it is.`); return; }
    const parts = [];
    if ("wall" in ch) parts.push(`${caps.wall ? caps.wall.label : "wall"} ${ch.wall} mm`);
    if ("ribs" in ch) parts.push(ch.ribs ? `${ch.ribs.n} ribs ${ch.ribs.h} mm tall and ${ch.ribs.t} mm thick${item.kind === "nose" ? " inside the shoulder" : " along the inside"}` : "no ribs");
    if ("fillet" in ch) parts.push(ch.fillet ? `${ch.fillet} mm fillets inside, where the shoulder${item.kind === "nose" ? " and the bay tube meet the bulkhead" : "s meet the body"} (45°, so they print without support)` : "no fillets");
    if ("mouth" in ch) parts.push(ch.mouth === 0 ? "the bay mouth on the bed, so the bay tube no longer starts in mid-air" : "the bay mouth back 5 mm up");
    if ("flip" in ch) parts.push("the other end on the bed");
    if ("body" in ch) parts.push(`sized for a ${ch.body}`);
    if ("mmt" in ch) parts.push(ch.mmt === "custom" ? `a ${fmt(ch.od, 2)} mm motor tube` : `a ${ch.mmt} mm motor tube`);
    if (ch.set) for (const [k, v] of Object.entries(ch.set)) parts.push(k === "walls" ? `${v} perimeters` : k === "infill" ? `${Math.round(v * 100)}% infill` : k === "layer" ? `${v} mm layers` : k === "supports" ? `supports ${SUP_NAME[v].toLowerCase()}` : `${k} ${v}`);
    if (ch.dims) for (const [k, v] of Object.entries(ch.dims)) { const d = caps.dims.find(x => x.id === k); parts.push(`${d ? d.label : k} ${d && d.mm ? fmt(v, 2) + " mm" : L(v)}`); }
    let extra = "";
    if (ch.set && ch.set.infill != null && caps.shell) extra = " This part is nearly all wall, so infill only fills the few solid spots.";
    if ("mouth" in ch && ch.mouth === 0) { after.set = { ...(after.set || {}), supports: "off" }; extra += " Supports are off now: nothing else needs them."; }
    applyChange(item, userText, md, after, `${r.note ? r.note + " " : ""}Done: ${parts.join(", ")}.${extra}`);
  }
  function send(item, raw) {
    const text = String(raw || "").trim().slice(0, 300);
    if (!text || !item) return;
    const md = modsOf(item.key, item.host);
    const ctx = { kind: item.kind, name: item.name, unit: W().unit().len, pending: pending.get(item.key) || null, caps: item.caps(md), set: settingsOf(item, md),
      others: built.filter(b => b.key !== item.key).map(b => ({ key: b.key, kind: b.kind, name: b.name })), accelG: accelG() };
    let r;
    try { r = C.parse(text, ctx); } catch (err) { r = { type: "cant", text: "I couldn't read that (" + err.message + "). " + C.HELP }; }
    try {
      switch (r.type) {
        case "ask": reply(item, text, r.text, r.chips, r.pending); break;
        case "info": reply(item, text, r.text, r.chips || []); break;
        case "cant": reply(item, text, r.text, [...(r.noteable ? [{ label: "Keep it as a note", send: "note: " + r.noteable }] : []), ...(r.chips || [])].slice(0, 4)); break;
        case "other-part": reply(item, text, r.text, [{ label: `Open the ${r.name}`, open: r.key }]); break;
        case "undo": undo(item, text); break;
        case "reset":
          if (!Object.keys(md).length) reply(item, text, `The ${item.name} has no changes; it's as Athens designed it.`);
          else applyChange(item, text, md, {}, `Back to the ${item.name} as Athens designed it: every change from this chat is taken out.`);
          break;
        case "strength": strengthReply(item, text, md); break;
        case "load": loadCheck(item, text, r, md); break;
        case "supports": supportsReply(item, text, r, md); break;
        case "orient": orientReply(item, text, md); break;
        case "material":
          reply(item, text, `The filament is picked for every part at the top of this tab (Filament). Choose ${r.mat === "ABS" ? "ABS / ASA" : r.mat} there and the weights, print time, settings and strength all follow it.${prefs.material === r.mat ? ` It's already ${r.mat}.` : ""}`,
            [{ label: "Keep it as a note", send: `note: print this in ${r.mat}` }]);
          break;
        case "note": {
          pending.delete(item.key); lastChips.delete(item.key);
          keep(() => { pushTo(NOTES, item.key, item.host, { text: r.text, at: Date.now() }, 20);
            pushTo(CHAT, item.key, item.host, { who: "you", text, at: Date.now() });
            pushTo(CHAT, item.key, item.host, { who: "athens", text: `Kept as a note on the ${item.name}: "${r.text}". It's shown above the chat, printed on the drawing, put in the 3MF, and saved with the design.${r.material && r.material !== prefs.material ? ` To print it in ${r.material}, also pick ${r.material} in the Filament menu at the top.` : ""}`, at: Date.now() }); });
          refreshChat(item); item.inputEl.focus({ preventScroll: true });
          break;
        }
        case "change": changeReply(item, text, r, md); break;
        default: reply(item, text, C.HELP);
      }
    } catch (err) {
      reply(item, text, `Something went wrong working that out (${err.message}), so nothing changed.`);
    }
  }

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
    $("print-all").textContent = n === built.length ? `Download all ${n} parts (ZIP of 3MF and STL)` : `Download ${n} selected part${n === 1 ? "" : "s"} (ZIP of 3MF and STL)`;
  }
  function showSelected() {
    document.querySelectorAll("#print-picker .tile").forEach((t) => { const on = t.dataset.key === selKey; t.classList.toggle("on", on); t.querySelector(".tile-open").setAttribute("aria-pressed", String(on)); });
    const x = built.find(b => b.key === selKey);
    $("print-list").replaceChildren(...(x ? [x.el] : []));
    // canvases are sized on first paint; redraw now that the card is in the page
    if (x) {
      x.el.querySelectorAll(".view3d-canvas, .pchat-snap, .lp").forEach(cv => cv.dispatchEvent(new Event("redraw")));
      x.logEl.scrollTop = x.logEl.scrollHeight;
      fillHow(x);
      if (focusChat === x.key) { focusChat = null; x.inputEl.focus({ preventScroll: true }); }
    }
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
    for (const mk of [motorCard, cutCard, cgCard]) { const g = mk(); if (g) built.push(g); }
    if (!built.some(x => x.key === selKey)) selKey = built.length ? built[0].key : null;
    $("print-picker").replaceChildren(...(built.length ? [picker()] : [h("p", "note", "Nothing to print yet. Add a nose cone, transitions or fins on the Build tab (or start from the team rocket).")]));
    showSelected();
    updateAll();
    window.scrollTo(0, scroll);
    if (mjFocus) { const e = document.querySelector("#print-list " + mjFocus); mjFocus = null; if (e) e.focus({ preventScroll: true }); }
  }
  addEventListener("builder-updated", () => render());
  $("print-material").value = prefs.material;
  $("print-material").addEventListener("change", () => { prefs.material = $("print-material").value; savePrefs(); cache.clear(); acache.clear(); render(); });
  $("print-all").addEventListener("click", () => {
    const files = [];
    for (const x of chosen()) {
      const f = filesFor(x, modsOf(x.key, x.host));
      for (const o of f.objects) files.push({ name: `${o.name}.stl`, data: G.stl(o.tris, o.name) });
      files.push({ name: `${x.fileBase}${x.key.startsWith("trans-") ? ` (${x.host})` : ""}.3mf`, blob: f.threemf() });
    }
    if (!files.length) return;
    Promise.all(files.map(f => f.blob ? f.blob.arrayBuffer().then(b => ({ name: f.name, data: new Uint8Array(b) })) : f)).then(all => {
      save(fileName(`${window.builder.rocketName()} - 3D print parts.zip`), G.zip(all), "application/zip");
      $("print-saved").textContent = `Saved ${all.length} files in one ZIP: a 3MF (with settings) and an STL for each part. Millimetres, each standing the way it prints.`;
    });
  });
  window.print3dTest = { noseModel, render, built: () => built, send: (key, text) => send(built.find(b => b.key === key), text),
    select: (key) => { selKey = key; showSelected(); }, analysis: (key) => { const x = built.find(b => b.key === key); return analysis(x, modsOf(x.key, x.host)); },
    file3mf: (key) => { const x = built.find(b => b.key === key); return filesFor(x, modsOf(x.key, x.host)).threemf(); },
    stl: (key) => { const x = built.find(b => b.key === key); const md = modsOf(x.key, x.host); return G.stl(x.full(md), x.key); },
    full: (key) => { const x = built.find(b => b.key === key); return x.full(modsOf(x.key, x.host)); }, mods: (key) => { const x = built.find(b => b.key === key); return modsOf(x.key, x.host); } };
})();
