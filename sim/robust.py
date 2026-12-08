"""Find the design that scores best over many different launch days, not just on one perfect day.

autodesign.py tunes rockets for the forecast. A real season has wind that differs from the forecast,
motors that are a little strong or weak, heavier eggs and a parachute that opens differently. This
takes autodesign's shortlist, adds small changes the team can make at the field, and flies them all on
the same made-up launch days:

  1. Candidates: autodesign.run(keep=20), plus each design with 10 g more and less nose ballast, one
     parachute size up and down, and the next legal ejection delays. The shortlist comes first, then the
     changes to the best designs, up to 60.
  2. Launch days, drawn once with a fixed seed. Every design flies the same days, so a design can't win
     by getting easier ones, and the days of each round cover every input's range evenly. On each day:
       wind            0-15 mph, most often near the forecast (triangular)
       wind direction  0-360 degrees
       temperature     forecast +/- 8 F (uniform)
       motor impulse   sd 3%, build mass sd 5 g (normal, cut off at 3 sd; as in motors.py)
       eggs            55-63 g each (rule 4.4)
       parachute drag and an apogee error: as spread out as the team's real flights were around the
       simulator (data/calibration.json)
     OpenRocket's own gusts are off: their random numbers can't be repeated within one process (the same
     flight moves by 1-2 ft), so two designs would not see the same gusts. With gusts off every flight
     repeats exactly, whatever the number of workers.

Body and fin drag: the template rocket (rockets/ederance-29mm.ork) has one fixed drag coefficient, 0.817, for
the whole rocket, and every design built from it inherits that. Fin shape and thickness therefore change
stability and weight here but not drag, so designs that differ only in fins come out almost equal.

The real flights' spread already contains some wind, motor and weight variation, so adding those again
makes the totals somewhat pessimistic. The ranking is hardly touched: every design gets the same days.
"""
from __future__ import annotations

import json
import math
import random
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from statistics import NormalDist

sys.path.insert(0, str(Path(__file__).resolve().parent))

ROOT = Path(__file__).resolve().parent.parent
CALIBRATION = ROOT / "data" / "calibration.json"
MOTOR_MENU = ROOT / "data" / "motor_menu.json"

SHORTLIST = 20
MAX_CANDIDATES = 60
BALLAST_STEP_G = 10.0
CHUTES_IN = [12, 15, 18, 20, 21, 24, 28, 30, 32, 36, 40, 42, 48]    # sizes sold, as app/data.js
WIND_MAX_MPH = 15.0
TEMPERATURE_RANGE_F = 8.0
IMPULSE_SD = 0.03
BUILD_MASS_SD_G = 5.0
EGG_RANGE_G = (55.0, 63.0)
# Fins for the shortlist are sized for this at rest. autodesign's own 1.3 cal falls under 1.0 cal off the
# rail in more than about 5 mph of wind, so every one of its designs would be rejected here.
ROBUST_STABILITY_GOAL = 1.8


@dataclass(frozen=True)
class Day:
    """One launch day: everything that differs from the plan."""
    wind_mph: float
    wind_from_deg: float
    temperature_f: float
    impulse_scale: float        # 1 = the NAR-tested impulse
    build_mass_g: float         # grams over (or under) the design
    egg1_g: float
    egg2_g: float
    chute_factor: float         # times the calibrated parachute drag
    apogee_residual_ft: float   # added to the simulated apogee


def spreads(calibration: dict) -> dict:
    """How far real flights scatter around the simulator: apogee in ft, parachute drag as a fraction."""
    after = calibration["after_fit"]
    # Descent time goes with the square root of drag, so a duration error of x% is a drag error of about 2x%.
    descent_s = 31.5
    return {"apogee_sd_ft": float(after["apogee"]["sd_error"]), "chute_cd_rel_sd": 2 * float(after["duration"]["sd_error"]) / descent_s,
            "source": "duration and apogee errors in after_fit"}


