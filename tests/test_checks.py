"""The checks that need no OpenRocket: part lists, added parts, the score, the rules and the optimizer's sums.

    python -m unittest discover tests
"""
import copy
import json
import math
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "sim"))

import autodesign
import robust
from build import check_spec, tube_rule
from design import BALSA_SHEAR_MODULUS_PSI, fin_flutter, flutter_velocity_fps
from simulate import arc_score
from validate import uncertainty
from worker import check_add

TEAM = json.loads((ROOT / "designs" / "ederance-29mm.json").read_text())
MENU = robust.load_menu()
FORECAST = {"elevation_ft": 3740.0, "wind_mph": 5.0, "humidity_pct": 25.0, "temperature_f": 70.0}
tube = lambda diameter_mm: {"type": "BodyTube", "outer_radius_mm": diameter_mm / 2}


class CheckAdd(unittest.TestCase):
    MASS = {"kind": "mass", "name": "Clay", "mass_g": 10, "length_mm": 20, "parent_id": 3}

    def bad(self, message, **changes):
        with self.assertRaisesRegex(ValueError, message):
            check_add({**self.MASS, **changes})

    def test_good_parts(self):
        check_add(self.MASS)
        check_add({"kind": "bodytube", "name": "Tube", "length_mm": 300, "after_id": 2})
        check_add({"kind": "parachute", "name": "Chute", "length_mm": 30, "canopy_diameter_mm": 600, "parent_id": 3})

    def test_bad_parts(self):
        self.bad("cannot add", kind="rocket engine")
        self.bad("needs a name", name="  ")
        self.bad("more than 0 g", mass_g=0)
        self.bad("mass", mass_g=301)
        self.bad("mass", mass_g=None)
        self.bad("length", length_mm=401)
        self.bad("needs a tube", parent_id=None)
        self.bad("canopy", kind="parachute")
        self.bad("after a part", kind="bodytube")
        self.bad("new fins need", kind="fins")


class CheckSpec(unittest.TestCase):
    def bad(self, message, change):
        spec = copy.deepcopy(TEAM)
        change(spec["components"])
        with self.assertRaisesRegex(ValueError, message):
            check_spec(spec)

    def part(self, comps, kind):
        return next(c for c in comps if c["type"] == kind)

    def test_team_rocket_is_good(self):
        self.assertEqual(len(check_spec(TEAM)), len(TEAM["components"]))

    def test_bad_part_lists(self):
        self.bad("no parts", lambda c: c.clear())
        self.bad("at most", lambda c: c.extend([dict(c[0], id=1000 + i) for i in range(60)]))
        self.bad("unknown part type", lambda c: c[0].update(type="Warhead"))
        self.bad("share id", lambda c: c[1].update(id=c[0]["id"]))
        self.bad("goes in the airframe", lambda c: self.part(c, "BodyTube").update(parent=c[0]["id"]))
        self.bad("needs a part to go in", lambda c: self.part(c, "Parachute").update(parent=None))
        self.bad("goes on a body tube", lambda c: self.part(c, "FreeformFinSet").update(parent=c[0]["id"]))
        self.bad("mass_g", lambda c: c[0].update(mass_g=-1))
        self.bad("motor mount", lambda c: [x.update(motor_mount=False) for x in c if x["type"] == "InnerTube"])


class ArcScore(unittest.TestCase):
    """ARC 2027 rules 4.5 and 4.6."""

    def total(self, *a):
        return arc_score(*a)["total"]

    def test_score(self):
        self.assertEqual(self.total(800, 38, 800), 0)
        self.assertEqual(self.total(800, 37, 800), 0)
        self.assertEqual(self.total(800, 40, 800), 0)
        self.assertEqual(self.total(790, 38, 800), 10)
        self.assertEqual(self.total(810, 38, 800), 10)
        self.assertEqual(self.total(800, 35, 800), 8)
        self.assertEqual(self.total(805, 41.5, 800), 11)
        self.assertEqual(self.total(800, 38, 775), 25)

    def test_cites_the_rules(self):
        text = arc_score(800, 38, 800)["formula"]
        self.assertIn("4.5 and 4.6", text)
        self.assertNotIn("assumed", text)


