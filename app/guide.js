// Guide tab: a build guide made from the rocket on the Build tab. What to buy (with the sizes this
// rocket needs), the build steps in order with this rocket's measurements, and a launch-day checklist.
// Ticks are kept in this browser per rocket name.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = () => window.builder.wood;
  const L = (mm, d) => W().len(mm, d);
  const fmt = (n, d) => W().fmt(n, d);
  const isFins = (c) => /FinSet$/.test(c.type);

  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const link = (label, tab) => { const a = h("a", "", label); a.href = "#" + tab; a.addEventListener("click", (e) => { e.preventDefault(); window.builder.openTab(tab); }); return a; };

  // ---------------------------------------------------------------- ticks
  const key = () => "athens-guide:" + (window.builder.rocketName() || "rocket");
  let ticks = new Set();
  const loadTicks = () => { ticks = new Set(); try { for (const k of JSON.parse(localStorage.getItem(key()) || "[]")) ticks.add(k); } catch {} };
  const saveTicks = () => { try { localStorage.setItem(key(), JSON.stringify([...ticks])); } catch {} };
  let all = [];
  function item(id, text, sub) {
    all.push(id);
    const li = h("li", ticks.has(id) ? "done" : "");
    const lab = h("label"), cb = h("input"); cb.type = "checkbox"; cb.checked = ticks.has(id);
    cb.addEventListener("change", () => { if (cb.checked) ticks.add(id); else ticks.delete(id); li.classList.toggle("done", cb.checked); saveTicks(); progress(); });
    const txt = h("span", "txt"); txt.append(...(Array.isArray(text) ? text : [text]));
    if (sub) txt.append(h("span", "sub", ...(Array.isArray(sub) ? sub : [sub])));
    lab.append(cb, txt); li.append(lab);
    return li;
  }
  function progress() {
    const n = all.filter(k => ticks.has(k)).length, t = all.length;
    $("guide-bar").style.width = t ? `${(100 * n / t).toFixed(1)}%` : "0";
    $("guide-progress").textContent = t ? `${n} of ${t} ticked${n === t ? ": ready to fly!" : ""}` : "";
  }

  // ---------------------------------------------------------------- the rocket, read for building
  function rocket() {
    const parts = W().parts(), view = W().view(), comps = view.components;
    const at = (p) => comps.find(c => c.id === p.id) || p;
    const kids = (p) => parts.filter(c => c.parent === p.id);
    const tubes = parts.filter(p => p.type === "BodyTube" && p.parent == null);
    const mounts = parts.filter(p => p.type === "InnerTube" && p.motor_mount);
    const fins = parts.filter(isFins);
    const rings = parts.filter(p => p.type === "CenteringRing");
    const bulk = parts.filter(p => p.type === "Bulkhead");
    const nose = parts.find(p => p.type === "NoseCone" && !p.flipped);
    const trans = parts.filter(p => p.type === "Transition");
    const chutes = parts.filter(p => p.type === "Parachute");
    const streamers = parts.filter(p => p.type === "Streamer");
    const cords = parts.filter(p => p.type === "ShockCord");
    const rails = parts.filter(p => p.type === "RailButton");
    const lugs = parts.filter(p => p.type === "LaunchLug");
    const masses = parts.filter(p => p.type === "MassComponent");
    const ballast = masses.filter(p => /ballast|nose weight/i.test(p.name || ""));
    const eggs = masses.filter(p => /egg(?! ?prot)/i.test(p.name || ""));
    const alt = masses.find(p => /altimeter/i.test(p.name || ""));
    const blocks = parts.filter(p => p.type === "EngineBlock");
    return { parts, view, comps, at, kids, tubes, mounts, fins, rings, bulk, nose, trans, chutes, streamers, cords, rails, lugs, masses, ballast, eggs, alt, blocks, s: view.summary };
  }
  // distance from the back end of the tube a part sits in (the end you measure from when building)
  function fromAft(R, p) {
    const t = R.comps.find(c => c.id === p.parent), c = R.at(p);
    if (!t || c.x_mm == null) return null;
    return (t.x_mm + t.length_mm) - (c.x_mm + (c.length_mm || 0));
  }
  const woodName = (m) => /balsa/i.test(m || "") ? "balsa" : /bass/i.test(m || "") ? "basswood" : /ply|birch/i.test(m || "") ? "plywood" : /card|paper/i.test(m || "") ? "cardstock" : (m || "wood").toLowerCase();
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

  // ---------------------------------------------------------------- shopping list
  function shopping(R) {
    const sec = h("section", "card panel-pad guide-sec");
    sec.append(h("h2", "", "What you need"), h("p", "note", "Tick each thing when you have it. Sizes come from this rocket."));
    const group = (title, items) => { if (!items.length) return; sec.append(h("h3", "", title)); const ul = h("ul", "checklist"); ul.append(...items); sec.append(ul); };
    const M = W().motor();

    const air = [];
    for (const t of R.tubes) air.push(item("tube-" + t.id, `${t.name}, ${L(t.length_mm)} long`, `${L(2 * t.outer_radius_mm)} across. Buy a longer tube and cut it to length.`));
    if (R.nose) air.push(item("nose", R.nose.print3d ? `${R.nose.name}` : `${R.nose.name}`, R.nose.print3d ? ["Printed: download it on the ", link("3D print tab", "print"), "."] : `${L(R.nose.length_mm)} long, fits the ${L(2 * R.nose.aft_radius_mm)} tube.`));
    for (const t of R.trans) air.push(item("trans-" + t.id, t.name, t.print3d ? ["Printed: download it on the ", link("3D print tab", "print"), "."] : `${L(2 * t.fore_radius_mm)} to ${L(2 * t.aft_radius_mm)}. Or print one on the 3D print tab.`));
    group("Body", air);

    const wood = [];
    for (const f of R.fins) wood.push(item("finwood-" + f.id, `${cap(woodName(f.material))} sheet, ${L(f.thickness_mm, 2)} thick, for ${plural(f.fin_count, "fin")}`,
      [`Each fin is ${L(f.root_chord_mm || f.length_mm)} along the root and ${L(f.span_mm || 0)} tall${f.tab_height_mm > 0 ? `, plus a ${L(f.tab_length_mm)} × ${L(f.tab_height_mm)} tab` : ""}. Shapes to cut: `, link("Wood tab", "wood"), "."]));
    const ringMat = [...new Set(R.rings.concat(R.bulk).map(r => woodName(r.material) + " " + L(r.length_mm, 2)))];
    if (R.rings.length || R.bulk.length) wood.push(item("rings", `${R.rings.length ? plural(R.rings.length, "centering ring") : ""}${R.rings.length && R.bulk.length ? " and " : ""}${R.bulk.length ? plural(R.bulk.length, "bulkhead") : ""}`,
      [`${cap(ringMat.join(", "))} thick. Cut them from the `, link("Wood tab", "wood"), " files or buy ready-made ones."]));
    for (const m of R.mounts) wood.push(item("mount-" + m.id, `${m.name}, ${L(m.length_mm)} long`, `Tube for the ${M ? M.diameter_mm + " mm" : ""} motor, ${L(2 * m.outer_radius_mm)} across.`));
    for (const b of R.blocks) wood.push(item("block-" + b.id, b.name, "Stops the motor sliding forward; glue it at the front of the motor mount."));
    group("Wood and inside parts", wood);

    const rec = [];
    for (const c of R.chutes) rec.push(item("chute-" + c.id, c.name, c.canopy_diameter_mm ? `${L(c.canopy_diameter_mm)} canopy. ${R.chutes.length > 1 ? "Together the chutes set the flight time: keep these sizes." : "The chute size sets the flight time: keep this one."}` : null));
    for (const c of R.streamers) rec.push(item("streamer-" + c.id, c.name));
    const cordLen = Math.max(1000, 2.5 * R.s.length_mm);
    rec.push(R.cords.length ? item("cord", R.cords[0].name, `About ${L(cordLen, 0)} long (2–3 times the rocket).`)
      : item("cord", `Shock cord, about ${L(cordLen, 0)} long`, "Kevlar for the first 12 in (30 cm) at the motor end, which gets hot; elastic or nylon for the rest. 2–3 times the rocket's length."));
    rec.push(item("anchor", "Shock cord mount", "A Kevlar loop tied round the motor mount before it goes in, or a screw eye in a bulkhead."));
    rec.push(item("wadding", "Recovery wadding or a Nomex chute protector", "Stops the hot ejection gas burning the parachute."));
    rec.push(item("swivel", "Quick link and a swivel", "So the chute can be unclipped and its lines don't twist."));
    group("Recovery", rec);

    const pay = [];
    pay.push(item("eggs", "2 raw Grade A large eggs (and spares)", "55–61 g each. Weigh them: the egg weight on the Auto tab should match."));
    pay.push(item("eggprot", "Egg protection", "Foam cradles, a padded sleeve or a printed holder: they have to come back unbroken."));
    pay.push(item("alt", "Contest altimeter (as the rules require)", "Plus its battery. It reports the apogee that counts."));
    group("Payload", pay);

    const mot = [];
    if (M) {
      mot.push(item("motor", `${M.manufacturer} ${M.designation} motor${M.reloadable ? " reload" : ""}`, `${M.diameter_mm} mm, ${fmt(M.total_impulse_ns, 0)} N·s. Delay: ${W().delay()} s${M.delay_kind && /adjust/i.test(M.delay_kind) ? " (set it with the delay tool before loading)" : ""}. Buy one per flight, plus spares.`));
      if (M.reloadable) mot.push(item("case", `${M.diameter_mm} mm reload casing that fits ${M.designation}`, `Reloadable motors need a casing; ${/Cesaroni/i.test(M.manufacturer) ? "Cesaroni Pro29" : "the maker's"} casing for this length. Adult purchase.`));
      mot.push(item("igniter", "Igniters", "Usually come with the motor. Bring spares."));
      mot.push(item("retainer", "Motor retention", "A motor hook, a screw-on retainer or tape so the motor can't come out when the chute deploys."));
    }
    if (R.rails.length) mot.push(item("rails", `${plural(R.rails.length, "rail button")} (${R.rails.map(r => r.name).filter((v, i, a) => a.indexOf(v) === i).join(", ")})`, "For a 1010 rail. Screws or epoxy to fix them."));
    if (R.lugs.length) mot.push(item("lugs", `${plural(R.lugs.length, "launch lug")}`, "Glued straight along the rocket."));
    group("Motor and launch hardware", mot);

    const glue = [
      item("epoxy", "5-minute and 15 to 30-minute epoxy", "5-minute for tacking parts in place; slower epoxy for the motor mount, fin tabs and fillets."),
      item("woodglue", "Wood glue (yellow, like Titebond)", "Good for balsa and cardboard joints that don't get hot."),
      item("ca", "Thin CA (super glue)", "Hardens fin edges and tube ends. Optional."),
      item("sand", "Sandpaper 220 and 400 grit, and a sanding block", "For fin edges, shoulders that are too tight, and the cut tube ends."),
      item("tape", "Masking tape, wax paper and rubber bands", "Hold parts while glue dries; wax paper stops glue sticking to the bench."),
      item("paint", "Paint (optional)", "Every coat adds weight: weigh after painting and update the weights."),
    ];
    group("Glue and supplies", glue);

    const tools = [
      item("scale", "Kitchen scale reading to 0.1 g", "The most important tool: real weights make the predictions right."),
      item("knife", "Hobby knife with spare blades, and a steel ruler", null),
      item("pencil", "Sharp pencil", null),
      item("printed", "Printed building tools", ["Fin-line marking ring, line-and-square guide, fin alignment guide, cutting guides and CG stand from the ", link("3D print tab", "print"), ". A door frame and a ruler work too."]),
      item("glasses", "Safety glasses", "When cutting, sanding and at the launch."),
    ];
    group("Tools", tools);
    return sec;
  }

  // ---------------------------------------------------------------- build steps
  function steps(R) {
    const sec = h("section", "card panel-pad guide-sec");
    sec.append(h("h2", "", "Build it, step by step"), h("p", "note", "In this order. Measurements are from the back end of each tube unless it says otherwise. Let glue dry fully between steps."));
    const ol = h("ol", "gsteps");
    let n = 0;
    const step = (title, lines) => {
      n++;
      const li = h("li", "gstep");
      li.append(h("h3", "", title));
      const ul = h("ul", "checklist");
      lines.filter(Boolean).forEach((ln, i) => ul.append(item(`step-${n}-${i}`, ln)));
      li.append(ul); ol.append(li);
    };

    step("Weigh and cut", [
      "Weigh every part before you glue anything and type the real weights in on the Build tab (tap a part, then its weight).",
      ...R.tubes.map(t => [`Cut the ${t.name} to `, h("strong", "", L(t.length_mm)), ". Use a cutting guide so the end is square, then sand the end flat."]),
      ...R.mounts.map(m => [`Cut the ${m.name} to `, h("strong", "", L(m.length_mm)), "."]),
      R.fins.length || R.rings.length ? ["Cut the fins, centering rings and bulkheads from the ", link("Wood tab", "wood"), " files (laser) or trace the printed drawings (by hand). Sand the fin edges round, except the root."] : null,
    ]);

    for (const f of R.fins) {
      const tube = R.parts.find(p => p.id === f.parent), c = R.at(f), tc = tube && R.comps.find(x => x.id === tube.id);
      if (!tube || !tc) continue;
      const end = tc.x_mm + tc.length_mm, start = c.x_mm;
      const lines = [`Mark ${plural(f.fin_count, "fin line")} ${fmt(360 / f.fin_count, 0)}° apart on the ${tube.name} with the fin-line marking ring, and the rail-button line (the wide slot). Draw them full length with the line-and-square guide.`];
      if (f.tab_height_mm > 0 && f.tab_length_mm > 0) {
        const off = f.tab_offset_mm || 0, a = end - (start + off + f.tab_length_mm), b = end - (start + off);
        lines.push([`Cut a slot on each fin line: `, h("strong", "", `${L(f.tab_length_mm)} long, ${L(f.thickness_mm + 0.3, 2)} wide`), `, from ${L(a)} to ${L(b)} from the back end. Cut inside the lines and widen with sandpaper until the tab slides in.`]);
      }
      step(`Mark the tube${f.tab_height_mm > 0 ? " and cut the fin slots" : ""}`, lines);
    }

    for (const m of R.mounts) {
      const rs = R.rings.filter(r => r.parent === m.parent).map(r => ({ r, d: fromAft(R, r) })).filter(x => x.d != null).sort((a, b) => a.d - b.d);
      const mc = R.at(m), t = R.comps.find(c => c.id === m.parent);
      const stick = t ? (mc.x_mm + mc.length_mm) - (t.x_mm + t.length_mm) : 0;
      step("Build the motor mount", [
        R.blocks.length ? `Glue the motor block inside the front of the ${m.name}.` : `Add a motor stop: a motor block glued inside the front, or a motor hook, so the motor can't slide forward.`,
        "Tie the Kevlar shock cord round the mount tube (or pass it through a slot in the front ring) before the mount goes in.",
        ...rs.map(({ r, d }, i) => [`Glue ${i === 0 ? "the back" : i === rs.length - 1 ? "the front" : "a middle"} centering ring with its back face `, h("strong", "", L(d)), ` from the back end of the ${R.parts.find(p => p.id === m.parent)?.name || "tube"} (${L(r.length_mm, 2)} thick). Check it is square to the mount.`]),
        Math.abs(stick) > 0.5 ? `The mount sticks out ${L(stick)} ${stick > 0 ? "behind" : "short of"} the tube's back end.` : "The mount ends flush with the back of the tube.",
      ]);
      step("Glue the motor mount in", [
        "Dry-fit first: slide the mount in and check the fin tabs will reach it through the slots.",
        "Spread slow epoxy inside the tube where the front ring will sit, slide the mount in, and line the rings up with the marks.",
        R.fins.some(f => f.tab_height_mm > 0) ? "Glue the back ring after the fins are on, so you can reach the tab joints from the back." : "Glue the back ring and let it set.",
      ]);
    }

    for (const f of R.fins) step(`Glue on the ${f.name}`, [
      f.tab_height_mm > 0 ? "Put slow epoxy on each tab and root, push the fin through its slot onto the motor mount." : "Glue each fin on its line with slow epoxy.",
      "Slide two fin alignment guides over the tube (front and back of the fins) to hold every fin square and evenly spaced while the epoxy sets.",
      "When set, run a small fillet of epoxy along both sides of each fin root, smoothed with a finger. Fillets make fins much stronger and add only a few grams.",
      R.fins.some(x => x.tab_height_mm > 0) ? "Reach in from the back and run epoxy along the tab joints at the motor mount, then glue the back centering ring." : null,
    ]);

    if (R.rails.length || R.lugs.length) {
      const lines = R.rails.map(r => { const d = fromAft(R, r), tube = R.parts.find(p => p.id === r.parent); return d == null ? null : [`${r.name}: on the rail line, `, h("strong", "", L(d)), ` from the back end of the ${tube?.name || "tube"}.`]; });
      step("Fit the rail buttons", [...lines, "Both buttons on the same straight line (the wide slot of the marking ring), so the rocket slides freely on the rail. Check by sliding it on a rail or a straight edge."]);
    }

    const ballastG = R.ballast.reduce((a, b) => a + (b.mass_g || 0), 0);
    step("Nose and payload", [
      R.nose && R.nose.print3d ? "Sand the printed nose's shoulder until it slides into the tube snugly." : "Check the nose cone fits the tube snugly; add a turn of tape on the shoulder if it's loose.",
      ballastG > 0 ? [`Put `, h("strong", "", `${fmt(ballastG, 0)} g`), ` of nose weight in the nose${R.nose && R.nose.print3d ? " weight bay (lead shot or steel BBs, tissue on top, then screw in the cap)" : " (lead shot in epoxy, or modelling clay pressed in firmly)"}.`] : "This design carries no nose weight.",
      "Make the egg bay: the two eggs in their protection, packed so they can't move, with the altimeter where the design puts it.",
      R.tubes.length > 1 || R.trans.length ? "Make sure the joint that opens for the parachute separates easily and the other joints are glued." : null,
    ]);

    step("Recovery", [
      `Tie the shock cord to the nose${R.trans.length ? " or the transition's screw eye" : ""} and the parachute to the cord with a quick link, about a third of the way from the nose.`,
      "Fold the chute neatly: lines down the middle, roll loosely. It must slide out of the tube without force.",
      "Put wadding or a Nomex protector between the motor and the chute.",
    ]);

    const s = R.s, minCg = s.cp_mm != null ? s.cp_mm - s.reference_diameter_mm : null;
    step("Weigh and balance check", [
      "Weigh the finished rocket ready to fly (motor in) and type it in as Measured liftoff weight on the Fly tab, then Simulate.",
      s.cg_mm != null ? [`Balance it on the CG stand ready to fly: it should balance about `, h("strong", "", `${L(s.cg_mm)} from the nose tip`), minCg != null ? `, and never behind ${L(minCg)}. Add nose weight if it does.` : "."] : null,
      `Liftoff must be 650 g or less; this design: ${fmt(s.mass_with_motor_g, 0)} g.`,
    ]);
    sec.append(ol);
    return sec;
  }

  // ---------------------------------------------------------------- launch day
  // Launch rod angle from the last simulation (sim/rodangle.py): lean the rod into the wind so it drifts back to the pad.
  function rodLine(f) {
    const lp = f && f.launch_plan;
    if (!lp) return "Simulate with today's wind on the Fly tab to get the launch rod angle.";
    const a = Math.round(lp.rod_angle_deg);
    return a > 0
      ? [`Set the launch rod `, h("strong", "", `${a}° into the wind`), ` (top of the rod leaning toward where the wind comes from), as simulated for ${fmt(lp.wind_mph, 0)} mph. If the wind has changed, simulate again.`]
      : [`Keep the launch rod `, h("strong", "", "vertical"), ` (simulated for ${fmt(lp.wind_mph, 0)} mph wind). If the wind picks up, simulate again for the rod angle.`];
  }
  function launchDay(R) {
    const sec = h("section", "card panel-pad guide-sec span");
    sec.append(h("h2", "", "Launch day"), h("p", "note", "Tick these off at the field. Clear ticks (top) resets everything for the next flight."));
    const cols = h("div", "guide-cols");
    const col = (title, lines, id) => { const d = h("div", ""); d.append(h("h3", "", title)); const ul = h("ul", "checklist"); lines.forEach((l, i) => ul.append(item(`${id}-${i}`, l))); d.append(ul); cols.append(d); };
    const M = W().motor();
    col("Before you leave", [
      "Rocket, eggs (plus spares), egg protection, altimeter and charged battery.",
      `Motors${M ? ` (${M.designation})` : ""}, igniters, casing and delay tool${M && M.reloadable ? ", reload kit grease" : ""}.`,
      "Wadding, spare shock cord, tape, epoxy, hobby knife, kitchen scale.",
      "Launch conditions entered on the Conditions page, and the design simulated with them.",
    ], "pack");
    col("At the field", [
      "Enter today's weather on the Conditions page and simulate again; adjust nose weight if the predicted height is off.",
      `Set the motor delay to ${W().delay()} s and load the motor. Retain it (hook, retainer or tape).`,
      "Pack wadding, then the parachute, then the eggs and altimeter. Turn the altimeter on.",
      `Weigh the loaded rocket (650 g or less) and check the balance point on the CG stand.`,
      rodLine(W().view().flight),
      "Slide it on the rail; check it moves freely. Insert the igniter last, at the pad.",
    ], "field");
    col("After the flight", [
      "Check both eggs: cracks mean the flight doesn't count.",
      "Read the altimeter's apogee and flight time.",
      "Log the flight on the Data tab (height, time, weight, weather). It tells you what nose weight and parachute to use next, and each flight makes the predictions better.",
      "Look over fins, cord and chute for damage before the next flight.",
    ], "after");
    sec.append(cols);
    const safe = h("div", "why-box");
    safe.append(h("h3", "", "Safety first"),
      h("p", "", "Follow the NAR Model Rocket Safety Code and your range safety officer. Only launch with an adult, from a launch controller with a safety key, at least 30 ft (9 m) away for an F or G motor (15 ft for small A–D motors). Never approach a misfire for 60 seconds. Don't launch in winds over 20 mph, near people, buildings or power lines, or with dry grass around the pad."));
    sec.append(safe);
    return sec;
  }

  // ---------------------------------------------------------------- render
  function render() {
    if ($("pane-guide").hidden) return;
    const b = window.builder; if (!b || !b.wood || !W().view()) return;
    const R = rocket();
    $("guide-title").textContent = `Build guide: ${b.rocketName()}`;
    loadTicks(); all = [];
    const scroll = window.scrollY;
    // nothing to print or tick without a rocket
    for (const id of ["guide-print", "guide-reset"]) $(id).hidden = !R.parts.length;
    document.querySelector("#pane-guide .progress").hidden = !R.parts.length;
    if (!R.parts.length) {
      $("guide-body").replaceChildren(h("div", "card panel-pad", h("p", "note", "No rocket yet. Build one on the Build tab, let the Auto design tab make one, or "), h("div", "actions", (() => { const x = h("button", "btn primary", "Start from the team rocket"); x.type = "button"; x.addEventListener("click", () => document.querySelector('[data-start="team29"]').click()); return x; })())));
      progress(); return;
    }
    $("guide-body").replaceChildren(shopping(R), steps(R), launchDay(R));
    progress();
    window.scrollTo(0, scroll);
  }
  addEventListener("builder-updated", render);
  $("guide-print").addEventListener("click", () => window.print());
  $("guide-reset").addEventListener("click", () => { if (!confirm("Clear every tick for this rocket?")) return; ticks.clear(); saveTicks(); render(); });
})();
