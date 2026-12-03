// Data tab: the launch log, what the launches say about the predictions, and what to change between
// flights. Flights are kept in this browser (with the prediction the app had at the time) and move
// between computers and teammates as CSV in the team log's columns (data/flights_2025_raw.csv).
//
// Between flights the two quick changes are nose weight (apogee) and parachute size (flight time):
//   weight:  apogee changes by s ft per gram, s from the last OpenRocket run (+10 g), or learned from
//            launches of the same rocket at different weights;
//   chute:   descent speed ~ sqrt(mass / (Cd * area)), so the descent time scales with
//            diameter / sqrt(mass) for the same height.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const W = () => window.builder.wood;
  const KEY = "athens-flights";
  const T_LO = 37, T_HI = 40, MAX_G = 650;
  const CHUTES_IN = [12, 15, 18, 20, 21, 24, 28, 30, 32, 36, 40, 42, 48];
  const IN = 25.4;
  let flights = [];
  try { flights = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { flights = []; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(flights)); } catch {} };
  const num = (id) => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  const r0 = (v) => Math.round(v), r1 = (v) => Math.round(v * 10) / 10;
  const target = () => num("fa-target") || 800, ttarget = () => num("fa-ttarget") || 38.5;
  const score = (f, H = 800) => Math.abs(f.apogee_ft - H) + 4 * Math.max(0, T_LO - f.time_s, f.time_s - T_HI);
  const pad = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const chrono = () => flights.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.added || 0) - (b.added || 0));
  const signed = (v, u) => `${v >= 0 ? "+" : "−"}${Math.abs(v)}${u}`;

  function h(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
    return e;
  }
  const btn = (label, cls, fn) => { const b = h("button", cls, label); b.type = "button"; b.addEventListener("click", fn); return b; };

  // ---------------------------------------------------------------- the design on screen
  function design() {
    const b = window.builder; if (!b || !b.wood || !W().view()) return null;
    const parts = W().parts(), s = W().view().summary, f = W().flight();
    const chutes = parts.filter(p => p.type === "Parachute" && p.canopy_diameter_mm > 0).sort((a, b) => b.canopy_diameter_mm - a.canopy_diameter_mm);
    return { name: b.rocketName(), s, f, chutes, ballast: W().ballastNow(), motor: (W().motor() || {}).designation || "", delay: W().delay() };
  }

  // ---------------------------------------------------------------- learning from launches
  // Correction factors (real / predicted) and, when the same rocket flew at different weights,
  // the apogee change per gram fitted from those flights.
  function learned(rocket) {
    const withPred = flights.filter(f => f.predicted_ft > 0 && f.apogee_ft > 0);
    const kh = withPred.length ? withPred.reduce((a, f) => a + f.apogee_ft / f.predicted_ft, 0) / withPred.length : null;
    const withT = flights.filter(f => f.predicted_s > 0 && f.time_s > 0);
    const kt = withT.length ? withT.reduce((a, f) => a + f.time_s / f.predicted_s, 0) / withT.length : null;
    const same = flights.filter(f => f.mass_g > 0 && f.apogee_ft > 0 && (!rocket || f.rocket === rocket) && (!f.motor || !flights[0] || true));
    let slope = null;
    if (same.length >= 3) {
      const ms = same.map(f => f.mass_g), hs = same.map(f => f.apogee_ft);
      const mm = ms.reduce((a, b) => a + b, 0) / ms.length, hm = hs.reduce((a, b) => a + b, 0) / hs.length;
      const sxx = ms.reduce((a, m) => a + (m - mm) ** 2, 0), sxy = ms.reduce((a, m, i) => a + (m - mm) * (hs[i] - hm), 0);
      const spread = Math.max(...ms) - Math.min(...ms);
      if (spread >= 15 && sxx > 0) { const k = sxy / sxx; if (k < -0.2 && k > -4) slope = { ftPerG: k, n: same.length }; }
    }
    return { kh, kt, n: withPred.length, nt: withT.length, slope };
  }

  // ---------------------------------------------------------------- between flights
  // The suggestion is worked out from the rocket as it flew (nose weight, parachute, mass), kept in
  // `base`, so putting the change on the design doesn't move the goalposts.
  let faTouched = false, base = null;
  function lastFlight() { const c = chrono(); return c.length ? c[c.length - 1] : null; }
  function snapBase(L) {
    const D = design(); if (!D) return;
    const big = D.chutes[0];
    base = { ballast: L && L.ballast_g != null ? L.ballast_g : D.ballast, mass: (L && L.mass_g) || r0(D.s.mass_with_motor_g || 0),
      chuteId: big ? big.id : null, chuteMm: L && L.chute_in > 0 ? L.chute_in * IN : big ? big.canopy_diameter_mm : 0, ta: L && L.predicted_ta };
  }
  function fillFromLast() {
    if (faTouched) return;
    const L = lastFlight();
    $("fa-apogee").value = L ? L.apogee_ft : ""; $("fa-time").value = L ? L.time_s : "";
    snapBase(L);
  }
  function field() {
    const out = $("fa-out"), D = design();
    if (!D) return;
    if (!base) snapBase(faTouched ? null : lastFlight());
    const h1 = num("fa-apogee"), t1 = num("fa-time"), H = target(), T = ttarget();
    const L = lastFlight();
    $("fa-from").textContent = !faTouched && L ? `From the last logged flight (${L.date}${L.rocket ? ", " + L.rocket : ""}). Change the numbers to try others.` :
      !L ? "No flights logged yet: type what the last flight did, or log it below." : "Using the numbers you typed, with the rocket as it was when you started typing.";
    if (!(h1 > 0) || !(t1 > 0)) { out.replaceChildren(h("p", "note", "Type the last flight's apogee and time to see what to change.")); return; }
    const m1 = base.mass, b0 = base.ballast;
    const lr = learned(D.name);
    const simSens = D.f && D.f.sensitivity ? D.f.sensitivity.apogee_ft_per_10g / 10 : null;
    const sh = lr.slope ? lr.slope.ftPerG : simSens && simSens < -0.1 ? simSens : -1.1;
    const shFrom = lr.slope ? `learned from ${lr.slope.n} of your launches` : simSens ? "from the last OpenRocket run of this design" : "typical for an ARC rocket; simulate the design for its own number";
    // weight
    const want = Math.round((H - h1) / sh);                   // grams to add (sh < 0)
    let dm = want; const notes = [];
    if (dm < -b0) { notes.push(b0 > 0 ? `Only ${r0(b0)} g of nose weight was on the rocket, so that's all that can come out. For the rest of the height, make the rocket lighter (lighter fins, a thinner tube) or use a motor with a bit more impulse.` :
      `There's no nose weight to take out. To go ${r0(H - h1)} ft higher, make the rocket lighter (lighter fins, a thinner tube) or use a motor with a bit more impulse.`); dm = -r0(b0); }
    if (m1 + dm > MAX_G) { notes.push(`That would put liftoff at ${r0(m1 + want)} g, over the ${MAX_G} g limit: add only ${r0(MAX_G - m1)} g, or use a weaker motor.`); dm = Math.max(-r0(b0), MAX_G - m1); }
    const m2 = m1 + dm, h2 = h1 + sh * dm;
    const near = Math.abs(h1 - H) <= 10;
    const wTitle = near ? "Nose weight: keep it" : Math.abs(dm) < 2 ? (want < 0 ? "Nose weight: nothing to take out" : "Nose weight: keep it") : dm > 0 ? "Nose weight: add" : "Nose weight: take out";
    const card = (cls, title, big, ...ps) => { const c = h("div", "fix" + (cls ? " " + cls : "")); c.append(h("h3", "", h("span", "", title), big ? h("span", "big", big) : null)); for (const p of ps) if (p) c.append(typeof p === "string" ? h("p", "", p) : p); return c; };
    const cards = [];
    cards.push(card(Math.abs(dm) >= 2 ? "do" : "", wTitle, Math.abs(dm) >= 2 ? signed(dm, " g") : "no change",
      near ? `The last flight was within ${r0(Math.abs(h1 - H))} ft of ${H} ft: leave the weight as it is.` :
        `The last flight went ${r0(Math.abs(h1 - H))} ft ${h1 > H ? "over" : "under"} ${H} ft. Each gram changes the apogee by about ${r1(Math.abs(sh))} ft (${shFrom})` +
        (Math.abs(dm) >= 2 ? `, so ${dm > 0 ? "adding" : "taking out"} ${Math.abs(dm)} g should bring it to about ${r0(h2)} ft.` : "."),
      Math.abs(dm) >= 2 ? h("p", "sub", `Nose weight: ${r0(b0)} g on that flight → ${r0(b0 + dm)} g next time. Liftoff about ${r0(m2)} g.`) : null,
      ...notes.map(n => h("p", "sub", n))));
    // flight time: ascent from the simulation (or a typical 8.5 s), descent scaled by weight and parachute
    const ta = base.ta || (D.f && D.f.predicted && D.f.predicted.time_to_apogee_s) || 8.5;
    const td1 = t1 - ta;
    const big = D.chutes.find(c => c.id === base.chuteId) || D.chutes[0];
    let chute = null;
    if (td1 > 2 && big && base.chuteMm > 0) {
      const v1 = h1 / td1, v2 = v1 * Math.sqrt(m2 / m1);
      const ta2 = ta * Math.sqrt(h2 / h1), vNeed = h2 / (T - ta2);
      const tSame = ta2 + h2 / v2;
      const cd = big.cd || 0.8, others = D.chutes.filter(c => c !== big).reduce((a, c) => a + (c.cd || 0.8) * c.canopy_diameter_mm ** 2, 0);
      const A = others + cd * base.chuteMm ** 2, Anew = A * (v2 / vNeed) ** 2;
      const dNew = Math.sqrt(Math.max(0, (Anew - others) / cd)), dIn = dNew / IN, curIn = base.chuteMm / IN;
      const timeWith = (din) => ta2 + h2 / (vNeed * Math.sqrt(Anew / (others + cd * (din * IN) ** 2)));
      const up = CHUTES_IN.find(x => x >= dIn - 0.05);
      const nearStd = CHUTES_IN.reduce((a, x) => Math.abs(x - dIn) < Math.abs(a - dIn) ? x : a, CHUTES_IN[0]);
      const spill = up ? Math.sqrt(Math.max(0, up ** 2 - dIn ** 2)) : 0;
      const ok = Math.abs(tSame - T) <= 0.6 && tSame >= T_LO && tSame <= T_HI;
      const tStd = timeWith(nearStd), stdOk = tStd >= T_LO + 0.3 && tStd <= T_HI - 0.3;
      const setTo = stdOk ? nearStd * IN : dNew;
      chute = { big, setTo, ok };
      const lines = [`The last flight came down in ${r1(td1)} s after apogee (${r1(t1)} s in all). With ${dm ? "the new weight and " : ""}the same ${r1(curIn)} in parachute, the next one should take about ${r1(tSame)} s.`];
      if (!ok) {
        lines.push(`For ${T} s you need about a ${r1(dIn)} in parachute${D.chutes.length > 1 ? ` in place of the ${r1(curIn)} in one` : ""}.`);
        if (nearStd !== Math.round(curIn)) lines.push(`Closest standard size: ${nearStd} in (about ${r1(timeWith(nearStd))} s${stdOk ? ", inside 37–40 s" : ""}).`);
        if (up && spill >= 0.8 && !stdOk) lines.push(`Exact: a ${up} in parachute with a ${r1(spill)} in spill hole cut in the middle.`);
        lines.push(tSame > T ? "Quick fix at the field: cut a spill hole in the middle, or tie the shroud lines shorter to reef (narrow) the canopy." :
          "Quick fix at the field: swap in a bigger parachute (one can't be made slower by cutting).");
      }
      cards.push(card(ok ? "" : "do", ok ? "Parachute: keep it" : "Parachute: change to", ok ? `${r1(curIn)} in` : `${r1(setTo / IN)} in`, ...lines));
    } else if (!D.chutes.length) cards.push(card("", "Parachute", null, "The design on screen has no parachute; add one on the Build tab."));
    else cards.push(card("", "Parachute", null, `A ${r1(t1)} s flight is too short to split into going up and coming down: check the flight time.`));
    // putting it on the design (idempotent: compares with what the design has now)
    const wantBallast = r0(b0 + dm), doW = Math.abs(dm) >= 2, doC = chute && !chute.ok;
    const onDesign = (!doW || Math.abs(D.ballast - wantBallast) < 1) && (!doC || Math.abs(chute.big.canopy_diameter_mm - chute.setTo) < 1);
    const acts = h("div", "actions");
    if (doW || doC) {
      if (onDesign) acts.append(h("p", "note ok-note", "✓ The design on screen already has these changes. Simulate to check them in OpenRocket."));
      else acts.append(btn("Put the change on the rocket", "btn primary", () => {
        if (doW) W().setBallast(wantBallast);
        if (doC) W().setChute(chute.big.id, chute.setTo);
      }));
      acts.append(btn("Simulate to check", "btn", () => W().simulate()));
    }
    const pred = card("", "Next flight, expected", `${r0(h2)} ft`, h("p", "sub", "Estimates from the last flight. Simulate after the change for the OpenRocket numbers, and keep logging: each flight makes the next estimate better."));
    out.replaceChildren(...cards, pred, acts);
  }

  // ---------------------------------------------------------------- what the launches say
  function learnCard() {
    const D = design(), lr = learned(D && D.name), out = $("learn-out");
    if (!flights.length) {
      out.replaceChildren(h("p", "note", "No launches logged yet. Log your first flight below, import a teammate's CSV, or load the team's 2025 flights to see how it works."),
        h("div", "actions", btn("Load the team's 2025 flights", "btn", loadTeam2025)));
      $("learn-chart").replaceChildren(); return;
    }
    const valid = flights.filter(f => f.eggs !== "cracked");
    const best = valid.length ? valid.reduce((a, b) => score(a) <= score(b) ? a : b) : null;
    const eggsOk = flights.filter(f => f.eggs !== "cracked").length;
    const dl = h("dl", "learn-stats");
    const stat = (k, v) => dl.append(h("div", "", h("dt", "", k), h("dd", "", v)));
    stat("Launches", String(flights.length));
    stat("Best score", best ? `${r0(score(best))}` : "—");
    stat("Eggs came back", `${eggsOk} of ${flights.length}`);
    if (lr.kh) stat("Real ÷ predicted height", `${(lr.kh * 100).toFixed(0)}%`);
    if (lr.kt) stat("Real ÷ predicted time", `${(lr.kt * 100).toFixed(0)}%`);
    if (lr.slope) stat("Height per gram", `${r1(lr.slope.ftPerG)} ft/g`);
    const ps = [];
    if (lr.n >= 2) {
      const pct = r0((lr.kh - 1) * 100);
      ps.push(`Your rocket flies ${Math.abs(pct)}% ${pct >= 0 ? "higher" : "lower"} than OpenRocket predicts (${lr.n} flights).` + (Math.abs(pct) > 4 ? " That's a steady difference worth correcting: weigh the parts again, and download the CSV for the team's calibration." : " The predictions are close: good weights and a good model."));
      if (D && D.f && D.f.predicted) ps.push(`Corrected prediction for the design on screen: OpenRocket says ${r0(D.f.predicted.apogee_ft)} ft, so expect about ${r0(D.f.predicted.apogee_ft * lr.kh)} ft` + (lr.kt ? ` and ${r1(D.f.predicted.duration_s * lr.kt)} s.` : "."));
    } else ps.push(`Log ${lr.n ? "one more flight" : "a flight"} after simulating the design and Athens can tell how far off the predictions run.`);
    if (lr.slope) ps.push(`From your launches at different weights, each gram costs ${r1(-lr.slope.ftPerG)} ft. The between-flights card uses this number.`);
    out.replaceChildren(dl, ...ps.map(p => h("p", "note", p)));
    chart();
  }
  // Apogee of each launch (filled) and its prediction (open), with the 775–825 ft band.
  function chart() {
    const c = chrono().slice(-30), H = 800;
    const ys = c.flatMap(f => [f.apogee_ft, f.predicted_ft].filter(v => v > 0)).concat([H - 60, H + 60]);
    const lo = Math.floor(Math.min(...ys) / 50) * 50, hi = Math.ceil(Math.max(...ys) / 50) * 50;
    const Wd = 520, Ht = 220, l = 44, r = 10, t = 12, b = 26;
    const X = (i) => l + (c.length === 1 ? (Wd - l - r) / 2 : i * (Wd - l - r) / (c.length - 1));
    const Y = (v) => t + (hi - v) / (hi - lo) * (Ht - t - b);
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (txt != null) e.textContent = txt; svg.append(e); return e; };
    svg.setAttribute("viewBox", `0 0 ${Wd} ${Ht}`); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Apogee of the last ${c.length} launches against the 775 to 825 ft band`);
    el("rect", { x: l, y: Y(825), width: Wd - l - r, height: Y(775) - Y(825), fill: "var(--ok-bg)" });
    el("line", { x1: l, x2: Wd - r, y1: Y(H), y2: Y(H), stroke: "var(--ok-fg)", "stroke-dasharray": "4 3", "stroke-width": 1 });
    for (let v = lo; v <= hi; v += (hi - lo) > 300 ? 100 : 50) { el("line", { x1: l - 4, x2: l, y1: Y(v), y2: Y(v), stroke: "var(--muted)" }); el("text", { x: l - 7, y: Y(v) + 3.5, "text-anchor": "end", "font-size": 10, fill: "var(--muted)" }, String(v)); }
    el("line", { x1: l, x2: l, y1: t, y2: Ht - b, stroke: "var(--line)" });
    c.forEach((f, i) => {
      if (f.predicted_ft > 0) { el("line", { x1: X(i), x2: X(i), y1: Y(f.predicted_ft), y2: Y(f.apogee_ft), stroke: "var(--line)", "stroke-width": 1.5 }); el("circle", { cx: X(i), cy: Y(f.predicted_ft), r: 4, fill: "var(--surface)", stroke: "var(--muted)", "stroke-width": 1.5 }); }
      el("circle", { cx: X(i), cy: Y(f.apogee_ft), r: 4.5, fill: f.eggs === "cracked" ? "var(--bad)" : "var(--accent)" }).append(Object.assign(document.createElementNS(NS, "title"), { textContent: `${f.date}: ${r0(f.apogee_ft)} ft, ${f.time_s} s` }));
    });
    el("text", { x: l, y: Ht - 8, "font-size": 10, fill: "var(--muted)" }, "● real   ○ predicted   band: 775–825 ft");
    $("learn-chart").replaceChildren(svg);
  }

  // ---------------------------------------------------------------- launch log
  function prefill() {
    const D = design(); if (!D) return;
    if (!$("fl-date").value) $("fl-date").value = today();
    $("fl-mass").placeholder = D.s.mass_with_motor_g ? `design: ${r0(D.s.mass_with_motor_g)}` : "";
    $("fl-chute").placeholder = D.chutes.length ? `design: ${r1(D.chutes[0].canopy_diameter_mm / IN)}` : "";
    $("fl-ballast").placeholder = `design: ${r0(D.ballast)}`;
  }
  function td(text, cls, sub) { const c = h("td", cls || "", text); if (sub) c.append(h("span", "sub", sub)); return c; }
  function table() {
    $("flog-table-wrap").hidden = !flights.length;
    $("flog-csv").disabled = !flights.length;
    const rows = chrono().reverse().map(f => {
      const sc = score(f), off = f.predicted_ft > 0 ? f.apogee_ft - f.predicted_ft : null;
      const tr = h("tr");
      tr.append(td(f.date || "—"), td(f.rocket || "—", "nm", [f.eggs === "cracked" ? "eggs cracked: doesn't count" : null, f.motor, f.notes].filter(Boolean).join(" · ")),
        td(`${r0(f.apogee_ft)} ft`, Math.abs(f.apogee_ft - 800) <= 25 ? "good" : ""),
        td(f.predicted_ft > 0 ? `${r0(f.predicted_ft)} ft` : "—", "", off != null ? `${signed(r0(off), " ft")} off` : null),
        td(`${f.time_s} s`, f.time_s >= T_LO && f.time_s <= T_HI ? "good" : "bad"),
        td(f.mass_g != null ? `${r0(f.mass_g)} g` : "—", f.mass_g > MAX_G ? "bad" : "", f.ballast_g != null ? `${r0(f.ballast_g)} g nose weight` : null),
        td(f.chute_in != null ? `${f.chute_in} in` : "—"),
        td(f.eggs === "cracked" ? "DQ" : String(r0(sc)), f.eggs === "cracked" ? "bad" : sc <= 30 ? "good" : ""));
      const x = btn("Delete", "btn plain", () => { if (!confirm("Delete this flight from the log?")) return; flights = flights.filter(y => y !== f); persist(); all(); });
      x.setAttribute("aria-label", `Delete the flight on ${f.date}`);
      tr.append(h("td", "", x));
      return tr;
    });
    $("flog-rows").replaceChildren(...rows);
    $("flog-sum").textContent = "";
  }
  function all() { table(); learnCard(); fillFromLast(); field(); }

  $("flog-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const ap = num("fl-apogee"), t = num("fl-time");
    if (!(ap > 0) || !(t > 0)) { $("fl-msg").textContent = "Fill in the apogee and the flight time."; ($("fl-apogee").value ? $("fl-time") : $("fl-apogee")).focus(); return; }
    const D = design() || { s: {}, chutes: [], f: null, ballast: null, name: "", motor: "" };
    const p = D.f && D.f.predicted;
    const f = { date: $("fl-date").value || today(), apogee_ft: ap, time_s: t, mass_g: num("fl-mass") ?? (D.s.mass_with_motor_g ? r0(D.s.mass_with_motor_g) : null),
      wind_mph: num("fl-wind"), temp_f: num("fl-temp"), eggs: $("fl-eggs").value, notes: $("fl-notes").value.trim().slice(0, 200), rocket: D.name,
      length_in: D.s.length_mm ? r1(D.s.length_mm / IN) : null, motor: D.motor, delay_s: D.delay,
      chute_in: num("fl-chute") ?? (D.chutes.length ? r1(D.chutes[0].canopy_diameter_mm / IN) : null), ballast_g: num("fl-ballast") ?? (D.ballast != null ? r0(D.ballast) : null),
      predicted_ft: p ? p.apogee_ft : null, predicted_s: p ? p.duration_s : null, predicted_ta: p ? p.time_to_apogee_s : null, added: Date.now() };
    flights.push(f); persist(); faTouched = false; all();
    $("fl-msg").textContent = f.eggs === "cracked" ? "Logged. Cracked eggs mean the flight doesn't count: add padding round the eggs." :
      `Logged: score ${r0(score(f))}${f.predicted_ft ? `, ${Math.abs(r0(f.apogee_ft - f.predicted_ft))} ft ${f.apogee_ft >= f.predicted_ft ? "above" : "below"} the prediction` : " (simulate before the next flight to compare with a prediction)"}. See "Between flights" above for what to change.`;
    for (const id of ["fl-apogee", "fl-time", "fl-mass", "fl-notes", "fl-chute", "fl-ballast"]) $(id).value = "";
  });

  // ---------------------------------------------------------------- CSV in and out
  const COLS = ["Launch #", "Temp", "Length", "Weight", "Altitude", "Time ", "Wind", "Date", "Rocket", "Motor", "Delay s", "Chute in", "Nose weight g",
    "Predicted apogee ft", "Predicted time s", "Predicted time to apogee s", "Eggs", "Notes"];
  $("flog-csv").addEventListener("click", () => {
    const q = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = chrono().map((f, i) => {
      const [y, m, d] = (f.date || "").split("-");
      return [`Launch ${i + 1}`, f.temp_f != null ? `${f.temp_f} F` : "", f.length_in != null ? `${f.length_in} in` : "", f.mass_g != null ? `${f.mass_g} g` : "", `${f.apogee_ft} ft`, `${f.time_s} sec`,
        f.wind_mph != null ? `${f.wind_mph} mph` : "", y ? `${m}/${d}/${y.slice(2)}` : "", f.rocket, f.motor, f.delay_s ?? "", f.chute_in ?? "", f.ballast_g ?? "",
        f.predicted_ft ?? "", f.predicted_s ?? "", f.predicted_ta ?? "", f.eggs, f.notes].map(q).join(",");
    });
    const blob = new Blob([[COLS.join(","), ...lines].join("\n") + "\n"], { type: "text/csv" });
    const a = h("a"); a.href = URL.createObjectURL(blob); a.download = "athens launch log.csv"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  function parseCsv(text) {
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim()));
  }
  const n0 = (s) => { const m = /-?\d+(\.\d+)?/.exec(s || ""); return m ? Number(m[0]) : null; };
  function importRows(text, rocketDefault) {
    const rows = parseCsv(text); if (rows.length < 2) return 0;
    const head = rows[0].map(x => x.trim().toLowerCase());
    const col = (name) => head.indexOf(name.trim().toLowerCase());
    const get = (r, name) => { const i = col(name); return i >= 0 ? (r[i] || "").trim() : ""; };
    let added = 0;
    for (const r of rows.slice(1)) {
      const ap = n0(get(r, "Altitude")), t = n0(get(r, "Time"));
      if (!(ap > 0) || !(t > 0)) continue;
      const dm = /(\d+)\/(\d+)\/(\d+)/.exec(get(r, "Date"));
      const date = dm ? `${dm[3].length === 2 ? "20" + dm[3] : dm[3]}-${pad(dm[1])}-${pad(dm[2])}` : "";
      const f = { date, apogee_ft: ap, time_s: t, mass_g: n0(get(r, "Weight")), wind_mph: n0(get(r, "Wind")), temp_f: n0(get(r, "Temp")), length_in: n0(get(r, "Length")),
        rocket: get(r, "Rocket") || rocketDefault || "", motor: get(r, "Motor"), delay_s: n0(get(r, "Delay s")), chute_in: n0(get(r, "Chute in")), ballast_g: n0(get(r, "Nose weight g")),
        predicted_ft: n0(get(r, "Predicted apogee ft")), predicted_s: n0(get(r, "Predicted time s")), predicted_ta: n0(get(r, "Predicted time to apogee s")),
        eggs: /crack|broke/i.test(get(r, "Eggs")) ? "cracked" : "ok", notes: get(r, "Notes"), added: Date.now() + added };
      if (flights.some(x => x.date === f.date && x.apogee_ft === f.apogee_ft && x.time_s === f.time_s && x.rocket === f.rocket)) continue;
      flights.push(f); added++;
    }
    persist(); faTouched = false; all();
    return added;
  }
  $("flog-import").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const n = importRows(await file.text());
    $("fl-msg").textContent = n ? `Imported ${n} flight${n === 1 ? "" : "s"} from ${file.name}.` : `Nothing new in ${file.name} (flights already in the log are skipped).`;
    e.target.value = "";
  });
  async function loadTeam2025() {
    try {
      const r = await fetch("../data/flights_2025_raw.csv"); if (!r.ok) throw new Error(r.status);
      const n = importRows(await r.text(), "Ederance (2025 season)");
      $("fl-msg").textContent = `Loaded ${n} flights from the team's 2025 log (no predictions were saved then, so they show the real flights only).`;
    } catch (err) { $("fl-msg").textContent = "Couldn't load the 2025 log: " + err.message; }
  }

  // ---------------------------------------------------------------- wiring
  for (const id of ["fa-apogee", "fa-time"]) $(id).addEventListener("input", () => { if (!faTouched) { faTouched = true; snapBase(null); } field(); });
  for (const id of ["fa-target", "fa-ttarget"]) $(id).addEventListener("input", field);
  addEventListener("builder-ready", () => { prefill(); all(); });
  addEventListener("builder-updated", () => { if ($("pane-data").hidden) return; prefill(); learnCard(); field(); });
  table();
  window.athensData = { learned, flights: () => flights };
})();
