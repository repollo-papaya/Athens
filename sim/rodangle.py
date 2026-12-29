"""Launch rod angle: how far to lean the rod into the wind, and what that does to the flight.

A rocket leaving the rod turns into the wind (weathercocking), then its parachute drifts back downwind.
Leaning the rod toward the wind moves the whole flight upwind, so the parachute drifts back toward the
pad instead of far past it. The cost is height: the flight is less vertical, so apogee and duration drop.

`sweep` flies the rocket once at every whole degree from 0 to MAX_DEG into the wind (about 0.3 s a
flight) and `choose` picks the angle that lands closest to the pad while giving up no more than
MAX_LOSS_FT of apogee against a vertical rod. The ballast and parachute are then tuned at that angle:
the prediction the app shows is the flight at the chosen angle.

Measured with a typical ARC rocket at 10 mph: vertical 742 ft, 38.4 s, lands 377 ft downwind;
5 degrees 728 ft, 37.8 s, 272 ft; 10 degrees 695 ft, 36.2 s, 104 ft.
"""

from __future__ import annotations

MAX_DEG = 15          # NAR safety code allows 30 degrees from vertical; range officers rarely allow more than 15-20
MAX_LOSS_FT = 30.0    # apogee we will give up for a closer landing (about 25 g of nose weight back)
CALM_MPH = 2.0        # below this, launch vertical


def row(angle_deg: int, p: dict) -> dict:
    return {"angle_deg": angle_deg, "apogee_ft": p["apogee_ft"], "duration_s": p["duration_s"],
            "downwind_ft": p.get("landing_downwind_ft"), "distance_ft": p["landing_distance_ft"]}


def sweep(fly, wind_mph: float, max_deg: int = MAX_DEG, pmap=map) -> list[dict]:
    """fly(angle_deg) -> predicted dict (apogee_ft, duration_s, landing_downwind_ft, landing_distance_ft).

    Angles are degrees into the wind. One flight per whole degree, 0 to max_deg. `pmap` may fly them
    in parallel.
    """
    angles = list(range(0, max_deg + 1) if wind_mph >= CALM_MPH else [0])
    return [row(a, p) for a, p in zip(angles, pmap(lambda a: fly(float(a)), angles))]


def choose(rows: list[dict], max_loss_ft: float = MAX_LOSS_FT) -> dict:
    """The row that lands closest to the pad with at most max_loss_ft less apogee than vertical."""
    vertical = rows[0]
    ok = [r for r in rows if vertical["apogee_ft"] - r["apogee_ft"] <= max_loss_ft] or [vertical]
    best = min(ok, key=lambda r: (round(r["distance_ft"] / 10), r["angle_deg"]))   # within 10 ft, prefer less tilt
    closer = [r for r in rows if r["angle_deg"] > best["angle_deg"] and r["distance_ft"] < best["distance_ft"] - 10]
    if len(rows) == 1:
        why = "calm"
    elif closer:
        why = "height limit"      # more tilt would land closer, but costs more than max_loss_ft of apogee
    elif best["angle_deg"] == rows[-1]["angle_deg"]:
        why = "tilt limit"
    elif best["angle_deg"] == 0:
        why = "vertical is closest"
    else:
        why = "closest landing"
    return {**best, "why": why}


def plan(rows: list[dict], wind_mph: float, chosen_deg: float, auto: bool, max_loss_ft: float = MAX_LOSS_FT) -> dict:
    """What the app shows before launch: the rod setting and how it compares with a vertical rod."""
    vertical = rows[0]
    at = next((r for r in rows if r["angle_deg"] == round(chosen_deg)), None)
    pick = choose(rows, max_loss_ft)
    return {
        "rod_angle_deg": chosen_deg,
        "auto": auto,
        "wind_mph": wind_mph,
        "why": pick["why"] if auto else "your choice",
        "max_deg": rows[-1]["angle_deg"],
        "max_loss_ft": max_loss_ft,
        "vertical": vertical,
        "chosen": at,
        "best": {k: v for k, v in pick.items() if k != "why"},
        "sweep": rows,
    }
