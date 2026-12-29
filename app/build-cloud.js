// Firestore side of the builder: launch conditions, simulation requests, automatic designs and saved designs.
// Sign-in and names come from auth.js.
import { db, start, named, who, isCoach } from "./auth.js";
import { collection, addDoc, getDocsFromServer, getDocFromServer, query, where, limit, orderBy, serverTimestamp, onSnapshot,
  doc, updateDoc, deleteDoc }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
const STANDARD = { elevation_ft: 3740, wind_mph: 5, humidity_pct: 25, temperature_f: 70 };
const fmt = (n, d = 1) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d });
let user = null, conditions = [], stopWatching = null, waitTimer = null;
const B = () => window.builder;

function setStatus(state, label, note) {
  const pill = $("run-status");
  pill.hidden = !label; pill.className = "pill " + (state || ""); pill.textContent = label || "";
  $("run-note").textContent = note || "";
}
const weather = () => { const c = conditions.find(x => x.id === $("conditions").value); return { weather: c ? { ...c.weather } : { ...STANDARD }, id: c && c.id }; };

async function loadConditions() {
  const sel = $("conditions");
  sel.replaceChildren();
  if (!user) conditions = [];
  else try {
    // with names on, the whole team's saved conditions; before that, only your own
    const snap = await getDocsFromServer(named()
      ? query(collection(db, "launch_conditions"), orderBy("created_at", "desc"), limit(50))
      : query(collection(db, "launch_conditions"), where("uid", "==", user.uid), limit(50)));
    conditions = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.created_at?.toMillis?.() ?? 0) - (a.created_at?.toMillis?.() ?? 0)).slice(0, 15);
  } catch { conditions = []; }
  for (const c of conditions) {
    const w = c.weather, o = document.createElement("option");
    const when = c.created_at?.toDate ? c.created_at.toDate().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    const by = named() ? who(c.uid) : null;
    o.value = c.id; o.textContent = `${by ? (by.mine ? "Yours" : by.name) + ", " : ""}${when}, ${fmt(w.elevation_ft, 0)} ft, ${fmt(w.wind_mph)} mph, ${fmt(w.humidity_pct, 0)}%, ${fmt(w.temperature_f, 0)} °F`;
    sel.append(o);
  }
  const std = document.createElement("option");
  std.value = "standard";
  std.textContent = `El Paso standard day, ${fmt(STANDARD.elevation_ft, 0)} ft, ${STANDARD.wind_mph} mph, ${STANDARD.humidity_pct}%, ${STANDARD.temperature_f} °F`;
  sel.append(std);
}

// Launch rod angle (Fly tab): "" lets the worker find the best angle for the wind (sim/rodangle.py). Kept on this computer.
try { $("rod").value = localStorage.getItem("athens-rod") ?? ""; } catch {}
$("rod").addEventListener("change", () => { try { localStorage.setItem("athens-rod", $("rod").value); } catch {} });
function withRod(spec) {
  const v = $("rod").value;
  return v === "" ? spec : JSON.stringify({ ...JSON.parse(spec), rod_angle_deg: Number(v) });
}

