"""Rebuild the team rocket from its part list in OpenRocket and fly it. Skipped without Java and orlab.

    python -m unittest discover tests
"""
import json
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "sim"))
REFERENCE = Path(__file__).resolve().parent / "reference_ederance_29mm.json"


class RebuiltTeamRocket(unittest.TestCase):
    def test_apogee_matches_the_stored_flight(self):
        try:
            from openrocket import Launch, find_motor, open_openrocket
        except ImportError as e:
            self.skipTest(f"OpenRocket is not set up: {e}")
        from build import TEMPLATE, build_rocket, set_motor
        from simulate import run_with
        ref = json.loads(REFERENCE.read_text())
        spec = json.loads((ROOT / "designs" / "ederance-29mm.json").read_text())
        m = spec["motors"][0]
        real = os.dup(1)
        os.dup2(2, 1)           # OpenRocket logs to stdout
        try:
            with open_openrocket() as orl:
                doc = orl.load_doc(str(TEMPLATE))
                build_rocket(doc.getRocket(), spec)
                set_motor(doc.getRocket(), find_motor("F59", "Cesaroni", m["total_impulse_ns"], m["diameter_mm"]), m["delay_s"])
                # No gusts: with them the same flight moves by a foot or two. No calibration: refitting it must not break this.
                r = run_with(orl, TEMPLATE, Launch(**ref["launch"]), doc=doc)
        finally:
            os.dup2(real, 1)
            os.close(real)
        self.assertAlmostEqual(r["predicted"]["apogee_ft"], ref["apogee_ft"], delta=ref["tolerance_ft"])
        self.assertAlmostEqual(r["rocket"]["liftoff"]["mass_g"], ref["liftoff_mass_g"], delta=0.5)


if __name__ == "__main__":
    unittest.main()