def draw_days(blocks: list[int], forecast: dict, spread: dict, seed: int = 2027) -> list[Day]:
    """Launch days for rounds of these many days each. The same seed, forecast and spread always give the same days.

    Each round's days are spread evenly over every input's range (a Latin hypercube): of 5 days, one has wind from the
    calmest fifth, one from the next fifth, and so on, in random order. With plain random draws, 20 days can all in all
    run 10 ft high, and then every design with 10 g too much ballast looks best.
    """
    rng = random.Random(seed)
    normal = NormalDist()
    cut = lambda u, sd: sd * max(-3.0, min(3.0, normal.inv_cdf(min(1 - 1e-9, max(1e-9, u)))))
    between = lambda u, lo, hi: lo + u * (hi - lo)
    mode = max(0.0, min(WIND_MAX_MPH, forecast["wind_mph"]))
    log_sd = math.sqrt(math.log(1 + spread["chute_cd_rel_sd"] ** 2))      # lognormal with mean 1: drag is never negative

    def wind(u):                                                          # triangular from 0 to 15 mph, peak at the forecast
        return math.sqrt(u * WIND_MAX_MPH * mode) if u * WIND_MAX_MPH < mode else WIND_MAX_MPH - math.sqrt((1 - u) * WIND_MAX_MPH * (WIND_MAX_MPH - mode))

    days = []
    for n in blocks:
        def even():
            order = list(range(n))
            rng.shuffle(order)
            return [(k + rng.random()) / n for k in order]
        for u in zip(*(even() for _ in range(9))):
            days.append(Day(wind_mph=wind(u[0]), wind_from_deg=between(u[1], 0.0, 360.0),
                            temperature_f=forecast["temperature_f"] + between(u[2], -TEMPERATURE_RANGE_F, TEMPERATURE_RANGE_F),
                            impulse_scale=1.0 + cut(u[3], IMPULSE_SD), build_mass_g=cut(u[4], BUILD_MASS_SD_G),
                            egg1_g=between(u[5], *EGG_RANGE_G), egg2_g=between(u[6], *EGG_RANGE_G),
                            chute_factor=math.exp(cut(u[7], log_sd) - log_sd ** 2 / 2), apogee_residual_ft=cut(u[8], spread["apogee_sd_ft"])))
    return days


def nominal_day(forecast: dict, egg_g: float = 59.0) -> Day:
    return Day(forecast["wind_mph"], 0.0, forecast["temperature_f"], 1.0, 0.0, egg_g, egg_g, 1.0, 0.0)


# ---------------------------------------------------------------------------
# Candidates
# ---------------------------------------------------------------------------

def _part(spec, part_id):
    return next(c for c in spec["components"] if c["id"] == part_id)


def change(design: dict, *, ballast_g=None, chute_in=None, delay_s=None) -> dict:
    """A copy of a candidate with another ballast, parachute or delay."""
    from autodesign import _chute_mass, r1
    c = {**design, "spec": json.loads(json.dumps(design["spec"]))}
    if ballast_g is not None:
        part = _part(c["spec"], "ballast")
        c["mass_g"] += r1(ballast_g) - part["mass_g"]
        part["mass_g"] = c["ballast_g"] = r1(ballast_g)
    if chute_in is not None:
        part, mm = _part(c["spec"], "chute"), r1(chute_in * 25.4)
        c["mass_g"] += _chute_mass(mm) - part["mass_g"]
        part.update(canopy_diameter_mm=mm, mass_g=_chute_mass(mm), name=f"Parachute, {chute_in:.1f} in nylon")
        c["chute_in"] = chute_in
    if delay_s is not None:
        c["spec"]["delay_s"] = c["delay_s"] = delay_s
    c["mass_g"] = round(c["mass_g"], 1)
    c["name"] = f"{c['motor']}-{c['delay_s']:g}, {c['shape']}, {c['ballast_g']:.0f} g ballast, {c['chute_in']:.1f} in chute"
    return c


def chutes_around(chute_in: float, steps: int = 1) -> tuple[list[float], list[float]]:
    """The next sizes sold below and above a canopy (nearest first)."""
    below = [float(s) for s in CHUTES_IN if s < chute_in - 0.05][::-1]
    above = [float(s) for s in CHUTES_IN if s > chute_in + 0.05]
    return below[:steps], above[:steps]


