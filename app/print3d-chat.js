// Print tab chat: reads a request about one printed part, in plain words, and says what it means:
// a change to make, a load to check, a question to ask back, or something it can't do. No AI service:
// keyword and number rules for the things that matter on these parts. Pure functions (no DOM).
//   parse(text, ctx) -> { type, ... }
//   ctx: { kind, name, unit ("in" | "mm" | "cm" | "m"), pending, caps, others: [{ key, kind, name }] }
//   caps: { wall: { cur, min, max, label } | null, ribs: { cur } | null, fillet: { cur } | null,
//           mouth: { cur } | null, dims: [{ id, label, words: RegExp, cur, min, max }], shell: bool }
(function (root) {
  "use strict";
  const G0 = 9.81;
  const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, a: 1, an: 1, single: 1, couple: 2, few: 3 };
  const LEN = { mm: 1, cm: 10, in: 25.4, m: 1000 };
  const r1 = (v) => Math.round(v * 10) / 10;

  // every number in the text with the word that follows it
  function quantities(t) {
    const out = [], rx = /(^|[^\w.])(\d+(?:\.\d+)?|\.\d+)\s*(%|percent|mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|inches|inch|in\b|"|kn\b|newtons?|n\b|kgf|kilograms?|kgs?\b|grams?|g\b|lbf|lbs?\b|pounds?|oz\b|ounces?|perimeters?|wall loops?|loops?|walls?|ribs?|layers?|x\b|times\b)?/gi;
    let m;
    while ((m = rx.exec(t))) {
      const v = Number(m[2]), u = (m[3] || "").toLowerCase(), at = m.index + m[1].length;
      let kind = null, val = v;
      if (/^(%|percent)$/.test(u)) kind = "pct";
      else if (/^(mm|millimet)/.test(u)) { kind = "len"; }
      else if (/^(cm|centimet)/.test(u)) { kind = "len"; val = v * 10; }
      else if (/^(inches|inch|in|")$/.test(u)) { kind = "len"; val = v * 25.4; }
      else if (/^kn$/.test(u)) { kind = "force"; val = v * 1000; }
      else if (/^(newtons?|n)$/.test(u)) kind = "force";
      else if (u === "kgf") { kind = "force"; val = v * G0; }
      else if (/^(lbf|lbs?|pounds?)$/.test(u)) { kind = "force"; val = v * 4.448; }
      else if (/^(oz|ounces?)$/.test(u)) { kind = "mass"; val = v * 28.35; }
      else if (/^(kilograms?|kgs?)$/.test(u)) { kind = "mass"; val = v * 1000; }
      else if (/^(grams?|g)$/.test(u)) kind = "mass";
      else if (/^(perimeters?|wall loops?|loops?)$/.test(u)) kind = "perims";
      else if (/^walls?$/.test(u)) kind = "wallcount";
      else if (/^ribs?$/.test(u)) kind = "ribs";
      else if (/^layers?$/.test(u)) kind = "layers";
      else if (/^(x|times)$/.test(u)) kind = "times";
      else kind = "bare";
      out.push({ v, val, kind, unit: u, at, end: rx.lastIndex });
    }
    // number words before a noun: "six ribs", "four walls"
    const wr = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple of|few)\s+(ribs?|perimeters?|walls?|wall loops?|gussets?)\b/gi;
    while ((m = wr.exec(t))) {
      const v = WORDNUM[m[1].replace(" of", "").toLowerCase()], u = m[2].toLowerCase();
      out.push({ v, val: v, kind: /^rib/.test(u) ? "ribs" : /^wall/.test(u) ? "wallcount" : /^gusset/.test(u) ? "ribs" : "perims", unit: u, at: m.index, end: wr.lastIndex });
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const lenOf = (q, unit) => q.kind === "len" ? q.val : q.kind === "bare" ? q.v * (LEN[unit] || 1) : null;
  const fmtLen0 = (mm, unit) => unit === "in" ? `${Number((mm / 25.4).toFixed(2))} in (${r1(mm)} mm)` : `${r1(mm)} mm`, fmtLen = fmtLen0;

  const AXIAL = /\b(along|axial(ly)?|lengthwise|end[- ]to[- ]end|pull(s|ing|ed)?|tension|tug|yank|shock ?cord|push(es|ing|ed)? (down|on (the )?(end|top))|compress(ion|ed)?|squash|crush|straight (up|down)|vertical(ly)?|from (the )?(top|end)|up ?and ?down|downward|upward|thrust|ejection)\b/;
  const SIDE = /\b(side(ways|ways on)?|lateral(ly)?|bend(ing|s)?|across|perpendicular|transverse|horizontal(ly)?|land(s|ing)? on (its|the) side|knock(ed)?|sideload|side load|lever)\b/;
  const STATIC = /\b(static|still|hang(ing|s)?|sitting|rest(ing|s)?|dead weight|just (the )?weight|on the bench|on earth|at rest)\b/;
  const FLIGHT = /\b(in flight|flight|boost|launch|liftoff|lift-off|accelerat\w*|during|g-?force|g's|deploy\w*|ejection)\b/;
  const YES = /^\s*(yes|yeah|yep|ok(ay)?|sure|do it|go ahead|please|y|apply( it)?|sounds good)\b/;
  const NO = /^\s*(no|nope|nah|cancel|don'?t|never ?mind|stop|n)\b/;

  const PART_WORDS = {
    nose: /\bnose( ?cone)?\b(?! weight)/, cap: /\b(bay )?cap\b|\blid\b|\bplug\b/, trans: /\btransitions?\b/,
    guide: /\b(fin )?alignment guide\b|\bfin guide\b|\bjig\b/, mark: /\bmarking ring\b|\bmark(ing)? ring\b/,
    line: /\bline[- ]?(and[- ])?square\b|\bline guide\b/, motor: /\b(motor )?mount (alignment )?(jig|tool|guide)\b|\b(ring )?(gluing )?jig\b|\bend stop\b/, cut: /\bcutting (guide|collar)\b|\bcut guide\b|\bcollar\b/, cg: /\b(cg|balance) stand\b/,
  };
  const UNSUPPORTED = [
    [/\b(text|name|logo|letters?|lettering|engrav\w*|emboss\w*|words?|label it|initials|number on)\b/, "I can't add text or logos. Paint, a paint pen or a sticker works well on a printed part."],
    [/\b(holes?|vents?|lighten(ing)?|cut ?outs?|slots? in the (wall|side)|windows?|perforat\w*)\b/, "I can't cut new holes or windows in the part. On a rocket they also let ejection gas through; drill one by hand if you really need it."],
    [/\b(hinges?|clips?|hooks?|handles?|latch(es)?|snap[- ]?fits?|tabs? for)\b/, "I can't add clips, hooks, hinges or other new attachments. For the shock cord, the transition's screw-eye boss is the place to tie on."],
    [/\b(colou?rs?|paint|red|blue|green|black|white|yellow|orange|purple|glow)\b(?!.*\b(wall|rib|infill)\b)/, "Colour comes from the filament you load, so it isn't part of the file. Pick any colour spool."],
    [/\b(texture|pattern|knurl\w*|grip|bumps?|smooth finish|polish\w*)\b/, "I can't add textures or patterns. For a smoother surface, ask for finer layers, then sand and prime it."],
    [/\b(split|cut it in half|two (parts|pieces)|in half|separate pieces?|multi[- ]?part)\b/, "I can't split a part into pieces. If it's too tall for your printer, tell me a shorter shoulder or pick a shorter nose in Options."],
    [/\b(threads?|threaded|screw thread|pitch)\b/, "I can't change the thread. It's made to fit the cap at 0.4 mm clearance; if it's tight, run the cap in and out a few times."],
    [/\b(round(ed)?|soften) (the )?(outside |outer )?(edges?|corners?)|chamfer (the )?(outside|outer|edges?|bottom)\b/, "I can't round or chamfer the outside edges. I can add fillets inside, where the shoulder meets the body (say \"add fillets\")."],
    [/\b(altimeter|camera|electronics|battery|sled|av bay|avionics)\b/, "I can't add an electronics bay or a mount for an altimeter or camera. Put the altimeter in the payload section as the Build tab shows."],
    [/\b(nylon|carbon|cf\b|tpu|flexible|resin|polycarbonate|pc\b|wood ?fill|metal)\b/, "Athens only has PLA, PETG and ABS/ASA numbers. PLA is the right choice for these parts."],
  ];
  const HELP = "I can change this part's walls, add ribs or fillets, change infill, perimeters, layer height or print supports, change a size, check a load such as \"30 N sideways\", or keep a note (start with \"note:\"). Every change can be undone.";

  function chipsFor(ctx) {
    const c = [];
    if (ctx.caps.wall) c.push("Thicker walls");
    if (ctx.caps.ribs) c.push("Add 4 ribs");
    if (ctx.caps.fillet) c.push("Add fillets");
    c.push("Will it hold 30 N sideways?");
    if (!ctx.caps.wall) c.push("More infill");
    return c.slice(0, 4);
  }
  const ask = (text, pending, chips) => ({ type: "ask", text, pending: pending || null, chips: chips || [] });
  const cant = (text, chips) => ({ type: "cant", text, chips: chips || [] });

  // ---------------------------------------------------------------- loads
  function readLoad(t, qs) {
    const f = qs.find(q => q.kind === "force"), m = qs.find(q => q.kind === "mass");
    const times = qs.find(q => q.kind === "times");
    const dir = AXIAL.test(t) && !SIDE.test(t) ? "axial" : SIDE.test(t) && !AXIAL.test(t) ? "side" : null;
    if (f) return { F: f.val, label: `${r1(f.v)} ${f.unit === "n" || /newton/.test(f.unit) ? "N" : f.unit}`, dir };
    if (m) {
      const mode = STATIC.test(t) ? "static" : FLIGHT.test(t) ? "flight" : times ? "times" : null;
      return { mass: m.val, label: `${r1(m.val)} g`, dir, mode, times: times ? times.v : null };
    }
    return null;
  }
  function finishLoad(L, ctx) {
    if (L.mass != null && L.F == null) {
      if (!L.mode) return ask(`Is ${L.label} a still weight resting on the part (${r1(L.mass / 1000 * G0)} N), or the mass it holds in flight? At liftoff this rocket pulls about ${r1(ctx.accelG || 12)} g, so in flight ${L.label} pushes with about ${r1(L.mass / 1000 * G0 * (ctx.accelG || 12))} N.`,
        { type: "load", load: L }, ["Still weight", "In flight"]);
      L.F = L.mass / 1000 * G0 * (L.mode === "static" ? 1 : L.mode === "times" ? L.times : (ctx.accelG || 12));
      L.label = L.mode === "static" ? `${L.label} (${r1(L.F)} N)` : `${L.label} at ${r1(L.mode === "times" ? L.times : ctx.accelG || 12)} g (${r1(L.F)} N)`;
    }
    if (!L.dir) return ask(`Which way does the ${L.label} push or pull on the ${ctx.name}? Along the rocket (like the shock cord pulling, or the motor's thrust) or sideways (like landing on its side)?`,
      { type: "load", load: L }, ["Along the rocket", "Sideways"]);
    if (!(L.F > 0)) return cant("That load is zero, so there's nothing to check. Give a load in newtons or grams, for example \"30 N sideways\".");
    return { type: "load", F: L.F, dir: L.dir, label: L.label };
  }

  // ---------------------------------------------------------------- main
  function parse(raw, ctx) {
    const text = String(raw || "").trim().slice(0, 300), t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
    if (!t) return ask("Type what you'd like to change about the " + ctx.name + ".", null, chipsFor(ctx));
    const qs = quantities(t), P = ctx.pending;

    // ----- answers to the last question
    if (P) {
      if (P.type === "confirm") {
        if (YES.test(t)) return { type: "change", changes: P.changes, note: P.note || "" };
        if (NO.test(t)) return { type: "info", text: "OK, I left it as it is." };
      }
      if (P.type === "load") {
        const L = { ...P.load };
        if (!L.dir) { if (AXIAL.test(t) || /\b(along|axial|pull|push|length)\b/.test(t)) L.dir = "axial"; else if (SIDE.test(t)) L.dir = "side"; }
        if (L.mass != null && !L.mode) { if (STATIC.test(t)) L.mode = "static"; else if (FLIGHT.test(t)) L.mode = "flight"; }
        const changed = L.dir !== P.load.dir || L.mode !== P.load.mode;
        if (changed && !readLoad(t, qs)) return finishLoad(L, ctx);
      }
      if (P.type === "dim-which") {
        const d = ctx.caps.dims.find(x => P.ids.includes(x.id) && (t.includes(x.label.toLowerCase()) || (x.side && x.side.test(t))));
        if (d) return parse(`${P.verb || ""} ${d.label} ${P.rest || ""}`.trim(), { ...ctx, pending: null, forceDim: d.id });
      }
      if (P.type === "dim-value" && qs.length && P.id === "__wall") return parse("walls " + t, { ...ctx, pending: null });
      if (P.type === "dim-value" && qs.length) {
        const d = ctx.caps.dims.find(x => x.id === P.id);
        return dimChange(d, t, qs, { ...ctx, rel: P.rel });
      }
    }

    if (/^\s*(undo|undo (that|it|the last( change)?)|take (that|it) back|revert( that| it)?|go back)\s*[.!]?\s*$/.test(t)) return { type: "undo" };
    if (/\b(reset|start over|remove (all|every) changes?|undo (all|everything)|back to (the )?(original|default|start))\b/.test(t)) return { type: "reset" };
    if (/^\s*(help|\?+|what can (you|i) (do|ask|say)|what do you (do|understand)|hi|hello|hey)\b/.test(t)) return { type: "info", text: HELP, chips: chipsFor(ctx) };

    // ----- a different part?
    const mine = PART_WORDS[ctx.kind];
    for (const o of ctx.others || []) {
      const w = PART_WORDS[o.kind];
      if (w && w.test(t) && !(mine && mine.test(t)) && o.kind !== ctx.kind) return { type: "other-part", key: o.key, name: o.name, text: `This chat changes the ${ctx.name}. To change the ${o.name}, open it and ask there.` };
    }

    // ----- the motor mount jig: which body tube, which motor tube, and how snug
    if (ctx.caps.mount) { const r = mountRequest(t, qs, ctx); if (r) return r; }

    // ----- loads (with a number) and strength questions
    const L = readLoad(t, qs);
    if (L) return finishLoad(L, ctx);
    if (/\b(how strong|how much (force|load|weight|can)|what (load|force|weight) can|strong enough|will it (break|hold|survive|snap|crack)|can it (hold|take|survive)|breaking (force|load|point)|strength)\b/.test(t))
      return { type: "strength" };

    // ----- notes to keep with the part ("note: ...", "remember to ...", "print this one in PETG")
    const noteM = /^\s*(note|notes|remember|reminder|to ?do|memo)\b\s*[:,-]?\s*(?:that\s+|to\s+)?(.+)$/i.exec(text);
    if (noteM && noteM[2].trim().length > 1) return { type: "note", text: noteM[2].trim() };
    const mat = /\b(petg|abs|asa|pla)\b/.exec(t);
    if (mat && /\b(print (this|it)( one)?|this one|do (this|it)|make (this|it)) (in|with|from|out of)\b/.test(t) && !/\b(wall|rib|infill|fillet|support)\w*\b/.test(t))
      return { type: "note", text, material: mat[1] === "asa" ? "ABS" : mat[1].toUpperCase() };
    if (/^(please\s+)?(check|test|try|make sure|don'?t forget|be sure|sand|glue|paint|weigh|measure|label|ask|print (two|2|three|3|a spare|spares?|extras?))\b/.test(t) && !/\b(walls?|ribs?|infill|fillets?|perimeters?|layers?|supports?|stronger|hold|load|\d+\s*(n|newtons?|g|grams?)\b)/.test(t)
        || /\b(before|after) (gluing|glueing|painting|flight|flying|launch|assembly|assembling|the launch)\b/.test(t) && !/\b(ribs?|walls?|infill|fillets?)\b/.test(t))
      return { type: "note", text };

    // ----- print supports, and the words that could mean either kind of support
    const supWord = /\bsupports?\b/.test(t), printy = /\b(print(ing|ed)?|supports\b|support material|tree|build ?plate|bed|overhangs?|bridg\w*|slicer|break ?away|scaffold\w*|under(neath)?)\b/.test(t);
    const structural = /\b(structural|reinforc\w*|stronger|strength|strengthen|sturd\w*|stiff\w*|brace|bracing|hold up|carry)\b/.test(t);
    if (/\b(flip|upside[- ]down|other way (up|round)|re-?orient\w*|turn it over|lay it (down|flat|on its side)|on its side|rotate)\b/.test(t)) return { type: "orient", side: /\b(side|lay|flat)\b/.test(t) };
    if (/\b(bay mouth|mouth)\b/.test(t) && ctx.caps.mouth) return { type: "change", changes: { mouth: /\b(back|up|original|raise|inside)\b/.test(t) ? 5 : 0 }, note: "" };
    if (supWord || /\b(overhangs?|bridg\w*)\b/.test(t)) {
      const off = /\b(no|without|turn off|switch off|remove|don'?t (need|want|use)|skip|avoid|get rid of|disable|off|none)\b/.test(t);
      const on = /\b(add|turn on|switch on|use|enable|put|with|print with|need)\b/.test(t) && !off;
      const question = /\?|^\s*(does|do|will|is|are|why|where|how)\b/.test(t);
      if (structural && !printy) { /* reinforcement: handled below as a strength request */ }
      else if (question) return { type: "supports", want: null };
      else if (off) return { type: "supports", want: "off" };
      else if (on && (printy || /\bsupports\b/.test(t))) return { type: "supports", want: /\b(everywhere|all over|tree|full|inside|on the part)\b/.test(t) ? "everywhere" : "buildplate" };
      else if (on || supWord) return ask(`Do you mean print supports (throw-away scaffolding the printer builds under overhangs, snapped off after) or making the ${ctx.name} stronger?`, null, ["Add print supports", "Make it stronger"]);
      else return { type: "supports", want: null };
    }

    // ----- filament (for this tab, not a note)
    if (mat && /\b(use|switch|change|try|make it|out of|with)\b/.test(t) && !/\b(wall|rib|infill|fillet)\b/.test(t))
      return { type: "material", mat: mat[1] === "asa" ? "ABS" : mat[1].toUpperCase() };

    for (const [rx, msg] of UNSUPPORTED) if (rx.test(t) && !/\b(ribs?|fillets?|gussets?|infill|walls?|perimeters?)\b/.test(t)) return cant(msg + " " + HELP, chipsFor(ctx));

    // ----- changes (several can come in one message)
    const changes = [], notes = [];
    let question = null;
    const remove = (w) => new RegExp(`\\b(remove|no|delete|take (off|out|away)|without|drop|get rid of|lose)\\b[^.]*\\b${w}`).test(t);
    const num = (kind) => qs.find(q => q.kind === kind);

    // ribs
    if (/\b(ribs?|stiffeners?|spines?|ridges?|stringers?)\b/.test(t) || (/\bgussets?\b/.test(t) && ctx.caps.ribs && !ctx.caps.fillet)) {
      if (!ctx.caps.ribs) return cant(`Ribs only fit inside the hollow parts that fly (the nose cone's shoulder and the transitions), so the ${ctx.name} has none to add or take off. Try ${ctx.caps.wall ? "\"thicker\" or " : ""}\"more infill\".`, chipsFor(ctx));
      if (remove("(ribs?|stiffeners?)")) changes.push({ ribs: null });
      else {
        const nq = num("ribs") || qs.find(q => q.kind === "bare" && t.slice(q.end, q.end + 12).trim().startsWith("rib"));
        const n = nq ? Math.round(nq.v) : (ctx.caps.ribs.cur ? ctx.caps.ribs.cur.n : 4);
        if (n < 2 || n > 12) return cant(`${n} ribs won't work: 2 to 12 fit. Try "add 4 ribs".`);
        const hq = qs.find(q => (q.kind === "len" || q.kind === "bare") && /\b(tall|high|deep|proud|height|sticking)\b/.test(t.slice(q.end, q.end + 18)));
        const wq = qs.find(q => (q.kind === "len" || q.kind === "bare") && /\b(thick|wide|width)\b/.test(t.slice(q.end, q.end + 14)));
        const cur = ctx.caps.ribs.cur || {};
        let h = hq ? lenOf(hq, "mm") : cur.h || 2.5, th = wq ? lenOf(wq, "mm") : cur.t || 1.6;
        if (/\b(bigger|taller|deeper|stronger|heavier)\b/.test(t) && cur.h && !hq) h = cur.h + 1;
        if (h < 1 || h > 6 || th < 0.8 || th > 4) return cant(`Ribs can stand 1 to 6 mm off the wall and be 0.8 to 4 mm thick. Try "4 ribs 3 mm tall".`);
        changes.push({ ribs: { n, h: r1(h), t: r1(th) } });
      }
    }
    // fillets / gussets at the joints
    if (/\b(fillets?|gussets?|chamfers?|thicken the (joint|corner)|(reinforce|beef up|strengthen) the (joint|corner|shoulder joint))\b/.test(t) && !changes.some(c => "ribs" in c)) {
      if (!ctx.caps.fillet) return cant(`The ${ctx.name} has no inside joint to fillet. I can only add fillets inside the nose cone and the transitions, where the shoulder meets the body.`, chipsFor(ctx));
      if (remove("(fillets?|gussets?|chamfers?)")) changes.push({ fillet: 0 });
      else {
        const q = qs.find(q => q.kind === "len" || q.kind === "bare");
        const f = q ? lenOf(q, "mm") : 3;
        if (f < 1 || f > 8) return cant("Fillets can be 1 to 8 mm. Try \"add 3 mm fillets\".");
        changes.push({ fillet: r1(f) });
      }
    }
    // perimeters (slicer walls)
    const pq = num("perims") || (num("wallcount") && !/\bthick/.test(t) ? num("wallcount") : null);
    if (pq || /\b(more|fewer|less|extra|another) (perimeters?|wall loops?|walls\b(?! thick))|\bperimeters?\b|\bwall (loops?|lines?|count)\b/.test(t) && !/\bthick(er)?\b/.test(t)) {
      let n = pq ? Math.round(pq.v) : null;
      if (n == null) n = (ctx.set.walls || 3) + (/\b(fewer|less)\b/.test(t) ? -1 : 1);
      if (n < 1 || n > 10) return cant(`${n} perimeters isn't something I'll set: 2 to 8 is the useful range.`);
      changes.push({ set: { walls: n } });
    }
    // wall thickness (the geometry)
    const wallWord = /\b(walls?|shell|sides?|thick(er|ness)?|thin(ner)?|beefier|sturdier)\b/.test(t);
    const dimHit = ctx.caps.dims.some(d => d.words.test(t) || (d.generic && d.generic.test(t)));
    if (wallWord && !changes.some(c => c.set && c.set.walls) && !/\b(ribs?|fillets?|gussets?)\b/.test(t) && (ctx.caps.wall || !dimHit) && !(dimHit && !/\b(walls?|shell)\b/.test(t))) {
      const W = ctx.caps.wall;
      const lq = qs.find(q => q.kind === "len" || (q.kind === "bare" && !/%/.test(q.unit)));
      if (!W) return cant(`The ${ctx.name}'s thickness is set by what it fits, so I can't change it. Try "more infill" for a stiffer print.`, chipsFor(ctx));
      let v = null;
      if (lq) {
        const mm = lq.kind === "len" ? lq.val : lq.v;    // a bare number for a wall is millimetres
        if (lq.kind === "bare") notes.push(`I read ${lq.v} as millimetres.`);
        const before = t.slice(Math.max(0, lq.at - 6), lq.at), after = t.slice(lq.end, lq.end + 14);
        const relMore = (/\bby\b|\+/.test(before) && /\b(thicker|more)\b/.test(t)) || /^\s*(thicker|more)\b/.test(after);
        const relLess = (/\bby\b|-/.test(before) && /\b(thinner|less)\b/.test(t)) || /^\s*(thinner|less)\b/.test(after);
        v = relMore ? W.cur + mm : relLess ? W.cur - mm : mm;
      } else if (/\b(thinner|less thick|lighter|thin)\b/.test(t)) v = W.cur - W.step;
      else if (/\b(much|a lot|way|really) (thicker|stronger)\b/.test(t)) v = W.cur + 2 * W.step;
      else if (/\b(thicker|thick|beefier|sturdier|stronger|more)\b/.test(t)) v = W.cur + W.step;
      if (v == null) question = ask(`How thick should the ${W.label} be? It's ${fmtLen(W.cur, "mm")} now.`, { type: "dim-value", id: "__wall" }, [`${W.label} ${r1(W.cur + W.step)} mm`, `${W.label} ${r1(W.cur + 2 * W.step)} mm`]);
      else {
        v = r1(v);
        if (v < W.min - 1e-9 || v > W.max + 1e-9) return cant(`${W.label[0].toUpperCase() + W.label.slice(1)} can be ${W.min} to ${W.max} mm on this part (${v} mm asked). ${v > W.max ? "Thicker than that eats the inside space; try ribs or fillets instead." : "Thinner than that won't print reliably."}`, chipsFor(ctx));
        if (Math.abs(v - W.cur) < 0.05) return { type: "info", text: `The ${W.label} is already ${fmtLen(W.cur, "mm")}.` };
        changes.push({ wall: v });
      }
    }
    // infill
    if (/\b(infill|fill density|solid|denser|hollow inside)\b/.test(t)) {
      const q = num("pct");
      let v = q ? q.v / 100 : null;
      if (v == null && /\b(solid|100)\b/.test(t)) v = 1;
      else if (v == null && /\b(more|denser|higher|increase|stronger|up)\b/.test(t)) v = Math.min(1, (ctx.set.infill || 0.15) + 0.15);
      else if (v == null && /\b(less|lower|sparser|decrease|reduce|lighter|down)\b/.test(t)) v = Math.max(0.05, (ctx.set.infill || 0.15) - 0.05);
      if (v == null) question = question || ask(`What infill would you like? It's ${Math.round((ctx.set.infill || 0.15) * 100)}% now.`, null, ["30% infill", "50% infill", "100% infill"]);
      else if (v < 0 || v > 1) return cant("Infill goes from 0% to 100%.");
      else changes.push({ set: { infill: Math.round(v * 100) / 100 } });
    }
    // layer height
    if (/\b(layer height|layers? (of|at)|finer|smoother|fine detail|better quality|high quality|faster|quicker|draft|coarser|speed it up)\b/.test(t) || (/\blayers?\b/.test(t) && qs.some(q => (q.kind === "len" || q.kind === "bare") && q.val < 1))) {
      const q = qs.find(q => (q.kind === "len" || q.kind === "bare") && q.val < 1);
      let v = q ? (q.kind === "len" ? q.val : q.v) : /\b(finer|smoother|fine|quality)\b/.test(t) ? 0.12 : /\b(faster|quicker|draft|coarser|speed)\b/.test(t) ? 0.28 : null;
      if (v == null) question = question || ask("Which layer height? Finer layers look smoother and take longer.", null, ["0.12 mm layers", "0.2 mm layers", "0.28 mm layers"]);
      else if (v < 0.08 || v > 0.32) return cant(`${v} mm layers won't work with a 0.4 mm nozzle: use 0.08 to 0.32 mm.`);
      else changes.push({ set: { layer: v } });
    }
    // sizes
    if (!changes.length && !question) {
      let dims = ctx.caps.dims.filter(d => ctx.forceDim ? d.id === ctx.forceDim : d.words.test(t));
      if (!dims.length && !ctx.forceDim) dims = ctx.caps.dims.filter(d => d.generic && d.generic.test(t));
      if (dims.length > 1) {
        const verb = /\b(longer|shorter|taller|wider|bigger|smaller)\b/.exec(t);
        return ask(`Which one: ${dims.map(d => d.label).join(" or ")}?`, { type: "dim-which", ids: dims.map(d => d.id), verb: "", rest: t.replace(/^(make|set|change)\s+(the\s+)?/, "").replace(/\bshoulders?\b/, "") }, dims.map(d => d.label + (verb ? " " + verb[1] : "")));
      }
      if (dims.length === 1) return dimChange(dims[0], t, qs, ctx);
      if (/\b(longer|shorter|taller|wider|narrower|bigger|smaller|deeper|larger|resize|scale)\b/.test(t)) {
        if (!ctx.caps.dims.length) return cant(`The ${ctx.name}'s size comes from the rocket (the tubes it fits). Change the rocket on the Build tab and this part follows.`);
        return ask(`Which size? On the ${ctx.name} I can change the ${ctx.caps.dims.map(d => d.label).join(", ")}.`, null, ctx.caps.dims.slice(0, 3).map(d => `Make the ${d.label} ${/(shorter|smaller|narrower)/.test(t) ? "smaller" : "bigger"}`));
      }
    }
    if (changes.length) {
      // combine: { wall, ribs, fillet, set: { ... } }
      const merged = {};
      for (const c of changes) for (const [k, v] of Object.entries(c)) merged[k] = k === "set" ? { ...(merged.set || {}), ...v } : v;
      return { type: "change", changes: merged, note: notes.join(" "), question };
    }
    if (question) return question;

    // ----- vague requests
    if (/\b(stronger|strengthen|reinforce\w*|structural|sturdier|tougher|more robust|beef( it)? up|support it|more support|add support|won'?t break|durable)\b/.test(t))
      return ask(`How should I make the ${ctx.name} stronger? Pick one, or tell me the load and its direction (for example "30 N sideways") and I'll size it for that.`, null,
        [ctx.caps.wall ? "Thicker walls" : "More infill", ctx.caps.ribs ? "Add 4 ribs" : null, ctx.caps.fillet ? "Add fillets" : null, "Check 30 N sideways"].filter(Boolean));
    if (/\b(light(er|en)?|less weight|save weight|weigh less|too heavy)\b/.test(t))
      return ask("Lighter how?", null, [ctx.caps.wall && ctx.caps.wall.cur - ctx.caps.wall.step >= ctx.caps.wall.min - 1e-9 ? "Thinner walls" : null, "Less infill", ctx.caps.ribs && ctx.caps.ribs.cur ? "Remove the ribs" : null].filter(Boolean));
    if (/\b(better|improve|optimi[sz]e|fix it|cooler|nicer|perfect)\b/.test(t))
      return ask(`Better in what way? ${HELP}`, null, chipsFor(ctx));
    return { ...cant(`I didn't find a change I can make in that. ${HELP} If it's something to remember about this part, I can keep it as a note.`, chipsFor(ctx)), noteable: text };
  }

  // "for BT-70", "24 mm motor tube", "motor tube 31.2 mm across", "it's too tight", "looser"
  function mountRequest(t, qs, ctx) {
    const M = ctx.caps.mount, ch = {};
    const bt = /\bbt-?\s?(70|80)\b|\bt-?(70|80)\b/.exec(t);
    if (bt) ch.body = "BT-" + (bt[1] || bt[2]);
    else if (/\b(bt|body tube)\b/.test(t) && /\b(bigger|larger|wider|fatter)\b/.test(t)) ch.body = "BT-80";
    else if (/\b(bt|body tube)\b/.test(t) && /\b(smaller|narrower|thinner|skinnier)\b/.test(t)) ch.body = "BT-70";
    const motorWord = /\b(motor|mount|mmt|engine|inner tube|motor tube)\b/.test(t);
    const odWord = /\b(od|outside|outer|across|diameter)\b/.test(t);
    const sized = qs.filter(q => (q.kind === "len" || q.kind === "bare") && !(bt && t.slice(q.at - 3, q.at).includes("bt")) && !/^\s*(taller|shorter|longer|higher|thick|wide)/.test(t.slice(q.end, q.end + 10)));
    const preset = sized.find(q => M.sizes.includes(String(q.v)) && (q.unit === "mm" || q.kind === "bare") && (motorWord || /^\s*(for|use|make it( for)?|switch to)\b/.test(t) || /^\s*(\d+)\s*(mm)?\s*$/.test(t)));
    if (preset && !(odWord && motorWord && !M.sizes.includes(String(preset.v)))) { ch.mmt = String(preset.v); }
    else if (motorWord && odWord && sized.length) { const q = sized[0], mm = q.kind === "len" ? q.val : q.v; ch.mmt = "custom"; ch.od = Math.round(mm * 100) / 100; }
    else if (motorWord && /\b(bigger|larger|wider|fatter|smaller|narrower|thinner|skinnier)\b/.test(t) && !/\b(bore|hole|clearance)\b/.test(t)) {
      const up = /\b(bigger|larger|wider|fatter)\b/.test(t), ods = M.sizes.map(k => M.odOf(k));
      const j = up ? ods.findIndex(d => d > M.od + 0.01) : ods.map(d => d < M.od - 0.01).lastIndexOf(true);
      if (j < 0) return cant(`It's already the ${up ? "biggest" : "smallest"} motor tube I have (${M.mmt} mm). For another size, say "motor tube 31 mm outside".`);
      ch.mmt = M.sizes[j];
    }
    if ("body" in ch || "mmt" in ch) {
      const body = ch.body || M.body, mmt = ch.mmt || M.mmt, od = ch.mmt === "custom" ? ch.od : ch.mmt ? null : M.od;
      const why = M.whyNot(body, mmt, mmt === "custom" ? od : null);
      if (why) return cant(why.replace(/^./, c => c.toUpperCase()) + " I left it as it is.");
      if (body === M.body && (mmt === M.mmt && (mmt !== "custom" || Math.abs(od - M.od) < 0.01))) return { type: "info", text: `It's already for a ${body} with a ${mmt === "custom" ? M.od + " mm" : mmt + " mm"} motor tube.` };
      return { type: "change", changes: ch, note: "" };
    }
    // the glue relief beside each slot ("glue relief 3 mm" starts with "glue", so it isn't a note)
    const rel = ctx.caps.dims.find(x => x.id === "relief");
    if (rel && rel.words.test(t)) return dimChange(rel, t, qs, ctx);
    // fit words: the clearance is what makes it slide on
    const d = ctx.caps.dims.find(x => x.id === "clearance");
    const tight = /\b(too tight|tight|won'?t (go|slide|fit)|doesn'?t (go|slide|fit)|stuck|loosen|looser|bigger (bore|hole))\b/.test(t);
    const loose = /\b(too loose|loose|wobbl\w*|rattl\w*|sloppy|tighter|snug(ger)?|smaller (bore|hole))\b/.test(t) && !/\blooser\b/.test(t);
    if (d && (tight || loose) && !qs.some(q => q.kind === "len" || q.kind === "bare")) {
      const v = Math.round((d.cur + (tight && !/\btighter\b/.test(t) ? 0.1 : -0.1)) * 100) / 100;
      if (v < d.min - 1e-9 || v > d.max + 1e-9) return cant(`The clearance is ${d.cur} mm already; ${v < d.min ? "tighter than " + d.min : "looser than " + d.max} mm won't work. ${v < d.min ? "Wrap a turn of tape round the motor tube instead." : "Check the motor tube's size; sand the bore if it's only a little tight."}`);
      return { type: "change", changes: { dims: { clearance: v } }, note: tight && !/\btighter\b/.test(t) ? "Looser by 0.1 mm each side." : "Snugger by 0.1 mm each side." };
    }
    if (/\b(bore|hole)\b/.test(t)) return { type: "info", text: `The hole is sized from the motor tube (${M.od} mm across) plus the clearance (${d ? d.cur : 0.25} mm each side). Tell me the motor tube's size ("motor tube 31 mm outside") or the clearance ("clearance 0.3 mm").`, chips: ["Clearance 0.3 mm", "It's too tight"] };
    return null;
  }

  // a size: absolute ("40 mm"), relative ("5 mm longer", "+5"), or ask for the number
  function dimChange(d, t, qs, ctx) {
    if (!d) return cant("I lost track of which size that was. Ask again with the size's name.");
    if (d.mm) ctx = { ...ctx, unit: "mm" };                 // fit sizes (clearance) are always in millimetres
    const fmtLen = (mm, unit) => d.mm ? `${Math.round(mm * 100) / 100} mm` : fmtLen0(mm, unit);
    const q = qs.find(q => q.kind === "len" || q.kind === "bare");
    const plus = /(^|\s)\+\s*\d/.test(t), minus = /(^|\s)[-−]\s*\d/.test(t);
    const more = plus || ctx.rel === "more" || /\b(longer|taller|wider|bigger|larger|deeper|thicker|more|increase|add)\b/.test(t), less = minus || ctx.rel === "less" || /\b(shorter|smaller|narrower|shallower|thinner|less|reduce|decrease)\b/.test(t);
    if (!q) {
      if (more || less) return ask(`How much ${more ? "bigger" : "smaller"}? The ${d.label} is ${fmtLen(d.cur, ctx.unit)} now.`, { type: "dim-value", id: d.id, rel: more ? "more" : "less" },
        [`${d.label} ${more ? "+" : "-"}${ctx.unit === "in" ? "0.2 in" : "5 mm"}`, `${d.label} ${more ? "+" : "-"}${ctx.unit === "in" ? "0.4 in" : "10 mm"}`]);
      return ask(`What should the ${d.label} be? It's ${fmtLen(d.cur, ctx.unit)} now.`, { type: "dim-value", id: d.id });
    }
    let mm = lenOf(q, ctx.unit), note = "";
    if (q.kind === "bare") note = `I read ${q.v} as ${ctx.unit === "in" ? "inches" : ctx.unit === "cm" ? "centimetres" : "millimetres"}, the units you use.`;
    const rel = (more || less) && (plus || minus || ctx.rel || /\bby\b/.test(t) || /\d\s*(mm|cm|in|"|inch\w*|millimet\w*)?\s*(longer|shorter|taller|wider|narrower|bigger|smaller|deeper|more|less)/.test(t));
    let v = rel ? d.cur + (less ? -mm : mm) : mm;
    if (q.kind === "bare" && !rel && (v < d.min || v > d.max) && q.v >= d.min && q.v <= d.max) { v = q.v; note = `I read ${q.v} as millimetres.`; }
    v = Math.round(v * 100) / 100;
    if (v < d.min - 1e-9 || v > d.max + 1e-9) return cant(`The ${d.label} can be ${fmtLen(d.min, ctx.unit)} to ${fmtLen(d.max, ctx.unit)} on this part; ${fmtLen(v, ctx.unit)} is outside that${d.why ? ": " + d.why : ""}.`);
    if (Math.abs(v - d.cur) < (d.mm ? 0.005 : 0.05)) return { type: "info", text: `The ${d.label} is already ${fmtLen(d.cur, ctx.unit)}.` };
    return { type: "change", changes: { dims: { [d.id]: v } }, note };
  }

  const api = { parse, quantities, HELP };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.PrintChat = api;
})(typeof window !== "undefined" ? window : globalThis);
