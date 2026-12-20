"""Real flights are not perfect: fly a rocket many times with the imperfections real flights have.

A single OpenRocket flight is the rocket exactly as drawn, with the motor's average thrust curve, in a
steady wind. Real flights scatter: motors from different lots push a little more or less, delays fire
early or late, glue fillets and paint add drag, a parachute opens fully or not, gusts and thermals
come and go, the rail is never quite vertical and fins are never quite straight. This module draws
those imperfections at random for each flight (a Monte Carlo run) and summarises what comes out: the
range of apogee and duration, the chance of scoring within a margin, and the average score.

Every imperfection is a 1-sigma (one standard deviation) value; two flights in three fall within
one sigma, 95 % within two. Values come from published certification tolerances and hobby practice:

  motor impulse     3 %    NAR/Tripoli certification allows the delivered impulse of a motor to differ from
                           its rated value; lot-to-lot scatter of black-powder and composite motors is 2–5 %.
  ejection delay    0.5 s  delay grains burn with roughly ±1 s scatter (certification allows ±1 s or ±20 %).
  drag              5 %    rough paint, fillets, fin edges, a rail button and a gap at the transition (OpenRocket's
                           drag from the drawing is typically within ±5–10 % of measured).
  parachute drag    8 %    how fully the canopy opens, twisted shroud lines, how it was packed.
  built mass        1.5 %  scatter around the planned weight (the planned glue and paint are in the design).
  wind              forecast error σ = max(1.5 mph, 25 % of the forecast); the direction swings ±30°.
  gusts             OpenRocket's turbulence model (pink noise in wind speed) with intensity σ/mean = (gust − wind)
                    / (2.5 × wind): a gust is about 2.5 sigma above the mean. 20 % when no gust is given.
  thermals          rising or sinking air under the parachute, σ = 1 ft/s (0.3 m/s); a midday thermal can be
                    3–5 ft/s, and moves the descent time by the ratio descent rate / (descent rate − updraft).
  rail tilt         1° in a random direction (a pad is never quite plumb).
  fin misalignment  0.3° cant on the fins, which spins the rocket and costs a little altitude.

    from dispersion import Imperfections, sample, summarize
"""
from __future__ import annotations

import math
import random
import statistics
from dataclasses import dataclass, asdict

MPH = 0.44704
FPS = 0.3048


@dataclass
class Imperfections:
    """1-sigma scatter of each imperfection; 0 turns one off."""
    impulse_pct: float = 3.0
    delay_s: float = 0.5
    drag_pct: float = 5.0
    chute_cd_pct: float = 8.0
    mass_pct: float = 1.5
    wind_err_mph: float = 1.5          # at least this much forecast error...
    wind_err_frac: float = 0.25        # ...or this fraction of the forecast, whichever is more
    wind_dir_deg: float = 30.0
    gust_mph: float | None = None      # gusts forecast for the hour; None: 20 % turbulence
    thermal_fps: float = 1.0
    rail_tilt_deg: float = 1.0
    fin_cant_deg: float = 0.3

    def describe(self) -> list[str]:
        g = (f"gusts to {self.gust_mph:g} mph" if self.gust_mph is not None else "20 % gustiness")
        return [f"motor impulse ±{self.impulse_pct:g} %", f"ejection delay ±{self.delay_s:g} s", f"drag ±{self.drag_pct:g} %",
                f"parachute opening ±{self.chute_cd_pct:g} %", f"built weight ±{self.mass_pct:g} %",
                f"wind forecast off by ±{self.wind_err_mph:g} mph or {self.wind_err_frac * 100:g} %, direction ±{self.wind_dir_deg:g}°", g,
                f"thermals ±{self.thermal_fps:g} ft/s", f"rail tilt {self.rail_tilt_deg:g}°", f"fin misalignment {self.fin_cant_deg:g}°"]


def turbulence_pct(wind_mph: float, gust_mph: float | None) -> float:
    """OpenRocket's turbulence intensity (σ of wind speed / mean) from a gust forecast: a gust is ~2.5 σ above the mean."""
    if gust_mph is None or wind_mph <= 0.5:
        return 20.0
    return max(5.0, min(60.0, 100.0 * max(0.0, gust_mph - wind_mph) / (2.5 * wind_mph)))