class TubeRule(unittest.TestCase):
    """ARC 2027 rule 4.3: tubes other than the main 66 mm one differ from it by at least 9 mm."""
    CASES = [([66.04, 56.32], True), ([56.32, 66.04], True), ([66.04, 75.04], True), ([66.04, 41.6], True),
             ([66.04, 66.04], False), ([66.04, 56.32, 66.04], False), ([66.04, 58.0], False), ([66.04, 74.0], False),
             ([66.04], False), ([56.32, 41.6], False), ([], False)]

    def test_python(self):
        for sizes, ok in self.CASES:
            with self.subTest(sizes):
                self.assertEqual(tube_rule([tube(d) for d in sizes])["ok"], ok)
        self.assertEqual(len(tube_rule([tube(66.04), tube(56.32), tube(66.04)])["bad"]), 1)

    def test_app_gives_the_same_answers(self):
        jsc = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"
        engine = shutil.which("node") or (jsc if os.path.exists(jsc) else None)
        if not engine:
            self.skipTest("no JavaScript engine (node, or jsc on a Mac)")
        lists = json.dumps([[tube(d) for d in sizes] for sizes, _ in self.CASES])
        script = ("var module = undefined;\n" + (ROOT / "app" / "builder.js").read_text() +
                  f"\n(typeof print === 'function' ? print : console.log)(JSON.stringify({lists}.map(t => globalThis.RocketBuilder.tubeRule(t).ok)));")
        out = subprocess.run([engine, "-e", script], capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(out.stdout), [ok for _, ok in self.CASES])

    def test_autodesign_has_no_second_t80(self):
        self.assertFalse(autodesign.ALLOW_SECOND_T80)
        self.assertEqual({v["order"] for v in autodesign.TUBE_LAYOUTS.values()}, {"big_top"})
        for layout in autodesign.TUBE_LAYOUTS:
            d = autodesign.base_choices(MENU["F63R|Aerotech"], {"egg_g": 59.0, "protector_g": 15.0, "altimeter_g": 7.0}, "swept", layout)
            self.assertTrue(tube_rule([c for c in autodesign.make_spec(TEAM, d)["components"] if c["type"] == "BodyTube"])["ok"], layout)


class KeepBest(unittest.TestCase):
    def test_two_missing_orders_both_survive(self):
        ranked = [{"n": n, "order": o} for n, o in enumerate("aaaaabc")]
        best = {o: next(r for r in ranked if r["order"] == o) for o in "abc"}
        kept = autodesign.keep_best(ranked, best, 5)
        self.assertEqual(len(kept), 5)
        self.assertEqual({r["order"] for r in kept}, set("abc"))
        self.assertIs(kept[0], ranked[0])


class Tune(unittest.TestCase):
    """The design handed back is the one whose flight is handed back."""

    class Fake:
        target = 800.0

        def __init__(self, apogee, duration_s):
            self.apogee, self.duration_s, self.flown = apogee, duration_s, []

        def static(self, spec, entry):
            return {"mass_with_motor_g": 450.0}

        def fly(self, spec, entry):
            self.flown.append(json.dumps(spec))
            ballast = next(c for c in spec["components"] if c["id"] == "ballast")["mass_g"]
            return {"apogee_ft": self.apogee(ballast), "duration_s": self.duration_s, "time_to_apogee_s": 6.5, "optimum_delay_s": 6.0}

    def tune(self, apogee, duration_s=38.5):
        ev = self.Fake(apogee, duration_s)
        d = autodesign.base_choices(MENU["F63R|Aerotech"], {"egg_g": 59.0, "protector_g": 15.0, "altimeter_g": 7.0})
        d["delay_s"] = autodesign.nearest_delay(d["motor"], 6.0)
        d, p, why = autodesign.tune(ev, TEAM, d)
        self.assertEqual(json.dumps(autodesign.make_spec(TEAM, d)), ev.flown[-1])
        return ev, why

    def test_converges(self):
        ev, why = self.tune(lambda ballast: 850 - 1.2 * ballast)
        self.assertIsNone(why)

    def test_says_when_it_does_not_converge(self):
        ev, why = self.tune(lambda ballast: 800.0, duration_s=45.0)      # no parachute ever helps
        self.assertIn("did not converge", why)
        self.assertEqual(len(ev.flown), 8)