def legal_mass(c: dict) -> bool:
    """Under 650 g even with the two heaviest eggs."""
    from autodesign import EGG_MARGIN_G, MASS_LIMIT_G
    return c["mass_g"] <= MASS_LIMIT_G - EGG_MARGIN_G


def candidates(shortlist: list[dict], menu: dict, limit: int = MAX_CANDIDATES) -> list[dict]:
    """autodesign's designs, then small changes to them, best designs first, at most `limit`."""
    base, extra = [], []
    for d in shortlist:
        m, spec, entry = d["metrics"], json.loads(d["spec_json"]), menu[d["motor_key"]]
        c = change({"spec": spec, "motor_key": d["motor_key"], "motor": f"{entry['manufacturer']} {entry['designation']}", "delay_s": float(spec["delay_s"]),
                    "shape": f"{m['fin_shape'].lower()} fins, {m['tube_layout'].lower()}", "ballast_g": m["ballast_g"],
                    "chute_in": _part(spec, "chute")["canopy_diameter_mm"] / 25.4, "mass_g": m["mass_g"], "from_rank": d["rank"], "change": "as tuned"})
        base.append(c)
        new = [(f"+{BALLAST_STEP_G:g} g ballast", {"ballast_g": c["ballast_g"] + BALLAST_STEP_G})]
        if c["ballast_g"] >= BALLAST_STEP_G:
            new.append((f"-{BALLAST_STEP_G:g} g ballast", {"ballast_g": c["ballast_g"] - BALLAST_STEP_G}))
        below, above = chutes_around(c["chute_in"])
        new += [("one chute size up", {"chute_in": s}) for s in above] + [("one chute size down", {"chute_in": s}) for s in below]
        delays = sorted(x for x in entry["delays_s"] if x > 0)
        shorter, longer = [x for x in delays if x < c["delay_s"]][-1:], [x for x in delays if x > c["delay_s"]][:1]
        new += [(f"{x:g} s delay", {"delay_s": float(x)}) for x in shorter + longer]
        extra += [{**change(c, **kw), "change": what} for what, kw in new]
    return [c for c in base + extra if legal_mass(c)][:limit]


# ---------------------------------------------------------------------------
# One flight
# ---------------------------------------------------------------------------

def fly(ev, menu: dict, c: dict, day: Day, forecast: dict, target_ft: float, egg_g: float = 59.0) -> dict:
    """Fly a candidate on one launch day. `egg_g` is the egg weight its part list was made with."""
    from build import TEMPLATE
    from openrocket import Launch, thrust_scale_listener
    from simulate import arc_score, run_with
    entry = menu[c["motor_key"]]
    motor = ev.motor(entry)[0]
    spec = json.loads(json.dumps(c["spec"]))
    for part_id, egg in (("egg1", day.egg1_g), ("egg2", day.egg2_g)):
        _part(spec, part_id)["mass_g"] += egg - egg_g
    launch = Launch(forecast["elevation_ft"], day.wind_mph, forecast["humidity_pct"], day.temperature_f,
                    turbulence_pct=0.0, wind_from_deg=day.wind_from_deg)
    scale = entry["total_impulse_ns"] / float(motor.getTotalImpulseEstimate()) * day.impulse_scale
    cal = {**ev.cal, "chute_cd_scale": ev.cal["chute_cd_scale"] * day.chute_factor}
    p = run_with(ev.orl, TEMPLATE, launch, calibration=cal, target_apogee_ft=target_ft, doc=ev._doc(spec, entry),
                 listeners=[thrust_scale_listener(scale)], extra_mass_g=day.build_mass_g or None)["predicted"]
    # The apogee error also changes the time to come down from there.
    apogee = p["apogee_ft"] + day.apogee_residual_ft
    duration = p["duration_s"] + day.apogee_residual_ft / max(5.0, abs(p["descent_rate_fps"]))
    return {"apogee_ft": round(apogee, 1), "duration_s": round(duration, 2), "score": arc_score(apogee, duration, target_ft)["total"],
            "stability_off_rail_cal": p["stability_off_rail_cal"], "rail_exit_fps": p["velocity_off_rail_fps"], "max_velocity_fps": p["max_velocity_fps"]}


