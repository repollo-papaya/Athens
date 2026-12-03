// Fly tab: a flight log kept in this browser. Each real flight is stored with what the app predicted
// for the rocket at the time, so the log shows the contest score and how far off the prediction was.
// Downloads as a CSV in the same columns as the team's flight log (data/flights_2025_raw.csv).
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const KEY = "athens-flights";
  const TARGET = 800, T_LO = 37, T_HI = 40;
  let flights = [];
  try { flights = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { flights = []; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(flights)); } catch {} };
  const num = (id) => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  const r0 = (v) => Math.round(v);
  const score = (f) => Math.abs(f.apogee_ft - TARGET) + 4 * Math.max(0, T_LO - f.time_s, f.time_s - T_HI);
  const pad = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  function prefill() {
    const b = window.builder; if (!b || !b.wood || !b.wood.view()) return;
    if (!$("fl-date").value) $("fl-date").value = today();
    const s = b.wood.view().summary;
    if (!$("fl-mass").value && s.mass_with_motor_g) $("fl-mass").placeholder = `design: ${r0(s.mass_with_motor_g)}`;
  }
  function td(text, cls, sub) { const c = document.createElement("td"); if (cls) c.className = cls; c.textContent = text; if (sub) { const s = document.createElement("span"); s.className = "sub"; s.textContent = sub; c.append(s); } return c; }
  function render() {
    $("flog-table-wrap").hidden = !flights.length;
    $("flog-csv").disabled = !flights.length;
    const rows = flights.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.added - a.added).map(f => {
      const tr = document.createElement("tr");
      const sc = score(f), off = f.predicted_ft != null ? f.apogee_ft - f.predicted_ft : null;
      tr.append(td(f.date || "—"), td(f.rocket || "—", "nm", [f.eggs === "cracked" ? "eggs cracked: doesn't count" : null, f.notes].filter(Boolean).join(" · ")),
        td(`${r0(f.apogee_ft)} ft`, Math.abs(f.apogee_ft - TARGET) <= 25 ? "good" : ""),
        td(f.predicted_ft != null ? `${r0(f.predicted_ft)} ft` : "—", "", off != null ? `${off >= 0 ? "+" : "−"}${Math.abs(r0(off))} ft off` : null),
        td(`${f.time_s} s`, f.time_s >= T_LO && f.time_s <= T_HI ? "good" : "bad"),
        td(f.mass_g != null ? `${r0(f.mass_g)} g` : "—", f.mass_g > 650 ? "bad" : ""),
        td(f.eggs === "cracked" ? "DQ" : String(r0(sc)), f.eggs === "cracked" ? "bad" : sc <= 30 ? "good" : ""));
      const cell = document.createElement("td"), x = document.createElement("button");
      x.type = "button"; x.className = "btn plain"; x.textContent = "Delete"; x.setAttribute("aria-label", `Delete the flight on ${f.date}`);
      x.addEventListener("click", () => { if (!confirm("Delete this flight from the log?")) return; flights = flights.filter(y => y !== f); persist(); render(); });
      cell.append(x); tr.append(cell);
      return tr;
    });
    $("flog-rows").replaceChildren(...rows);
    const valid = flights.filter(f => f.eggs !== "cracked"), withPred = flights.filter(f => f.predicted_ft != null);
    const parts = [];
    if (valid.length) { const best = valid.reduce((a, b) => score(a) <= score(b) ? a : b); parts.push(`${flights.length} flight${flights.length === 1 ? "" : "s"}; best score ${r0(score(best))} (${best.date}).`); }
    if (withPred.length) {
      const errs = withPred.map(f => f.apogee_ft - f.predicted_ft), mean = errs.reduce((a, b) => a + b, 0) / errs.length;
      parts.push(`On average the real flights went ${Math.abs(r0(mean))} ft ${mean >= 0 ? "higher" : "lower"} than predicted.` +
        (withPred.length >= 3 && Math.abs(mean) > 25 ? ` That's a steady difference: weigh the parts again, or have the team recalibrate with this log.` : ""));
    }
    $("flog-sum").textContent = parts.join(" ");
  }
  $("flog-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const ap = num("fl-apogee"), t = num("fl-time");
    if (ap == null || !(ap > 0) || t == null || !(t > 0)) { $("fl-msg").textContent = "Fill in the apogee and the flight time."; ($("fl-apogee").value ? $("fl-time") : $("fl-apogee")).focus(); return; }
    const b = window.builder, s = b && b.wood && b.wood.view() ? b.wood.view().summary : {};
    const saved = b && b.forSave ? b.forSave().summary : {};
    const mass = num("fl-mass") ?? (s.mass_with_motor_g ? r0(s.mass_with_motor_g) : null);
    const f = { date: $("fl-date").value || today(), apogee_ft: ap, time_s: t, mass_g: mass, wind_mph: num("fl-wind"), temp_f: num("fl-temp"),
      eggs: $("fl-eggs").value, notes: $("fl-notes").value.trim().slice(0, 200), rocket: b ? b.rocketName() : "", length_in: s.length_mm ? Math.round(s.length_mm / 25.4 * 10) / 10 : null,
      motor: b && b.wood ? (b.wood.motor() || {}).designation || "" : "", predicted_ft: saved.apogee_ft ?? null, predicted_s: saved.duration_s ?? null, added: Date.now() };
    flights.push(f); persist(); render();
    const sc = score(f);
    $("fl-msg").textContent = f.eggs === "cracked" ? "Logged. Cracked eggs mean the flight doesn't count: add padding round the eggs." : `Logged: score ${r0(sc)}${f.predicted_ft != null ? `, ${Math.abs(r0(f.apogee_ft - f.predicted_ft))} ft ${f.apogee_ft >= f.predicted_ft ? "above" : "below"} the prediction` : " (simulate before the next flight to compare with a prediction)"}.`;
    for (const id of ["fl-apogee", "fl-time", "fl-mass", "fl-notes"]) $(id).value = "";
  });
  // Same columns as data/flights_2025_raw.csv, then the extra columns this log keeps.
  $("flog-csv").addEventListener("click", () => {
    const q = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ["Launch #", "Temp", "Length", "Weight", "Altitude", "Time ", "Wind", "Date", "Rocket", "Motor", "Predicted apogee ft", "Predicted time s", "Eggs", "Notes"];
    const sorted = flights.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.added - b.added);
    const lines = sorted.map((f, i) => {
      const [y, m, d] = (f.date || "").split("-");
      return [`Launch ${i + 1}`, f.temp_f != null ? `${f.temp_f} F` : "", f.length_in != null ? `${f.length_in} in` : "", f.mass_g != null ? `${f.mass_g} g` : "", `${f.apogee_ft} ft`, `${f.time_s} sec`,
        f.wind_mph != null ? `${f.wind_mph} mph` : "", y ? `${m}/${d}/${y.slice(2)}` : "", f.rocket, f.motor, f.predicted_ft ?? "", f.predicted_s ?? "", f.eggs, f.notes].map(q).join(",");
    });
    const blob = new Blob([[head.join(","), ...lines].join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "athens flight log.csv"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  addEventListener("builder-ready", () => { prefill(); render(); });
  addEventListener("builder-updated", prefill);
  $("tab-fly").addEventListener("click", prefill);
  render();
})();
