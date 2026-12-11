// Conditions page: fill the form from a free weather forecast (Open-Meteo, no key needed).
// Type the field's town (or use this device's location), pick the launch day and hour, and the
// elevation, wind, humidity and temperature are filled in. Everything stays editable.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const GEO = "https://geocoding-api.open-meteo.com/v1/search";
  const WX = "https://api.open-meteo.com/v1/forecast";
  const status = (t, bad) => { const s = $("wx-status"); s.textContent = t; s.classList.toggle("bad", !!bad); };
  const pad = (n) => String(n).padStart(2, "0");
  const today = new Date();
  $("wx-date").value = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const max = new Date(today.getTime() + 15 * 864e5);
  $("wx-date").min = $("wx-date").value;
  $("wx-date").max = `${max.getFullYear()}-${pad(max.getMonth() + 1)}-${pad(max.getDate())}`;
  try { const last = JSON.parse(localStorage.getItem("athens-wx") || "{}"); if (last.place) $("wx-place").value = last.place; if (last.hour) $("wx-hour").value = last.hour; } catch {}

  const set = (id, v) => { const el = $(id); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`the weather service answered ${r.status}`);
    return r.json();
  }
  async function fill(lat, lon, label) {
    const day = $("wx-date").value, hour = Number($("wx-hour").value);
    status(`Getting the forecast for ${label}…`);
    const q = new URLSearchParams({ latitude: lat.toFixed(4), longitude: lon.toFixed(4), hourly: "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_gusts_10m",
      temperature_unit: "fahrenheit", wind_speed_unit: "mph", timezone: "auto", start_date: day, end_date: day });
    const d = await getJson(`${WX}?${q}`);
    const i = (d.hourly && d.hourly.time || []).findIndex(t => Number(t.slice(11, 13)) === hour);
    if (i < 0) throw new Error("no forecast for that hour");
    const H = d.hourly, ft = Math.round((d.elevation || 0) * 3.28084);
    set("elevation_ft", ft);
    set("wind_mph", Math.round(H.wind_speed_10m[i] * 10) / 10);
    set("humidity_pct", Math.round(H.relative_humidity_2m[i]));
    set("temperature_f", Math.round(H.temperature_2m[i]));
    const gust = H.wind_gusts_10m ? H.wind_gusts_10m[i] : null;
    if ($("gust_mph")) set("gust_mph", gust != null ? Math.round(Math.max(gust, H.wind_speed_10m[i]) * 10) / 10 : "");
    const warn = H.wind_speed_10m[i] > 20 ? " Too windy to launch (over 20 mph)." : gust != null && gust > 20 ? ` Gusts to ${Math.round(gust)} mph: launch between gusts.` : "";
    status(`Filled in for ${label}, ${day} at ${pad(hour)}:00 (forecast, elevation ${ft.toLocaleString()} ft).${warn} Check the numbers, then Save conditions.`, !!warn && H.wind_speed_10m[i] > 20);
  }
  $("wx-go").addEventListener("click", async () => {
    const place = $("wx-place").value.trim();
    if (!place) { status("Type the town or the field's name first, or use this device's location.", true); $("wx-place").focus(); return; }
    try { localStorage.setItem("athens-wx", JSON.stringify({ place, hour: $("wx-hour").value })); } catch {}
    try {
      status(`Looking up ${place}…`);
      const g = await getJson(`${GEO}?${new URLSearchParams({ name: place.split(",")[0], count: "10", language: "en", format: "json" })}`);
      let hits = g.results || [];
      const rest = place.split(",").slice(1).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (rest.length) hits = hits.filter(r => rest.every(w => [r.admin1, r.country, r.country_code].some(x => x && x.toLowerCase().startsWith(w)))).concat(hits);
      if (!hits.length) { status(`Couldn't find “${place}”. Try the nearest town, like “Manassas, Virginia”.`, true); return; }
      const r = hits[0];
      await fill(r.latitude, r.longitude, [r.name, r.admin1, r.country_code].filter(Boolean).join(", "));
    } catch (e) { status(`Couldn't get the forecast: ${e.message}. Type the numbers in instead.`, true); }
  });
  $("wx-place").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("wx-go").click(); } });
  $("wx-here").addEventListener("click", () => {
    if (!navigator.geolocation) { status("This browser can't share its location; type the town instead.", true); return; }
    status("Asking for this device's location…");
    navigator.geolocation.getCurrentPosition(
      (p) => fill(p.coords.latitude, p.coords.longitude, "your location").catch(e => status(`Couldn't get the forecast: ${e.message}.`, true)),
      () => status("Location wasn't shared; type the town instead.", true), { timeout: 10000 });
  });
})();