async function simulate() {
  if (!user) { window.athensAuth?.open("signin"); return; }
  const ready = B().canSimulate();
  if (!ready.ok) { B().openTab("fly"); setStatus("failed", "Not ready", ready.why); return; }
  const sig = B().specJson();
  const { weather: w, id } = weather();
  if (stopWatching) stopWatching();
  clearTimeout(waitTimer);
  B().setCloudReady(false);
  setStatus("", "Sending", "");
  try {
    const ref = await addDoc(collection(db, "sim_jobs"), {
      schema_version: 1, uid: user.uid, created_at: serverTimestamp(), status: "pending", rocket: "ederance",
      weather: w, target_apogee_ft: 800, spec_json: withRod(sig), ...(id ? { conditions_id: id } : {}),
    });
    setStatus("", "Queued", "");
    waitTimer = setTimeout(() => $("run-note").textContent = "Still waiting: the simulation computer (the worker) seems to be off. Ask whoever runs it to start it (python sim/worker.py); this request stays in the queue and runs as soon as it's on.", 20000);
    stopWatching = onSnapshot(ref, (snap) => {
      const job = snap.data(); if (!job) return;
      if (job.status !== "pending") clearTimeout(waitTimer);
      if (job.status === "running") setStatus("running", "Running", "OpenRocket is finding the best launch rod angle for the wind, flying your rocket in five wind speeds for the wind flight, then 20 more times with real-world imperfections (up to a minute)…");
      if (job.status === "failed") { setStatus("failed", "Failed", job.error || "No reason given."); B().setCloudReady(true); }
      if (job.status === "done") {
        B().setCloudReady(true);
        const r = job.result || {};
        if (!r.design_json) { setStatus("failed", "Old worker", "The worker answered without a design. Restart it so it runs the latest code."); return; }
        B().applySimulation(sig, JSON.parse(r.design_json));
        setStatus("done", "Done", `${fmt(r.apogee_ft, 0)} ft, ${fmt(r.duration_s)} s, score ${fmt(r.score?.total)}`);
      }
    }, (err) => { setStatus("failed", "Error", err.message); B().setCloudReady(true); });
  } catch (err) {
    B().setCloudReady(true);
    setStatus("failed", "Not sent", err.code === "permission-denied"
      ? "The database refused the request. Publish the latest firestore.rules (they now allow rockets built in the app)." : err.message);
  }
  if (!$("pane-fly").hidden || true) { /* results show on the Fly tab and in the status bar */ }
}
$("run").addEventListener("click", simulate);
$("d-sim").addEventListener("click", () => { B().openTab("fly"); simulate(); });
addEventListener("builder-simulate", () => { B().openTab("fly"); simulate(); });

// ----- Small DOM helper -----
// lower-case the first word of a label for mid-sentence use, but keep tube names like "BT-80" as written
const lower = (s) => /^[A-Z][a-z]/.test(s || "") ? s[0].toLowerCase() + s.slice(1) : (s || "");
function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) e.append(k instanceof Node ? k : document.createTextNode(k == null ? "" : String(k))); return e; }

// ----- Saved designs (collection "designs"; the whole team can see them) -----
const lib = { open: false, items: [] };
const when = (ts) => ts?.toDate ? ts.toDate().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
function libNote(text) { $("library-list").replaceChildren(el("li", "note", text)); }

