"""Design rockets automatically for the ARC goals, with OpenRocket in the loop.

Every design is a part list in the builder's format (app/builder.js, sim/build.py), made from the
team's parts. The two eggs in protectors and the altimeter bay always ride in the TOP tube; the
motor mount, centering rings, shock cord, parachute and fins are in the BOTTOM (booster) tube. Three
tube orders: BT-80 on top over a BT-70 booster (ARC foam nose, the team's rocket); BT-70 on top over
a BT-80 booster (a 3D-printed BT-70 nose); and BT-80 on top, a BT-70 waist and a BT-80 booster.

How it searches
  All designs in one run use ONE motor: the one asked for, or the best one found (step 3).

  1. Screen: every approved motor flies once in a baseline rocket; motors that can't reach the
     target, or would need the rocket to go over the mass limit, are dropped.
  2. Shape: for the most promising motors, every fin shape (swept, clipped delta, rectangular,
     elliptical, four fins) and tube layout is tried: BT-80 on top (short, standard and long tubes),
     BT-70 on top with the BT-80 at the motor, and BT-80 on top with a BT-70 waist and BT-80 booster.
     Every fin has a through-the-wall tab between the centering rings; the rail buttons all reach the
     rail (a standoff rail guide on a BT-70 booster).
     Each variant's fins are sized for the same stability, it flies in calm air and in 10 mph wind,
     and the steadiest variants that fit under the mass limit go on to tuning.
  3. Motor: each finalist motor's steadiest variant is tuned (nose ballast sets apogee, parachute
     size sets duration, the ejection delay is the available one nearest the optimum; a few
     OpenRocket flights per design, secant steps) and checked in wind; the motor with the best
     expected score is kept. With a chosen motor, this step is skipped.
  4. More designs with that motor from its next steadiest variants, then rank: ARC score plus a quarter of how much apogee moves between 0 and 10 mph of wind (what a
     forecast off by 2.5 mph would cost), then mass margin under the limit.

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
EGG_MARGIN_G = 16.0          # two large eggs can weigh 16 g more than average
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
# Fin stock the team can pick: material and thickness (mm).
FIN_STOCK = {"balsa_1_16": ("Balsa", 1.6, "1/16 in balsa"), "balsa_3_32": ("Balsa", 2.4, "3/32 in balsa"),
             "balsa_1_8": ("Balsa", 3.2, "1/8 in balsa"), "ply_1_16": ("Birch plywood", 1.6, "1/16 in birch plywood"),
             "ply_1_8": ("Birch plywood", 3.2, "1/8 in birch plywood")}
STOCK_CHUTES_IN = [12, 15, 18, 24, 30, 36, 42, 48]     # store parachute sizes (Top Flight, Estes, Fruity Chutes)
# What the team can set for a run (sim/worker.py checks the ranges; app/design.html has the form).
DEFAULT_OPTIONS = {"rail_ft": 6.0, "min_rail_fps": 45.0, "min_stability_cal": 1.3, "glue_g": 15.0, "fin_stock": "balsa_1_16",
                   "motor_dia_mm": 0, "single_use": False, "stock_chutes": False, "imperfect": True, "gust_mph": None}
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
# Tube layouts, top to bottom. The eggs and the altimeter bay always ride in the TOP tube, whichever size it is;
# the motor mount, fins, shock cord and parachute are in the BOTTOM (booster) tube.
#   "big_top":   ARC foam nose, BT-80 top tube, BT-80 to BT-70 transition, BT-70 booster (the team's rocket).
#   "small_top": 3D-printed BT-70 nose, BT-70 top tube, BT-70 to BT-80 transition, BT-80 booster at the motor
#                (the BT-80 is at least 12 in, as ARC requires one T-80 tube that long).
#   "coke":      ARC foam nose, BT-80 top tube, 80 to 70, a BT-70 waist, 70 to 80 and a BT-80 booster.
# top_mm is the top tube's length (a BT-80 top tube is at least 12 in; a BT-70 one is as long as the eggs and bay need).
TUBE_LAYOUTS = {
    "standard":     {"label": "Standard tubes", "order": "big_top", "top_mm": 330.0, "booster_extra_mm": 0.0},
    "short":        {"label": "Short top tube", "order": "big_top", "top_mm": 310.0, "booster_extra_mm": 0.0},
    "long_payload": {"label": "Long top tube", "order": "big_top", "top_mm": 400.0, "booster_extra_mm": 0.0},
    "long_booster": {"label": "Long booster tube", "order": "big_top", "top_mm": 330.0, "booster_extra_mm": 80.0},
    "small_top":    {"label": "BT-70 on top, BT-80 at the motor", "order": "small_top", "top_mm": 305.0, "booster_extra_mm": 0.0},
    "small_top_long": {"label": "BT-70 on top, long BT-80 at the motor", "order": "small_top", "top_mm": 305.0, "booster_extra_mm": 80.0},
    "coke_short":   {"label": "BT-80 bottom, short BT-70 waist", "order": "coke", "top_mm": 310.0, "waist_mm": 60.0, "booster_extra_mm": 0.0},
    "coke_long":    {"label": "BT-80 bottom, long BT-70 waist", "order": "coke", "top_mm": 330.0, "waist_mm": 150.0, "booster_extra_mm": 0.0},
}
ORDER_LABEL = {"big_top": "BT-80 on top, BT-70 at the motor",
               "small_top": "BT-70 on top, BT-80 at the motor",
               "coke": "BT-80 on top, BT-70 waist, BT-80 at the motor"}
FIRST_OF_ORDER = {"small_top", "coke_short"}         # tried first, so every tube order gets compared
EGGS_MM = 30.0 + 2 * 80.0 + 101.6 + 10.0             # eggs in protectors end to end, then the altimeter bay
# BT-70 top tube: no foam nose fits it, so a printed one (the 3D print tab makes it): the foam nose's ellipsoid shape
# scaled to a BT-70, hollow PLA with a 1 in shoulder. About 20 g; weigh yours.
PRINTED_NOSE_70 = {"type": "NoseCone", "name": "3D-printed BT-70 nose cone (PLA)", "shape": "ELLIPSOID", "shape_param": 0.0,
                   "length_mm": 54.0, "fore_radius_mm": 0.0, "aft_radius_mm": 28.16, "filled": False, "thickness_mm": 1.2,
                   "fore_shoulder_length_mm": 0.0, "fore_shoulder_radius_mm": 0.0, "fore_shoulder_thickness_mm": 0.0, "fore_shoulder_capped": False,
                   "aft_shoulder_length_mm": 25.4, "aft_shoulder_radius_mm": 27.0, "aft_shoulder_thickness_mm": 1.2, "aft_shoulder_capped": True,
                   "mass_g": 20.0, "weighed": True, "material": "PLA", "finish_key": "NORMAL", "axial_method": "AFTER", "axial_offset_mm": 0}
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
              "cross_section_key": "ROUNDED", "material": f.get("material", "Balsa"), "weighed": False, "finish_key": "NORMAL", "axial_method": "BOTTOM", "axial_offset_mm": 0}
    tab_mass = 0.0
    dens = DENSITY[f.get("material", "Balsa")]
    if tab:
        common |= {"tab_height_mm": tab["height"], "tab_length_mm": tab["length"], "tab_offset_method": "TOP", "tab_offset_mm": tab["offset"]}
        tab_mass = dens * tab["height"] * tab["length"] * f["thick"] * f["count"] / 1000
    label = FIN_SHAPES.get(f.get("shape"), {}).get("label", "Trapezoid")
    what = "Plywood" if f.get("material") == "Birch plywood" else "Balsa"
    if f.get("type") == "EllipticalFinSet":
        area = math.pi / 4 * f["root"] * f["span"]
        return {**common, "type": "EllipticalFinSet", "name": f"{what} fins, {label.lower()}", "length_mm": f["root"],
                "mass_g": r1(dens * area * f["thick"] * f["count"] / 1000 + tab_mass)}
    return {**common, "type": "TrapezoidFinSet", "name": f"{what} fins, {label.lower()}", "tip_chord_mm": f["tip"], "sweep_mm": f["sweep"],
            "length_mm": max(f["root"], f["sweep"] + f["tip"]),
            "mass_g": r1(_fins_mass(f["root"], f["tip"], f["span"], f["thick"], f["count"], dens) + tab_mass)}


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
    order = d.get("order", "big_top")
    coke, small = order == "coke", order == "small_top"
    L1, LB = d["top_mm"], d["booster_mm"]
    top = BT70 if small else BT80                       # the top tube: eggs and altimeter bay
    tid = "bt70" if small else "bt80"
    ri1 = top[0] - top[1]
    boost = BT70 if order == "big_top" else BT80        # the booster tube: motor mount, rings, fins, chute
    bid = "bt80b" if boost is BT80 else "bt70"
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
        {**PRINTED_NOSE_70, "id": "nose", "parent": None} if small else take(0, id="nose", parent=None, name="66 mm ARC foam nose cone", weighed=True),
        {"id": "ballast", "parent": "nose", "type": "MassComponent", "name": "Nose ballast", "mass_g": r1(d["ballast_g"]), "length_mm": 20,
         "radius_mm": 16 if small else 20, "weighed": True, "axial_method": "TOP",
         "axial_offset_mm": round((PRINTED_NOSE_70 if small else tc[0])["length_mm"] * 0.55, 1)},
        tube(tid, f"{'BT-70' if small else 'BT-80'} top tube (eggs and altimeter)", L1, top),
    ]
    at = 30.0
    for k in (1, 2):
        comps.append({"id": f"egg{k}", "parent": tid, "type": "MassComponent", "name": f"Large egg {k} in protector", "mass_g": d["egg_g"] + d["protector_g"],
                      "length_mm": 76, "radius_mm": round(min(32.0, ri1 - 0.5), 1), "weighed": True, "axial_method": "TOP", "axial_offset_mm": at})
        at += 80
    bay_ri = ri1 - 0.8
    comps += [
        {"id": "bay", "parent": tid, "type": "TubeCoupler", "name": "Altimeter bay", "length_mm": 101.6, "outer_radius_mm": ri1, "inner_radius_mm": bay_ri,
         "material": "Cardboard", "weighed": False, "axial_method": "TOP", "axial_offset_mm": at, "mass_g": _shell(101.6, ri1, bay_ri, DENSITY["Cardboard"])},
        {"id": "bay_front", "parent": "bay", "type": "Bulkhead", "name": "Bay bulkhead (front)", "length_mm": 6.4, "outer_radius_mm": bay_ri,
         "material": "Birch plywood", "weighed": False, "axial_method": "TOP", "axial_offset_mm": 0, "mass_g": _shell(6.4, bay_ri, 0, DENSITY["Birch plywood"])},
        {"id": "altimeter", "parent": "bay", "type": "MassComponent", "name": "Altimeter (Jolly Logic AltimeterOne)", "mass_g": d["altimeter_g"], "length_mm": 40,
         "radius_mm": 12.5, "weighed": True, "axial_method": "MIDDLE", "axial_offset_mm": 0},
        {"id": "bay_back", "parent": "bay", "type": "Bulkhead", "name": "Bay bulkhead (back)", "length_mm": 6.4, "outer_radius_mm": bay_ri,
         "material": "Birch plywood", "weighed": False, "axial_method": "BOTTOM", "axial_offset_mm": 0, "mass_g": _shell(6.4, bay_ri, 0, DENSITY["Birch plywood"])},
    ]
    # Front rail button on the top tube: a plain button on a BT-80, the standoff guide on a BT-70 (it reaches the rail
    # the BT-80 rests on).
    front = {"id": "rail1", "parent": tid, "axial_method": "MIDDLE", "axial_offset_mm": 0, "angle_deg": rail_angle}
    comps.append({**STANDOFF_GUIDE, **front} if small else take(7, **front, name="1010 rail button", weighed=True))
    comps.append(_flip(take(11, id="transition", parent=None, name="Transition, BT-70 to BT-80", weighed=True, auto_radius=False)) if small
                 else take(11, id="transition", parent=None, name="Transition, BT-80 to BT-70", weighed=True, auto_radius=False))
    if coke:
        comps += [tube("bt70", "BT-70 waist tube", d["waist_mm"], BT70),
                  _flip(take(11, id="transition2", parent=None, name="Transition, BT-70 to BT-80", weighed=True, auto_radius=False))]
    comps += [
        tube(bid, f"{'BT-80' if boost is BT80 else 'BT-70'} booster tube (motor, fins, parachute)", LB, boost),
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
    comps.append(take(8, **aft, name="1010 rail button", weighed=True) if boost is BT80 else {**STANDOFF_GUIDE, **aft})
    if d.get("glue_g"):     # what building adds that no part list shows: glue fillets, epoxy and paint, mostly at the fins
        comps.append({"id": "glue", "parent": bid, "type": "MassComponent", "name": "Glue, fillets and paint (estimate)", "mass_g": r1(d["glue_g"]),
                      "length_mm": 60, "radius_mm": round(rib - 2, 1), "weighed": False, "axial_method": "BOTTOM", "axial_offset_mm": -20})
    return {"components": comps, "motor_key": m["key"], "delay_s": d["delay_s"]}


# ---------------------------------------------------------------------------
# OpenRocket evaluation
# ---------------------------------------------------------------------------

class Evaluator:
    def __init__(self, orl, launch, calibration, target_ft, stability_goal=STABILITY_GOAL):
        from openrocket import calibration_for, find_motor, thrust_scale_listener
        from build import TEMPLATE
        self.orl, self.launch, self.target, self.stability_goal = orl, launch, target_ft, stability_goal
        self.busy_s = 0.0                                # time spent flying, for the budget
        self.cal = calibration_for(calibration, TEMPLATE.name)
        self.motors = {}
        self._find, self._listener = find_motor, thrust_scale_listener
        self.flights = 0

    def motor(self, entry):
        if entry["key"] not in self.motors:
            m = self._find(entry["designation"], entry["manufacturer"], entry["total_impulse_ns"], entry["diameter_mm"])
            scale = entry["total_impulse_ns"] / float(m.getTotalImpulseEstimate()) if m else 1.0
            self.motors[entry["key"]] = (m, self._listener(scale) if m else None, scale)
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
        from openrocket import Launch
        from simulate import run_with
        from dataclasses import replace
        launch = self.launch if wind_mph is None else replace(self.launch, wind_mph=wind_mph)
        t = time.time()
        r = run_with(self.orl, TEMPLATE, launch, calibration=self.cal, target_apogee_ft=self.target, doc=self._doc(spec, entry),
                     listeners=[self.motor(entry)[1]])
        self.flights += 1
        self.busy_s += time.time() - t
        return r["predicted"] | {"score": r["score"]["total"]}

    def per_flight_s(self) -> float:
        return self.busy_s / self.flights if self.flights else 0.8

    def imperfect(self, spec, entry, mass_g, nominal, n, imp, deadline=None) -> dict:
        """n flights of this rocket with real-world imperfections (sim/dispersion.py)."""
        from dispersion import fly_many
        t = time.time()
        out = fly_many(self.orl, lambda delay: self._doc(dict(spec, delay_s=delay), entry), self.launch, self.cal, self.target,
                       thrust_scale=self.motor(entry)[2], delay_s=spec["delay_s"], mass_g=mass_g, n=n, imp=imp, nominal=nominal, deadline=deadline)
        self.flights += out["flights"]
        self.busy_s += time.time() - t
        return out


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------

def candidate_motors(menu, max_impulse=80.0, dia_mm=0, single_use=False):
    return [m for m in menu if m.get("simulatable") and m.get("launch_mass_g") and 30 <= m["total_impulse_ns"] <= max_impulse
            and m["delays_s"] and m["diameter_mm"] in ((float(dia_mm),) if dia_mm else (24.0, 29.0))
            and not (single_use and m.get("reloadable"))]


def snap_chute(mm):
    """The store parachute nearest in size."""
    return min(STOCK_CHUTES_IN, key=lambda i: abs(i * 25.4 - mm)) * 25.4


def nearest_delay(entry, want):
    ok = [d for d in entry["delays_s"] if d > 0] or entry["delays_s"]
    return min(ok, key=lambda d: abs(d - want))


def base_choices(entry, payload, shape="swept", layout="standard"):
    mount_len = max(70.0, entry["length_mm"] + 10)
    booster = max(254.0, round(mount_len + 120, 0))   # room for shock cord, chute and the mount
    fs, tl = FIN_SHAPES[shape], TUBE_LAYOUTS[layout]
    small = tl["order"] == "small_top"
    top_mm = max(EGGS_MM, tl["top_mm"]) if small else max(T80_MIN_MM + 5, tl["top_mm"])
    if small:
        booster = max(booster, T80_MIN_MM + 5)          # the BT-80 is the booster: ARC wants it at least 12 in
    return {"motor": entry, "order": tl["order"], "top_mm": top_mm, "booster_mm": booster + tl["booster_extra_mm"],
            "waist_mm": tl.get("waist_mm", 0.0),
            "fins": {"shape": shape, "type": fs["type"], "count": fs["count"], "root": fs["root"], "tip": fs["tip"], "span": 50.0,
                     "sweep": fs["sweep"], "thick": payload.get("fin_thick", FIN_THICKNESS_MM), "material": payload.get("fin_material", "Balsa")},
            "shape": shape, "layout": layout,
            "chute_mm": 457.2 if not payload.get("stock_chutes") else snap_chute(457.2), "ballast_g": 0.0, "delay_s": nearest_delay(entry, 6), **payload}


SKIP_IN_STACK = {"CenteringRing", "Bulkhead", "ShockCord", "RailButton"}


def stack(spec):
    """Top to bottom: each airframe part, how long it is and what goes in it (for the results card)."""
    comps = spec["components"]
    kids = lambda pid: [c for c in comps if c.get("parent") == pid]
    out = []
    for c in comps:
        if c.get("parent") is not None:
            continue
        holds = []
        for k in kids(c["id"]):
            if k["type"] in SKIP_IN_STACK or (k["type"] == "MassComponent" and k.get("mass_g", 0) <= 0):
                continue
            holds.append(k["name"])
        if c["type"] == "BodyTube":
            fore = aft = c["outer_radius_mm"]
        else:
            fore, aft = c.get("fore_radius_mm", 0.0), c.get("aft_radius_mm", 0.0)
        out.append({"part": c["name"], "type": c["type"], "length_mm": c.get("length_mm"),
                    "fore_dia_mm": round(2 * (fore or 0.0), 1), "aft_dia_mm": round(2 * (aft or 0.0), 1), "holds": holds})
    return out


def variant_label(d):
    t = TUBE_LAYOUTS[d['layout']]['label']
    return f"{FIN_SHAPES[d['shape']]['label']} fins, {t[0].lower() + t[1:] if t[1:2].islower() else t}"


def size_airframe(ev, team, d):
    """Shortest legal airframe, then the smallest fins that give STABILITY_GOAL with no ballast."""
    d = json.loads(json.dumps(d))
    s = ev.static(make_spec(team, d), d["motor"])
    if s["airframe_length_mm"] < LENGTH_MIN_MM:
        d["top_mm"] += LENGTH_MIN_MM - s["airframe_length_mm"] + 5
    lo, hi = 25.0, 110.0
    for _ in range(7):   # bisection on span
        mid = (lo + hi) / 2
        d["fins"]["span"] = round(mid, 1)
        s = ev.static(make_spec(team, d), d["motor"])
        if s["stability_cal"] >= ev.stability_goal:
            hi = mid
        else:
            lo = mid
    d["fins"]["span"] = round(hi, 1)
    return d, ev.static(make_spec(team, d), d["motor"])


def tune(ev, team, d, max_flights=7):
    """Nose ballast for apogee, parachute for duration, delay nearest the optimum."""
    d = json.loads(json.dumps(d))
    T = ev.target
    s = ev.static(make_spec(team, d), d["motor"])
    headroom = MASS_LIMIT_G - EGG_MARGIN_G - s["mass_with_motor_g"]
    slope = -1.1                                       # ft per gram, refined from the flights
    last = None
    for i in range(max_flights):
        p = ev.fly(make_spec(team, d), d["motor"])
        if last is not None and abs(d["ballast_g"] - last[0]) > 0.5:
            slope = min(-0.2, (p["apogee_ft"] - last[1]) / (d["ballast_g"] - last[0]))
        last = (d["ballast_g"], p["apogee_ft"])
        err = p["apogee_ft"] - T
        weak = err < -3 and d["ballast_g"] <= 0.5          # short with no ballast: nothing left to take out
        if weak and err < -WEAK_MARGIN_FT:
            return d, p, f"too weak: {p['apogee_ft']:.0f} ft with no ballast"
        descent = p["duration_s"] - p["time_to_apogee_s"]
        dur_ok = DURATION_WINDOW[0] + 0.3 <= p["duration_s"] <= DURATION_WINDOW[1] - 0.3
        if not dur_ok and d.get("stock_chutes") and descent > 1:     # store sizes only: the nearest one is as close as it gets
            dur_ok = snap_chute(d["chute_mm"] * (DURATION_GOAL - p["time_to_apogee_s"]) / descent) == d["chute_mm"]
        new_delay = nearest_delay(d["motor"], p["optimum_delay_s"])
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
            if d.get("stock_chutes"):
                d["chute_mm"] = snap_chute(d["chute_mm"])
        d["delay_s"] = new_delay
    return d, p, None


def run(orl, launch, calibration, *, target_ft=800.0, budget_s=240.0, payload=None, progress=print, keep=5, motor_key=None, options=None):
    """Search; returns ranked designs (best first), all with ONE motor: motor_key, or the best one found.

    options: see DEFAULT_OPTIONS (rail, minimum speed off the rail and stability, glue and paint, fin stock, motor size,
    single-use motors only, store parachutes, real-world imperfections and gusts)."""
    from dispersion import Imperfections
    team = json.loads(TEAM_DESIGN.read_text())
    menu = json.loads(MOTOR_MENU.read_text())["motors"]
    opts = {**DEFAULT_OPTIONS, **{k: v for k, v in (options or {}).items() if v is not None or k == "gust_mph"}}
    stock = FIN_STOCK[opts["fin_stock"]]
    payload = {**(payload or {"egg_g": 59.0, "protector_g": 15.0, "altimeter_g": 7.0}),
               "fin_material": stock[0], "fin_thick": stock[1], "glue_g": float(opts["glue_g"]), "stock_chutes": bool(opts["stock_chutes"])}
    ev = Evaluator(orl, launch, calibration, target_ft, stability_goal=float(opts["min_stability_cal"]))
    imp = Imperfections(gust_mph=opts["gust_mph"]) if opts["imperfect"] else None
    n_mc = 10 if budget_s < 200 else 14 if budget_s < 400 else 20     # imperfect flights per design
    mc_cost = lambda: (2 * n_mc + 2) * ev.per_flight_s()               # worst case: flown twice (after re-aiming) and once more nominal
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
        motors = candidate_motors(menu, dia_mm=opts["motor_dia_mm"], single_use=opts["single_use"])
        if not motors:
            raise ValueError("no approved motor fits those choices (motor size and single use)")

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
            d["top_mm"] += LENGTH_MIN_MM - s["airframe_length_mm"] + 5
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
        x["d"], x["static"] = size_airframe(ev, team, x["d"])
        x["headroom_g"] = MASS_LIMIT_G - EGG_MARGIN_G - x["static"]["mass_with_motor_g"]
        x["sized"] = True

    # 2. shape: for the best motors (or the chosen one), try every fin shape and tube layout. Each
    #    variant is sized for the same stability, then flown in calm air and in 10 mph wind with no
    #    ballast; the steadiest variants that still fit under the mass limit go on to tuning.
    top = good[:1] if fixed else good[:6]
    variants = [(s_, l_) for s_ in FIN_SHAPES for l_ in TUBE_LAYOUTS if (s_, l_) != ("swept", "standard")]
    # the first layout of each other tube order first (so every tube order gets compared), then one change at a time, then both
    variants.sort(key=lambda v: (v[1] not in FIRST_OF_ORDER or v[0] != "swept", (v[1] != "standard") + (v[0] != "swept")))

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
            d, s = size_airframe(ev, team, base_choices(e, payload, *v))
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

    def expected(r):
        """Score plus what a forecast off by 2.5 mph would cost (a quarter of the 0-10 mph apogee spread)."""
        spread = r.get("wind_spread_ft")
        return r["predicted"]["score"] + WIND_WEIGHT * (40.0 if spread is None else spread)

    def finish(x, o):
        """Tune one variant and check it in wind; None if it can't be tuned."""
        e = x["entry"]
        progress(f"Tuning {name_of(e)}: {(lambda t: t[0].lower() + t[1:] if t[1:2].islower() else t)(variant_label(o['d']))}")
        d, p, why = tune(ev, team, o["d"])
        if not why and p["velocity_off_rail_fps"] < opts["min_rail_fps"]:
            why = f"too slow off the rail: {p['velocity_off_rail_fps']:.0f} ft/s, under {opts['min_rail_fps']:g}"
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
        r["expected"] = round(expected(r), 1)
        return r

    # 3. pick the motor: tune each finalist's steadiest variant, keep the motor with the best expected score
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
        chosen, best = min(finalists, key=lambda t: (t[1]["expected"], -(MASS_LIMIT_G - t[1]["static"]["mass_with_motor_g"])))
        results.append(best)
        progress(f"Best motor: {name_of(chosen['entry'])}")

    # 4. more designs with the chosen motor: first the best of each tube order not yet in the results (so the
    #    orders can be compared), then its next steadiest variants
    have = {r["d"]["order"] for r in results}
    opts_ = chosen["options"]
    first = [next((o for o in opts_ if o["d"]["order"] == k), None) for k in ORDER_LABEL if k not in have]
    first = [o for o in first if o]
    opts_[:] = first + [o for o in opts_ if o not in first]
    for o in list(opts_):
        if len(results) >= keep or left() < 10 + (mc_cost() * (len(results) + 1) if imp else 0):
            break
        r = finish(chosen, o)
        if r:
            results.append(r)
    if not results:
        raise RuntimeError(f"{name_of(chosen['entry'])} couldn't be tuned to the target; try a longer search")

    # 5. real world: fly every design many times with imperfections (motor, delay, drag, parachute, weight, wind error,
    #    gusts, thermals, rail tilt, fin misalignment). Perfect flights come out a few feet off the average imperfect
    #    one (gusts and weathercocking cost altitude), so aim the AVERAGE flight at the target and the middle of the
    #    duration window, then rank by the average score of the imperfect flights.
    if imp:
        progress(f"Flying {len(results)} designs {n_mc} times each with real-world imperfections")
        deadline = t0 + budget_s + 20
        for r in results:
            e, d = r["d"]["motor"], json.loads(json.dumps(r["d"], default=str))
            d["motor"] = r["d"]["motor"]
            mass = r["static"]["mass_with_motor_g"]
            mc = ev.imperfect(r["spec"], e, mass, r["predicted"], n_mc, imp, deadline)
            changed = False
            miss = mc["apogee_ft"]["mean"] - target_ft
            if abs(miss) > 6:
                want = max(0.0, r1(d["ballast_g"] + miss / 1.1))
                if mass - d["ballast_g"] + want <= MASS_LIMIT_G - EGG_MARGIN_G:
                    changed |= want != d["ballast_g"]
                    d["ballast_g"] = want
            tta = r["predicted"]["time_to_apogee_s"]
            if abs(mc["duration_s"]["mean"] - DURATION_GOAL) > 0.6 and mc["duration_s"]["mean"] - tta > 1:
                c = r1(min(1500, max(200, d["chute_mm"] * (DURATION_GOAL - tta) / (mc["duration_s"]["mean"] - tta))))
                c = snap_chute(c) if d.get("stock_chutes") else c
                changed |= abs(c - d["chute_mm"]) > 1
                d["chute_mm"] = c
            if changed and time.time() < deadline:
                spec = make_spec(team, d)
                p = ev.fly(spec, e)
                st = ev.static(spec, e)
                mc2 = ev.imperfect(spec, e, st["mass_with_motor_g"], p, n_mc, imp, deadline)
                if mc2["score"]["mean"] < mc["score"]["mean"]:
                    r.update(d=d, spec=spec, static=st, predicted=p, reaimed=True,
                             name=f"{e['designation']} {e['manufacturer']}, {variant_label(d)}, {d['ballast_g']:.0f} g ballast, {d['chute_mm'] / 25.4:.1f} in chute")
                    mc = mc2
            mc.pop("imperfections", None)
            r["imperfect"] = mc
            r["expected"] = mc["score"]["mean"]

    ranked = sorted(results, key=lambda r: (r["expected"], -(MASS_LIMIT_G - r["static"]["mass_with_motor_g"])))
    best_of = {k: next((r for r in ranked if r["d"]["order"] == k), None) for k in ORDER_LABEL}
    kept = ranked[:keep]
    for r in best_of.values():                          # keep the best of each tube order in the list
        if r and r not in kept:
            spare = [i for i, k in enumerate(kept) if k not in best_of.values()]
            if spare:
                kept[spare[-1]] = r
    ranked = sorted(kept, key=lambda r: (r["expected"], -(MASS_LIMIT_G - r["static"]["mass_with_motor_g"])))
    progress(f"Done: {len(ranked)} designs from {ev.flights} OpenRocket flights in {time.time() - t0:.0f} s")
    out = []
    for i, r in enumerate(ranked):
        e, s, p, d = r["d"]["motor"], r["static"], r["predicted"], r["d"]
        out.append({
            "rank": i + 1, "name": r["name"], "motor_key": e["key"], "motor": f"{e['manufacturer']} {e['designation']}-{d['delay_s']:g}",
            "reloadable": bool(e.get("reloadable")),
            "spec_json": json.dumps(r["spec"]),
            "metrics": {"apogee_ft": p["apogee_ft"], "duration_s": p["duration_s"], "score": p["score"], "expected_score": r["expected"], "mass_g": s["mass_with_motor_g"],
                        "stability_cal": s["stability_cal"], "length_mm": s["length_mm"], "ballast_g": d["ballast_g"], "chute_in": round(d["chute_mm"] / 25.4, 1),
                        "fin_span_mm": d["fins"]["span"], "fin_shape": FIN_SHAPES[d["shape"]]["label"], "fin_count": d["fins"]["count"],
                        "fin_thickness_mm": d["fins"]["thick"],
                        "tube_layout": TUBE_LAYOUTS[d["layout"]]["label"], "top_mm": round(d["top_mm"], 1), "booster_mm": round(d["booster_mm"], 1),
                        "waist_mm": round(d["waist_mm"], 1), "tube_order": d["order"], "tube_order_label": ORDER_LABEL[d["order"]],
                        "top_tube": "BT-70" if d["order"] == "small_top" else "BT-80",
                        "booster_tube": "BT-70" if d["order"] == "big_top" else "BT-80",
                        "stack": stack(r["spec"]),
                        "fin_tab": next(({"length_mm": c["tab_length_mm"], "height_mm": c["tab_height_mm"]} for c in r["spec"]["components"]
                                         if c["id"] == "fins" and c.get("tab_length_mm")), None),
                        "rails": " + ".join(c["name"] + " on " + next(t["name"].split(" (")[0] for t in r["spec"]["components"] if t["id"] == c["parent"])
                                            for c in r["spec"]["components"] if c["type"] == "RailButton"),
                        "wind_spread_ft": r.get("wind_spread_ft"),
                        "real_world": r.get("imperfect"), "reaimed": bool(r.get("reaimed")),
                        "glue_g": d.get("glue_g", 0), "fin_stock": stock[2],
                        "velocity_off_rail_fps": p["velocity_off_rail_fps"], "max_acceleration_g": p["max_acceleration_g"]},
        })
    ce = chosen["entry"]
    return {"target_apogee_ft": target_ft, "flights": ev.flights, "seconds": round(time.time() - t0, 1), "designs": out,
            "motor": name_of(ce), "motor_key": ce["key"], "motor_mode": "chosen" if fixed else "best",
            "options": opts, "imperfections": imp.describe() if imp else None, "imperfect_flights": n_mc if imp else 0,
            "motor_choice": [{"motor": name_of(x["entry"]), "expected_score": r["expected"], "apogee_ft": r["predicted"]["apogee_ft"],
                              "mass_g": r["static"]["mass_with_motor_g"], "wind_spread_ft": r.get("wind_spread_ft"), "chosen": x is chosen}
                             for x, r in sorted(finalists, key=lambda t: t[1]["expected"])],
            "screened": screened_out,
            "tube_orders": [{"order": k, "label": ORDER_LABEL[k], "name": r["name"], "expected_score": r["expected"], "score": r["predicted"]["score"],
                             "apogee_ft": r["predicted"]["apogee_ft"], "mass_g": r["static"]["mass_with_motor_g"], "wind_spread_ft": r.get("wind_spread_ft"),
                             "stability_cal": r["static"]["stability_cal"], "best": r is ranked[0]}
                            for k, r in best_of.items() if r]
                           + [{"order": k, "label": ORDER_LABEL[k], "name": f["name"], "mass_g": f["mass_g"],
                               "failed": f"{f['why']} ({f['mass_g']:.0f} g before ballast)"}
                              for k in ORDER_LABEL for f in [failed.get((ce["key"], k))] if f and not best_of.get(k)],
            "assumptions": [f"Two eggs of {payload['egg_g']:g} g in {payload['protector_g']:g} g protectors and a {payload['altimeter_g']:g} g altimeter, "
                            "always in the top tube (lengthwise in a BT-70)",
                            "BT-70 on top needs a 3D-printed BT-70 nose cone (about 20 g, the foam nose's shape; the 3D print tab makes it)",
                            f"Keeps {EGG_MARGIN_G:g} g under {MASS_LIMIT_G:g} g for egg weight variation",
                            f"{opts['glue_g']:g} g of glue fillets, epoxy and paint added near the fins" if opts["glue_g"] else "No weight added for glue and paint",
                            f"Fins: {stock[2]}, sized for {ev.stability_goal:g} cal before ballast; tried {', '.join(v['label'].lower() for v in FIN_SHAPES.values())}",
                            f"{launch.rail_length_ft:g} ft rail; every design leaves it at {opts['min_rail_fps']:g} ft/s or faster",
                            *(["Store parachute sizes only: " + ", ".join(f"{i} in" for i in STOCK_CHUTES_IN)] if opts["stock_chutes"] else []),
                            *(["Single-use motors only"] if opts["single_use"] else []),
                            *([f"{opts['motor_dia_mm']:g} mm motors only"] if opts["motor_dia_mm"] else []),
                            (f"Each design flown {n_mc} times with real-world imperfections ({'; '.join(imp.describe())}), "
                             "aimed so the average flight hits the target, and ranked by its average score") if imp else
                            "Perfect flights only (real-world imperfections off)",
                            f"Tubes: tried {', '.join(v['label'].lower() for v in TUBE_LAYOUTS.values())}; one BT-80 at least 12 in, rocket at least {LENGTH_MIN_MM:g} mm",
                            "Every fin has a through-the-wall tab to the motor mount, between the centering rings",
                            f"Rail: a plain 1010 button on each BT-80 and a {STANDOFF_GUIDE['mass_g']:g} g standoff rail guide (Apogee 13529) on each BT-70, so both reach the rail",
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
    ap.add_argument("--perfect", action="store_true", help="skip the real-world imperfect flights")
    ap.add_argument("--gust-mph", type=float)
    ap.add_argument("--stock-chutes", action="store_true")
    ap.add_argument("--fin-stock", choices=list(FIN_STOCK), default="balsa_1_16")
    ap.add_argument("--glue-g", type=float, default=DEFAULT_OPTIONS["glue_g"])
    a = ap.parse_args()
    real = os.dup(1)
    os.dup2(2, 1)
    try:
        from openrocket import Launch, load_calibration, open_openrocket
        with open_openrocket() as orl:
            res = run(orl, Launch(a.elevation_ft, a.wind_mph, a.humidity_pct, a.temperature_f), load_calibration(ROOT / "data" / "calibration.json"),
                      target_ft=a.target_ft, budget_s=a.budget_s, motor_key=a.motor, progress=lambda m: print(m, file=sys.stderr, flush=True),
                      options={"imperfect": not a.perfect, "gust_mph": a.gust_mph, "stock_chutes": a.stock_chutes, "fin_stock": a.fin_stock, "glue_g": a.glue_g})
    finally:
        os.dup2(real, 1)
    for d in res["designs"]:
        m = d["metrics"]
        print(f"{d['rank']}. {d['name']}: {m['apogee_ft']} ft, {m['duration_s']} s, score {m['score']}, {m['mass_g']} g, "
              f"{m['stability_cal']} cal, wind spread {m['wind_spread_ft']} ft")
        rw = m.get("real_world")
        if rw:
            print(f"   real world ({rw['flights']} flights): apogee {rw['apogee_ft']['p10']}-{rw['apogee_ft']['p90']} ft, "
                  f"duration {rw['duration_s']['p10']}-{rw['duration_s']['p90']} s, average score {rw['score']['mean']}, "
                  f"{rw['within_25_ft_pct']}% within 25 ft{', re-aimed' if m.get('reaimed') else ''}")
    if a.json:
        a.json.write_text(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