def sample(rng: random.Random, imp: Imperfections, wind_mph: float, wind_from_deg: float = 0.0) -> dict:
    """One flight's imperfections."""
    g = lambda s: rng.gauss(0.0, s)
    clip = lambda x, a: max(-a, min(a, x))           # no more than 2.5 sigma either way: no absurd flights
    w = max(0.0, wind_mph + clip(g(max(imp.wind_err_mph, imp.wind_err_frac * wind_mph)), 2.5 * max(imp.wind_err_mph, imp.wind_err_frac * wind_mph)))
    return {
        "impulse": 1.0 + clip(g(imp.impulse_pct / 100), 2.5 * imp.impulse_pct / 100),
        "delay_s": clip(g(imp.delay_s), 2.5 * imp.delay_s),
        "drag": 1.0 + clip(g(imp.drag_pct / 100), 2.5 * imp.drag_pct / 100),
        "chute": 1.0 + clip(g(imp.chute_cd_pct / 100), 2.5 * imp.chute_cd_pct / 100),
        "mass": clip(g(imp.mass_pct / 100), 2.5 * imp.mass_pct / 100),
        "wind_mph": round(w, 2),
        "wind_from_deg": (wind_from_deg + clip(g(imp.wind_dir_deg), 2.5 * imp.wind_dir_deg)) % 360,
        "turbulence_pct": turbulence_pct(wind_mph, imp.gust_mph),
        "thermal_fps": clip(g(imp.thermal_fps), 2.5 * imp.thermal_fps),
        "rail_tilt_deg": abs(g(imp.rail_tilt_deg)),
        "rail_dir_deg": rng.uniform(0, 360),
        "fin_cant_deg": clip(g(imp.fin_cant_deg), 2.5 * imp.fin_cant_deg),
        "seed": rng.randrange(1, 2 ** 31 - 1),
    }


def perturbed_launch(launch, s: dict):
    """The launch with this flight's wind, gusts and rail error. The random tilt adds to the rod's set lean
    (as vectors): the rod is aimed at the forecast wind, and the pad is a degree or so off wherever it points."""
    import math
    from dataclasses import replace
    set_dir = math.radians(launch.wind_from_deg if launch.rail_dir_deg is None else launch.rail_dir_deg)
    err_dir = math.radians(s["rail_dir_deg"])
    x = launch.rail_angle_deg * math.sin(set_dir) + s["rail_tilt_deg"] * math.sin(err_dir)
    y = launch.rail_angle_deg * math.cos(set_dir) + s["rail_tilt_deg"] * math.cos(err_dir)
    return replace(launch, wind_mph=s["wind_mph"], wind_from_deg=s["wind_from_deg"], turbulence_pct=s["turbulence_pct"],
                   rail_angle_deg=math.hypot(x, y), rail_dir_deg=math.degrees(math.atan2(x, y)) % 360, seed=s["seed"])


def listeners(s: dict) -> list:
    """Drag scale and rising or sinking air (thermals), as OpenRocket flight listeners."""
    import jpype
    import orlab
    Coordinate = jpype.JClass("info.openrocket.core.util.Coordinate")
    # OpenRocket adds the wind model's vector to the rocket's velocity to get airspeed, so rising air is a negative z here
    # (checked: +1 ft/s of rising air lengthens the descent).
    drag, up = s["drag"], -s["thermal_fps"] * FPS

    class Imperfect(orlab.AbstractSimulationListener):
        def postAerodynamicCalculation(self, status, forces):
            if drag != 1.0:
                forces.setCDaxial(float(forces.getCDaxial()) * drag)
                forces.setCD(float(forces.getCD()) * drag)
            return forces

        def postWindModel(self, status, wind):
            return Coordinate(float(wind.x), float(wind.y), float(wind.z) + up) if up else wind
    return [Imperfect()]


def apply_to_rocket(rocket, s: dict) -> None:
    """Fin misalignment: cant every fin set by the sampled angle."""
    if not s.get("fin_cant_deg"):
        return
    from openrocket import _walk
    for c in _walk(rocket):
        if hasattr(c, "setCantAngle") and "FinSet" in str(c.getClass().getSimpleName()):
            c.setCantAngle(math.radians(s["fin_cant_deg"]))