async function refreshLibrary() {
  if (!user) return;
  try {
    const snap = await getDocsFromServer(query(collection(db, "designs"), orderBy("updated_at", "desc"), limit(60)));
    lib.items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (err) {
    libNote(err.code === "permission-denied" ? "The database refused to list designs. Publish the latest firestore.rules (they add saved designs)." : err.message);
    return;
  }
  renderLibrary();
}
function renderLibrary() {
  const cur = B().link().id;
  if (!lib.items.length) { libNote("No saved designs yet. Build a rocket and tap Save."); return; }
  $("library-list").replaceChildren(...lib.items.map(d => {
    const by = who(d.uid), mine = by.mine, s = d.summary || {};
    const li = el("li", "item" + (d.id === cur ? " current" : ""));
    const nm = el("div", "nm", d.name || "Untitled");
    nm.append(el("span", "who", mine ? "yours" : by.name));
    if (d.id === cur) nm.append(el("span", "who", "open"));
    li.append(nm, el("span", "note", when(d.updated_at)));
    const bits = [`${s.parts ?? "?"} parts`, `${fmt(s.mass_g ?? 0, 0)} g`, `${fmt(s.stability_cal ?? 0, 2)} cal`, B().len(s.length_mm || 0)];
    if (s.apogee_ft) bits.push(`${B().alt(s.apogee_ft)}, ${fmt(s.duration_s)} s`);
    li.append(el("div", "meta", bits.join(", ")));
    const acts = el("div", "actions");
    const open = el("button", "btn primary", "Open"); open.type = "button";
    open.addEventListener("click", async () => {
      if (B().dirty() && !confirm("Open this design? The rocket on screen has unsaved changes (Undo can bring it back).")) return;
      try { const snap = await getDocFromServer(doc(db, "designs", d.id)); B().loadSaved(d.id, mine, snap.data()); closeLibrary(); }
      catch (err) { alert("Could not open it: " + err.message); }
    });
    const ren = el("button", "btn", "Rename"); ren.type = "button";
    ren.addEventListener("click", () => renameDesign(d));
    const del = el("button", "btn danger", "Delete"); del.type = "button";
    del.addEventListener("click", async () => {
      if (!confirm(`Delete "${d.name}"${mine ? "" : ` (saved by ${by.name})`} for the whole team? This can't be undone.`)) return;
      del.disabled = true;
      try { await deleteDoc(doc(db, "designs", d.id)); if (B().link().id === d.id) B().unlink(); refreshLibrary(); }
      catch (err) { del.disabled = false; alert(err.code === "permission-denied" ? "The database refused: only the person who saved a design, or a coach, can delete it." : "Could not delete it: " + err.message); }
    });
    // With sign-in on, only whoever saved a design renames or deletes it (a coach can also delete). With it off, anyone can, as before.
    acts.append(open);
    if (mine || !named()) acts.append(ren);
    if (mine || isCoach() || !named()) acts.append(del);
    li.append(acts);
    return li;
  }));
}
async function renameDesign(d) {
  const n = (prompt("New name for this design:", d.name || "") ?? "").trim().slice(0, 60);
  if (!n || n === d.name) return;
  try {
    await updateDoc(doc(db, "designs", d.id), { name: n, updated_at: serverTimestamp() });
    if (B().link().id === d.id) B().renameLinked(n);
    refreshLibrary();
  } catch (err) {
    alert(err.code === "permission-denied" ? "The database refused: only the person who saved a design can rename it." : "Could not rename it: " + err.message);
  }
}
function openLibrary() { $("library").hidden = false; $("library-btn").setAttribute("aria-expanded", "true"); libNote("Loading…"); refreshLibrary(); $("library").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }
function closeLibrary() { $("library").hidden = true; $("library-btn").setAttribute("aria-expanded", "false"); }
$("library-btn").addEventListener("click", () => $("library").hidden ? openLibrary() : closeLibrary());
$("library-close").addEventListener("click", closeLibrary);

async function saveDesign(asNew) {
  if (!user) { window.athensAuth?.open("signin"); return; }
  const b = B(), link = b.link();
  if (asNew && link.id) b.rename((b.rocketName() + " (copy)").slice(0, 60));
  const data = b.forSave();
  if (!JSON.parse(data.spec_json).components.length) { alert("Add some parts before saving."); return; }
  $("save").disabled = true; $("save").textContent = "Saving…";
  try {
    if (link.id && link.own && !asNew) {
      await updateDoc(doc(db, "designs", link.id), { name: data.name, spec_json: data.spec_json, summary: data.summary, updated_at: serverTimestamp() });
      b.markSaved(link.id, data.sig);
    } else {
      const ref = await addDoc(collection(db, "designs"), { schema_version: 1, uid: user.uid, name: data.name,
        spec_json: data.spec_json, summary: data.summary, created_at: serverTimestamp(), updated_at: serverTimestamp() });
      b.markSaved(ref.id, data.sig);
    }
    if (!$("library").hidden) refreshLibrary();
  } catch (err) {
    alert(err.code === "permission-denied" ? "The database refused to save. Publish the latest firestore.rules (they add saved designs)." : "Could not save: " + err.message);
  } finally { $("save").textContent = "Save"; $("save").disabled = false; }
}
$("save").addEventListener("click", () => saveDesign(false));
$("save-copy").addEventListener("click", () => saveDesign(true));

// ----- Automatic design runs (collection "auto_runs", run by sim/autodesign.py on the worker) -----
let autoWatch = null;
function autoStatus(state, label, note) {
  const pill = $("auto-status"); pill.hidden = !label; pill.className = "pill " + (state || ""); pill.textContent = label || "";
  $("auto-note").textContent = note || "";
}
// Where everything goes: a side view (nose on the left, motor on the right) and the list top to bottom.
const SVGNS = "http://www.w3.org/2000/svg";
const tubeName = (dia) => Math.abs(dia - 66.04) < 3 ? "BT-80" : Math.abs(dia - 56.3) < 3 ? "BT-70" : B().len(dia);
function stackView(m) {
  const parts = m.stack, total = parts.reduce((a, p) => a + (p.length_mm || 0), 0) || 1;
  const W = 600, H = 64, sx = (W - 8) / total, sy = 0.62, mid = H / 2;
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "stack-svg"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Side view, nose on the left: " + parts.map(p => p.part).join(", "));
  const add = (tag, at) => { const n = document.createElementNS(SVGNS, tag); for (const k in at) n.setAttribute(k, at[k]); svg.append(n); return n; };
  let x = 4;
  for (const p of parts) {
    const L = (p.length_mm || 0) * sx, f = p.fore_dia_mm / 2 * sy, a = p.aft_dia_mm / 2 * sy;
    const eggs = p.holds.some(h => /egg/i.test(h)), motor = p.holds.some(h => /motor mount/i.test(h));
    const cls = eggs ? "eggs" : motor ? "motor" : "plain";
    if (p.type === "NoseCone") {
      add("path", { d: `M${x},${mid} Q${x + L * 0.15},${mid - a} ${x + L},${mid - a} L${x + L},${mid + a} Q${x + L * 0.15},${mid + a} ${x},${mid} Z`, class: "st-" + cls });
    } else {
      add("path", { d: `M${x},${mid - f} L${x + L},${mid - a} L${x + L},${mid + a} L${x},${mid + f} Z`, class: "st-" + cls });
    }
    if (eggs) for (let k = 0; k < 2; k++) add("ellipse", { cx: x + L * (0.17 + 0.25 * k), cy: mid, rx: Math.min(L * 0.11, 14), ry: Math.min(a * 0.62, 9), class: "st-egg" });
    if (motor) add("rect", { x: x + L * 0.62, y: mid - 5, width: L * 0.38, height: 10, class: "st-mount" });
    x += L;
  }
  const list = el("ol", "stack-list");
  parts.forEach((p, i) => {
    const where = i === 0 ? "Top" : i === parts.length - 1 ? "Bottom" : "";
    const size = p.type === "BodyTube" ? tubeName(p.fore_dia_mm) + " tube" : p.type === "Transition" ? `${tubeName(p.fore_dia_mm)} to ${tubeName(p.aft_dia_mm)} transition` : p.part;
    const holds = p.holds.filter(h => !/^nose ballast$/i.test(h) || m.ballast_g > 0).map(h => h.replace(/ in protector$/, ""));
    list.append(el("li", /egg/i.test(holds.join()) ? "eggs" : "",
      el("strong", "", `${where ? where + ": " : ""}${p.type === "NoseCone" ? p.part : size}`), ` ${B().len(p.length_mm)}`,
      holds.length ? el("span", "", ` — ${holds.join(", ")}`) : ""));
  });
  return el("div", "stack", svg, list);
}

// What real flights would do: the range of apogee and duration over many imperfect flights (sim/dispersion.py).
function realWorld(rw, target, label) {
  const a = rw.apogee_ft, d = rw.duration_s;
  const lo = target - 100, span = 200, at = (v) => `${Math.max(0, Math.min(100, (v - lo) / span * 100))}%`;
  const bar = el("div", "rw-bar");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", `Apogee from ${fmt(a.p10, 0)} to ${fmt(a.p90, 0)} ft in 8 of 10 flights; the target ±25 ft is shaded`);
  const piece = (cls, from, to) => { const p = el("span", cls); p.style.left = at(from); p.style.width = `calc(${at(to)} - ${at(from)})`; bar.append(p); };
  piece("goal", target - 25, target + 25); piece("band", a.p10, a.p90);
  const t = el("span", "tick"); t.style.left = at(a.mean); bar.append(t);
  return el("div", "rw",
    el("strong", "", `${label} (${rw.flights} flights with imperfections): `),
    `apogee ${B().alt(a.p10)} to ${B().alt(a.p90)} in 8 of 10 flights (average ${B().alt(a.mean)}), duration ${fmt(d.p10)} to ${fmt(d.p90)} s. ` +
    `Average score ${fmt(rw.score.mean)}, 1 in 10 worse than ${fmt(rw.score.p90)}; ${rw.within_25_ft_pct}% within 25 ft, ${rw.in_window_pct}% in the 37–40 s window.`,
    bar, el("div", "rw-scale", el("span", "", B().alt(target - 100)), el("span", "", B().alt(target)), el("span", "", B().alt(target + 100))),
    el("div", "rw-legend", "Green: target ± 25 ft. Blue: 8 of 10 flights. Line: average."));
}

function renderAuto(r) {
  $("auto-results").hidden = false;
  const one = r.motor ? (r.motor_mode === "chosen" ? `All with the motor you picked, ${r.motor}. ` : `All with the best motor found, ${r.motor}. `) : "";
  $("auto-summary").textContent = r.message ? r.message :
    `${r.designs.length} designs that reach ${B().alt(r.target_apogee_ft)} from ${r.flights} OpenRocket flights in ${fmt(r.seconds, 0)} s. ${one}` +
    `Fin shapes, tube lengths and the tube order (BT-80 on top, BT-70 on top with the BT-80 at the motor, or a BT-70 waist) were varied; the eggs always ride in the top tube. Every fin has a through-the-wall tab; every rail button reaches the rail. ` +
    (r.imperfect_flights ? `Each design then flew ${r.imperfect_flights} times with real-world imperfections and was aimed so its average flight hits the target. Best first: lowest average score of those flights, then weight margin.`
      : `Best first: score plus what a wind forecast off by 2½ mph would cost, then weight margin.`);
  const orders = r.tube_orders || [];
  $("auto-orders-box").hidden = !orders.length;
  $("auto-orders").replaceChildren(...orders.map(o => el("li", o.best ? "on" : "",
    el("strong", "", `${o.best ? "✓ " : ""}${o.label}`), el("br"),
    o.failed ? `Didn't work with this motor: ${o.failed}.` :
      `Best: score ${fmt(o.score)} (${r.imperfect_flights ? "average with imperfections" : "expected"} ${fmt(o.expected_score)}), ${B().alt(o.apogee_ft)}, ${fmt(o.mass_g, 0)} g, ${fmt(o.stability_cal, 2)} cal, ` +
      (o.wind_spread_ft != null ? `${fmt(o.wind_spread_ft, 0)} ft wind spread` : "wind not checked"))));
  const choice = r.motor_choice || [];
  $("auto-choice-box").hidden = !choice.length;
  $("auto-choice").replaceChildren(...choice.map(c => el("li", c.chosen ? "on" : "",
    `${c.chosen ? "✓ " : ""}${c.motor}: expected score ${fmt(c.expected_score)}, ${B().alt(c.apogee_ft)}, ${fmt(c.mass_g, 0)} g, ` +
    (c.wind_spread_ft != null ? `${fmt(c.wind_spread_ft, 0)} ft wind spread` : "wind not checked"))));
  $("auto-list").replaceChildren(...r.designs.map(d => {
    const m = d.metrics;
    const card = el("div", "cand" + (d.rank === 1 ? " rec" : ""));
    const top = el("div", "top2", el("span", "nm", m.fin_shape ? `${d.rank}. ${m.fin_shape} fins, ${lower(m.tube_layout)}` : `${d.rank}. ${d.motor}`));
    if (d.rank === 1) top.append(el("span", "badge-rec", "Best"));
    card.append(top);
    card.append(el("div", "nums", `${m.real_world ? "Perfect flight: " : ""}${B().alt(m.apogee_ft)}, ${fmt(m.duration_s)} s, score ${fmt(m.score)}, ${fmt(m.mass_g, 0)} g, ${fmt(m.stability_cal, 2)} cal`));
    if (m.real_world) card.append(realWorld(m.real_world, r.target_apogee_ft, "Real world"));
    if (m.stack) card.append(stackView(m));
    if (m.fin_shape) card.append(el("div", "idea", `${m.fin_count || 3} ${m.fin_shape.toLowerCase()} fins, ${B().len(m.fin_span_mm)} tall` +
      (m.fin_tab ? `, ${B().len(m.fin_tab.length_mm)} × ${B().len(m.fin_tab.height_mm)} tabs` : "") +
      (m.stack ? "" : ", " + (m.tube_order === "coke" ? `BT-80 payload ${B().len(m.bt80_mm)}, BT-70 waist ${B().len(m.waist_mm)}, BT-80 booster ${B().len(m.booster_mm)}`
        : `BT-80 ${B().len(m.bt80_mm)} over BT-70 ${B().len(m.booster_mm ?? m.bt70_mm)}`))));
    if (m.rails) card.append(el("div", "idea", `Rail: ${m.rails}`));
    card.append(el("div", "idea", `${fmt(m.ballast_g, 0)} g nose ballast, ${fmt(m.chute_in)} in parachute, ` + (m.fin_shape ? "" : `fins ${B().len(m.fin_span_mm)} tall, `) +
      (m.wind_spread_ft != null ? `apogee moves ${fmt(m.wind_spread_ft, 0)} ft between calm and 10 mph wind` : "wind not checked") +
      `, ${d.motor}, ${d.reloadable ? "reloadable (adult purchase)" : "single use"}`));
    const open = el("button", "btn primary", "Open in builder"); open.type = "button";
    open.addEventListener("click", () => {
      if (B().dirty() && !confirm("Open this design? The rocket on screen has unsaved changes (Undo can bring it back).")) return;
      B().openSpec(`Auto: ${d.motor}, ${(m.fin_shape || "").toLowerCase()} fins`.replace(/, $/, "").slice(0, 60), d.spec_json);
    });
    const keep = el("button", "btn", "Save to My designs"); keep.type = "button";
    keep.addEventListener("click", async () => {
      if (B().dirty() && !confirm("Save this design? It opens in the builder and replaces the rocket on screen (Undo can bring it back).")) return;
      B().openSpec(`Auto: ${d.motor}, ${(m.fin_shape || "").toLowerCase()} fins`.replace(/, $/, "").slice(0, 60), d.spec_json);
      await saveDesign(false);
    });
    card.append(el("div", "actions", open, keep));
    return card;
  }));
  $("auto-screened").textContent = (r.screened || []).map(x => `${x.motor} ${x.ok ? "✓" : "✗"} ${x.apogee_ft} ft`).join(", ");
  $("auto-assume").textContent = "Assumed: " + (r.assumptions || []).join("; ") + ".";
}
async function startAuto() {
  if (!user) { window.athensAuth?.open("signin"); return; }
  const target = Number($("auto-target").value), egg = Number($("auto-egg").value), prot = Number($("auto-protector").value), alt = Number($("auto-alt").value);
  if (!(target >= 700 && target <= 900)) return autoStatus("failed", "Check inputs", "Target apogee must be 700 to 900 ft.");
  if (!(egg >= 40 && egg <= 80) || !(prot >= 0 && prot <= 80) || !(alt >= 0 && alt <= 60)) return autoStatus("failed", "Check inputs", "Egg 40–80 g, protector 0–80 g, altimeter 0–60 g.");
  const opt = autoOptions();
  if (typeof opt === "string") { $("auto-details").open = true; return autoStatus("failed", "Check inputs", opt); }
  const { weather: w, id } = weather();
  if (autoWatch) autoWatch();
  $("auto-start").disabled = true;
  autoStatus("", "Sending", "");
  try {
    const ref = await addDoc(collection(db, "auto_runs"), {
      schema_version: 1, uid: user.uid, created_at: serverTimestamp(), status: "pending", weather: w, target_apogee_ft: target,
      budget_s: Number($("auto-budget").value), payload: { egg_g: egg, protector_g: prot, altimeter_g: alt }, ...(id ? { conditions_id: id } : {}),
      ...($("auto-motor").value ? { motor_key: $("auto-motor").value } : {}), options: opt,
    });
    autoStatus("", "Queued", "Waiting for the simulation worker…");
    let started = false;
    const slow = setTimeout(() => { if (!started) autoStatus("", "Queued", "Still waiting: the simulation computer (the worker) seems to be off. Ask whoever runs it to start it (python sim/worker.py); this run stays in the queue and starts as soon as it's on."); }, 25000);
    autoWatch = onSnapshot(ref, (snap) => {
      const job = snap.data(); if (!job) return;
      if (job.status !== "pending") { started = true; clearTimeout(slow); }
      if (job.status === "running") autoStatus("running", "Designing", job.stage || "Working…");
      if (job.status === "failed") { autoStatus("failed", "Failed", job.error || "No reason given."); $("auto-start").disabled = false; }
      if (job.status === "done") { autoStatus(job.result.designs.length ? "done" : "failed", job.result.designs.length ? "Done" : "No design", ""); $("auto-start").disabled = false; renderAuto(job.result); }
    }, (err) => { autoStatus("failed", "Error", err.message); $("auto-start").disabled = false; });
  } catch (err) {
    $("auto-start").disabled = false;
    autoStatus("failed", "Not sent", err.code === "permission-denied" ? "The database refused the request. Publish the latest firestore.rules (they add automatic design runs)." : err.message);
  }
}
$("auto-start").addEventListener("click", startAuto);

// Rocket and launch details for the automatic designer (autodesign.DEFAULT_OPTIONS); a string is what's wrong.
const AUTO_FIELDS = ["auto-rail", "auto-rail-v", "auto-stab", "auto-glue", "auto-fin-stock", "auto-dia", "auto-chute", "auto-gust", "auto-single", "auto-real"];
function autoOptions() {
  const n = (id) => Number($(id).value), gust = $("auto-gust").value.trim();
  const o = { rail_ft: n("auto-rail"), min_rail_fps: n("auto-rail-v"), min_stability_cal: n("auto-stab"), glue_g: n("auto-glue"),
    fin_stock: $("auto-fin-stock").value, motor_dia_mm: n("auto-dia"), stock_chutes: $("auto-chute").value === "stock",
    single_use: $("auto-single").checked, imperfect: $("auto-real").checked };
  if (!(o.rail_ft >= 3 && o.rail_ft <= 12)) return "Launch rail must be 3 to 12 ft.";
  if (!(o.min_rail_fps >= 30 && o.min_rail_fps <= 80)) return "Slowest off the rail must be 30 to 80 ft/s.";
  if (!(o.min_stability_cal >= 1 && o.min_stability_cal <= 3)) return "Lowest stability must be 1 to 3 cal.";
  if (!(o.glue_g >= 0 && o.glue_g <= 80)) return "Glue and paint must be 0 to 80 g.";
  if (gust) {
    const g = Number(gust), wind = weather().weather.wind_mph;
    if (!(g >= wind && g <= 80)) return `Gusts must be at least the wind (${fmt(wind)} mph) and at most 80 mph.`;
    o.gust_mph = g;
  }
  return o;
}
function autoDetailsSum() {
  const o = autoOptions();
  $("auto-details-sum").textContent = typeof o === "string" ? "" :
    `${fmt(o.rail_ft)} ft rail, ${$("auto-fin-stock").selectedOptions[0].textContent} fins, ${fmt(o.glue_g, 0)} g glue and paint` +
    `${o.stock_chutes ? ", store parachutes" : ""}${o.single_use ? ", single use" : ""}, ${o.imperfect ? "real-world check on" : "perfect flights only"}`;
}
try {
  const saved = JSON.parse(localStorage.getItem("athens-auto-options") || "{}");
  for (const id of AUTO_FIELDS) if (id in saved) { if ($(id).type === "checkbox") $(id).checked = !!saved[id]; else $(id).value = saved[id]; }
} catch {}
for (const id of AUTO_FIELDS) $(id).addEventListener("change", () => {
  autoDetailsSum();
  try { localStorage.setItem("athens-auto-options", JSON.stringify(Object.fromEntries(AUTO_FIELDS.map(k => [k, $(k).type === "checkbox" ? $(k).checked : $(k).value])))); } catch {}
});
autoDetailsSum();

// Motor for the automatic designer: the same motors it would screen, narrowed by the filter box.
function autoMotors() {
  return B().motors().filter(m => m.simulatable && m.launch_mass_g && m.total_impulse_ns >= 30 && m.total_impulse_ns <= 80 && m.delays_s.length && [24, 29].includes(m.diameter_mm))
    .sort((a, b) => a.designation.localeCompare(b.designation, undefined, { numeric: true }));
}
function fillAutoMotors() {
  const sel = $("auto-motor"), was = sel.value, all = autoMotors();
  const words = $("auto-motor-filter").value.toLowerCase().split(/[\s,]+/).filter(Boolean);
  const text = (m) => `${m.designation} ${m.manufacturer} ${m.diameter_mm} mm ${m.diameter_mm}mm ${fmt(m.total_impulse_ns)} ns ${m.reloadable ? "reload reloadable" : "single"}`.toLowerCase();
  const hits = all.filter(m => words.every(w => text(m).includes(w)));
  const best = el("option", "", words.length ? "Best motor for all designs (of all motors)" : "Best motor for all designs"); best.value = "";
  sel.replaceChildren(best, ...hits.map(m => { const o = el("option", "", `${m.designation}, ${m.manufacturer}, ${fmt(m.total_impulse_ns)} N·s, ${m.diameter_mm} mm${m.reloadable ? ", reload" : ""}`); o.value = m.key; return o; }));
  // pick a motor for the user only when the filter leaves exactly one; a pick hidden by the filter goes back to Best
  sel.value = hits.length === 1 && words.length ? hits[0].key : hits.some(m => m.key === was) ? was : "";
  $("auto-motor-hint").textContent = (words.length ? `${hits.length} of ${all.length} motors match. ` : `${all.length} approved 24 and 29 mm motors. `) +
    (sel.value ? "Every design will use this motor." : "The search tries them all and keeps the best one for every design.");
}
$("auto-motor-filter").addEventListener("input", fillAutoMotors);
$("auto-motor").addEventListener("change", fillAutoMotors);

// ----- Team launch log (collection "flights"; the whole team can see them) -----
const FLIGHT_KEYS = ["date", "apogee_ft", "time_s", "mass_g", "wind_mph", "temp_f", "eggs", "notes", "rocket", "length_in", "motor", "delay_s",
  "chute_in", "ballast_g", "predicted_ft", "predicted_s", "predicted_ta"];
window.athensCloud = {
  ready: () => !!user,
  async shareFlight(f) {
    const flight = {};
    for (const k of FLIGHT_KEYS) if (f[k] != null && f[k] !== "") flight[k] = f[k];
    const ref = await addDoc(collection(db, "flights"), { schema_version: 1, uid: user.uid, created_at: serverTimestamp(), flight });
    return ref.id;
  },
  async teamFlights() {
    const snap = await getDocsFromServer(query(collection(db, "flights"), orderBy("created_at", "desc"), limit(500)));
    return snap.docs.map(d => { const by = who(d.data().uid); return { ...d.data().flight, cloud_id: d.id, mine: by.mine, by: by.mine ? "you" : by.name }; });
  },
  deleteFlight: (id) => deleteDoc(doc(db, "flights", id)),
};

function ready() {
  fillAutoMotors();
  start({
    gate: true,
    async onChange(s) {
      user = s;
      $("save").disabled = !s; $("save-copy").disabled = !s; $("auto-start").disabled = !s;
      if (!s) {
        B().setCloudReady(false); closeLibrary(); loadConditions().catch(() => {});
        setStatus("", "Signed out", "Sign in (top right) to save designs, simulate and share flights. You can keep building meanwhile.");
        return;
      }
      setStatus("", "", "");
      await loadConditions();
      B().setCloudReady(true);
      dispatchEvent(new CustomEvent("cloud-ready"));
    },
    onError: (text) => setStatus("failed", "Offline", text),
  });
}
if (window.builder) ready(); else addEventListener("builder-ready", ready, { once: true });