class Flutter(unittest.TestCase):
    def test_equation_18(self):
        # By hand: A = 2500/3250 = 0.7692, t/c = 1.6/90, taper = 40/90, sea level, 59 F (a = 1116.5 ft/s)
        a = 2500 / 3250
        want = 1116.5 * math.sqrt(33359 / (39.3 * a ** 3 / ((1.6 / 90) ** 3 * (a + 2)) * (40 / 90 + 1) / 2))
        self.assertAlmostEqual(flutter_velocity_fps(90, 50, 3250, 1.6, BALSA_SHEAR_MODULUS_PSI), want, delta=1)

    def test_thicker_is_better_and_materials(self):
        fins = next(c for c in TEAM["components"] if c["type"].endswith("FinSet"))
        v = fin_flutter([fins])["velocity_fps"]
        self.assertGreater(fin_flutter([{**fins, "thickness_mm": 2 * fins["thickness_mm"]}])["velocity_fps"], 2 * v)
        self.assertEqual(fin_flutter([fins])["shear_modulus_of"], "balsa")           # basswood: the cautious value
        self.assertGreater(fin_flutter([{**fins, "material": "Birch plywood"}])["velocity_fps"], v)
        self.assertIsNone(fin_flutter([{**fins, "material": "Foam board"}]))


