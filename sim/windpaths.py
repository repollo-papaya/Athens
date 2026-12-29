"""Wind flights: the whole flight path, from the rod to the ground, at several wind speeds and rod angles.

The app's Fly tab animates these paths ("Wind flight"): the rocket leaves the rod, turns its nose into
the wind (weathercocking: the fins are pushed downwind, so the nose points upwind), coasts, opens its
parachute and drifts back downwind. Flying the same rocket at 0/5/10/15/20 mph and at 0/5/10/15 degrees
into the wind shows how wind moves the flight and how leaning the rod brings the landing back to the pad.

Each path is a side view along the wind, in the app's units:
    t      seconds since ignition
    x      feet downwind of the pad (negative: upwind)
    z      feet above the pad
    a      the rocket's tilt from vertical in degrees, positive leaning downwind, negative leaning into the wind
           (until the parachute opens; after that the rocket hangs under it)
Points are dense during boost (0.04 s), sparser while coasting (0.1 s) and under the parachute (1 s),
plus every flight event. About 115 points a flight.

OpenRocket's orientation: THETA is the elevation of the rocket's axis above the horizon and PHI its
compass azimuth (0 = north), checked against a 10 mph north wind: the nose turns north, into the wind.
"""

from __future__ import annotations

import math

WINDS_MPH = (0, 5, 10, 15, 20)
ANGLES_DEG = (0, 5, 10, 15)
FT_PER_M = 1 / 0.3048

EVENTS = {"LIFTOFF": "liftoff", "LAUNCHROD": "rod", "BURNOUT": "burnout", "APOGEE": "apogee",
          "RECOVERY_DEVICE_DEPLOYMENT": "deploy", "GROUND_HIT": "land"}


def track(orl, sim, launch, branch: int = 0) -> dict:
    """The side-view path of a simulation that has just run."""
    import orlab
    T = orlab.FlightDataType
    keys = [T.TYPE_TIME, T.TYPE_ALTITUDE, T.TYPE_POSITION_X, T.TYPE_POSITION_Y,
            T.TYPE_ORIENTATION_THETA, T.TYPE_ORIENTATION_PHI]
    s = orl.get_timeseries(sim, keys, branch_number=branch)
    events = {}
    for e, times in orl.get_events(sim, branch_number=branch).items():
        name = EVENTS.get(getattr(e, "name", str(e)))
        if name and len(times):
            events[name] = round(float(times[0]), 2)

    t = [float(v) for v in s[T.TYPE_TIME]]
    to = math.radians(launch.wind_from_deg + 180)          # the direction the wind blows toward
    sin_to, cos_to = math.sin(to), math.cos(to)
    burnout = events.get("burnout", 1.0)
    deploy = events.get("deploy", events.get("apogee", t[-1]))
    marks = set(events.values())

    out = {"t": [], "x": [], "z": [], "a": []}
    last, tilt = -1e9, 0.0
    for i, ti in enumerate(t):
        step = 0.04 if ti < burnout + 0.3 else 0.1 if ti < deploy else 1.0
        is_mark = any(abs(ti - m) < 1e-3 for m in marks)
        if not (ti - last >= step - 1e-9 or is_mark or i == len(t) - 1):
            continue
        last = ti
        east, north = float(s[T.TYPE_POSITION_X][i]), float(s[T.TYPE_POSITION_Y][i])
        th, ph = float(s[T.TYPE_ORIENTATION_THETA][i]), float(s[T.TYPE_ORIENTATION_PHI][i])
        if ti <= deploy and th == th and ph == ph:              # NaN-safe; frozen once the parachute is out
            downwind_part = math.cos(th) * (math.sin(ph) * sin_to + math.cos(ph) * cos_to)
            tilt = math.degrees(math.atan2(downwind_part, math.sin(th)))
        out["t"].append(round(ti, 2))
        out["x"].append(round((east * sin_to + north * cos_to) * FT_PER_M, 1))
        out["z"].append(round(max(0.0, float(s[T.TYPE_ALTITUDE][i])) * FT_PER_M, 1))
        out["a"].append(round(tilt, 1))
    out["events"] = events
    return out


def entry(wind_mph: float, angle_deg: float, result: dict, *, today: bool = False) -> dict:
    """One flight for the app: its path and its headline numbers."""
    p = result["predicted"]
    return {"wind_mph": round(float(wind_mph), 1), "angle_deg": round(float(angle_deg), 1), "today": today,
            "apogee_ft": p["apogee_ft"], "duration_s": p["duration_s"], "downwind_ft": p.get("landing_downwind_ft"),
            "max_velocity_fps": p["max_velocity_fps"], "velocity_off_rail_fps": p["velocity_off_rail_fps"],
            **result["path"]}


def best_angle(paths: list[dict], max_loss_ft: float) -> float | None:
    """Of these flights at one wind speed, the angle that lands closest while losing at most max_loss_ft."""
    vertical = next((p for p in paths if p["angle_deg"] == 0), None)
    if vertical is None:
        return None
    ok = [p for p in paths if vertical["apogee_ft"] - p["apogee_ft"] <= max_loss_ft and p["downwind_ft"] is not None]
    return min(ok, key=lambda p: (round(abs(p["downwind_ft"]) / 10), p["angle_deg"]))["angle_deg"] if ok else 0.0


def grid(fly, today_mph: float, today: dict, chosen_deg: float, max_loss_ft: float,
         winds=WINDS_MPH, angles=ANGLES_DEG, pmap=map) -> dict:
    """fly(wind_mph, angle_deg) -> run_with result with a "path".

    `today` maps angle -> result already flown at today's wind (the rod sweep and the main prediction),
    so those are not flown twice. Other winds are flown at each angle in `angles`; `pmap` may fly them
    in parallel.
    """
    todo = [(today_mph, float(a), True) for a in sorted(set(angles) | {round(chosen_deg, 1)}) if a not in today]
    todo += [(float(w), float(a), False) for w in winds if abs(w - today_mph) >= 0.5 for a in angles]
    flown = dict(zip(todo, pmap(lambda job: fly(job[0], job[1]), todo)))
    paths = [entry(today_mph, a, today[a] if a in today else flown[(today_mph, float(a), True)], today=True)
             for a in sorted(set(angles) | {round(chosen_deg, 1)})]
    paths += [entry(w, a, flown[(w, a, t)]) for (w, a, t) in todo if not t]
    speeds = sorted({p["wind_mph"] for p in paths})
    best = {}
    for w in speeds:
        at = [p for p in paths if p["wind_mph"] == w and p["angle_deg"] in angles]
        best[f"{w:g}"] = best_angle(at, max_loss_ft)
    return {"version": 1, "today_mph": round(float(today_mph), 1), "chosen_deg": round(float(chosen_deg), 1),
            "winds": speeds, "angles": list(angles), "best": best, "max_loss_ft": max_loss_ft, "paths": paths}
