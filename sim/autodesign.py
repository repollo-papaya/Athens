"""Design rockets automatically for the ARC goals, with OpenRocket in the loop.

Every design is a part list in the builder's format (app/builder.js, sim/build.py), made from the
team's parts: the ARC foam nose cone, a BT-80 payload tube with two eggs in protectors and an
altimeter bay, the BT-80 to BT-70 transition, and a BT-70 booster tube with the motor mount,
centering rings, shock cord, parachute and fins.

How it searches
  All designs in one run use ONE motor: the one asked for, or the best one found (step 3).

  1. Screen: every approved motor flies once in a baseline rocket; motors that can't reach the
     target, or would need the rocket to go over the mass limit, are dropped.
  2. Shape: for the most promising motors, every fin shape (swept, clipped delta, rectangular,
     elliptical, four fins) and tube layout is tried: short, standard and long BT-80 over BT-70.
     (Layouts with a second BT-80 at the bottom break rule 4.3 and are off: ALLOW_SECOND_T80.)
     Every fin has a through-the-wall tab between the centering rings; the rail buttons all reach the
     rail (a standoff rail guide on a BT-70 booster).
     Each variant's fins are sized for the same stability, it flies in calm air and in 10 mph wind,
     and the steadiest variants that fit under the mass limit go on to tuning.
  3. Motor: each finalist motor's steadiest variant is tuned (nose ballast sets apogee, parachute
     size sets duration, the ejection delay is the available one nearest the optimum; a few
     OpenRocket flights per design, secant steps) and checked in wind; the motor with the best
     robust score is kept. With a chosen motor, this step is skipped.
  4. More designs with that motor from its next steadiest variants, then rank by "robust score (single flight +
     wind penalty)": the ARC score of one flight plus a quarter of how much apogee moves between 0 and
     10 mph of wind (what a forecast off by 2.5 mph would cost); then mass margin under the limit.

    python sim/autodesign.py                      # El Paso standard day, 800 ft, about 4 minutes
    python sim/autodesign.py --target-ft 775 --budget-s 120 --json out.json
    python sim/autodesign.py --motor 'F63R|Aerotech'                         # every design with this motor
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

ROOT = Path(__file__).resolve().parent.parent
MOTOR_MENU = ROOT / "data" / "motor_menu.json"
TEAM_DESIGN = ROOT / "designs" / "ederance-29mm.json"

MASS_LIMIT_G = 650.0
EGG_MARGIN_G = 8.0           # rule 4.4: eggs are 55-63 g each, so two are at most 2 x (63 - 59) = 8 g over a 59 g average
LENGTH_MIN_MM = 650.0
T80_MIN_MM = 304.8           # 12 in
DURATION_WINDOW = (37.0, 40.0)
DURATION_GOAL = 38.5
FIN_THICKNESS_MM = 1.6       # 1/16 in balsa, the team's fin stock
WEAK_MARGIN_FT = 25.0        # a rocket up to this far short of the target with no ballast is kept; its score shows the cost
WIND_WEIGHT = 0.25           # ranking: score + this × (apogee change from 0 to 10 mph wind)
STABILITY_GOAL = 1.3         # fins are sized for this with no ballast; ballast only adds to it
BT80 = (33.02, 0.53)         # outer radius, wall (mm)
BT70 = (28.16, 0.47)
DENSITY = {"Paper (spiral tube)": 0.9, "Cardboard": 0.68, "Birch plywood": 0.63, "Balsa": 0.13}   # g/cm³, as app/builder.js
CLOTH_NYLON = 67.0           # g/m²

r1 = lambda v: round(v * 10) / 10

# Fin planforms the search tries. Chords and sweep are fixed; the span is sized for STABILITY_GOAL.
FIN_SHAPES = {
    "swept":      {"label": "Swept trapezoid", "type": "TrapezoidFinSet", "count": 3, "root": 90.0, "tip": 40.0, "sweep": 45.0},
    "delta":      {"label": "Clipped delta", "type": "TrapezoidFinSet", "count": 3, "root": 100.0, "tip": 25.0, "sweep": 75.0},
    "square":     {"label": "Rectangular", "type": "TrapezoidFinSet", "count": 3, "root": 70.0, "tip": 70.0, "sweep": 0.0},
    "elliptical": {"label": "Elliptical", "type": "EllipticalFinSet", "count": 3, "root": 90.0, "tip": 0.0, "sweep": 0.0},
    "four":       {"label": "Four swept", "type": "TrapezoidFinSet", "count": 4, "root": 80.0, "tip": 35.0, "sweep": 40.0},
}
# Tube layouts. "big_top": nose, BT-80 payload, BT-80 to BT-70 transition, BT-70 booster (the team's rocket).
# "coke": the same nose and BT-80 payload, then 80 to 70, a BT-70 waist, 70 to 80 and a BT-80 booster, so the
# bottom tube is the big one. Eggs stay in the BT-80 payload in both (their protectors don't fit a BT-70).
# ARC 2027 rule 4.3: every tube section other than the main 66 mm one must be at least 9 mm different from it. The
# "coke" layouts have two 66 mm sections, so they are illegal and left out unless this is turned on.
ALLOW_SECOND_T80 = False
TUBE_LAYOUTS = {
    "standard":     {"label": "Standard tubes", "order": "big_top", "bt80_mm": 330.0, "booster_extra_mm": 0.0},
    "short":        {"label": "Short payload tube", "order": "big_top", "bt80_mm": 310.0, "booster_extra_mm": 0.0},
    "long_payload": {"label": "Long payload tube", "order": "big_top", "bt80_mm": 400.0, "booster_extra_mm": 0.0},
    "long_booster": {"label": "Long booster tube", "order": "big_top", "bt80_mm": 330.0, "booster_extra_mm": 80.0},
}
SECOND_T80_LAYOUTS = {
    "coke_short":   {"label": "BT-80 bottom, short BT-70 waist", "order": "coke", "bt80_mm": 310.0, "waist_mm": 60.0, "booster_extra_mm": 0.0},
    "coke_long":    {"label": "BT-80 bottom, long BT-70 waist", "order": "coke", "bt80_mm": 330.0, "waist_mm": 150.0, "booster_extra_mm": 0.0},
}
ORDER_LABEL = {"big_top": "Big tube on top: BT-80 over BT-70"}
if ALLOW_SECOND_T80:
    TUBE_LAYOUTS |= SECOND_T80_LAYOUTS
    ORDER_LABEL["coke"] = "Big tube on the bottom: BT-80, BT-70 waist, BT-80 booster"
STANDOFF_MM = BT80[0] - BT70[0]     # Apogee 13529 conformal standoff rail guide: on a BT-70 it reaches the rail like a button on BT-80
STANDOFF_GUIDE = {"type": "RailButton", "name": "Standoff rail guide (Apogee 13529)", "outer_diameter_mm": 9.7, "inner_diameter_mm": 8.0,
                  "height_mm": round(9.7 + STANDOFF_MM, 2), "base_height_mm": round(2 + STANDOFF_MM, 2), "flange_height_mm": 2.0, "screw_height_mm": 0.0,
                  "standoff_mm": round(STANDOFF_MM, 2), "length_mm": 0, "mass_g": 3.4, "weighed": True, "material": "Cast urethane resin", "finish_key": "NORMAL"}


# ---------------------------------------------------------------------------
# Part list (same formulas as app/builder.js so the app shows the same weights)
# ---------------------------------------------------------------------------

def _shell(L, ro, ri, dens):
    return r1(dens * math.pi * max(0.0, ro * ro - ri * ri) * L / 1000)


def _fins_mass(root, tip, span, thick, n, dens):
    return r1(dens * (root + tip) / 2 * span * thick * n / 1000)


def _chute_mass(dia_mm, lines=6, line_len=457):
    return r1(math.pi * (dia_mm / 2000) ** 2 * CLOTH_NYLON + lines * line_len / 1000 * 1.5)


def tab_spot(root, mount_len, rings, tube_ri, mount_ro):
    """Through-the-wall tab for fins whose root trailing edge is flush with the booster's aft end: the longest
    stretch of root over the motor mount with no centering ring in the way (as app/builder.js tabSpot).
    rings: (aft face, fore face) of each ring, in mm forward of the aft end. Returns height, length and the
    offset from the root leading edge, or None."""
    height = r1(tube_ri - mount_ro)
    lo, hi = 0.0, min(root, mount_len)
    if height < 1 or hi - lo < 10:
        return None
    blocks = sorted((a - 0.5, b + 0.5) for a, b in rings if b + 0.5 > lo and a - 0.5 < hi)
    best, at = None, lo
    for a, b in blocks + [(hi, hi)]:
        if a - at > (best[1] - best[0] if best else 0):
            best = (at, a)
        at = max(at, b)
    if not best or best[1] - best[0] < 10:
        return None
    return {"height": height, "length": r1(best[1] - best[0]), "offset": r1(root - best[1])}


def _fin_part(f, parent, tab):
    common = {"id": "fins", "parent": parent, "fin_count": f["count"], "root_chord_mm": f["root"], "span_mm": f["span"], "thickness_mm": f["thick"],
              "cross_section_key": "ROUNDED", "material": "Balsa", "weighed": False, "finish_key": "NORMAL", "axial_method": "BOTTOM", "axial_offset_mm": 0}
    tab_mass = 0.0
    if tab:
        common |= {"tab_height_mm": tab["height"], "tab_length_mm": tab["length"], "tab_offset_method": "TOP", "tab_offset_mm": tab["offset"]}
        tab_mass = DENSITY["Balsa"] * tab["height"] * tab["length"] * f["thick"] * f["count"] / 1000
    label = FIN_SHAPES.get(f.get("shape"), {}).get("label", "Trapezoid")
    if f.get("type") == "EllipticalFinSet":
        area = math.pi / 4 * f["root"] * f["span"]
        return {**common, "type": "EllipticalFinSet", "name": f"Balsa fins, {label.lower()}", "length_mm": f["root"],
                "mass_g": r1(DENSITY["Balsa"] * area * f["thick"] * f["count"] / 1000 + tab_mass)}
    return {**common, "type": "TrapezoidFinSet", "name": f"Balsa fins, {label.lower()}", "tip_chord_mm": f["tip"], "sweep_mm": f["sweep"],
            "length_mm": max(f["root"], f["sweep"] + f["tip"]),
            "mass_g": r1(_fins_mass(f["root"], f["tip"], f["span"], f["thick"], f["count"], DENSITY["Balsa"]) + tab_mass)}


def _flip(c):
    """A transition turned end for end (BT-70 to BT-80), as RB.flip in app/builder.js."""
    c = dict(c)
    for a, b in [("fore_radius_mm", "aft_radius_mm")] + [(f"fore_shoulder_{k}", f"aft_shoulder_{k}") for k in ("length_mm", "radius_mm", "thickness_mm", "capped")]:
        c[a], c[b] = c.get(b), c.get(a)
    c["flipped"] = True
    return {k: v for k, v in c.items() if v is not None}


def make_spec(team: dict, d: dict) -> dict:
    """A complete rocket from design choices d (motor entry, tube lengths, fins, chute, ballast, payload)."""
    m = d["motor"]
    tc = {c["id"]: c for c in team["components"]}
    take = lambda i, **kw: {k: v for k, v in {**tc[i], **kw}.items()
                            if k not in ("x_mm", "cg_x_mm", "offset_in_parent_mm", "calculated_mass_g", "depth", "movable", "internal", "label")}
    coke = d.get("order") == "coke"
    L1, LB = d["bt80_mm"], d["booster_mm"]
    ri1 = BT80[0] - BT80[1]
    boost = BT80 if coke else BT70                      # the booster tube: motor mount, rings, fins, chute
    bid = "bt80b" if coke else "bt70"
    rib = boost[0] - boost[1]
    mount_ri = m["diameter_mm"] / 2 + 0.05
    mount_ro = mount_ri + 0.8
    mount_len = max(70.0, m["length_mm"] + 10)
    f = d["fins"]
    rail_angle = 180.0 if f["count"] % 2 else 45.0     # between two fins
    tube = lambda i, name, L, od, top_level=True: {"id": i, "parent": None, "type": "BodyTube", "name": name, "length_mm": L, "outer_radius_mm": od[0],
                                                   "thickness_mm": od[1], "material": "Paper (spiral tube)", "weighed": False, "finish_key": "NORMAL",
                                                   "axial_method": "AFTER", "axial_offset_mm": 0, "mass_g": _shell(L, od[0], od[0] - od[1], DENSITY["Paper (spiral tube)"])}
    comps = [
        take(0, id="nose", parent=None, name="66 mm ARC foam nose cone", weighed=True),
        {"id": "ballast", "parent": "nose", "type": "MassComponent", "name": "Nose ballast", "mass_g": r1(d["ballast_g"]), "length_mm": 20,
         "radius_mm": 20, "weighed": True, "axial_method": "TOP", "axial_offset_mm": round(tc[0]["length_mm"] * 0.55, 1)},
        tube("bt80", "BT-80 payload tube" if coke else "BT-80 body tube", L1, BT80),
    ]
    at = 30.0
    for k in (1, 2):
        comps.append({"id": f"egg{k}", "parent": "bt80", "type": "MassComponent", "name": f"Large egg {k} in protector", "mass_g": d["egg_g"] + d["protector_g"],
                      "length_mm": 76, "radius_mm": 32, "weighed": True, "axial_method": "TOP", "axial_offset_mm": at})
        at += 80
    bay_ri = ri1 - 0.8
    comps += [
        {"id": "bay", "parent": "bt80", "type": "TubeCoupler", "name": "Altimeter bay", "length_mm": 101.6, "outer_radius_mm": ri1, "inner_radius_mm": bay_ri,
         "material": "Cardboard", "weighed": False, "axial_method": "TOP", "axial_offset_mm": at, "mass_g": _shell(101.6, ri1, bay_ri, DENSITY["Cardboard"])},
        {"id": "bay_front", "parent": "bay", "type": "Bulkhead", "name": "Bay bulkhead (front)", "length_mm": 6.4, "outer_radius_mm": bay_ri,
         "material": "Birch plywood", "weighed": False, "axial_method": "TOP", "axial_offset_mm": 0, "mass_g": _shell(6.4, bay_ri, 0, DENSITY["Birch plywood"])},
        {"id": "altimeter", "parent": "bay", "type": "MassComponent", "name": "Altimeter (Jolly Logic AltimeterOne)", "mass_g": d["altimeter_g"], "length_mm": 40,
         "radius_mm": 12.5, "weighed": True, "axial_method": "MIDDLE", "axial_offset_mm": 0},
        {"id": "bay_back", "parent": "bay", "type": "Bulkhead", "name": "Bay bulkhead (back)", "length_mm": 6.4, "outer_radius_mm": bay_ri,
         "material": "Birch plywood", "weighed": False, "axial_method": "BOTTOM", "axial_offset_mm": 0, "mass_g": _shell(6.4, bay_ri, 0, DENSITY["Birch plywood"])},
        take(7, id="rail1", parent="bt80", name="1010 rail button", axial_method="MIDDLE", axial_offset_mm=0, weighed=True, angle_deg=rail_angle),
        take(11, id="transition", parent=None, name="Transition, BT-80 to BT-70", weighed=True, auto_radius=False),
    ]
    if coke:
        comps += [tube("bt70", "BT-70 waist tube", d["waist_mm"], BT70),
                  _flip(take(11, id="transition2", parent=None, name="Transition, BT-70 to BT-80", weighed=True, auto_radius=False))]
    comps += [
        tube(bid, "BT-80 booster tube" if coke else "BT-70 body tube", LB, boost),
        {"id": "cord", "parent": bid, "type": "ShockCord", "name": "Shock cord", "mass_g": 8, "length_mm": 40, "radius_mm": 12, "cord_length_mm": 1000,
         "weighed": True, "axial_method": "TOP", "axial_offset_mm": 0},
        {"id": "chute", "parent": bid, "type": "Parachute", "name": f"Parachute, {d['chute_mm'] / 25.4:.1f} in nylon", "canopy_diameter_mm": r1(d["chute_mm"]),
         "cd": 0.8, "line_count": 6, "line_length_mm": 457, "length_mm": 30, "radius_mm": 15, "material": "Ripstop nylon", "weighed": False,
         "axial_method": "TOP", "axial_offset_mm": 45, "mass_g": _chute_mass(d["chute_mm"])},
        {"id": "mount", "parent": bid, "type": "InnerTube", "name": f"{m['diameter_mm']:.0f} mm motor mount", "length_mm": mount_len,
         "outer_radius_mm": round(mount_ro, 2), "inner_radius_mm": round(mount_ri, 2), "motor_mount": True, "motor_overhang_mm": 0, "material": "Cardboard",
         "weighed": False, "axial_method": "BOTTOM", "axial_offset_mm": 0, "mass_g": _shell(mount_len, mount_ro, mount_ri, DENSITY["Cardboard"])},
    ]
    rings = []
    for k, off in ((1, -8.0), (2, -(mount_len - 12))):
        comps.append({"id": f"ring{k}", "parent": bid, "type": "CenteringRing", "name": f"Centering ring {k}", "length_mm": 3,
                      "outer_radius_mm": rib, "inner_radius_mm": round(mount_ro, 2), "material": "Birch plywood", "weighed": False,
                      "axial_method": "BOTTOM", "axial_offset_mm": off, "mass_g": _shell(3, rib, mount_ro, DENSITY["Birch plywood"])})
        rings.append((-off, -off + 3))
    comps.append(_fin_part(f, bid, tab_spot(f["root"], mount_len, rings, rib, mount_ro)))
    # Aft rail button near the fins, on the same line as the front one. On a BT-80 booster it's a plain button;
    # on a BT-70 booster it's the standoff guide, which reaches the rail the BT-80 rests on.
    aft = {"id": "rail2", "parent": bid, "axial_method": "BOTTOM", "axial_offset_mm": -60, "angle_deg": rail_angle}
    comps.append(take(8, **aft, name="1010 rail button", weighed=True) if coke else {**STANDOFF_GUIDE, **aft})
    return {"components": comps, "motor_key": m["key"], "delay_s": d["delay_s"]}


# ---------------------------------------------------------------------------
# OpenRocket evaluation
# ---------------------------------------------------------------------------

class Evaluator:
    def __init__(self, orl, launch, calibration, target_ft):
        from openrocket import calibration_for, find_motor, thrust_scale_listener
        from build import TEMPLATE
        self.orl, self.launch, self.target = orl, launch, target_ft
        self.cal = calibration_for(calibration, TEMPLATE.name)
        self.motors = {}
        self._find, self._listener = find_motor, thrust_scale_listener
        self.flights = 0

    def motor(self, entry):
        if entry["key"] not in self.motors:
            m = self._find(entry["designation"], entry["manufacturer"], entry["total_impulse_ns"], entry["diameter_mm"])
            self.motors[entry["key"]] = (m, self._listener(entry["total_impulse_ns"] / float(m.getTotalImpulseEstimate())) if m else None)
        return self.motors[entry["key"]]

    def _doc(self, spec, entry):
        from build import TEMPLATE, build_rocket, set_motor
        doc = self.orl.load_doc(str(TEMPLATE))
        build_rocket(doc.getRocket(), spec)
        set_motor(doc.getRocket(), self.motor(entry)[0], spec["delay_s"])
        return doc

    def static(self, spec, entry) -> dict:
        """Mass, CG, CP, stability and length, without flying."""
        from design import export
        return export(self.orl, self._doc(spec, entry))["summary"]

    def fly(self, spec, entry, wind_mph=None) -> dict:
        from build import TEMPLATE
        from dataclasses import replace
        from simulate import run_with
        launch = self.launch if wind_mph is None else replace(self.launch, wind_mph=wind_mph)
        r = run_with(self.orl, TEMPLATE, launch, calibration=self.cal, target_apogee_ft=self.target, doc=self._doc(spec, entry),
                     listeners=[self.motor(entry)[1]])
        self.flights += 1
        return r["predicted"] | {"score": r["score"]["total"]}


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------

def candidate_motors(menu, max_impulse=80.0):
    return [m for m in menu if m.get("simulatable") and m.get("launch_mass_g") and 30 <= m["total_impulse_ns"] <= max_impulse
            and m["delays_s"] and m["diameter_mm"] in (24.0, 29.0)]


def nearest_delay(entry, want):
    ok = [d for d in entry["delays_s"] if d > 0] or entry["delays_s"]
    return min(ok, key=lambda d: abs(d - want))


def base_choices(entry, payload, shape="swept", layout="standard"):
    mount_len = max(70.0, entry["length_mm"] + 10)
    booster = max(254.0, round(mount_len + 120, 0))   # room for shock cord, chute and the mount
    fs, tl = FIN_SHAPES[shape], TUBE_LAYOUTS[layout]
    return {"motor": entry, "order": tl["order"], "bt80_mm": max(T80_MIN_MM + 5, tl["bt80_mm"]), "booster_mm": booster + tl["booster_extra_mm"],
            "waist_mm": tl.get("waist_mm", 0.0),
            "fins": {"shape": shape, "type": fs["type"], "count": fs["count"], "root": fs["root"], "tip": fs["tip"], "span": 50.0,
                     "sweep": fs["sweep"], "thick": FIN_THICKNESS_MM},
            "shape": shape, "layout": layout,
            "chute_mm": 457.2, "ballast_g": 0.0, "delay_s": nearest_delay(entry, 6), **payload}


def variant_label(d):
    return f"{FIN_SHAPES[d['shape']]['label']} fins, {TUBE_LAYOUTS[d['layout']]['label'].lower()}"


def size_airframe(ev, team, d, stability_goal=STABILITY_GOAL):
    """Shortest legal airframe, then the smallest fins that give stability_goal (calibers) with no ballast."""
    d = json.loads(json.dumps(d))
    s = ev.static(make_spec(team, d), d["motor"])
    if s["airframe_length_mm"] < LENGTH_MIN_MM:
        d["bt80_mm"] += LENGTH_MIN_MM - s["airframe_length_mm"] + 5
    lo, hi = 25.0, 110.0
    for _ in range(7):   # bisection on span
        mid = (lo + hi) / 2
        d["fins"]["span"] = round(mid, 1)
        s = ev.static(make_spec(team, d), d["motor"])
        if s["stability_cal"] >= stability_goal:
            hi = mid
        else:
            lo = mid
    d["fins"]["span"] = round(hi, 1)
    return d, ev.static(make_spec(team, d), d["motor"])


def tune(ev, team, d, max_flights=7):
    """Nose ballast for apogee, parachute for duration, delay nearest the optimum.

    Returns (design, its own flight, None), or a reason in the third place when the design can't be used.
    """
    d = json.loads(json.dumps(d))
    T = ev.target
    s = ev.static(make_spec(team, d), d["motor"])
    headroom = MASS_LIMIT_G - EGG_MARGIN_G - s["mass_with_motor_g"]
    slope = -1.1                                       # ft per gram, refined from the flights
    last = None

    def check(d, p):
        """(apogee error, short with no ballast left to take out, duration inside the window, best available delay)"""
        err = p["apogee_ft"] - T
        return (err, err < -3 and d["ballast_g"] <= 0.5, DURATION_WINDOW[0] + 0.3 <= p["duration_s"] <= DURATION_WINDOW[1] - 0.3,
                nearest_delay(d["motor"], p["optimum_delay_s"]))

    for i in range(max_flights):
        p = ev.fly(make_spec(team, d), d["motor"])
        if last is not None and abs(d["ballast_g"] - last[0]) > 0.5:
            slope = min(-0.2, (p["apogee_ft"] - last[1]) / (d["ballast_g"] - last[0]))
        last = (d["ballast_g"], p["apogee_ft"])
        err, weak, dur_ok, new_delay = check(d, p)
        if weak and err < -WEAK_MARGIN_FT:
            return d, p, f"too weak: {p['apogee_ft']:.0f} ft with no ballast"
        descent = p["duration_s"] - p["time_to_apogee_s"]
        if (abs(err) <= 4 or weak) and dur_ok and new_delay == d["delay_s"]:
            return d, p, None
        want = 0.0 if weak else d["ballast_g"] - err / slope
        if want > d["ballast_g"] + headroom:
            return d, p, f"too strong: needs {want:.0f} g of ballast, over the mass limit"
        d["ballast_g"] = max(0.0, r1(want))
        headroom = MASS_LIMIT_G - EGG_MARGIN_G - (s["mass_with_motor_g"] + d["ballast_g"])
        if not dur_ok and descent > 1:
            goal = DURATION_GOAL - p["time_to_apogee_s"]
            d["chute_mm"] = r1(min(1500, max(200, d["chute_mm"] * goal / descent)))   # descent time grows with canopy diameter
        d["delay_s"] = new_delay
    # Out of flights, and the loop changed the design after its last one: fly what is being returned.
    p = ev.fly(make_spec(team, d), d["motor"])
    err, weak, dur_ok, new_delay = check(d, p)
    if (abs(err) <= 4 or (weak and err >= -WEAK_MARGIN_FT)) and dur_ok and new_delay == d["delay_s"]:
        return d, p, None
    return d, p, (f"did not converge in {max_flights + 1} flights: {p['apogee_ft']:.0f} ft, {p['duration_s']:.1f} s, "
                  f"{d['delay_s']:g} s delay (best is {p['optimum_delay_s']:.1f} s)")


def keep_best(ranked, best_of, keep):
    """The first `keep` of ranked (best first), making room for the best of every tube order.

    A missing order takes the place of the worst design that is not itself the best of an order, so two
    missing orders never overwrite each other. With fewer places than orders, the list grows to fit them.
    """
    must = [r for r in best_of.values() if r]
    kept = ranked[:keep]
    for r in must:
        if any(r is k for k in kept):
            continue
        spare = next((i for i in range(len(kept) - 1, -1, -1) if not any(kept[i] is m for m in must)), None)
        if spare is None:
            kept.append(r)
        else:
            kept[spare] = r
    return kept


def run(orl, launch, calibration, *, target_ft=800.0, budget_s=240.0, payload=None, progress=print, keep=5, motor_key=None,
        stability_goal=STABILITY_GOAL):
    """Search; returns ranked designs (best first), all with ONE motor: motor_key, or the best one found.

    stability_goal: the fins are sized for this many calibers at rest, with no ballast.
    """
    team = json.loads(TEAM_DESIGN.read_text())
    menu = json.loads(MOTOR_MENU.read_text())["motors"]
    payload = payload or {"egg_g": 59.0, "protector_g": 15.0, "altimeter_g": 7.0}
    ev = Evaluator(orl, launch, calibration, target_ft)
    t0 = time.time()
    left = lambda: budget_s - (time.time() - t0)
    fixed = bool(motor_key)
    name_of = lambda e: f"{e['manufacturer']} {e['designation']}"

    if fixed:
        motors = [m for m in menu if m["key"] == motor_key]
        if not motors:
            raise ValueError(f"motor {motor_key} is not in the motor list")
        if not motors[0].get("simulatable"):
            raise ValueError(f"{name_of(motors[0])} has no thrust curve, so it can't be simulated")
        if motors[0]["total_impulse_ns"] > 80:
            raise ValueError(f"{name_of(motors[0])} is over the ARC limit of 80 N·s")
    else:
        motors = candidate_motors(menu)

    # 1. screen: one flight per motor with a baseline rocket
    screened = []
    progress(f"Checking {name_of(motors[0])}" if fixed else f"Screening {len(motors)} approved motors")
    for e in motors:
        if ev.motor(e)[0] is None:
            continue
        d = base_choices(e, payload)
        d["fins"]["span"] = 60.0                         # fins sized later, only for the motors that pass
        s = ev.static(make_spec(team, d), e)
        if s["airframe_length_mm"] < LENGTH_MIN_MM:
            d["bt80_mm"] += LENGTH_MIN_MM - s["airframe_length_mm"] + 5
        p = ev.fly(make_spec(team, d), e)
        headroom = MASS_LIMIT_G - EGG_MARGIN_G - s["mass_with_motor_g"]
        need = (p["apogee_ft"] - target_ft) / 1.1         # grams of ballast, roughly
        ok = p["apogee_ft"] >= target_ft - WEAK_MARGIN_FT and need <= headroom
        screened.append({"entry": e, "d": d, "static": s, "apogee": p["apogee_ft"], "need_g": need, "headroom_g": headroom, "ok": ok})
        if left() < budget_s * 0.55:
            break
    screened_out = [{"motor": name_of(x["entry"]), "apogee_ft": round(x["apogee"]), "ok": x["ok"]} for x in screened]
    good = sorted([x for x in screened if x["ok"]], key=lambda x: x["need_g"])   # least ballast needed first: least wasted impulse
    if fixed and not good:
        x = screened[0] if screened else None
        why = ("OpenRocket couldn't find this motor" if not x else
               f"it only reaches {x['apogee']:.0f} ft in the lightest rocket" if x["apogee"] < target_ft - WEAK_MARGIN_FT else
               f"it needs about {x['need_g']:.0f} g of ballast to come down to {target_ft:.0f} ft, which puts the rocket over {MASS_LIMIT_G:.0f} g")
        progress("Done: no design")
        return {"target_apogee_ft": target_ft, "flights": ev.flights, "seconds": round(time.time() - t0, 1), "designs": [], "screened": screened_out,
                "message": f"{name_of(motors[0])} can't make an ARC rocket for {target_ft:.0f} ft: {why}. Pick another motor or Best motor.",
                "assumptions": []}
    if not fixed:
        progress(f"{len(good)} of {len(screened)} motors can reach {target_ft:.0f} ft under {MASS_LIMIT_G:.0f} g")
    for x in good:                                       # size the fins for the starting design of each
        if left() < budget_s * 0.45 and any("sized" in y for y in good):
            good = [y for y in good if "sized" in y]
            break
        x["d"], x["static"] = size_airframe(ev, team, x["d"], stability_goal)
        x["headroom_g"] = MASS_LIMIT_G - EGG_MARGIN_G - x["static"]["mass_with_motor_g"]
        x["sized"] = True

    # 2. shape: for the best motors (or the chosen one), try every fin shape and tube layout. Each
    #    variant is sized for the same stability, then flown in calm air and in 10 mph wind with no
    #    ballast; the steadiest variants that still fit under the mass limit go on to tuning.
    top = good[:1] if fixed else good[:6]
    variants = [(s_, l_) for s_ in FIN_SHAPES for l_ in TUBE_LAYOUTS if (s_, l_) != ("swept", "standard")]
    # any big-tube-on-the-bottom layouts first (so the two tube orders always get compared), then one change at a time, then both
    variants.sort(key=lambda v: (TUBE_LAYOUTS[v[1]]["order"] != "coke" or v[0] != "swept", (v[1] != "standard") + (v[0] != "swept")))

    def wind_spread(d, e):
        calm = ev.fly(make_spec(team, d), e, wind_mph=0.0)["apogee_ft"]
        return calm, abs(calm - ev.fly(make_spec(team, d), e, wind_mph=10.0)["apogee_ft"])

    for x in top:
        calm, spread = wind_spread(x["d"], x["entry"])
        x["options"] = [{"d": x["d"], "spread": spread, "headroom": x["headroom_g"] - max(0.0, (calm - target_ft) / 1.1)}]
    failed = {}                                          # (motor, tube order) -> first variant that didn't work, and why
    stop_shape = 0.3 if fixed else 0.4
    progress(f"Trying {len(FIN_SHAPES)} fin shapes and {len(TUBE_LAYOUTS)} tube layouts" + ("" if fixed else f" on {len(top)} motors"))
    tried = 0
    for v in variants:
        for x in top:
            if left() < budget_s * stop_shape:
                break
            e = x["entry"]
            d, s = size_airframe(ev, team, base_choices(e, payload, *v), stability_goal)
            headroom = MASS_LIMIT_G - EGG_MARGIN_G - s["mass_with_motor_g"]
            calm, spread = wind_spread(d, e)
            tried += 1
            need = (calm - target_ft) / 1.1
            if calm < target_ft - WEAK_MARGIN_FT or need > headroom:
                failed.setdefault((e["key"], d["order"]), {"name": f"{e['designation']} {e['manufacturer']}, {variant_label(d)}", "mass_g": s["mass_with_motor_g"],
                                                           "why": f"too weak: {calm:.0f} ft with no ballast" if calm < target_ft - WEAK_MARGIN_FT
                                                           else f"too strong: needs {need:.0f} g of ballast, over the mass limit"})
                continue
            x["options"].append({"d": d, "spread": spread, "headroom": headroom - max(0.0, need)})
    progress(f"Tried {tried} shape and tube variants")
    for x in top:
        x["options"].sort(key=lambda o: (round(o["spread"]), -o["headroom"]))   # steadiest in wind first, then lightest

    def robust(r):
        """Robust score (single flight + wind penalty), not an average over launch days: the score plus what a forecast off by 2.5 mph would cost (a quarter of the 0-10 mph apogee spread)."""
        spread = r.get("wind_spread_ft")
        return r["predicted"]["score"] + WIND_WEIGHT * (40.0 if spread is None else spread)

    def finish(x, o):
        """Tune one variant and check it in wind; None if it can't be tuned."""
        e = x["entry"]
        progress(f"Tuning {name_of(e)}: {variant_label(o['d']).lower()}")
        d, p, why = tune(ev, team, o["d"])
        if why:
            failed.setdefault((e["key"], d["order"]), {"name": f"{e['designation']} {e['manufacturer']}, {variant_label(d)}", "why": why,
                                            "mass_g": ev.static(make_spec(team, d), e)["mass_with_motor_g"]})
            return None
        spec = make_spec(team, d)
        r = {"name": f"{e['designation']} {e['manufacturer']}, {variant_label(d)}, {d['ballast_g']:.0f} g ballast, {d['chute_mm'] / 25.4:.1f} in chute",
             "d": d, "spec": spec, "static": ev.static(spec, e), "predicted": p, "wind_spread_ft": None}
        if left() > 4:
            hi = ev.fly(spec, e, wind_mph=10.0)["apogee_ft"]
            lo = ev.fly(spec, e, wind_mph=0.0)["apogee_ft"]
            r["wind_spread_ft"] = round(abs(hi - lo), 1)
        r["robust"] = round(robust(r), 1)
        return r

    # 3. pick the motor: tune each finalist's steadiest variant, keep the motor with the best robust score
    results, finalists = [], []
    if fixed:
        chosen = top[0]
    else:
        progress(f"Choosing the best motor of {len(top)}")
        for x in top:
            if left() < budget_s * 0.12 and finalists:
                break
            for o in list(x["options"]):
                r = finish(x, o)
                x["options"].remove(o)
                if r:
                    finalists.append((x, r))
                    break
        if not finalists:
            raise RuntimeError("no motor could be tuned to the target; try a longer search")
        chosen, best = min(finalists, key=lambda t: (t[1]["robust"], -(MASS_LIMIT_G - t[1]["static"]["mass_with_motor_g"])))
        results.append(best)
        progress(f"Best motor: {name_of(chosen['entry'])}")

    # 4. more designs with the chosen motor: first the best of the tube order not yet in the results (so both
    #    orders can be compared), then its next steadiest variants
    have = {r["d"]["order"] for r in results}
    opts = chosen["options"]
    first = [next((o for o in opts if o["d"]["order"] == k), None) for k in ORDER_LABEL if k not in have]
    first = [o for o in first if o]
    opts[:] = first + [o for o in opts if o not in first]
    for o in list(opts):
        if len(results) >= keep or left() < 10:
            break
        r = finish(chosen, o)
        if r:
            results.append(r)
    if not results:
        raise RuntimeError(f"{name_of(chosen['entry'])} couldn't be tuned to the target; try a longer search")

    ranked = sorted(results, key=lambda r: (r["robust"], -(MASS_LIMIT_G - r["static"]["mass_with_motor_g"])))
    best_of = {k: next((r for r in ranked if r["d"]["order"] == k), None) for k in ORDER_LABEL}
    kept = keep_best(ranked, best_of, keep)
    ranked = sorted(kept, key=lambda r: (r["robust"], -(MASS_LIMIT_G - r["static"]["mass_with_motor_g"])))
    progress(f"Done: {len(ranked)} designs from {ev.flights} OpenRocket flights in {time.time() - t0:.0f} s")
    out = []
    for i, r in enumerate(ranked):
        e, s, p, d = r["d"]["motor"], r["static"], r["predicted"], r["d"]
        out.append({
            "rank": i + 1, "name": r["name"], "motor_key": e["key"], "motor": f"{e['manufacturer']} {e['designation']}-{d['delay_s']:g}",
            "reloadable": bool(e.get("reloadable")),
            "spec_json": json.dumps(r["spec"]),
            "metrics": {"apogee_ft": p["apogee_ft"], "duration_s": p["duration_s"], "score": p["score"], "robust_score": r["robust"], "mass_g": s["mass_with_motor_g"],
                        "stability_cal": s["stability_cal"], "length_mm": s["length_mm"], "ballast_g": d["ballast_g"], "chute_in": round(d["chute_mm"] / 25.4, 1),
                        "fin_span_mm": d["fins"]["span"], "fin_shape": FIN_SHAPES[d["shape"]]["label"], "fin_count": d["fins"]["count"],
                        "fin_thickness_mm": d["fins"]["thick"],
                        "tube_layout": TUBE_LAYOUTS[d["layout"]]["label"], "bt80_mm": round(d["bt80_mm"], 1), "booster_mm": round(d["booster_mm"], 1),
                        "waist_mm": round(d["waist_mm"], 1), "tube_order": d["order"], "tube_order_label": ORDER_LABEL[d["order"]],
                        "booster_tube": "BT-80" if d["order"] == "coke" else "BT-70",
                        "fin_tab": next(({"length_mm": c["tab_length_mm"], "height_mm": c["tab_height_mm"]} for c in r["spec"]["components"]
                                         if c["id"] == "fins" and c.get("tab_length_mm")), None),
                        "rails": " + ".join(c["name"] + " on " + next(t["name"] for t in r["spec"]["components"] if t["id"] == c["parent"])
                                            for c in r["spec"]["components"] if c["type"] == "RailButton"),
                        "wind_spread_ft": r.get("wind_spread_ft"),
                        "velocity_off_rail_fps": p["velocity_off_rail_fps"], "max_acceleration_g": p["max_acceleration_g"]},
        })
    ce = chosen["entry"]
    return {"target_apogee_ft": target_ft, "flights": ev.flights, "seconds": round(time.time() - t0, 1), "designs": out,
            "robust_score_is": "robust score (single flight + wind penalty)",
            "motor": name_of(ce), "motor_key": ce["key"], "motor_mode": "chosen" if fixed else "best",
            "motor_choice": [{"motor": name_of(x["entry"]), "robust_score": r["robust"], "apogee_ft": r["predicted"]["apogee_ft"],
                              "mass_g": r["static"]["mass_with_motor_g"], "wind_spread_ft": r.get("wind_spread_ft"), "chosen": x is chosen}
                             for x, r in sorted(finalists, key=lambda t: t[1]["robust"])],
            "screened": screened_out,
            "tube_orders": [{"order": k, "label": ORDER_LABEL[k], "name": r["name"], "robust_score": r["robust"], "score": r["predicted"]["score"],
                             "apogee_ft": r["predicted"]["apogee_ft"], "mass_g": r["static"]["mass_with_motor_g"], "wind_spread_ft": r.get("wind_spread_ft"),
                             "stability_cal": r["static"]["stability_cal"], "best": r is ranked[0]}
                            for k, r in best_of.items() if r]
                           + [{"order": k, "label": ORDER_LABEL[k], "name": f["name"], "mass_g": f["mass_g"],
                               "failed": f"{f['why']} ({f['mass_g']:.0f} g before ballast)"}
                              for k in ORDER_LABEL for f in [failed.get((ce["key"], k))] if f and not best_of.get(k)],
            "assumptions": [f"Two eggs of {payload['egg_g']:g} g in {payload['protector_g']:g} g protectors and a {payload['altimeter_g']:g} g altimeter",
                            f"Keeps {EGG_MARGIN_G:g} g under {MASS_LIMIT_G:g} g for egg weight variation",
                            f"Fins: 1/16 in balsa, sized for {stability_goal:g} cal before ballast; tried {', '.join(v['label'].lower() for v in FIN_SHAPES.values())}",
                            f"Tubes: tried {', '.join(v['label'].lower() for v in TUBE_LAYOUTS.values())}; BT-80 at least 12 in, rocket at least {LENGTH_MIN_MM:g} mm",
                            "Every fin has a through-the-wall tab to the motor mount, between the centering rings",
                            f"Rail: front button on the BT-80; {'aft button on a BT-80 booster, or ' if ALLOW_SECOND_T80 else ''}a {STANDOFF_GUIDE['mass_g']:g} g standoff rail guide (Apogee 13529) on a BT-70 booster",
                            "Thrust scaled to the NAR-tested impulse; flight calibrated with the team's 38 flights"]}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--target-ft", type=float, default=800.0)
    ap.add_argument("--budget-s", type=float, default=240.0)
    ap.add_argument("--elevation-ft", type=float, default=3740)
    ap.add_argument("--wind-mph", type=float, default=5)
    ap.add_argument("--humidity-pct", type=float, default=25)
    ap.add_argument("--temperature-f", type=float, default=70)
    ap.add_argument("--motor", help="motor key, e.g. 'F63R|Aerotech'; default: the best motor")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    real = os.dup(1)
    os.dup2(2, 1)
    try:
        from openrocket import Launch, load_calibration, open_openrocket
        with open_openrocket() as orl:
            res = run(orl, Launch(a.elevation_ft, a.wind_mph, a.humidity_pct, a.temperature_f), load_calibration(ROOT / "data" / "calibration.json"),
                      target_ft=a.target_ft, budget_s=a.budget_s, motor_key=a.motor, progress=lambda m: print(m, file=sys.stderr, flush=True))
    finally:
        os.dup2(real, 1)
    for d in res["designs"]:
        m = d["metrics"]
        print(f"{d['rank']}. {d['name']}: {m['apogee_ft']} ft, {m['duration_s']} s, score {m['score']}, robust score (single flight + wind penalty) {m['robust_score']}, {m['mass_g']} g, "
              f"{m['stability_cal']} cal, wind spread {m['wind_spread_ft']} ft")
    if a.json:
        a.json.write_text(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