# ---------------------------------------------------------------------------
# Scoring and successive halving
# ---------------------------------------------------------------------------

MIN_STABILITY_CAL = 1.0
MIN_RAIL_EXIT_FPS = 45.0
ROUNDS = [(60, 5), (15, 20), (4, 100)]      # (designs, launch days): 300 + 300 + 400 = 1,000 flights
GOOD_TOTAL = 20.0


def rounds_for(flights: int) -> list[tuple[int, int]]:
    """The same three rounds with the number of days scaled to about this many flights (at least 3 days each)."""
    return [(designs, max(3, round(days * flights / 1000))) for designs, days in ROUNDS]


def season_stats(scores: list[float]) -> dict:
    """Score as ARC ranks qualification (rule 4.7): seasons of three flights, the best two added up.

    Every possible group of three of the days counts as one season. Cutting the days into separate threes
    has the same average, but leaves 2 of 5 days unused and depends on which days happen to be together.
    """
    s = sorted(scores)
    n = len(s)
    if n < 3:
        raise ValueError("a season needs at least 3 flights")
    # In sorted order the best two of a season are s[i] + s[j], i < j; any of the n-1-j later days can be the third.
    totals = sorted((s[i] + s[j], n - 1 - j) for j in range(1, n - 1) for i in range(j))
    weight = sum(w for _, w in totals)
    mean = sum(t * w for t, w in totals) / weight
    sd = math.sqrt(sum(w * (t - mean) ** 2 for t, w in totals) / weight)
    at, p90 = 0, totals[-1][0]
    for t, w in totals:
        at += w
        if at >= 0.9 * weight:
            p90 = t
            break
    return {"mean": round(mean, 1), "sd": round(sd, 1), "p90": round(p90, 1),
            "p_under_20": round(sum(w for t, w in totals if t < GOOD_TOTAL) / weight, 3), "days": n}


def reject_reason(flights: list[dict]) -> str | None:
    """Why a design is unsafe on at least one of its days, or None."""
    stab, speed = min(f["stability_off_rail_cal"] for f in flights), min(f["rail_exit_fps"] for f in flights)
    why = []
    if not stab >= MIN_STABILITY_CAL:       # "not >=" also catches NaN
        why.append(f"{stab:.2f} cal off the rail (needs {MIN_STABILITY_CAL:g})")
    if not speed >= MIN_RAIL_EXIT_FPS:
        why.append(f"{speed:.1f} ft/s at rail exit (needs {MIN_RAIL_EXIT_FPS:g})")
    return "; ".join(why) or None


def halving(cands: list[dict], days: list[Day], rounds: list[tuple[int, int]], fly_all, progress=print) -> dict:
    """Fly many designs on a few days, keep the best, fly those on more days, and so on.

    fly_all(list of (candidate, day)) returns the flights in the same order. Each round uses new days, so the
    last round's numbers are not flattered by the luck that got a design through the earlier rounds.
    """
    alive, at, log, rejected, flown = list(cands), 0, [], [], 0
    for number, (keep, n_days) in enumerate(rounds, 1):
        alive, block = alive[:keep], days[at:at + n_days]
        at += n_days
        progress(f"Round {number}: {len(alive)} designs x {n_days} days")
        flights = fly_all([(c, day) for c in alive for day in block])
        flown += len(flights)
        passed = []
        for i, c in enumerate(alive):
            mine = flights[i * n_days:(i + 1) * n_days]
            why = reject_reason(mine)
            if why:
                rejected.append({"name": c["name"], "round": number, "why": why})
            else:
                passed.append({**c, "flights": mine, "season": season_stats([f["score"] for f in mine])})
        log.append({"round": number, "designs": len(alive), "days": n_days, "rejected": len(alive) - len(passed)})
        alive = sorted(passed, key=lambda c: (c["season"]["mean"], c["season"]["p90"]))
        if not alive:
            break
    return {"ranked": alive, "rounds": log, "rejected": rejected, "flights": flown, "last_days": days[at - rounds[len(log) - 1][1]:at]}