def pct(xs, q):
    xs = sorted(xs)
    if not xs:
        return None
    k = (len(xs) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def summarize(flights: list[dict], target_ft: float, nominal: dict | None = None) -> dict:
    """flights: each with apogee_ft, duration_s, score (and optionally landing_distance_ft, velocity_off_rail_fps)."""
    ap = [f["apogee_ft"] for f in flights]
    du = [f["duration_s"] for f in flights]
    sc = [f["score"] for f in flights]
    r = lambda v, d=1: None if v is None else round(v, d)
    out = {
        "flights": len(flights),
        "apogee_ft": {"mean": r(statistics.fmean(ap)), "sd": r(statistics.pstdev(ap)), "p10": r(pct(ap, 0.1)), "p50": r(pct(ap, 0.5)),
                      "p90": r(pct(ap, 0.9)), "min": r(min(ap)), "max": r(max(ap))},
        "duration_s": {"mean": r(statistics.fmean(du), 2), "sd": r(statistics.pstdev(du), 2), "p10": r(pct(du, 0.1), 2),
                       "p50": r(pct(du, 0.5), 2), "p90": r(pct(du, 0.9), 2), "min": r(min(du), 2), "max": r(max(du), 2)},
        "score": {"mean": r(statistics.fmean(sc)), "p50": r(pct(sc, 0.5)), "p90": r(pct(sc, 0.9)), "best": r(min(sc)), "worst": r(max(sc))},
        "within_25_ft_pct": round(100 * sum(abs(a - target_ft) <= 25 for a in ap) / len(ap)),
        "in_window_pct": round(100 * sum(37.0 <= d <= 40.0 for d in du) / len(du)),
    }
    if all("landing_distance_ft" in f for f in flights):
        out["landing_distance_ft"] = {"p50": r(pct([f["landing_distance_ft"] for f in flights], 0.5), 0),
                                      "p90": r(pct([f["landing_distance_ft"] for f in flights], 0.9), 0)}
    if all(f.get("landing_downwind_ft") is not None for f in flights):
        dw = [f["landing_downwind_ft"] for f in flights]
        out["landing_downwind_ft"] = {"p10": r(pct(dw, 0.1), 0), "p50": r(pct(dw, 0.5), 0), "p90": r(pct(dw, 0.9), 0)}
    if all("velocity_off_rail_fps" in f for f in flights):
        out["velocity_off_rail_fps"] = {"min": r(min(f["velocity_off_rail_fps"] for f in flights))}
    if nominal:
        out["bias_ft"] = r(out["apogee_ft"]["mean"] - nominal["apogee_ft"])
        out["duration_bias_s"] = r(out["duration_s"]["mean"] - nominal["duration_s"], 2)
    return out


def config(imp: Imperfections) -> dict:
    return asdict(imp)


def fly_one(orl, doc_for_delay, launch, calibration, target_ft, *, thrust_scale: float, delay_s: float, mass_g: float, s: dict,
            liftoff_mass_g: float | None = None) -> dict:
    """One imperfect flight. doc_for_delay(delay) returns a fresh document of the rocket with its motor at that delay."""
    from openrocket import thrust_scale_listener
    from simulate import run_with
    from build import TEMPLATE
    doc = doc_for_delay(max(0.0, delay_s + s["delay_s"]))
    apply_to_rocket(doc.getRocket(), s)
    cal = dict(calibration) if calibration else {"calibration_id": None, "chute_cd_scale": 1.0}
    cal["chute_cd_scale"] = cal.get("chute_cd_scale", 1.0) * s["chute"]
    kw = ({"liftoff_mass_g": liftoff_mass_g * (1 + s["mass"])} if liftoff_mass_g is not None else {"extra_mass_g": mass_g * s["mass"]})
    r = run_with(orl, TEMPLATE, perturbed_launch(launch, s), calibration=cal, target_apogee_ft=target_ft, doc=doc,
                 listeners=[thrust_scale_listener(thrust_scale * s["impulse"])] + listeners(s), **kw)
    p = r["predicted"]
    return {"apogee_ft": p["apogee_ft"], "duration_s": p["duration_s"], "score": r["score"]["total"],
            "landing_distance_ft": p["landing_distance_ft"], "landing_downwind_ft": p.get("landing_downwind_ft"),
            "velocity_off_rail_fps": p["velocity_off_rail_fps"],
            "time_to_apogee_s": p["time_to_apogee_s"]}


def fly_many(orl, doc_for_delay, launch, calibration, target_ft, *, thrust_scale, delay_s, mass_g, n=20, imp: Imperfections | None = None,
             seed=2027, liftoff_mass_g=None, nominal=None, deadline=None) -> dict:
    """n imperfect flights and their summary. Same seed, same imperfections: designs are compared on the same draws."""
    import time
    imp = imp or Imperfections()
    rng = random.Random(seed)
    flights = []
    for _ in range(n):
        if deadline and time.time() > deadline and len(flights) >= 5:
            break
        s = sample(rng, imp, launch.wind_mph, launch.wind_from_deg)
        flights.append(fly_one(orl, doc_for_delay, launch, calibration, target_ft, thrust_scale=thrust_scale, delay_s=delay_s,
                               mass_g=mass_g, s=s, liftoff_mass_g=liftoff_mass_g))
    out = summarize(flights, target_ft, nominal)
    out["imperfections"] = imp.describe()
    return out