class Robust(unittest.TestCase):
    SPREAD = {"apogee_sd_ft": 30.0, "chute_cd_rel_sd": 0.2}

    def test_days_repeat_and_stay_in_range(self):
        days = robust.draw_days([500], FORECAST, self.SPREAD, seed=1)
        self.assertEqual(days, robust.draw_days([500], FORECAST, self.SPREAD, seed=1))
        self.assertNotEqual(days, robust.draw_days([500], FORECAST, self.SPREAD, seed=2))
        for d in days:
            self.assertTrue(0 <= d.wind_mph <= 15 and 0 <= d.wind_from_deg <= 360 and 62 <= d.temperature_f <= 78)
            self.assertTrue(55 <= d.egg1_g <= 63 and 55 <= d.egg2_g <= 63 and d.chute_factor > 0)
        self.assertAlmostEqual(sum(d.chute_factor for d in days) / 500, 1, delta=0.03)
        self.assertAlmostEqual(sum(d.wind_mph for d in days) / 500, 20 / 3, delta=0.1)      # triangular: (0 + 15 + 5) / 3

    def test_every_round_is_balanced(self):
        for seed in range(20):
            days = robust.draw_days([5, 20], FORECAST, self.SPREAD, seed)
            self.assertEqual(sorted(int(d.wind_from_deg / 72) for d in days[:5]), [0, 1, 2, 3, 4])
            self.assertLess(abs(sum(d.apogee_residual_ft for d in days[5:]) / 20), 3)       # plain random: 30 / sqrt(20) = 7

    def test_season_is_the_best_two_of_three(self):
        self.assertEqual(robust.season_stats([30, 10, 20])["mean"], 30)
        # every group of three of 1, 2, 4, 8: 3, 3, 5, 6
        s = robust.season_stats([8, 1, 4, 2])
        self.assertEqual((s["mean"], s["p90"], s["p_under_20"]), (4.2, 6, 1))
        with self.assertRaises(ValueError):
            robust.season_stats([1, 2])

    def test_thousand_flights(self):
        self.assertEqual(sum(a * b for a, b in robust.rounds_for(1000)), 1000)
        self.assertEqual(robust.rounds_for(100)[0], (60, 3))

    def test_halving_keeps_the_best_and_rejects_the_unsafe(self):
        days = robust.draw_days([5, 20, 100], FORECAST, self.SPREAD)
        cands = [{"name": str(i), "offset": i} for i in range(60)]
        seen = []

        def fly_all(jobs):
            seen.append(jobs)
            return [{"score": c["offset"] + d.wind_mph, "stability_off_rail_cal": 0.99 if c["offset"] == 0 and d is days[3] else 1.2,
                     "rail_exit_fps": 44.9 if c["offset"] == 1 else 60.0} for c, d in jobs]
        h = robust.halving(cands, days, robust.ROUNDS, fly_all, progress=lambda m: None)
        self.assertEqual([c["name"] for c in h["ranked"]], ["2", "3", "4", "5"])
        self.assertEqual({r["name"] for r in h["rejected"]}, {"0", "1"})
        self.assertEqual((h["flights"], h["last_days"]), (1000, days[25:125]))
        self.assertEqual([d for c, d in seen[0][:5]], [d for c, d in seen[0][5:10]])      # the same days for every design

    def test_variance_shares_find_the_cause(self):
        days = robust.draw_days([200], FORECAST, self.SPREAD)
        shares = robust.variance_shares(days, [800 + d.apogee_residual_ft + 200 * (d.impulse_scale - 1) for d in days])
        self.assertGreater(shares["apogee error (simulator vs real flights)"], 0.9)
        self.assertLess(shares["wind speed"], 0.03)
        self.assertAlmostEqual(sum(shares.values()), 1, delta=0.01)
        self.assertIsNone(robust.variance_shares(days[:10], [1.0] * 10))

    def test_candidates(self):
        entry = MENU["E22SS|Cesaroni"]
        d = autodesign.base_choices(entry, {"egg_g": 59.0, "protector_g": 15.0, "altimeter_g": 7.0}) | {"ballast_g": 15.0, "chute_mm": 22.3 * 25.4}
        d["delay_s"] = sorted(entry["delays_s"])[1]
        short = [{"rank": r, "motor_key": entry["key"], "spec_json": json.dumps(autodesign.make_spec(TEAM, d)),
                  "metrics": {"fin_shape": "Swept", "tube_layout": "Standard", "ballast_g": 15.0, "mass_g": mass}} for r, mass in ((1, 450.0), (2, 641.0))]
        c = robust.candidates(short, MENU)
        self.assertEqual([x["change"] for x in c[:2]], ["as tuned", "as tuned"])
        first = [x for x in c if x["from_rank"] == 1]
        self.assertEqual(sorted(round(x["ballast_g"]) for x in first if "ballast" in x["change"]), [5, 25])
        self.assertEqual(sorted(x["chute_in"] for x in first if "chute" in x["change"]), [21, 24])
        self.assertEqual([x["delay_s"] for x in first if "delay" in x["change"]], [4, 8])
        self.assertTrue(all(x["mass_g"] <= 642 for x in c))                              # 8 g left for heavy eggs
        self.assertFalse(any(x["from_rank"] == 2 and x["change"].startswith("+") for x in c))
        self.assertEqual(len(robust.candidates(short, MENU, 3)), 3)


class Calibration(unittest.TestCase):
    def test_uncertainty(self):
        # A perfect parachute and a 10 ft apogee scatter: all of it must land in the apogee number.
        rows = [{"actual_apogee_ft": 800 + e, "sim_apogee_ft": 800, "sim_duration_s": 38, "sim_time_to_apogee_s": 6, "actual_duration_s": 6 + 32 * (800 + e) / 800}
                for e in (-10, 0, 10)]
        u = uncertainty(rows, 0.7)
        self.assertEqual((u["chute_cd_scale_sd"], u["apogee_residual_sd_ft"], u["apogee_residual_mean_ft"], u["n"]), (0, 10, 0, 3))

    def test_stored_file_has_it(self):
        cal = json.loads(robust.CALIBRATION.read_text())
        self.assertIn("ederance-29mm.ork", cal["applies_to"])
        s = robust.spreads(cal)
        self.assertEqual(s["apogee_sd_ft"], cal["uncertainty"]["apogee_residual_sd_ft"])
        self.assertAlmostEqual(s["chute_cd_rel_sd"], cal["uncertainty"]["chute_cd_scale_sd"] / cal["chute_cd_scale"], places=3)


if __name__ == "__main__":
    unittest.main()
