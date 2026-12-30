// Wind flight: the rocket from the launch rod to the ground, flown by OpenRocket at several wind speeds and rod
// angles (sim/windpaths.py on the worker), animated side-on. The big view is the whole flight to scale (wind blows
// left to right); the close-up follows the rocket and shows the air streaming past it, so you can see the nose turn
// into the wind, then the parachute carry it back downwind. Pick a wind speed and a rod angle to compare.
(function () {
  "use strict";
  const RB = window.RocketBuilder;
  const MPH_FPS = 5280 / 3600;
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lerp = (a, b, f) => a + (b - a) * f;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const RAD = Math.PI / 180;

  let st = null;    // everything about the card on screen

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  }

  // ---------------- data ----------------
  function pathsAt(wp, wind) { return wp.paths.filter(p => p.wind_mph === wind).sort((a, b) => a.angle_deg - b.angle_deg); }
  function current() { return st.wp.paths.find(p => p.wind_mph === st.wind && p.angle_deg === st.angle) || pathsAt(st.wp, st.wind)[0]; }
  function suggested(wind) {
    const wp = st.wp, lp = st.lp;
    if (wind === wp.today_mph && lp) return lp.auto ? wp.chosen_deg : (lp.best ? lp.best.angle_deg : null);
    const b = wp.best[String(wind)];
    return b == null ? null : Number(b);
  }

  // The state of a flight at time t: position, tilt and velocity, interpolated between the worker's points.
  function sample(p, t) {
    const T = p.t, n = T.length;
    t = clamp(t, 0, T[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
    const f = T[hi] > T[lo] ? (t - T[lo]) / (T[hi] - T[lo]) : 0;
    const dt = Math.max(1e-3, T[hi] - T[lo]);
    return { t, x: lerp(p.x[lo], p.x[hi], f), z: lerp(p.z[lo], p.z[hi], f), a: lerp(p.a[lo], p.a[hi], f),
             vx: (p.x[hi] - p.x[lo]) / dt, vz: (p.z[hi] - p.z[lo]) / dt, i: lo };
  }
  function phase(p, t) {
    const e = p.events;
    if (t >= (e.land ?? Infinity) - 0.05) return "landed";
    if (t >= (e.deploy ?? Infinity)) return "chute";
    if (t < (e.rod ?? 0)) return t < (e.liftoff ?? 0) ? "pad" : "rod";
    if (t < (e.burnout ?? 0)) return "boost";
    return "coast";
  }
  // Flight seconds per screen second: slow motion off the rod, real time while climbing, fast under the parachute.
  function pace(p, t) {
    const e = p.events;
    if (t < (e.rod ?? 0.2) + 0.9) return 0.4;
    if (t < (e.deploy ?? e.apogee ?? 6) + 1.2) return 1;
    return 6;
  }

  // ---------------- the rocket's outline, from the parts on the Build tab ----------------
  function outline(comps) {
    const stage = (comps || []).filter(c => ["NoseCone", "BodyTube", "Transition"].includes(c.type) && c.length_mm > 0);
    if (!stage.length) return null;
    const L = Math.max(...stage.map(c => c.x_mm + c.length_mm)), body = [], fins = [];
    for (const c of stage) {
      const n = c.type === "BodyTube" ? 1 : 16, pts = [];
      for (let i = 0; i <= n; i++) {
        const x = c.length_mm * i / n;
        const r = c.type === "BodyTube" ? c.outer_radius_mm : RB && RB.profileRadius ? RB.profileRadius(c, x) : (c.aft_radius_mm || 0) * i / n;
        pts.push([c.x_mm + x, r]);
      }
      body.push(pts);
    }
    for (const f of (comps || []).filter(c => /FinSet$/.test(c.type) && c.points_mm)) {
      for (let k = 0; k < f.fin_count; k++) {
        const proj = Math.cos(((f.base_rotation_deg || 0) + k * 360 / f.fin_count) * RAD);
        if (Math.abs(proj) < 0.3) continue;
        fins.push(f.points_mm.map(([x, y]) => [f.x_mm + x, ((f.body_radius_mm || 0) + y) * Math.sign(proj)]));
      }
    }
    const R = Math.max(...stage.map(c => c.outer_radius_mm || c.aft_radius_mm || 0), 1);
    return { L, R, body, fins };
  }
  const FALLBACK = { L: 900, R: 33, body: [[[0, 0], [60, 20], [130, 33]], [[130, 33], [900, 33]]],
                     fins: [[[760, 33], [830, 85], [870, 85], [900, 33]], [[760, -33], [830, -85], [870, -85], [900, -33]]] };

  // Draw the rocket with its tail at (0,0) of the current transform, nose up, `len` pixels long.
  function drawRocket(g, shape, len, col, fat = 1.7) {
    const s = shape || FALLBACK, k = len / s.L;
    const P = (x, r) => [r * k * fat, (x - s.L) * k];     // nose up, tail at 0; widened so a slim rocket still reads at small sizes
    g.lineJoin = "round";
    for (const f of s.fins) {
      g.beginPath(); f.forEach(([x, r], i) => { const [u, v] = P(x, r); i ? g.lineTo(u, v) : g.moveTo(u, v); }); g.closePath();
      g.fillStyle = col.airframe; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
    }
    g.beginPath();
    for (const seg of s.body) seg.forEach(([x, r], i) => { const [u, v] = P(x, r); i ? g.lineTo(u, v) : g.moveTo(u, v); });
    for (let j = s.body.length - 1; j >= 0; j--) for (let i = s.body[j].length - 1; i >= 0; i--) { const [x, r] = s.body[j][i]; const [u, v] = P(x, -r); g.lineTo(u, v); }
    g.closePath();
    g.fillStyle = col.canvas; g.fill();
    g.strokeStyle = col.airframe; g.lineWidth = Math.max(1, len / 40); g.stroke();
  }
  function drawChute(g, w, col, open) {
    // canopy above (0,0), lines down to (0,0)
    const r = w / 2, top = -w * 1.35;
    g.strokeStyle = col.muted; g.lineWidth = 1;
    g.beginPath(); for (const sx of [-1, -0.4, 0.4, 1]) { g.moveTo(sx * r * open, top + r * 0.25); g.lineTo(0, 0); } g.stroke();
    g.beginPath(); g.ellipse(0, top + r * 0.25, r * open, r * 0.7, 0, Math.PI, 0); g.closePath();
    g.fillStyle = col.chute; g.fill();
  }

  // ---------------- colours from the page's tokens (light and dark) ----------------
  function colors() {
    const cs = getComputedStyle(st.root), v = (n, d) => (cs.getPropertyValue(n) || "").trim() || d;
    return { sky: v("--sky", "#f2f6fa"), ground: v("--ground", "#1c3f66"), fg: v("--fg", "#1b2a41"), muted: v("--muted", "#5b6474"),
             line: v("--line", "#e7e1d5"), accent: v("--accent", "#c65a3a"), act: v("--act", "#1e5a96"), airframe: v("--airframe", "#1e5a96"),
             chute: v("--chute", "#b8452a"), canvas: v("--canvas", "#fff"), surface: v("--surface", "#fff"), font: v("--font", "sans-serif") };
  }
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1, W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
    const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0);
    return { g, W, H };
  }
  function niceStep(span, n) {
    const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  // ---------------- the big side view ----------------
  function drawMain() {
    const { g, W, H } = fit(st.main), col = st.col, u = st.units, p = current(), now = sample(p, st.t);
    const compact = W < 520, len = compact ? 24 : 38;
    const padL = compact ? 34 : 48, padR = 14, padT = len * 1.9 + 4, padB = compact ? 30 : 34;     // room for the parachute at apogee
    // One scale for every flight, the same across and up, so drift and tilt look true and winds compare honestly.
    const b = st.bounds, s = Math.min((W - padL - padR) / (b.x1 - b.x0), (H - padT - padB) / b.z1);
    const ox = padL + ((W - padL - padR) - (b.x1 - b.x0) * s) / 2 - b.x0 * s, gy = H - padB;
    const X = (x) => ox + x * s, Z = (z) => gy - z * s;
    st.view = { s, X, Z };

    g.clearRect(0, 0, W, H);
    g.fillStyle = col.sky; g.fillRect(0, 0, W, gy);
    g.fillStyle = col.ground; g.fillRect(0, gy, W, H - gy);
    g.font = `${compact ? 10.5 : 11.5}px ${col.font}`; g.textBaseline = "middle";

    // height lines and the target
    const toU = u.metric ? 0.3048 : 1, step = niceStep(b.z1 * toU, compact ? 3 : 4) / toU;
    g.strokeStyle = col.line; g.lineWidth = 1; g.fillStyle = col.muted; g.textAlign = "right";
    for (let z = step; z < b.z1 * 1.02; z += step) {
      g.globalAlpha = 0.55; g.beginPath(); g.moveTo(padL, Z(z)); g.lineTo(W - padR, Z(z)); g.stroke(); g.globalAlpha = 1;
      g.fillText(u.alt(z), padL - 4, Z(z));
    }
    if (st.target && st.target < b.z1 * 1.05) {
      g.strokeStyle = col.accent; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(padL, Z(st.target)); g.lineTo(W - padR, Z(st.target)); g.stroke(); g.setLineDash([]);
      g.fillStyle = col.fg; g.textAlign = "right"; g.fillText(`Target ${u.alt(st.target)}`, W - padR - 4, Z(st.target) - 9);
    }
    // ground distances from the pad
    const dstep = niceStep((b.x1 - b.x0) * toU, compact ? 4 : 7) / toU;
    g.textAlign = "center"; g.fillStyle = "rgba(255,255,255,0.85)";
    for (let x = Math.ceil(b.x0 / dstep) * dstep; x <= b.x1; x += dstep) {
      g.fillRect(X(x) - 0.5, gy, 1, 5);
      g.fillText(x === 0 ? "Pad" : u.alt(Math.abs(x)), X(x), gy + (compact ? 15 : 17));
    }

    // wind streaks (move with the flight clock, at the wind's real speed on this scale)
    if (st.wind > 0) {
      g.strokeStyle = col.fg; g.globalAlpha = 0.22; g.lineWidth = 1.2;
      const len = 6 + st.wind * 1.1;
      g.beginPath();
      for (const q of st.streaks) {
        const x = padL + ((q.x * (W - padL) + st.drift * s) % (W - padL + len)) - len, y = padT + q.y * (gy - padT - 6);
        g.moveTo(x, y); g.lineTo(x + len, y);
      }
      g.stroke(); g.globalAlpha = 1;
    }
    // wind label
    g.textAlign = "left"; g.fillStyle = col.fg; g.font = `600 ${compact ? 12 : 13}px ${col.font}`;
    const wl = st.wind > 0 ? `Wind ${st.wind} mph` : "No wind";
    g.fillText(wl, padL, 14);
    if (st.wind > 0) {
      const ax = padL + g.measureText(wl).width + 8;
      g.strokeStyle = col.fg; g.lineWidth = 2; g.beginPath(); g.moveTo(ax, 14); g.lineTo(ax + 26, 14); g.moveTo(ax + 20, 9); g.lineTo(ax + 26, 14); g.lineTo(ax + 20, 19); g.stroke();
    }
    g.font = `${compact ? 10.5 : 11.5}px ${col.font}`; g.textAlign = "right"; g.fillStyle = col.muted;
    const r = pace(p, st.t) * st.speed;
    g.fillText(r < 1 ? "Slow motion" : r > 1 ? `${r}× speed` : "Real time", W - padR, 14);

    // other rod angles at this wind: their whole paths, faint, with where they land
    if (st.compare) {
      for (const q of pathsAt(st.wp, st.wind)) {
        if (q === p) continue;
        g.strokeStyle = col.muted; g.globalAlpha = 0.45; g.lineWidth = 1.2; g.setLineDash([3, 3]);
        g.beginPath(); q.x.forEach((x, i) => i ? g.lineTo(X(x), Z(q.z[i])) : g.moveTo(X(x), Z(q.z[i]))); g.stroke(); g.setLineDash([]);
        g.globalAlpha = 1; g.fillStyle = col.muted; g.textAlign = "center";
        g.fillText(q.angle_deg ? `${q.angle_deg}°` : "0°", X(q.x[q.x.length - 1]), gy - 9);
      }
    }
    // this flight so far
    g.strokeStyle = col.accent; g.lineWidth = 2.2; g.beginPath();
    for (let i = 0; i <= now.i; i++) i ? g.lineTo(X(p.x[i]), Z(p.z[i])) : g.moveTo(X(p.x[i]), Z(p.z[i]));
    g.lineTo(X(now.x), Z(now.z)); g.stroke();
    // events along it
    g.font = `${compact ? 10.5 : 11.5}px ${col.font}`;
    const marks = [["apogee", `Apogee ${u.alt(p.apogee_ft)}`], ["deploy", "Parachute"]];
    for (const [k, label] of marks) {
      const te = p.events[k]; if (te == null || st.t < te) continue;
      const e = sample(p, te);
      g.fillStyle = col.accent; g.beginPath(); g.arc(X(e.x), Z(e.z), 3.5, 0, 7); g.fill();
      if (k === "apogee" || Math.abs(p.events.apogee - p.events.deploy) > 0.6) {     // left of the path: the parachute drifts right
        const left = X(e.x) - 8 - g.measureText(label).width > padL + 2;
        g.fillStyle = col.fg; g.textAlign = left ? "right" : "left";
        g.fillText(label, X(e.x) + (left ? -8 : 8), Z(e.z) + (k === "apogee" ? -2 : 12));
      }
    }

    // launch rod (exaggerated so you can see it) and the pad
    const rodLen = len * 1.35, ra = -p.angle_deg * RAD;
    g.strokeStyle = col.fg; g.lineWidth = 2;
    g.beginPath(); g.moveTo(X(0), gy); g.lineTo(X(0) + Math.sin(ra) * rodLen, gy - Math.cos(ra) * rodLen); g.stroke();
    g.fillStyle = col.fg; g.fillRect(X(0) - 9, gy - 3, 18, 3);

    // the rocket
    const ph = phase(p, st.t), px = X(now.x), pz = Z(now.z);
    g.save(); g.translate(px, pz);
    if (ph === "landed") {
      g.save(); g.translate(len * 0.65, -2); g.rotate(-Math.PI / 2); drawRocket(g, st.shape, len, col); g.restore();
      g.fillStyle = col.chute; g.beginPath(); g.ellipse(-len * 0.35, -3, len * 0.35, 3.5, 0, 0, 7); g.fill();
    } else if (ph === "chute") {
      const open = clamp((st.t - p.events.deploy) / 1.2, 0.15, 1), sway = Math.sin(st.t * 1.4) * 5;
      g.rotate(sway * RAD); drawRocket(g, st.shape, len * 0.9, col);        // hanging nose up under the lines
      g.translate(0, -len * 0.9); drawChute(g, len * 0.95, col, open);
    } else {
      g.rotate(now.a * RAD); drawRocket(g, st.shape, len, col);
      if (ph === "boost" || (ph === "rod" && st.t > (p.events.liftoff ?? 0))) {       // motor flame
        g.fillStyle = col.accent; g.beginPath(); g.moveTo(-3, 0); g.lineTo(0, 10 + Math.random() * 8); g.lineTo(3, 0); g.fill();
      }
    }
    g.restore();

    // where it lands
    if (ph === "landed" || st.compare) {
      const lx = X(p.x[p.x.length - 1]);
      g.strokeStyle = col.accent; g.lineWidth = 2; g.beginPath(); g.moveTo(lx - 5, gy - 5); g.lineTo(lx + 5, gy + 5); g.moveTo(lx + 5, gy - 5); g.lineTo(lx - 5, gy + 5); g.stroke();
    }
  }

  // ---------------- the close-up: the air streaming past the rocket ----------------
  function drawClose(dtFlight) {
    const { g, W, H } = fit(st.close), col = st.col, p = current(), now = sample(p, st.t), ph = phase(p, st.t);
    const wind = st.wind * MPH_FPS;
    const onRod = ph === "pad" || ph === "rod", landed = ph === "landed";
    // the air's speed and direction as the rocket feels it (ft/s, screen x right, y down)
    let ax = wind - now.vx, ay = now.vz;
    if (landed) { ax = wind; ay = 0; }
    const air = Math.hypot(ax, ay);
    g.clearRect(0, 0, W, H);
    g.fillStyle = col.sky; g.fillRect(0, 0, W, H);
    if (onRod || landed) { g.fillStyle = col.ground; g.fillRect(0, H - 14, W, 14); }

    // streaks: direction = the air past the rocket; screen speed grows with airspeed (not to scale)
    if (air > 0.5) {
      const ux = ax / air, uy = ay / air, v = 40 + Math.sqrt(air) * 22, L = clamp(6 + Math.sqrt(air) * 2.2, 8, 46);
      const step = v * dtFlight / pace(p, st.t);       // screen time, so slow motion and fast-forward stream at the same rate
      const bw = W + 60, bh = H + 60;
      for (const q of st.flow) { q.x = (((q.x + ux * step / bw) % 1) + 1) % 1; q.y = (((q.y + uy * step / bh) % 1) + 1) % 1; }
      g.strokeStyle = col.fg; g.globalAlpha = 0.3; g.lineWidth = 1.3; g.beginPath();
      for (const q of st.flow) {
        const x = q.x * bw - 30, y = q.y * bh - 30;
        g.moveTo(x, y); g.lineTo(x - ux * L, y - uy * L);
      }
      g.stroke(); g.globalAlpha = 1;
    }
    // the rocket, big, in the middle
    const len = Math.min(H * 0.72, W * 0.6);
    g.save(); g.translate(W / 2, onRod || landed ? H - 14 : ph === "chute" ? H * 0.86 : H / 2 + len / 2);
    if (landed) {
      g.translate(len / 2, -4); g.rotate(-Math.PI / 2); drawRocket(g, st.shape, len, col);
    } else if (ph === "chute") {
      const rl = len * 0.38;                     // rocket + lines + canopy is about 0.95 len tall
      g.rotate(Math.sin(st.t * 1.4) * 5 * RAD);
      drawRocket(g, st.shape, rl, col);
      g.translate(0, -rl); drawChute(g, len * 0.34, col, clamp((st.t - p.events.deploy) / 1.2, 0.15, 1));
    } else {
      if (onRod) { g.strokeStyle = col.muted; g.lineWidth = 3; g.save(); g.rotate(now.a * RAD); g.beginPath(); g.moveTo(-len * 0.12, 0); g.lineTo(-len * 0.12, -len * 1.2); g.stroke(); g.restore(); }
      g.rotate(now.a * RAD); drawRocket(g, st.shape, len, col);
      if (ph === "boost" || (ph === "rod" && st.t > (p.events.liftoff ?? 0))) {
        g.fillStyle = col.accent; g.beginPath(); g.moveTo(-len * 0.05, 0); g.lineTo(0, len * (0.22 + Math.random() * 0.1)); g.lineTo(len * 0.05, 0); g.fill();
      }
    }
    g.restore();

    // numbers in the corner
    const u = st.units, lines = [];
    const tilt = Math.round(now.a);
    if (!landed && ph !== "chute") {
      lines.push(tilt === 0 ? "Pointing straight up" : `Nose ${Math.abs(tilt)}° ${tilt < 0 ? "into the wind" : "downwind"}`);
      lines.push(`Airspeed ${Math.round(air / MPH_FPS)} mph`);
      if (!onRod && air > 15) {
        const axis = [Math.sin(now.a * RAD), Math.cos(now.a * RAD)], vel = [now.vx - wind, now.vz], vm = Math.hypot(...vel);
        const aoa = Math.acos(clamp((axis[0] * vel[0] + axis[1] * vel[1]) / vm, -1, 1)) / RAD;
        lines.push(`Angle of attack ${aoa < 1 ? aoa.toFixed(1) : Math.round(aoa)}°`);
      }
    } else if (ph === "chute") {
      lines.push(`Falling ${Math.round(Math.abs(now.vz))} ft/s`, st.wind ? `Drifting ${Math.round(Math.abs(now.vx) / MPH_FPS)} mph downwind` : "No drift");
    } else {
      const dx = p.x[p.x.length - 1];
      lines.push(Math.abs(dx) < 15 ? "Landed by the pad" : `Landed ${u.alt(Math.abs(dx))} ${dx < 0 ? "upwind" : "downwind"}`);
    }
    g.font = `600 12px ${col.font}`; g.textAlign = "left"; g.textBaseline = "top";
    const w = Math.max(...lines.map(t => g.measureText(t).width)) + 14;
    g.fillStyle = col.surface; g.globalAlpha = 0.86; g.fillRect(6, 6, w, lines.length * 16 + 8); g.globalAlpha = 1;
    g.fillStyle = col.fg; lines.forEach((t, i) => g.fillText(t, 13, 11 + i * 16));
  }

  // ---------------- words under the pictures ----------------
  function caption(p, ph) {
    const lean = p.angle_deg, w = st.wind;
    switch (ph) {
      case "pad": case "rod":
        return lean ? `On the rod, leaning ${lean}° into the wind. The rod steers it until it's moving fast enough for the fins to work.`
                    : "On the rod, pointing straight up. The rod steers it until it's moving fast enough for the fins to work.";
      case "boost": case "coast":
        return w ? `The side wind pushes hardest on the fins at the back, so the nose turns into the wind (weathercocking). It climbs at a slant, upwind.`
                 : "With no wind the fins keep it straight: it climbs along the line the rod pointed it.";
      case "chute":
        return w ? `The parachute is open. Now the wind carries it downwind at about the wind's speed, ${w} mph.`
                 : "The parachute is open. With no wind it comes straight down.";
      default: {
        const dx = p.x[p.x.length - 1];
        const where = Math.abs(dx) < 15 ? "right by the pad" : `${st.units.alt(Math.abs(dx))} ${dx < 0 ? "upwind" : "downwind"} of the pad`;
        return `Landed ${where}. ` + (w && lean === 0 ? "Try leaning the rod into the wind to land closer." : "");
      }
    }
  }
  const lands = (dw, u) => dw == null ? "—" : Math.abs(dw) < 15 ? "by the pad" : `${u.alt(Math.abs(dw))} ${dw < 0 ? "upwind" : "downwind"}`;

  function renderText() {
    const p = current(), now = sample(p, st.t), ph = phase(p, st.t), u = st.units;
    st.cap.textContent = caption(p, ph);
    const tilt = Math.round(now.a);
    const cells = [["Time", `${now.t.toFixed(1)} s`], ["Height", u.alt(now.z)],
      ["From the pad", Math.abs(now.x) < 3 ? "0" : `${u.alt(Math.abs(now.x))} ${now.x < 0 ? "upwind" : "downwind"}`],
      ["Speed", u.speed(ph === "landed" ? 0 : Math.hypot(now.vx, now.vz))],
      ["Tilt", ph === "chute" || ph === "landed" ? "—" : tilt === 0 ? "vertical" : `${Math.abs(tilt)}° ${tilt < 0 ? "into wind" : "downwind"}`]];
    st.read.replaceChildren(...cells.map(([k, v]) => el("div", "", el("dt", "", k), el("dd", "", v))));
    st.scrub.value = String(Math.round(now.t * 100));
    st.scrub.setAttribute("aria-valuetext", `${now.t.toFixed(1)} seconds`);
  }
  function renderControls() {
    const wp = st.wp, u = st.units;
    const seg = (box, items, on, pick) => box.replaceChildren(...items.map(([v, label]) => {
      const b = el("button", "", label); b.type = "button"; b.setAttribute("aria-pressed", String(v === on));
      b.addEventListener("click", () => pick(v)); return b;
    }));
    seg(st.windSeg, wp.winds.map(w => [w, w === wp.today_mph ? `${w} mph (yours)` : `${w}`]), st.wind, (w) => {
      st.wind = w;
      if (!pathsAt(wp, w).some(p => p.angle_deg === st.angle)) st.angle = suggested(w) ?? 0;
      restart();
    });
    const angles = pathsAt(wp, st.wind).map(p => p.angle_deg);
    seg(st.rodSeg, angles.map(a => [a, a ? `${a}°` : "Vertical"]), st.angle, (a) => { st.angle = a; restart(); });
    // the flights at this wind, side by side
    const best = suggested(st.wind), tb = el("tbody");
    for (const p of pathsAt(wp, st.wind)) {
      const tr = el("tr", p.angle_deg === st.angle ? "pick" : "");
      const name = el("td", "", p.angle_deg ? `${p.angle_deg}°` : "Vertical");
      if (p.angle_deg) name.append(el("span", "wf-long", " into the wind"));
      if (p.angle_deg === best) name.append(el("span", "wf-tag", "suggested"));
      if (p.today && st.lp && !st.lp.auto && p.angle_deg === st.lp.rod_angle_deg) name.append(el("span", "wf-tag mine", "your setting"));
      tr.append(name, el("td", "", u.alt(p.apogee_ft)), el("td", "wf-dur", `${Number(p.duration_s).toFixed(1)} s`), el("td", "", lands(p.downwind_ft, u)));
      tr.tabIndex = 0;
      const go = () => { st.angle = p.angle_deg; restart(); };
      tr.addEventListener("click", go);
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      tb.append(tr);
    }
    const hd = el("tr"); ["Rod", "Apogee", "Duration", "Lands"].forEach(t => hd.append(el("th", t === "Duration" ? "wf-dur" : "", t)));
    st.table.replaceChildren(el("thead", "", hd), tb);
    const here = pathsAt(wp, st.wind), pickP = here.find(p => p.angle_deg === best);
    const closer = pickP && here.some(p => p.angle_deg > best && Math.abs(p.downwind_ft) < Math.abs(pickP.downwind_ft) - 10);
    st.tableNote.textContent = `At ${st.wind} mph${st.wind === wp.today_mph ? " (your launch conditions)" : ""}. ` + (best != null
      ? `Suggested: ${best ? `${best}° into the wind` : "vertical"}, the closest landing for at most ${u.alt(wp.max_loss_ft)} less height than vertical.` +
        (closer ? " More tilt lands closer still, but flies lower." : "") : "") +
      " Tap a row to watch that flight.";
    const p = current();
    st.main.setAttribute("aria-label", `Side view of the flight at ${st.wind} mph wind with the rod ${p.angle_deg ? `${p.angle_deg}° into the wind` : "vertical"}: ` +
      `apogee ${u.alt(p.apogee_ft)}, lands ${lands(p.downwind_ft, u)}, after ${Number(p.duration_s).toFixed(1)} s.`);
    st.scrub.max = String(Math.round(p.t[p.t.length - 1] * 100));
    st.playBtn.textContent = st.playing ? "Pause" : st.t >= p.t[p.t.length - 1] - 0.01 ? "Replay" : "Play";
    st.cmp.checked = st.compare;
    [...st.speedSeg.children].forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === st.speed)));
  }

  // ---------------- the clock ----------------
  function frame(ts) {
    st.raf = 0;
    if (!st || !st.root.isConnected) return;
    const p = current(), end = p.t[p.t.length - 1];
    const dt = st.last ? Math.min(0.05, (ts - st.last) / 1000) : 0;
    st.last = ts;
    let dtFlight = 0;
    if (st.playing) {
      dtFlight = dt * pace(p, st.t) * st.speed;
      st.t = Math.min(end, st.t + dtFlight);
      st.drift += dtFlight * st.wind * MPH_FPS;
      if (st.t >= end) { st.playing = false; renderControls(); }
    }
    draw(dtFlight);
    if (st.playing) st.raf = requestAnimationFrame(frame);
  }
  function draw(dtFlight = 0) {
    st.col = colors();
    drawMain(); drawClose(dtFlight); renderText();
  }
  function play(on) {
    st.playing = on; st.last = 0;
    if (on && !st.raf) st.raf = requestAnimationFrame(frame);
    renderControls();
  }
  function restart() {
    st.t = 0; st.drift = 0;
    renderControls();
    if (reduceMotion()) { st.t = current().t[current().t.length - 1]; st.playing = false; draw(); renderControls(); }
    else play(true);
  }

  // ---------------- building the card ----------------
  function build(host) {
    const root = el("div", "wf");
    const windSeg = el("div", "seg"), rodSeg = el("div", "seg"), speedSeg = el("div", "seg wf-speed");
    windSeg.setAttribute("aria-label", "Wind speed, mph"); rodSeg.setAttribute("aria-label", "Launch rod angle"); speedSeg.setAttribute("aria-label", "Playback speed");
    for (const v of [1, 2, 4]) { const b = el("button", "", `${v}×`); b.type = "button"; b.dataset.v = v; b.addEventListener("click", () => { st.speed = v; renderControls(); }); speedSeg.append(b); }
    const playBtn = el("button", "btn wf-play", "Play"); playBtn.type = "button";
    const cmp = el("input"); cmp.type = "checkbox";
    const bar = el("div", "wf-bar",
      el("div", "wf-grp", el("span", "wf-lbl", "Wind, mph"), windSeg),
      el("div", "wf-grp", el("span", "wf-lbl", "Rod angle"), rodSeg),
      el("div", "wf-grp wf-ctl", playBtn, speedSeg, el("label", "wf-cmp", cmp, " Show every rod angle")));
    const main = el("canvas", "wf-main"); main.setAttribute("role", "img");
    const close = el("canvas", "wf-close"); close.setAttribute("role", "img");
    close.setAttribute("aria-label", "Close-up of the rocket with the air streaming past it");
    const scrub = el("input", "wf-scrub"); scrub.type = "range"; scrub.min = "0"; scrub.step = "1"; scrub.setAttribute("aria-label", "Flight time");
    const cap = el("p", "wf-cap"); cap.setAttribute("aria-live", "polite");
    const read = el("dl", "wf-read");
    const table = el("table", "wf-table"), tableNote = el("p", "note wf-tnote");
    root.append(bar,
      el("div", "wf-stage", el("div", "wf-mainbox", main, scrub), el("div", "wf-closebox", el("span", "wf-lbl", "Close-up: the air around the rocket"), close, cap)),
      read, el("div", "wf-tablebox", table, tableNote));
    host.replaceChildren(root);
    playBtn.addEventListener("click", () => {
      const p = current();
      if (st.playing) play(false);
      else { if (st.t >= p.t[p.t.length - 1] - 0.01) { st.t = 0; st.drift = 0; } play(true); }
    });
    cmp.addEventListener("change", () => { st.compare = cmp.checked; draw(); });
    scrub.addEventListener("input", () => { if (st.playing) play(false); st.t = Number(scrub.value) / 100; draw(); renderControls(); });
    new ResizeObserver(() => { if (st && !st.playing) draw(); }).observe(root);
    new MutationObserver(() => { if (st && !st.playing) draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return { root, windSeg, rodSeg, speedSeg, playBtn, cmp, main, close, scrub, cap, read, table, tableNote };
  }

  // host: element to fill; flight: the design's flight (with wind_paths); comps: the parts; units: { metric, alt(ft), speed(fps) }
  function show(host, flight, comps, units) {
    const wp = flight && flight.wind_paths;
    const card = host.closest(".card") || host;
    if (!wp || !wp.paths || !wp.paths.length) {
      if (st && st.raf) cancelAnimationFrame(st.raf);
      st = null; host.replaceChildren();
      card.hidden = !flight;
      if (flight) host.append(el("p", "note", "Simulate again to see this rocket fly from the rod to the ground in different winds."));
      return;
    }
    card.hidden = false;
    const shape = outline(comps);
    if (st && st.wp === wp && st.root.isConnected) {        // same flight: keep playing, just follow part and unit changes
      st.shape = shape; st.units = units;
      if (!st.playing) draw();
      return;
    }
    if (st && st.raf) cancelAnimationFrame(st.raf);
    const ui = build(host);
    const all = wp.paths;
    const bounds = { x0: Math.min(0, ...all.map(p => Math.min(...p.x))) - 30, x1: Math.max(0, ...all.map(p => Math.max(...p.x))) + 30,
                     z1: Math.max(...all.map(p => Math.max(...p.z))) * 1.08 };
    if (bounds.x1 - bounds.x0 < bounds.z1 * 0.6) { const c = (bounds.x0 + bounds.x1) / 2, h = bounds.z1 * 0.3; bounds.x0 = Math.min(bounds.x0, c - h); bounds.x1 = Math.max(bounds.x1, c + h); }
    let seed = 2027;
    const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);      // mulberry32
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const spread = (n, size) => Array.from({ length: n }, (_, k) => ({ x: ((k % 6) + rnd()) / 6 * size, y: ((Math.floor(k / 6) % 6) + rnd()) / 6 * size }));
    st = { ...ui, wp, lp: flight.launch_plan || null, target: flight.target_apogee_ft || 800, units, shape, bounds,
           wind: wp.today_mph, angle: wp.chosen_deg, t: 0, drift: 0, speed: 1, compare: true, playing: false, raf: 0, last: 0,
           streaks: Array.from({ length: 70 }, () => ({ x: rnd(), y: rnd() })), flow: spread(36, 1) };
    if (!pathsAt(wp, st.wind).some(p => p.angle_deg === st.angle)) st.angle = pathsAt(wp, st.wind)[0].angle_deg;
    renderControls();
    // start when the card scrolls into view (or show the whole flight at once if motion is reduced)
    const begin = () => { if (reduceMotion()) { st.t = current().t[current().t.length - 1]; draw(); renderControls(); } else play(true); };
    draw();
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { io.disconnect(); if (st && st.root === ui.root) begin(); } }, { threshold: 0.35 });
    io.observe(ui.root);
  }

  window.WindFlight = { show, _state: () => st };
})();
