// Wood tab: sketches of the rocket's wood parts (fins, centering rings, bulkheads, engine blocks)
// and the motor mount they sit on, with dimensions, options that change the rocket straight away,
// and DXF files for a laser cutter (millimetres, every copy laid out on one sheet).
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const RB = window.RocketBuilder;
  const SVGNS = "http://www.w3.org/2000/svg";
  const W = () => window.builder.wood;
  const IN = 25.4;
  const STOCK = [[1 / 16, "1/16 in"], [3 / 32, "3/32 in"], [1 / 8, "1/8 in"]];   // balsa and ply thicknesses sold in the US
  const WOODS = ["Balsa", "Basswood", "Birch plywood"];
  const isWood = (m) => /balsa|bass|ply|wood|spruce/i.test(m || "");
  const isFins = (c) => /FinSet$/.test(c.type);
  const r1 = (v) => Math.round(v * 10) / 10;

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
  const matOf = (c) => c.material || RB.DEFAULT_MATERIAL[c.type];
  const stockName = (t) => { const s = STOCK.find(([inch]) => Math.abs(inch * IN - t) < 0.15); return s ? s[1] : L(t); };

  // ---------------------------------------------------------------- geometry
  // Fin outline in fin coordinates (x back along the root from its leading edge, y out from the body),
  // with the through-the-wall tab below the root if there is one.
  function finOutline(c) {
    const pts = RB.finPoints(c).map(([x, y]) => [x, y]);
    const root = c.root_chord_mm || Math.max(...pts.map(p => p[0]));
    const th = c.tab_height_mm || 0, tl = c.tab_length_mm || 0;
    if (!(th > 0 && tl > 0)) return { pts, root };
    const a = tabStart(c, root), b = Math.min(root, a + tl);
    // the outline runs from the root leading edge, over the fin, back to the root trailing edge; close it along the root with the tab
    return { pts: [...pts, [b, 0], [b, -th], [a, -th], [a, 0]], root, tab: [a, b, th] };
  }
  function tabStart(c, root) {
    const tl = c.tab_length_mm || 0, off = c.tab_offset_mm || 0;
    if (c.tab_offset_method === "MIDDLE") return (root - tl) / 2 + off;
    if (c.tab_offset_method === "BOTTOM") return root - tl + off;
    return off;   // TOP: from the root leading edge
  }
  const area = (pts) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

  // Where the fin's root sits on the body, the tube it is on, the motor mount and rings inside that tube.
  function finContext(c) {
    const v = W().view(), comps = v.components;
    const me = comps.find(x => x.id === c.id), tube = comps.find(x => x.id === c.parent);
    const inside = comps.filter(x => x.parent === c.parent);
    const mount = inside.find(x => x.type === "InnerTube" && x.motor_mount) || inside.find(x => x.type === "InnerTube");
    const rings = inside.filter(x => x.type === "CenteringRing" || x.type === "EngineBlock");
    return { me, tube, mount, rings };
  }
  // Longest stretch of the root with no centering ring behind it: where a through-the-wall tab can go.
  function tabSpot(c) {
    const { me, tube, mount, rings } = finContext(c);
    if (!me || !tube || !mount) return null;
    const height = r1((tube.outer_radius_mm - tube.thickness_mm) - mount.outer_radius_mm);
    if (height < 1) return null;
    const x0 = me.x_mm, x1 = me.x_mm + c.root_chord_mm;
    const lo = Math.max(x0, mount.x_mm), hi = Math.min(x1, mount.x_mm + mount.length_mm);
    if (hi - lo < 10) return null;
    const blocks = rings.map(r => [r.x_mm - 0.5, r.x_mm + r.length_mm + 0.5]).filter(([a, b]) => b > lo && a < hi).sort((a, b) => a[0] - b[0]);
    let best = null, at = lo;
    for (const [a, b] of [...blocks, [hi, hi]]) {
      if (a - at > (best ? best[1] - best[0] : 0)) best = [at, a];
      at = Math.max(at, b);
    }
    if (!best || best[1] - best[0] < 10) return null;
    return { height, offset: r1(best[0] - x0), length: r1(best[1] - best[0]) };
  }

  // ---------------------------------------------------------------- fin options
  function finShapes(c) {
    const R = c.root_chord_mm;
    const same = c.type === "TrapezoidFinSet" ? { type: c.type, root: R, tip: c.tip_chord_mm, sweep: c.sweep_mm } : c.type === "EllipticalFinSet" ? { type: c.type, root: R } : null;
    const list = [
      { key: "swept", label: "Swept trapezoid", type: "TrapezoidFinSet", root: R, tip: r1(0.45 * R), sweep: r1(0.5 * R),
        note: "The usual model-rocket shape: tip swept back but not past the root, so it lands on the body tube first." },
      { key: "delta", label: "Clipped delta", type: "TrapezoidFinSet", root: R, tip: r1(0.25 * R), sweep: r1(0.75 * R),
        note: "Most of its area is near the body, where balsa is strongest; it lowers the height a little and suits thin stock." },
      { key: "square", label: "Rectangular", type: "TrapezoidFinSet", root: r1(0.8 * R), tip: r1(0.8 * R), sweep: 0,
        note: "Easiest to cut and align; square tips catch the air and the ground more, so a bit more drag and tip damage." },
      { key: "elliptical", label: "Elliptical", type: "EllipticalFinSet", root: R,
        note: "Smooth outline with the least drag for its area in theory. Curved edges: fine for a laser, slow to cut by hand." },
    ];
    if (c.fin_count !== 4) list.push({ ...(same || list[0]), key: "four", label: same ? "Four fins, same shape" : "Four swept fins", count: 4,
      note: "Four shorter fins instead of three: lower tips (sturdier on 1/16 in balsa) but one more fin to cut, align and glue." });
    if (c.fin_count === 4) list.push({ ...(same || list[0]), key: "three", label: same ? "Three fins, same shape" : "Three swept fins", count: 3,
      note: "Three fins: less to build and a little lighter, but each one is taller." });
    return list;
  }
  // Size an option's height for the target stability with the rest of the rocket as it is.
  function sizeOption(c, o, target) {
    const set = (p, span) => {
      p.type = o.type; p.root_chord_mm = o.root; p.span_mm = span; p.weighed = false;
      if (o.type === "TrapezoidFinSet") { p.tip_chord_mm = o.tip; p.sweep_mm = o.sweep; }
      if (o.count) p.fin_count = o.count;
      if (o.thickness) p.thickness_mm = o.thickness;
      if (o.tab) Object.assign(p, o.tab);
      p.length_mm = o.type === "TrapezoidFinSet" ? Math.max(o.root, o.sweep + o.tip) : o.root;
    };
    const stab = (span) => W().trial(t => set(t.find(p => p.id === c.id), span)).summary.stability_cal;
    let lo = 8, hi = 220;
    if (o.span != null) { lo = hi = o.span; }
    else {
      if ((stab(hi) ?? 0) < target) return null;
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if ((stab(mid) ?? 0) >= target) hi = mid; else lo = mid; }
    }
    const span = r1(hi);
    const v = W().trial(t => set(t.find(p => p.id === c.id), span));
    const comp = v.components.find(x => x.id === c.id);
    const shape = { ...c, type: o.type, root_chord_mm: o.root, tip_chord_mm: o.tip, sweep_mm: o.sweep, span_mm: span, fin_count: o.count || c.fin_count, ...(o.tab || {}) };
    const pts = RB.finPoints(shape);
    const each = area(pts);
    const overhang = Math.max(0, Math.max(...pts.map(p => p[0])) - o.root);
    return { ...o, span, stability: v.summary.stability_cal, mass_g: comp ? comp.mass_g : null, liftoff_g: v.summary.mass_with_motor_g,
             each, total: each * (o.count || c.fin_count), overhang, ratio: span / o.root, set: (p) => set(p, span) };
  }
  // Lower is better: fin area (drag and weight), with penalties for tips that hang behind the root and tall, thin fins.
  const badness = (o) => o.total * (o.overhang > 2 ? 1.25 : 1) * (o.ratio > 1 ? 1 + (o.ratio - 1) * 0.4 : 1);

  // ---------------------------------------------------------------- sketches
  // Dimension line with end ticks and a centred label. Coordinates are in mm, y down.
  function dim(g, x1, y1, x2, y2, label, fs, side = 1) {
    const col = "var(--accent)";
    svg("line", { x1, y1, x2, y2, stroke: col, "stroke-width": fs * 0.08 }, g);
    const ang = Math.atan2(y2 - y1, x2 - x1), nx = -Math.sin(ang), ny = Math.cos(ang), t = fs * 0.35;
    for (const [x, y] of [[x1, y1], [x2, y2]]) svg("line", { x1: x - nx * t, y1: y - ny * t, x2: x + nx * t, y2: y + ny * t, stroke: col, "stroke-width": fs * 0.08 }, g);
    if (!label) return;
    const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
    // vertical dimensions: text turned to run along the line, beside it
    const mx = vertical ? (x1 + x2) / 2 - fs * 0.75 * side : (x1 + x2) / 2 + nx * fs * 0.75 * side;
    const my = vertical ? (y1 + y2) / 2 : (y1 + y2) / 2 + ny * fs * (side > 0 ? 0.75 : 0.95) * side;
    const tx = svg("text", { x: mx, y: my, "font-size": fs, "text-anchor": "middle", "dominant-baseline": "middle", fill: "var(--fg)",
      transform: vertical ? `rotate(-90 ${mx} ${my})` : null }, g);
    tx.textContent = label;
  }
  function frame(w, hgt, pad) {
    const s = svg("svg", { viewBox: `${-pad} ${-pad} ${w + 2 * pad} ${hgt + 2 * pad}`, class: "sketch", role: "img" });
    return s;
  }

  function finSketch(c) {
    const { pts, root, tab } = finOutline(c);
    const span = c.span_mm, xmax = Math.max(root, ...pts.map(p => p[0]));
    const ymin = tab ? -tab[2] : 0;
    const fs = Math.max(4, Math.min(9, Math.max(xmax, span) / 13));
    const pad = fs * 3.2;
    const s = frame(xmax + fs * 1.5, span - ymin + fs * 2.6, pad);
    s.setAttribute("aria-label", `Fin sketch: root ${L(root)}, height ${L(span)}`);
    const g = svg("g", { transform: `translate(0 ${span}) scale(1 -1)` }, s);       // y up inside the fin
    svg("polygon", { points: pts.map(p => p.join(",")).join(" "), fill: "var(--wood)", stroke: "var(--fg)", "stroke-width": fs * 0.12, "stroke-linejoin": "round" }, g);
    svg("line", { x1: -pad * 0.6, y1: 0, x2: xmax + pad * 0.6, y2: 0, stroke: "var(--muted)", "stroke-width": fs * 0.08, "stroke-dasharray": `${fs * 0.5} ${fs * 0.4}` }, g);
    // grain parallel to the leading edge
    const le = pts[1] || [0, span];
    const gx = root * 0.35, gl = Math.min(span * 0.5, 40);
    const a = Math.atan2(le[1], le[0] || 1e-6);
    for (const dx of [0, fs * 1.1, fs * 2.2]) svg("line", { x1: gx + dx, y1: span * 0.15, x2: gx + dx + Math.cos(a) * gl, y2: span * 0.15 + Math.sin(a) * gl,
      stroke: "var(--muted)", "stroke-width": fs * 0.07, opacity: 0.8 }, g);
    const d = svg("g", {}, s);
    const Y = (y) => span - y;
    dim(d, 0, Y(ymin) + fs * 1.6, root, Y(ymin) + fs * 1.6, `root ${L(root)}`, fs);
    if (c.type === "TrapezoidFinSet") {
      if (c.tip_chord_mm > 0.5) dim(d, c.sweep_mm, Y(span) - fs * 1.4, c.sweep_mm + c.tip_chord_mm, Y(span) - fs * 1.4, `tip ${L(c.tip_chord_mm)}`, fs, -1);
      if (Math.abs(c.sweep_mm) > 0.5) dim(d, 0, Y(span) - fs * (c.tip_chord_mm > 0.5 ? 3 : 1.4), c.sweep_mm, Y(span) - fs * (c.tip_chord_mm > 0.5 ? 3 : 1.4), `sweep ${L(c.sweep_mm)}`, fs, -1);
    }
    dim(d, xmax + fs * 1.3, Y(0), xmax + fs * 1.3, Y(span), `height ${L(span)}`, fs, -1);
    if (tab) {
      const t = svg("text", { x: (tab[0] + tab[1]) / 2, y: Y(-tab[2] / 2), "font-size": Math.min(fs * 0.8, tab[2] * 0.7), "text-anchor": "middle",
        "dominant-baseline": "middle", fill: "var(--fg)" }, d);
      t.textContent = `tab ${L(tab[1] - tab[0])} × ${L(tab[2])}`;
    }
    const lbl = svg("text", { x: gx + Math.cos(a) * gl + fs * 0.5, y: Y(span * 0.15 + Math.sin(a) * gl), "font-size": fs * 0.8, fill: "var(--muted)" }, d);
    lbl.textContent = "grain";
    const body = svg("text", { x: -pad * 0.55, y: Y(0) - fs * 0.4, "font-size": fs * 0.75, fill: "var(--muted)" }, d);
    body.textContent = "body tube";
    return s;
  }

  function ringSketch(c) {
    const ro = c.outer_radius_mm, ri = c.type === "Bulkhead" ? 0 : (c.inner_radius_mm || 0);
    const fs = Math.max(3.5, Math.min(7, ro / 4.2)), pad = fs * 2.4;
    const s = frame(2 * ro, 2 * ro + fs * 3, pad);
    s.setAttribute("aria-label", `${c.name}: outer diameter ${L(2 * ro)}${ri ? `, hole ${L(2 * ri)}` : ""}`);
    const path = `M ${ro - ro} ${ro} a ${ro} ${ro} 0 1 0 ${2 * ro} 0 a ${ro} ${ro} 0 1 0 ${-2 * ro} 0` + (ri ? ` M ${ro - ri} ${ro} a ${ri} ${ri} 0 1 1 ${2 * ri} 0 a ${ri} ${ri} 0 1 1 ${-2 * ri} 0` : "");
    svg("path", { d: path, fill: "var(--wood)", "fill-rule": "evenodd", stroke: "var(--fg)", "stroke-width": fs * 0.12 }, s);
    dim(s, 0, 2 * ro + fs * 1.4, 2 * ro, 2 * ro + fs * 1.4, `⌀ ${L(2 * ro)}`, fs);
    if (ri) dim(s, ro - ri, ro, ro + ri, ro, `⌀ ${L(2 * ri)}`, fs * 0.9, -1);
    return s;
  }

  function mountSketch(m, tube, rings, fins, motor) {
    const len = m.length_mm, x0 = m.x_mm;
    const tir = tube.outer_radius_mm - tube.thickness_mm, mor = m.outer_radius_mm;
    const motorLen = motor ? motor.length_mm : 0;
    const overhang = m.motor_overhang_mm || 0;
    const fs = Math.max(4, Math.min(9, len / 16)), pad = fs * 3;
    const W0 = Math.max(len + overhang, len), H0 = 2 * tube.outer_radius_mm;
    const s = frame(W0, H0 + fs * 4, pad);
    s.setAttribute("aria-label", `Motor mount: ${L(len)} long, ${L(2 * mor)} across`);
    const cy = tube.outer_radius_mm;
    // body tube wall (dashed), mount tube, rings, motor
    for (const y of [cy - tir, cy + tir]) svg("line", { x1: -pad * 0.5, y1: y, x2: W0 + pad * 0.3, y2: y, stroke: "var(--muted)", "stroke-width": fs * 0.08, "stroke-dasharray": `${fs * 0.6} ${fs * 0.4}` }, s);
    if (motor) svg("rect", { x: len + overhang - motorLen, y: cy - motor.diameter_mm / 2, width: motorLen, height: motor.diameter_mm, fill: "var(--line)", stroke: "var(--muted)", "stroke-width": fs * 0.06 }, s);
    svg("rect", { x: 0, y: cy - mor, width: len, height: 2 * mor, fill: "none", stroke: "var(--fg)", "stroke-width": fs * 0.14 }, s);
    for (const r of rings) {
      const rx = r.x_mm - x0;
      for (const [y, hgt] of [[cy - tir, tir - mor], [cy + mor, tir - mor]]) svg("rect", { x: rx, y, width: Math.max(r.length_mm, fs * 0.2), height: hgt, fill: "var(--wood)", stroke: "var(--fg)", "stroke-width": fs * 0.08 }, s);
    }
    for (const f of fins) {
      const fx = f.x_mm - x0;
      if (f.tab_height_mm > 0 && f.tab_length_mm > 0) {
        const a = tabStart(f, f.root_chord_mm);
        svg("rect", { x: fx + a, y: cy - tir, width: f.tab_length_mm, height: tir - mor, fill: "var(--wood)", opacity: 0.55, stroke: "var(--fg)", "stroke-width": fs * 0.05, "stroke-dasharray": `${fs * 0.3} ${fs * 0.2}` }, s);
      }
      svg("line", { x1: fx, y1: cy - tir - fs * 0.6, x2: fx + f.root_chord_mm, y2: cy - tir - fs * 0.6, stroke: "var(--accent)", "stroke-width": fs * 0.25, opacity: 0.6 }, s);
    }
    dim(s, 0, H0 + fs * 1.4, len, H0 + fs * 1.4, `mount ${L(len)}`, fs);
    if (motor) dim(s, len + overhang - motorLen, H0 + fs * 3.4, len + overhang, H0 + fs * 3.4, `motor ${L(motorLen)}`, fs);
    dim(s, -fs * 1.2, cy - mor, -fs * 1.2, cy + mor, `⌀ ${L(2 * mor)}`, fs * 0.9, 1);
    const t = svg("text", { x: len / 2, y: cy - tir - fs * 1.3, "font-size": fs * 0.8, "text-anchor": "middle", fill: "var(--muted)" }, s);
    t.textContent = fins.length ? "fin root (orange) · rings (wood) · forward ←" : "rings (wood) · forward ←";
    return s;
  }

  // ---------------------------------------------------------------- DXF (R12, millimetres)
  function dxf(shapes) {
    const out = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "9", "$INSUNITS", "70", "4", "0", "ENDSEC",
      "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", "3"];
    for (const [name, color] of [["CUT", 7], ["LABELS", 1], ["GRAIN", 3]]) out.push("0", "LAYER", "2", name, "70", "0", "62", String(color), "6", "CONTINUOUS");
    out.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
    const n = (v) => (Math.round(v * 1000) / 1000).toString();
    for (const e of shapes) {
      if (e.kind === "line") out.push("0", "LINE", "8", e.layer || "CUT", "10", n(e.x1), "20", n(e.y1), "30", "0", "11", n(e.x2), "21", n(e.y2), "31", "0");
      if (e.kind === "circle") out.push("0", "CIRCLE", "8", e.layer || "CUT", "10", n(e.x), "20", n(e.y), "30", "0", "40", n(e.r));
      if (e.kind === "text") out.push("0", "TEXT", "8", "LABELS", "10", n(e.x), "20", n(e.y), "30", "0", "40", n(e.h), "1", e.text.replace(/[^\x20-\x7e]/g, ""));
    }
    out.push("0", "ENDSEC", "0", "EOF");
    return out.join("\r\n") + "\r\n";
  }
  const poly = (pts, dx, dy, layer) => pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return { kind: "line", layer, x1: p[0] + dx, y1: p[1] + dy, x2: q[0] + dx, y2: q[1] + dy }; });

  // Lay parts out left to right in rows on a sheet; each item is { w, h, draw(dx, dy) -> shapes }.
  function layout(items, sheetW, gap) {
    const shapes = [];
    let x = 0, y = 0, rowH = 0, width = 0;
    for (const it of items) {
      if (x > 0 && x + it.w > sheetW) { x = 0; y += rowH + gap; rowH = 0; }
      shapes.push(...it.draw(x, y));
      x += it.w + gap; rowH = Math.max(rowH, it.h); width = Math.max(width, x - gap);
    }
    return { shapes, width, height: y + rowH };
  }
  function finItems(c) {
    const { pts } = finOutline(c);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const minx = Math.min(...xs), miny = Math.min(...ys), w = Math.max(...xs) - minx, hgt = Math.max(...ys) - miny;
    const items = [];
    const le = RB.finPoints(c)[1] || [0, 1], a = Math.atan2(le[1], le[0] || 1e-6);
    for (let i = 0; i < c.fin_count; i++) items.push({ w, h: hgt + 6, draw: (dx, dy) => {
      const ox = dx - minx, oy = dy - miny + 6;
      const gl = Math.min(hgt * 0.5, 30), gx = ox + (c.root_chord_mm || w) * 0.35, gy = oy + hgt * 0.15;
      return [...poly(pts, ox, oy, "CUT"),
        { kind: "line", layer: "GRAIN", x1: gx, y1: gy, x2: gx + Math.cos(a) * gl, y2: gy + Math.sin(a) * gl },
        { kind: "text", x: dx, y: dy, h: 3, text: `${c.name} ${i + 1}/${c.fin_count} - ${fmtMM(c.thickness_mm)} ${matOf(c)} - grain along leading edge` }];
    } });
    return items;
  }
  function ringItems(c, count, kerf) {
    const ro = c.outer_radius_mm + kerf / 2, ri = c.type === "Bulkhead" ? 0 : Math.max(0, (c.inner_radius_mm || 0) - kerf / 2);
    const items = [];
    for (let i = 0; i < count; i++) items.push({ w: 2 * ro, h: 2 * ro + 6, draw: (dx, dy) => [
      { kind: "circle", x: dx + ro, y: dy + 6 + ro, r: ro }, ...(ri > 0 ? [{ kind: "circle", x: dx + ro, y: dy + 6 + ro, r: ri }] : []),
      { kind: "text", x: dx, y: dy, h: 3, text: `${c.name} ${i + 1}/${count} - ${fmtMM(c.length_mm)} ${matOf(c)}` }] });
    return items;
  }
  const fmtMM = (mm) => `${Math.round(mm * 100) / 100} mm`;
  function download(name, items) {
    const sheet = Number(localStorage.getItem("athens-wood-sheet")) || 280;
    const { shapes, width, height } = layout(items, sheet, 4);
    const blob = new Blob([dxf(shapes)], { type: "application/dxf" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name.replace(/[^\w.-]+/g, "_") + ".dxf" });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return { width, height };
  }
  const kerfNow = () => { const k = Number($("wood-kerf").value); return k >= 0 && k <= 1 ? k : 0; };

  // ---------------------------------------------------------------- cards
  const card = (title, sub) => { const c = h("section", "card panel-pad wood"); c.append(h("h2", "", title)); if (sub) c.append(h("p", "note", sub)); return c; };
  function facts(list) { const dl = h("dl", "wfacts"); for (const [k, v, cls] of list) dl.append(h("div", cls || "", h("dt", "", k), h("dd", "", v))); return dl; }
  function opt(label, why, action, cls) {
    const li = h("li", "wopt" + (cls ? " " + cls : ""));
    const t = h("div", "", h("strong", "", label));
    if (why) t.append(h("span", "why", why));
    li.append(t);
    if (action) li.append(action);
    return li;
  }
  const commit = (fn, id) => W().commit(fn, id);

  function finCard(c) {
    const v = W().view(), cv = v.components.find(x => x.id === c.id) || c;
    const thick = c.thickness_mm, mat = matOf(c);
    const out = card(`${c.name}`, `${c.fin_count} × ${W().TYPE[c.type] || c.type} · ${stockName(thick)} ${mat.toLowerCase()} · ${fmt(cv.mass_g, 1)} g for the set${c.weighed ? " (weighed)" : ""}`);
    if (c.type === "FreeformFinSet") out.append(h("p", "note", "Freeform fins from the .ork file: the outline is drawn and exported as is; reshape them by picking an option below."));
    out.append(h("div", "sketch-wrap", finSketch(c)));
    const s = v.summary;
    const { pts } = finOutline(c);
    const each = area(RB.finPoints(c));
    const overhang = Math.max(0, Math.max(...RB.finPoints(c).map(p => p[0])) - c.root_chord_mm);
    out.append(facts([
      ["Rocket stability", s.stability_cal == null ? "—" : `${fmt(s.stability_cal, 2)} cal`, s.stability_cal != null && s.stability_cal < 1 ? "bad" : ""],
      ["Liftoff mass", `${fmt(s.mass_with_motor_g, 0)} g`, s.mass_with_motor_g > 650 ? "bad" : ""],
      ["Area, each fin", W().unit().metric ? `${fmt(each / 100, 1)} cm²` : `${fmt(each / IN / IN, 2)} in²`],
      ["Height ÷ root", fmt(c.span_mm / c.root_chord_mm, 2)],
    ]));

    // editable dimensions (same fields as the Build tab, so they share undo and checks)
    const grid = h("div", "fields");
    for (const el of W().fields(c)) if (/Number of fins|Root chord|Tip chord|Height|Sweep length|Thickness/.test(el.firstChild && el.firstChild.textContent)) grid.append(el);
    out.append(h("h3", "", "Dimensions"), grid);
    const stock = h("div", "actions");
    stock.append(h("span", "note", "Stock: "));
    for (const [inch, label] of STOCK) {
      const b = button(label, "btn plain" + (Math.abs(inch * IN - thick) < 0.15 ? " on" : ""), () => commit(() => { const p = W().byId(c.id); p.thickness_mm = r1(inch * IN * 100) / 100; if (p.weighed) p.weighed = false; }, c.id));
      stock.append(b);
    }
    const ms = h("select", "sel"); for (const m of WOODS) { const o = h("option", "", m); o.value = m; ms.append(o); }
    ms.value = WOODS.includes(mat) ? mat : "Balsa";
    ms.addEventListener("change", () => commit(() => { const p = W().byId(c.id); p.material = ms.value; delete p.density; p.material_set = true; p.weighed = false; }, c.id));
    stock.append(ms);
    out.append(stock);

    // why, and other designs sized for the same stability
    const now = s.stability_cal;
    const target = now == null ? 1.3 : now < 1 ? 1.3 : now;
    const opts = [];
    const cur = { key: "now", label: "Your fins now", type: c.type, root: c.root_chord_mm, tip: c.tip_chord_mm, sweep: c.sweep_mm, span: c.span_mm, current: true };
    // the fins as they are, measured, not resized
    const cpts = RB.finPoints(c), ceach = area(cpts);
    const curSized = { ...cur, span: Math.max(...cpts.map(p => p[1])), stability: now, mass_g: cv.mass_g, liftoff_g: s.mass_with_motor_g, each: ceach, total: ceach * c.fin_count,
      overhang: Math.max(0, Math.max(...cpts.map(p => p[0])) - c.root_chord_mm), ratio: Math.max(...cpts.map(p => p[1])) / c.root_chord_mm, set: () => {} };
    opts.push(curSized);
    for (const o of finShapes(c)) { const z = sizeOption(c, o, target); if (z) opts.push(z); }
    if (now != null && now > 2.2 && c.type !== "FreeformFinSet") { const z = sizeOption(c, { ...cur, key: "trim", label: "Same shape, smaller", span: null, current: false,
      note: "Over 2 cal is more than needed: in wind the rocket turns into it and loses height. Smaller fins sized for 1.5 cal save weight and drag." }, 1.5); if (z) opts.push(z); }
    const best = opts.reduce((a, b) => (badness(b) < badness(a) - 1e-6 ? b : a), opts[0]);
    const why = h("div", "why-box");
    why.append(h("h3", "", "Why this design"));
    if (best) {
      const reasons = [];
      const base = curSized || best;
      const pct = 100 * (best.total / base.total - 1);
      const areaTxt = Math.abs(pct) < 3 ? "about the same fin area" : `${fmt(Math.abs(pct), 0)}% ${pct < 0 ? "less" : "more"} fin area (${pct < 0 ? "less" : "more"} drag and weight)`;
      if (best.current) reasons.push(`Your fins are the best of the shapes below for ${fmt(target, 2)} cal: they need the least fin area (drag and weight) once tips that hang behind the body and tall, thin fins are counted against them.`);
      else {
        const plus = [];
        if (base.overhang > 2 && best.overhang <= 2) plus.push("free of tips hanging behind the root");
        if (best.ratio < base.ratio - 0.1) plus.push(`lower and wider (height ÷ root ${fmt(best.ratio, 2)} instead of ${fmt(base.ratio, 2)}), so stiffer`);
        if (best.mass_g < base.mass_g - 0.5) plus.push(`${fmt(base.mass_g - best.mass_g, 1)} g lighter`);
        reasons.push(`${best.label} fins would be better: for the same ${fmt(target, 2)} cal they need ${areaTxt}.${plus.length ? " They are also " + plus.join(", ") + "." : ""} ${fmt(best.mass_g, 1)} g for the set, ${L(best.span)} tall.`);
      }
      if (best.overhang > 2) reasons.push(`Its tips reach ${L(best.overhang)} behind the root, where they hit the ground first.`);
      else reasons.push("No part of the tip hangs behind the root, so the body tube takes the landing.");
      if (thick < 2) reasons.push(c.span_mm > 2 * IN || c.span_mm / c.root_chord_mm > 0.8
        ? `On ${stockName(thick)} balsa these fins are tall for their root (${fmt(c.span_mm / c.root_chord_mm, 2)}): they can flex in flight and snap on landing. Glue printer paper on both faces with thin CA or wood glue (about twice as stiff, about 2 g more), use a through-the-wall tab, or pick a shorter shape.`
        : `${stockName(thick)} balsa is light; with this short a fin it's stiff enough, and a through-the-wall tab or a paper skin makes it tougher.`);
      why.append(h("p", "", reasons.join(" ")));
    }
    out.append(why);
    const list = h("ul", "wopts");
    for (const o of opts) {
      const tag = o === best ? " ★ best" : "";
      const line = `${L(o.span)} tall · ${o.count || c.fin_count} fins · ${fmt(o.mass_g, 1)} g · ${fmt(o.stability, 2)} cal · liftoff ${fmt(o.liftoff_g, 0)} g${o.overhang > 2 ? ` · tip ${L(o.overhang)} behind the root` : ""}`;
      list.append(opt(o.label + tag, `${line}. ${o.note || (o.current ? "What's on the rocket now." : "")}`,
        o.current ? null : button("Use", "btn" + (o === best ? " primary" : ""), () => commit(() => {
          const p = W().byId(c.id); o.set(p);
          if (p.type === "EllipticalFinSet") { delete p.tip_chord_mm; delete p.sweep_mm; }
          if (p.type !== "FreeformFinSet") delete p.points_mm;
        }, c.id)), o === best ? "best" : ""));
    }
    // strength options
    const spot = tabSpot(c);
    if (spot && !(c.tab_height_mm > 0)) list.append(opt("Through-the-wall tab", `Adds a ${L(spot.length)} × ${L(spot.height)} tab that goes through a slot in the tube and glues to the motor mount, between the centering rings. The strongest way to fix thin fins; about ${fmt(spot.length * spot.height * thick * c.fin_count * (RB.MATERIALS[mat] || 0.13) / 1000, 1)} g more. Cut one ${L(spot.length)} slot per fin through the tube wall before gluing in the mount.`,
      button("Add tabs", "btn", () => commit(() => { Object.assign(W().byId(c.id), { tab_height_mm: spot.height, tab_length_mm: spot.length, tab_offset_method: "TOP", tab_offset_mm: spot.offset }); }, c.id))));
    if (c.tab_height_mm > 0) list.append(opt("Through-the-wall tab is on", `${L(c.tab_length_mm)} × ${L(c.tab_height_mm)}. Cut a ${L(c.tab_length_mm)} slot per fin in the tube, ${fmt(360 / c.fin_count, 0)}° apart.`,
      button("Remove tabs", "btn plain", () => commit(() => { const p = W().byId(c.id); delete p.tab_height_mm; delete p.tab_length_mm; delete p.tab_offset_mm; delete p.tab_offset_method; }, c.id))));
    if (thick < 2) list.append(opt("Thicker stock: 3/32 in balsa", "About 50% heavier fins but much harder to break. Same outline.",
      button("Use 3/32 in", "btn plain", () => commit(() => { const p = W().byId(c.id); p.thickness_mm = 2.38; p.weighed = false; }, c.id))));
    out.append(h("h3", "", "Options"), h("p", "note", `Each shape is sized for the same ${fmt(target, 2)} cal with the rest of the rocket as it is. Tap Use and the rocket changes straight away (Undo on the Build tab brings it back).`), list);
    out.append(h("div", "actions", button("Download fins as DXF", "btn", () => {
      const r = download(`${window.builder.rocketName()} - ${c.name}`, finItems(c));
      note(out, `Saved ${c.fin_count} fins on a ${fmt(r.width, 0)} × ${fmt(r.height, 0)} mm sheet.`);
    })));
    return out;
  }
  function note(el, text) { let n = el.querySelector(".saved"); if (!n) { n = h("p", "note saved"); el.append(n); } n.textContent = text; }

  function ringCard(group) {
    const c = group[0], v = W().view(), comps = v.components;
    const parent = W().byId(c.parent);
    const pir = parent ? RB.innerRadiusOf(parent) : null;
    const mount = parent && comps.find(x => x.parent === c.parent && x.type === "InnerTube" && x.motor_mount) || comps.find(x => x.parent === c.parent && x.type === "InnerTube");
    const what = { CenteringRing: "Centering ring", Bulkhead: "Bulkhead", EngineBlock: "Engine block" }[c.type] || c.type;
    const mass = group.reduce((a, g) => a + ((comps.find(x => x.id === g.id) || g).mass_g || 0), 0);
    const out = card(group.length > 1 ? `${what}s × ${group.length}` : c.name,
      `${group.map(g => g.name).join(", ")} · ${stockName(c.length_mm)} ${matOf(c).toLowerCase()} · ${fmt(mass, 1)} g in all${parent ? ` · inside ${parent.name}` : ""}`);
    out.append(h("div", "sketch-wrap small", ringSketch(c)));
    const rows = [["Outside", `⌀ ${L(2 * c.outer_radius_mm)}`], ["Thickness", `${L(c.length_mm)} (${stockName(c.length_mm)})`]];
    if (c.type !== "Bulkhead") rows.splice(1, 0, ["Hole", `⌀ ${L(2 * (c.inner_radius_mm || 0))}`]);
    const issues = [];
    if (pir != null) {
      const d = c.outer_radius_mm - pir;
      if (d > 0.05) issues.push(`${L(2 * d)} too big for the inside of ${parent.name} (⌀ ${L(2 * pir)}): it won't go in.`);
      else if (d < -0.4) issues.push(`${L(-2 * d)} smaller than the inside of ${parent.name} (⌀ ${L(2 * pir)}): loose, and the mount can sit crooked.`);
      rows.push(["Fits in", `${parent.name}, ⌀ ${L(2 * pir)} inside`, Math.abs(d) <= 0.4 && d <= 0.05 ? "good" : "bad"]);
    }
    if (c.type === "CenteringRing" && mount) {
      const d = (c.inner_radius_mm || 0) - mount.outer_radius_mm;
      if (d < -0.05) issues.push(`The hole is ${L(-2 * d)} too small for ${mount.name} (⌀ ${L(2 * mount.outer_radius_mm)}).`);
      else if (d > 0.4) issues.push(`The hole is ${L(2 * d)} bigger than ${mount.name}: fill the gap with glue fillets or fit it.`);
      rows.push(["Around", `${mount.name}, ⌀ ${L(2 * mount.outer_radius_mm)}`, d >= -0.05 && d <= 0.4 ? "good" : "bad"]);
    }
    out.append(facts(rows));
    const grid = h("div", "fields");
    for (const el of W().fields(c)) if (/Thickness|Outer diameter|Inner diameter|^Diameter|^Length/.test(el.firstChild && el.firstChild.textContent)) grid.append(el);
    if (group.length > 1) grid.append(h("p", "note wide", `Changes here apply to ${c.name}; the others are listed below.`));
    out.append(h("h3", "", "Dimensions"), grid);
    const why = h("div", "why-box", h("h3", "", "Why this design"));
    const txt = c.type === "CenteringRing"
      ? "Centering rings hold the motor mount on the rocket's centre line and carry the motor's thrust into the body tube. Birch plywood 1/8 in is the usual choice: stiff, and glue holds well on both faces. A ring at each end of the mount keeps it straight; the fins' tabs fit between them."
      : c.type === "Bulkhead" ? "A bulkhead seals a bay (the altimeter bay or the payload) from the ejection gas and holds the shock cord's anchor. Birch plywood 1/8 in takes an eye bolt; balsa is too soft for that."
      : "The engine block stops the motor sliding forward under thrust. It must sit against the motor's front end.";
    why.append(h("p", "", txt + (issues.length ? " " + issues.join(" ") : " Its size matches the tubes it sits between.")));
    out.append(why);
    const list = h("ul", "wopts");
    if (issues.length && pir != null) list.append(opt("Fit to the tubes", `Outside ⌀ ${L(2 * pir)}${c.type === "CenteringRing" && mount ? `, hole ⌀ ${L(2 * mount.outer_radius_mm)}` : ""}${group.length > 1 ? `, for all ${group.length}` : ""}.`,
      button("Fit", "btn primary", () => commit(() => { for (const g of group) { const p = W().byId(g.id); p.outer_radius_mm = pir; p.auto_radius = false; if (p.type === "CenteringRing" && mount) p.inner_radius_mm = mount.outer_radius_mm; p.weighed = false; } }, c.id))));
    if (!/ply/i.test(matOf(c))) list.append(opt("1/8 in birch plywood", "Stronger than balsa or cardboard for the same thickness; what most kits use.",
      button("Use plywood", "btn", () => commit(() => { for (const g of group) { const p = W().byId(g.id); p.material = "Birch plywood"; delete p.density; p.material_set = true; p.length_mm = 3.18; p.weighed = false; } }, c.id))));
    else if (Math.abs(c.length_mm - 3.18) > 0.3) list.append(opt("1/8 in birch plywood", `Standard thickness; it's ${L(c.length_mm)} now.`,
      button("Use 1/8 in", "btn", () => commit(() => { for (const g of group) { const p = W().byId(g.id); p.length_mm = 3.18; p.weighed = false; } }, c.id))));
    if (list.children.length) out.append(h("h3", "", "Options"), list);
    out.append(h("div", "actions", button(`Download ${group.length > 1 ? `all ${group.length}` : ""} as DXF`.replace("  ", " "), "btn", () => {
      const items = group.flatMap(g => ringItems(W().byId(g.id), 1, kerfNow()));
      const r = download(`${window.builder.rocketName()} - ${what}s`, items);
      note(out, `Saved ${items.length} on a ${fmt(r.width, 0)} × ${fmt(r.height, 0)} mm sheet${kerfNow() ? `, kerf ${kerfNow()} mm` : ""}.`);
    })));
    return out;
  }

  function mountCard(m) {
    const v = W().view(), comps = v.components, mv = comps.find(x => x.id === m.id);
    const tube = comps.find(x => x.id === m.parent);
    if (!mv || !tube || tube.type !== "BodyTube") return null;
    const rings = comps.filter(x => x.parent === m.parent && (x.type === "CenteringRing" || x.type === "EngineBlock"));
    const fins = comps.filter(x => x.parent === m.parent && isFins(x));
    const motor = W().motor();
    const out = card(`Motor mount: ${m.name}`, `${L(m.length_mm)} long, ⌀ ${L(2 * m.inner_radius_mm)} inside · ${matOf(m).toLowerCase()} tube · ${rings.length} ring${rings.length === 1 ? "" : "s"} · motor ${motor ? motor.designation + ", " + L(motor.length_mm) : "none chosen"}`);
    out.append(h("div", "sketch-wrap", mountSketch(mv, tube, rings, fins, motor)));
    const vm = v.motors[0];
    const rows = [["Mount length", L(m.length_mm)], ["Inside ⌀", L(2 * m.inner_radius_mm)]];
    const issues = [];
    if (motor) {
      const clear = 2 * m.inner_radius_mm - motor.diameter_mm;
      rows.push(["Motor ⌀", `${motor.diameter_mm} mm`, clear >= 0 && clear < 1.5 ? "good" : "bad"]);
      if (clear < 0) issues.push(`The ${motor.diameter_mm} mm motor won't go in (${L(-clear)} too big).`);
      else if (clear > 1.5) issues.push(`${L(clear)} of play around the motor: wrap it with tape to a snug fit, or use a ${motor.diameter_mm} mm mount.`);
      const short = motor.length_mm - m.length_mm - (m.motor_overhang_mm || 0);
      if (motor.length_mm > m.length_mm + 15) issues.push(`The motor is ${L(motor.length_mm - m.length_mm)} longer than the mount: it sticks out and loses support.`);
      rows.push(["Motor length", L(motor.length_mm), Math.abs(short) < 15 ? "good" : ""]);
    }
    const x0 = mv.x_mm, x1 = mv.x_mm + mv.length_mm;
    const nearFront = rings.some(r => Math.abs(r.x_mm - x0) < 12), nearBack = rings.some(r => Math.abs(r.x_mm + r.length_mm - x1) < 12);
    if (rings.length < 2) issues.push("Use two centering rings, one at each end of the mount.");
    else if (!nearFront || !nearBack) issues.push(`A ring belongs at each end of the mount; ${!nearFront ? "the front end" : "the back end"} has none.`);
    rows.push(["Rings", rings.length ? rings.slice().sort((a, b) => a.x_mm - b.x_mm).map(r => `${L(r.x_mm - x0)}`).join(", ") + " from the mount's front" : "none", rings.length >= 2 && nearFront && nearBack ? "good" : "bad"]);
    out.append(facts(rows));
    const grid = h("div", "fields");
    for (const el of W().fields(m)) if (/^Length|Outer diameter|Inner diameter|Motor sticks out/.test(el.firstChild && el.firstChild.textContent)) grid.append(el);
    out.append(h("h3", "", "Dimensions"), grid);
    out.append(h("div", "why-box", h("h3", "", "Why this design"), h("p", "",
      "The mount holds the motor on the centre line and passes its thrust to the airframe through the centering rings. A mount as long as the motor supports it along its whole length, the motor flush with the back makes it easy to retain with tape or a clip, and a ring at each end keeps the mount straight while the glue sets. " +
      (issues.length ? issues.join(" ") : "This mount, its rings and the chosen motor fit together."))));
    const list = h("ul", "wopts");
    const tubeTop = tube.x_mm, mountTopInTube = x0 - tubeTop;
    const ringFix = () => {
      const rs = rings.slice().sort((a, b) => a.x_mm - b.x_mm);
      if (rs.length < 2) return;
      const front = W().byId(rs[0].id), back = W().byId(rs[rs.length - 1].id);
      front.axial_method = "TOP"; front.axial_offset_mm = r1(mountTopInTube + 1);
      back.axial_method = "TOP"; back.axial_offset_mm = r1(mountTopInTube + mv.length_mm - back.length_mm - 1);
    };
    if (motor && Math.abs(motor.length_mm - m.length_mm) > 3) list.append(opt("Fit the mount to the motor", `Mount ${L(motor.length_mm)} long, back end where it is now, motor flush; the rings move to its ends.`,
      button("Fit", "btn primary", () => commit(() => {
        const p = W().byId(m.id);
        const bottomInTube = (x1 - tubeTop) - tube.length_mm;      // ≤ 0: distance of the mount's back end from the tube's back end
        p.length_mm = r1(motor.length_mm); p.axial_method = "BOTTOM"; p.axial_offset_mm = r1(bottomInTube); p.motor_overhang_mm = 0; p.weighed = false;
        const top = tube.length_mm + bottomInTube - p.length_mm;
        const rs = rings.slice().sort((a, b) => a.x_mm - b.x_mm);
        if (rs.length >= 2) { const f = W().byId(rs[0].id), b = W().byId(rs[rs.length - 1].id);
          f.axial_method = "TOP"; f.axial_offset_mm = r1(top + 1); b.axial_method = "TOP"; b.axial_offset_mm = r1(top + p.length_mm - b.length_mm - 1); }
      }, m.id))));
    if (rings.length >= 2 && (!nearFront || !nearBack)) list.append(opt("Move the rings to the ends", "Front ring 1 mm behind the mount's front end, back ring 1 mm in from its back end.",
      button("Move rings", "btn", () => commit(ringFix, m.id))));
    if (motor && 2 * m.inner_radius_mm - motor.diameter_mm > 1.5 || motor && 2 * m.inner_radius_mm < motor.diameter_mm) {
      const ri = motor.diameter_mm / 2 + 0.05;
      list.append(opt(`Size it for ${motor.diameter_mm} mm motors`, `Inside ⌀ ${L(2 * ri)}, wall 0.8 mm; the rings' holes follow.`,
        button("Resize", "btn", () => commit(() => { const p = W().byId(m.id); p.inner_radius_mm = r1(ri * 100) / 100; p.outer_radius_mm = r1((ri + 0.8) * 100) / 100; p.weighed = false;
          for (const r of rings) { const q = W().byId(r.id); if (q.type === "CenteringRing") { q.inner_radius_mm = p.outer_radius_mm; q.weighed = false; } } }, m.id))));
    }
    if (list.children.length) out.append(h("h3", "", "Options"), list);
    return out;
  }

  // ---------------------------------------------------------------- render
  let dirty = true;
  function render() {
    if ($("pane-wood").hidden) { dirty = true; return; }
    dirty = false;
    const b = window.builder; if (!b || !b.wood || !W().view()) return;
    const parts = W().parts();
    const list = $("wood-list");
    const scroll = window.scrollY;
    const cards = [];
    const fins = parts.filter(p => isFins(p) && isWood(matOf(p)));
    const solid = parts.filter(p => ["CenteringRing", "Bulkhead", "EngineBlock"].includes(p.type) && isWood(matOf(p)));
    const mounts = parts.filter(p => p.type === "InnerTube" && p.motor_mount);
    for (const f of fins) cards.push(finCard(f));
    for (const m of mounts) { const c = mountCard(m); if (c) cards.push(c); }
    const groups = [];
    for (const p of solid) {
      const g = groups.find(gr => gr[0].type === p.type && gr[0].parent === p.parent && Math.abs(gr[0].outer_radius_mm - p.outer_radius_mm) < 0.05
        && Math.abs((gr[0].inner_radius_mm || 0) - (p.inner_radius_mm || 0)) < 0.05 && Math.abs(gr[0].length_mm - p.length_mm) < 0.05 && matOf(gr[0]) === matOf(p));
      if (g) g.push(p); else groups.push([p]);
    }
    for (const g of groups) cards.push(ringCard(g));
    const nonWood = parts.filter(p => (isFins(p) || ["CenteringRing", "Bulkhead", "EngineBlock"].includes(p.type)) && !isWood(matOf(p)));
    if (nonWood.length) cards.push(h("p", "note", `Not wood, so not shown: ${nonWood.map(p => `${p.name} (${matOf(p).toLowerCase()})`).join(", ")}. Change the material in its editor on the Build tab to see it here.`));
    if (!fins.length && !solid.length && !mounts.length) cards.push(h("div", "card panel-pad", h("p", "note", "No wood parts yet. Add fins, a motor mount with centering rings, or bulkheads on the Build tab (or start from the team rocket).")));
    list.replaceChildren(...cards);
    $("wood-dxf-all").disabled = !fins.length && !solid.length;
    window.scrollTo(0, scroll);
  }
  addEventListener("builder-updated", () => render());
  $("wood-dxf-all").addEventListener("click", () => {
    const parts = W().parts();
    const items = [...parts.filter(p => isFins(p) && isWood(matOf(p))).flatMap(finItems),
      ...parts.filter(p => ["CenteringRing", "Bulkhead", "EngineBlock"].includes(p.type) && isWood(matOf(p))).flatMap(p => ringItems(p, 1, kerfNow()))];
    const r = download(`${window.builder.rocketName()} - wood parts`, items);
    $("wood-saved").textContent = `Saved ${items.length} parts on a ${fmt(r.width, 0)} × ${fmt(r.height, 0)} mm sheet. Different thicknesses are on one sheet: cut each stock separately (labels say which).`;
  });
  try { const s = localStorage.getItem("athens-wood-sheet"); if (s) $("wood-sheet").value = s; const k = localStorage.getItem("athens-wood-kerf"); if (k) $("wood-kerf").value = k; } catch {}
  $("wood-sheet").addEventListener("change", () => { try { localStorage.setItem("athens-wood-sheet", $("wood-sheet").value); } catch {} });
  $("wood-kerf").addEventListener("change", () => { try { localStorage.setItem("athens-wood-kerf", $("wood-kerf").value); } catch {} });
  window.woodDxf = { dxf, finOutline, layout, finItems, ringItems };   // for tests
})();
