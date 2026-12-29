# Simulation

Python tools that drive **OpenRocket 24.12** headless through
[`orlab`](https://github.com/heibench/orlab):

| File | What it does |
|---|---|
| `simulate.py` | One flight of a rocket under the app's launch conditions; prints apogee, duration, stability and ARC score as JSON |
| `components.py` | Looks up the team's parts list (`data/components.csv`) in OpenRocket's parts catalogue and checks it against a design |
| `openrocket.py` | Starts OpenRocket with its parts catalogue connected, and sets **every** simulation option from our inputs |
| `flights.py` | Parses the team's flight log (`data/flights_2025_raw.csv`), flagging every assumption |
| `validate.py` | Simulates each real flight and compares; `--fit` writes the calibration (`data/calibration.json`) |
| `design.py` | Exports a design (every part, CG, CP, stability, motor, predicted flight) as JSON for the app's design view (`app/design.html`) |
| `designer.py` | Design chat: Claude proposes candidate designs, the worker simulates each, Claude recommends one |
| `motor_menu.py` | Builds `data/motor_menu.json`, the app's motor dropdown: every ARC 2027 approved motor with its usable delays |
| `worker.py` | Runs the app's simulation requests: watches Firestore, runs OpenRocket, writes results back |
| `motors.py` | Studies every ARC 2027 approved 29 mm motor in the design (`data/arc2027_motors.csv`); results in `data/motor_study_2027.json` |

The team's design is `rockets/ederance.ork`.

## Setup (once)

Needs Python 3.11+ and Java 17 or 21.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r sim/requirements.txt
python -m orlab fetch          # downloads and verifies OpenRocket-24.12.jar
```

## Run

```bash
# The team rocket under the conditions saved from the app
python sim/simulate.py --ork rockets/ederance.ork --elevation-ft 1200 --wind-mph 8.5 --humidity-pct 45 --temperature-f 62

# Conditions from a saved app record (a launch_conditions document, or just its weather object)
python sim/simulate.py --ork rockets/ederance.ork --conditions conditions.json

# Try a different motor
python sim/simulate.py --ork rockets/ederance.ork --conditions conditions.json --motor F39T --manufacturer AeroTech --delay-s 5

# The rocket as built: measured pad weight, motor included
python sim/simulate.py --ork rockets/ederance.ork --conditions conditions.json --liftoff-mass-g 505

# Parts list: catalogue specs, checked against the design
python sim/components.py --ork rockets/ederance.ork

# Compare with the real flights, and refit the calibration
python sim/validate.py --elevation-ft 3740
python sim/validate.py --elevation-ft 3740 --fit
```

`simulate.py` applies `data/calibration.json` when it was fitted for the same `.ork`, and
records its `calibration_id`; `--no-calibration` simulates the design exactly as drawn.

Only JSON goes to stdout; OpenRocket's logs go to stderr.

## Running simulations from the app

The app's **Simulate** buttons (on the launch-conditions page) write a request to
Firestore (`sim_jobs`). A worker running `worker.py` on a laptop or VM picks it up,
runs OpenRocket with the team rocket and the calibration, and writes the result back.
The app shows it live.

```
app (browser) --request--> Firestore sim_jobs <--watch / claim / result-- worker.py (OpenRocket)
```

Set up a worker once per computer, after the Setup steps above:

```bash
python sim/worker.py --register
```

This creates the worker's own Firebase account and saves its sign-in key in
`~/.config/athens-worker.json`. That file is private: it never goes in the repo. The
command prints a **worker ID**. Add it to `isWorker()` in `firestore.rules` and
publish the rules. Only listed workers can claim requests or write results, so
nobody can fake a result.

Run it:

```bash
python sim/worker.py           # keep running; checks every 3 s
python sim/worker.py --once    # handle what is waiting, then stop
```

If nothing is running, requests wait as "Queued" and the app says no worker has
picked them up.

The design page (`app/design.html`) sends requests with **changes**: a motor from the
approved list (the mount resizes to fit it) and its delay, nose ballast, added or
removed mass (keeping the CG) or a measured liftoff mass, and body tube lengths. The
worker checks every change again, applies it, flies the rocket, and returns the
redrawn design with its flight; the page shows it with the 2027 rules check.

## Building in the app (a whole rocket as a part list)

`app/design.html` (scripts `app/build-ui.js`, `app/build-cloud.js`, `app/builder.js`) builds a rocket from a
blank page or a template. The rocket is a list of parts in the format `sim/design.py` exports
(millimetres, grams, OpenRocket placement rules); `builder.js` lays it out and computes mass, CG
and CP in the browser (Barrowman, the same formulas as OpenRocket: the team rocket matches to
0.05 mm in CG and 0.05 mm in CP). **Simulate** sends the list as `spec_json` on a `sim_jobs`
request; `sim/build.py` builds the same rocket in OpenRocket (every part's weight set to the app's
number) and `worker.run_spec` flies it with the chosen approved motor, thrust scaled to NAR's
tested impulse, plus a +10 g run for the suggestions.

    python sim/build.py designs/ederance-29mm.json   # rebuild the team rocket from its part list and compare

## Changes to the team rocket (design chat)

`app/design.html` keeps a draft of changes to the team rocket; `app/builder.js` previews them in the
browser (layout from each part's placement rule, mass and CG summed, CP from OpenRocket's per-part
normal-force numbers in the export, recomputed with the same Barrowman formulas for any part whose
shape changed). Checked against OpenRocket: CP and length exact, stability within 0.02 cal.
**Simulate** sends the draft as `changes` on a `sim_jobs` request:

| Key | What it does |
|---|---|
| `motor`, `delay_s` | an approved-list motor (mount resized to fit) |
| `mass_mode` + `mass_g` | `nose` ballast, `spread` (keeps CG) or `total` liftoff mass |
| `tube_lengths_mm` | `{id: mm}` body tube lengths |
| `chute_diameters_mm` | `{id: mm}` canopy diameters |
| `edits` | `{id: {length_mm, mass_g, shape, cd, fin_count, root_chord_mm, tip_chord_mm, span_mm, sweep_mm, thickness_mm}}`; a reshaped freeform fin becomes that trapezoid; `mass_g` is a weighed (override) mass |
| `moves` | `{id: mm from the top of its tube}` for masses, chutes and shock cords |
| `removes` | `[id, ...]` internal parts, fins, rail buttons (never the motor mount or airframe) |
| `adds` | up to 12 of `{kind, name, ...}`: `mass`, `parachute`, `shockcord`, `bulkhead`, `coupler`, `centeringring` (`parent_id`, `offset_mm`), `fins` (`parent_id` body tube + outline), `bodytube` (`after_id`, same diameter as that part) |

Ids are the export's component ids for the unchanged design. The worker checks every value again
(`check_edit`, `check_add`) and the Firestore rules limit the keys and sizes.

## Automatic design (`sim/autodesign.py`)

Designs rockets on its own for the ARC goals, from the team's parts, with OpenRocket in the loop:
uses ONE motor for every design in a run: the one picked in the app (`motor_key`), or the best one
found. It screens every approved motor (one flight each), then on the six best motors tries five fin shapes
(swept, clipped delta, rectangular, elliptical, four fins) and six tube layouts: big tube on top
(short, standard and long BT-80 over BT-70) and big tube on the bottom (BT-80 payload, short or long
BT-70 waist, BT-80 booster), each with fins sized for 1.3 cal before ballast and flown in calm air and
10 mph wind. The best of each tube order is kept in the results (`tube_orders` compares them; one
that can't work with the motor says why). Every fin has a through-the-wall tab to the motor mount,
between the centering rings (`tab_spot`, the same rule as the builder's `RB.tabSpot`). Rail buttons
all reach the rail: front button on the BT-80, aft button on a BT-80 booster or, on a BT-70 booster,
the Apogee 13529 conformal standoff rail guide (3.4 g, 4.9 mm standoff). A rocket up to 25 ft short
with no ballast is kept; its score shows the cost. The two steadiest variants per motor are tuned: nose ballast (apogee), parachute
diameter (duration) and the ejection delay, with a few secant steps. Each motor's steadiest variant
is tuned first and the motor with the best expected score is kept; the rest of the designs are that
motor's next steadiest variants. Ranked by score plus a quarter of the 0-10 mph apogee spread, then
weight margin. Fins are 1/16 in balsa.
The app's **Auto design** tab sends an `auto_runs` request; the worker runs it and returns the ranked
part lists, which open in the builder or save to the team's designs.

    python sim/autodesign.py --budget-s 180          # first run: 42 motors, 92 flights, 99 s, 5 designs within 3 ft of 800 ft

### Settings from the app (`options` on an `auto_runs` request)

`rail_ft` (launch rail, 3–12 ft), `min_rail_fps` (designs slower off the rail are dropped, 30–80 ft/s),
`min_stability_cal` (fins are sized for it before ballast, 1–3), `glue_g` (fillets, epoxy and paint, added as a
mass near the fins, 0–80 g), `fin_stock` (1/16, 3/32 or 1/8 in balsa, 1/16 or 1/8 in birch plywood),
`motor_dia_mm` (0 any, 24 or 29), `single_use` (no reloads), `stock_chutes` (store sizes 12–48 in only),
`imperfect` (the real-world check below) and `gust_mph` (else the launch conditions' `gust_mph`).
Checked in `sim/worker.py` (`auto_options`); defaults in `autodesign.DEFAULT_OPTIONS`.

## Launch rod angle (`sim/rodangle.py`)

A rocket leaving the rod turns into the wind, then drifts back downwind under its parachute. Leaning the rod
into the wind moves the flight upwind so the parachute drifts back toward the pad; the cost is height.

For every Fly-tab simulation the worker flies the rocket at each whole degree from 0 to 15° into the wind
(about 0.3 s a flight) and picks the angle that lands closest to the pad while losing no more than 30 ft of
apogee against a vertical rod (about 25 g of nose weight to get back). Below 2 mph it stays vertical. The
main prediction, the real-world flights and the nose-weight suggestions are all flown at that angle. The
Fly tab's "Launch rod angle" field (sent as `rod_angle_deg` in the part list) sets the angle instead.

Measured with a typical ARC rocket at 10 mph:

| Rod | Apogee | Duration | Lands |
|---|---|---|---|
| vertical | 742 ft | 38.4 s | 377 ft downwind |
| 5° into the wind | 728 ft | 37.8 s | 272 ft |
| 10° into the wind | 695 ft | 36.2 s | 104 ft |

Simulations report `landing_downwind_ft` (+ downwind, - upwind) and `landing_crosswind_ft`. In the
real-world flights, the pad's random 1° tilt is added to the rod's set lean as a vector.

## Wind flights (`sim/windpaths.py`)

The Fly tab's "Wind flight" card animates the whole flight, from the rod to the ground. Every Fly-tab
simulation also flies the rocket at 0, 5, 10, 15 and 20 mph, each at 0, 5, 10 and 15° into the wind,
plus the conditions' own wind at those angles and the chosen one (the rod sweep's flights are reused).
Each path is a side view along the wind: time, feet downwind (negative upwind), feet up, and the tilt
from vertical (negative: nose into the wind), with points every 0.04 s during boost, 0.1 s coasting and
1 s under the parachute, about 115 points a flight. They go in the design's flight as `wind_paths`
(about 70 KB), with the angle that lands closest within the rod sweep's 30 ft height limit at each wind.

Measured with Ederance (29 mm mount, F59) at 10 mph: vertical lands 584 ft downwind, 7° 402 ft,
15° 177 ft; with no wind, 15° of tilt lands 361 ft upwind.

OpenRocket's orientation is THETA (elevation above the horizon) and PHI (azimuth, 0 = north).

Speed: NAR's tested impulse is built into a copy of the motor (`openrocket.scaled_motor`) instead of a Python
listener that OpenRocket called every time step; that halves a flight's time and lets the rod sweep and
the wind flights run on four threads of the one JVM (`worker.pmap`, about 2.3x faster). Building a
design is not thread-safe, so it is done under a lock. A Fly-tab simulation with the wind flights takes
about 21 s plus the real-world flights (capped at 40 s), which still use Python listeners.

## Real-world imperfections (`sim/dispersion.py`)

One OpenRocket flight is the rocket exactly as drawn in a steady wind, so it comes out too perfect.
Real flights scatter, so each design is also flown many times, each flight drawing its own
imperfections (1 sigma, clipped at 2.5 sigma):

| Imperfection | 1 sigma | How it's applied |
|---|---|---|
| Motor impulse | 3 % | thrust listener scale |
| Ejection delay | 0.5 s | delay set on the motor |
| Drag (paint, fillets, fin edges) | 5 % | `postAerodynamicCalculation` scales CD and axial CD |
| Parachute opening | 8 % | parachute CD |
| Built weight | 1.5 % | mass added keeping the CG |
| Wind forecast | max(1.5 mph, 25 %), direction 30° | launch wind |
| Gusts | turbulence = (gust − wind) / (2.5 × wind), else 20 % | OpenRocket's pink-noise wind, new seed each flight |
| Thermals | 1 ft/s | `postWindModel` adds vertical air (rising air is negative z there: OpenRocket adds the wind vector to the rocket's velocity) |
| Rail tilt | 1°, random direction | launch rod angle and direction |
| Fin misalignment | 0.3° | fin cant |

Checked on a tuned F63R design at 5 mph: 30 imperfect flights scatter ±30 ft in apogee and ±4.2 s in
duration; the team's 38 logged flights scatter ±37.5 ft and ±5.2 s around the calibrated simulator
(`data/calibration.json`), which also holds measurement and build error. Imperfect flights average
about 8–10 ft lower than the perfect one (gusts and weathercocking).

- **Fly tab** (`run_spec`): 20 imperfect flights after the normal one (about 15 s); the result and the
  exported design's `flight.real_world` hold the range, average score, % within 25 ft and % in the window.
- **Auto design** (step 5): every design is flown 10, 14 or 20 times (quick, normal, thorough), re-aimed
  (ballast and parachute) so the AVERAGE imperfect flight hits the target and the middle of the
  duration window, and ranked by its average score. All designs see the same draws (same seed), so
  they're compared fairly.

    python sim/autodesign.py --motor 'F63R|Aerotech' --budget-s 150 --gust-mph 12    # 229 flights, 139 s

## Design chat (tab removed from the app for now)

The Ask AI tab was taken out of the design page; the worker code and Firestore rules stay so it can come back later.

The design page has a chat box. A message ("hit 800 ft and land in the window with
the parts we have") goes to Firestore (`design_chats`); the worker runs `designer.py`:

1. flies the rocket as it is under the chosen launch conditions (baseline);
2. asks Claude (`claude-opus-5-5`, structured JSON output) for 3-5 candidate designs,
   written as the same changes the builder sends: approved motor and delay, nose
   ballast or added mass, tube lengths, parachute canopy sizes, moved, added or
   removed parts;
3. simulates every candidate with OpenRocket and the flight calibration, and checks
   it against the 2027 rules (invalid ones are reported, not built);
4. if no rule-passing design scores 20 or better, one refinement round;
5. asks Claude to compare the simulated results and recommend one.

Claude only writes data in fixed schemas; every number in the answer comes from the
simulator. Requests use the server-side refusal fallback and prompt caching. Each
request is 2-3 model calls.

The worker needs an Anthropic API key: set `ANTHROPIC_API_KEY` on its computer (or
log in with `ant auth login`), then restart it.

## Simulation inputs are set here, not taken from the .ork

An `.ork` file stores its own simulations, and those go stale: `ederance.ork` has six,
with different elevations, winds, rail lengths, rail tilts and latitudes, three out of
date and one with no motor. `simulate.py` therefore takes **only the rocket and its motor
configuration** from the file. All 20 simulation options are set from the inputs:

| Input | Default | Source |
|---|---|---|
| Elevation, wind speed, humidity, air temperature | — (required) | The app's launch conditions |
| Station pressure | from elevation | Standard atmosphere |
| Wind turbulence | 10% | `--turbulence-pct` |
| Wind direction | from north | `--wind-from-deg` |
| Launch rail | 6 ft, vertical, not into wind | `--rail-length-ft`, `--rail-angle-deg`, `--launch-into-wind` (the design has rail buttons) |
| Latitude, longitude | 38.9°N, 77.8°W (ARC Finals, Great Meadow, VA) | `--latitude-deg`, `--longitude-deg`; affects gravity by under 0.1% |
| Time step | 0.01 s | `--time-step-s`; see the convergence check below |
| Maximum step angle, max time | 3°, 1,200 s | — |
| Motor | the design's first motor configuration | `--motor`, `--manufacturer`, `--delay-s` |

## Checks that the setup is right

**Matches OpenRocket desktop.** `ederance.ork`'s one up-to-date saved simulation, rerun:

| Run | Apogee | Duration |
|---|---|---|
| OpenRocket desktop (saved in the file) | 767.7 ft | 56.04 s |
| Same simulation, headless | 768.7 ft | 56.08 s |
| Same conditions through `openrocket.configure()` | 768.8 ft | 56.11 s |

The 1 ft difference is wind turbulence.

**Time step converged.** No wind, team rocket: apogee 792.68 ft at 0.05 s, 792.57 ft at
0.01 s, 792.58 ft at 0.002 s. The 0.01 s default is within 0.02 ft of the finest step.

**Repeatability.** Changing the seed within one process does not change OpenRocket
24.12's turbulence (20 seeds gave identical results); between processes, results vary
by about 1 ft. The Monte Carlo step must therefore vary wind, temperature, motor impulse
and mass explicitly, as the design doc already specifies, rather than rely on the seed.

## Validation against real flights

`data/flights_2025_raw.csv` logs 47 launches from January to May 2025. `flights.py`
keeps 38. It sets aside the 3 January flights of a 35 in build, 2 with nothing recorded,
3 far-low apogees (300, 536, 553 ft) and one 67 s duration. Hand-typed units are
interpreted and noted per row (for example "502.5 ft" in the weight column is read
as grams).

Each flight is simulated with its own temperature, wind and **measured weight**. The
design weighs 451 g, but the built rockets weighed 457–561 g, mostly about 505 g.
`openrocket.set_liftoff_mass()` sets the pad weight, keeping the structure's centre of
gravity where the design puts it.

The log does not record launch-site elevation, humidity, rail or motor. Assumed:
**3,740 ft** (where the `.ork`'s first saved simulation was set, near El Paso),
30% humidity, 6 ft rail, and the design's AeroTech F39T-6.

| | Apogee, sim − real | Duration, sim − real |
|---|---|---|
| Design as drawn, site at sea level | −51 ft (−6.5%) | +6.8 s (+17%) |
| Design as drawn, site at 3,740 ft | **−8 ft (−0.9%)**, ±38 ft per flight | +6.8 s (+17%) |
| Calibrated, site at 3,740 ft | **−8 ft (−0.9%)**, ±38 ft per flight; 24 of 38 within 5% | **0.0 s**, ±5.2 s per flight; 13 of 38 within 5% |

What this shows:

- **Apogee is right on average and follows weight.** Grouped by weight, simulated and
  real averages agree within about 10 ft (818 vs 829 ft at 450–480 g, 777 vs 766 at
  480–510 g, 745 vs 735 at 510–545 g). The ±38 ft per flight is close to the spread of
  the real apogees themselves (±41 ft); motor-to-motor impulse and altimeter readings
  are not in the log, so no model can predict them flight by flight.
- **The parachutes deliver about 70% of the drag the design assumes.** Calibrated
  parachute drag is 0.704 × the design's (Cd 0.56 instead of 0.80), which is common
  for real chutes (partial opening, shroud lines, the shock cord). Descent goes from
  about 17 to 21 ft/s.
- **Duration error changes by launch day** (from −2 s on 5/2 to +15 s in early March),
  and real duration barely changes with weight, which the physics says it should. That
  points to the recovery set-up changing between sessions. Logging which parachutes
  flew would shrink the ±5 s.

**Before relying on these numbers, confirm:** the launch-site elevation, the motor and
delay flown, whether the logged weight includes the motor, and which parachutes flew.

## The team rocket today

`rockets/ederance.ork`, AeroTech F39T-6, 3,740 ft, 60 °F, 2 mph wind, 30% humidity:

| | Design as drawn (451 g) | Calibrated, 451 g | Calibrated, as built (505 g) |
|---|---|---|---|
| Apogee | 826 ft | 826 ft | 764 ft |
| Duration | 56.6 s | 48.7 s | 43.3 s |
| Score (800 ft, 37–40 s) | 92.0 | 60.1 | 49.6 |
| Stability off the rail | 1.29 cal | 1.23 cal | 1.35 cal |

Duration is still 3 s over the window as built, and it costs 4 points per second.
The optimizer (next step) searches ballast, parachute and delay for the lowest
expected score.

## Motor for 2027 (29 mm mount)

The team's F39T is withdrawn for 2027 (its 24/40 reloadable casing is out of
production). `motors.py` puts every approved 29 mm motor (24 distinct) in the design
with a 29 mm mount, thrust scaled to NAR's tested impulse, and for each launch case
trims nose ballast to the target, never below the ballast needed for 1.0 cal
stability, and picks the available delay closest to the optimum:

- **El Paso, 3,740 ft:** qualification, 800 ft
- **ARC Finals, Virginia, about 500 ft (assumed):** both ends of the 775–825 ft range

Rule limits (650 g, 80 N-s) rule a motor out. Risks counted: unstable, under 45 ft/s
off a 6 ft rail, thrust-to-weight under 5, chute opening above 40 ft/s, and reloadable.
Then 30 randomised qualification flights per motor (wind 0–15 mph, 50–95 °F,
humidity, ±3% motor impulse, ±5 g build mass) give the expected score.

| Motor | Impulse | Verdict | Why |
|---|---|---|---|
| **Cesaroni F59WT-12A** | 57.0 N-s | **Recommended** | Passes every check at all three cases. Lowest expected score (29.9) and the smallest apogee spread (±28 ft). Leaves the rail at 63 ft/s; thrust-to-weight 10; 1.06–1.59 cal. Adjustable delay set to 5 s opens the chute near apogee (22–28 ft/s). Liftoff 527–583 g, leaving 67 g or more under the limit for heavy eggs. Only risk: reloadable. |
| AeroTech F26FJ-6 | 62.2 N-s | Legal, not advised | Leaves the rail at 42 ft/s with thrust-to-weight 4.0, so it weathercocks; widest spread (±46 ft) |
| AeroTech F67W-6 | 61.1 N-s | Out (650 g limit) | Needs 180 g ballast at El Paso: 652 g. Otherwise excellent: single-use, 6 s delay matches the optimum |
| AeroTech F52C | 66.2 N-s | Out (650 g limit) | 659–710 g with the ballast it needs |
| AeroTech F42T | 52.9 N-s | Out, narrowly | Best single-use for mass, but 3 ft short of 825 ft at Finals while stable, and neither delay fits (4 s opens the chute climbing at 39–62 ft/s; 8 s is far too late) |
| F50T, F25W, F67C, F40W, F52T | 78–80 N-s | Out | Too much impulse: still 100–214 ft high with 250 g ballast |
| All E motors; F15, F20W, F27R, F29, F31CL, F32WH, F36SS, F36BS, F37W, F62T | 33–55 N-s | Out | Cannot reach a target while stable, and most leave the rail slowly |

The recommended set-up, from the study:

| | El Paso, 800 ft | Finals, 775 ft | Finals, 825 ft |
|---|---|---|---|
| Nose ballast | 92 g | 86 g | 36 g |
| Liftoff mass | 583 g | 577 g | 527 g |
| Stability off the rail | 1.59 cal | 1.49 cal | 1.06 cal |
| Duration (calibrated chute) | 42.2 s | 43.0 s | 47.2 s |
| Peak acceleration | 11.4 g | 11.5 g | 12.7 g |

Peak acceleration is about what the eggs already survived on the F39T (12.5 g).
Duration is still 2–7 s over the window; that is the parachute's job (next step).
Ballast must be re-trimmed whenever the eggs, the weather or the site change.

## The parts list

`components.py` reads `data/components.csv`, finds each part in OpenRocket's catalogue
(about 1,500 body tubes and 67 nose cones at 66 mm alone), and reports dimensions,
material and mass. Tube masses come from the catalogue's dimensions and material
density. With `--ork` it checks each part against the design.

Findings on the current list:

- **Nose cone** → Apogee 14812, foam ellipsoid, 66 mm × 63.5 mm. Catalogue mass 29.4 g;
  the design overrides it to 20 g. Weigh it.
- **BT-80** → 66 mm, 18 in. In the design, cut to 325 mm.
- **BT-70** → 56.3 mm. In the design, cut to 320 mm.
- **BT-5 (motor mount) does not fit the motor.** BT-5 is 13 mm inside; the design flies a
  24 mm AeroTech F39T, which needs a BT-50 mount. The design itself uses a 24 mm inner
  tube, so the sheet is probably the thing to fix.

Optional CSV columns the loader already uses: `manufacturer`, `part_no`, `length_in`,
`measured_mass_g`. Measured mass always wins over the catalogue.

## What the physics is

OpenRocket is a six-degree-of-freedom flight simulator. Per its
[technical documentation](https://openrocket.info/documentation.html):

| Part | Method |
|---|---|
| Lift and centre of pressure | Extended Barrowman method, per component, with body lift at angle of attack and fin–body interference |
| Drag | Built up from the geometry: skin friction (Reynolds number and surface finish), nose and fin pressure drag, base drag, protrusions such as rail buttons, with compressibility corrections |
| Flight | 6-DOF rigid-body equations integrated with Runge–Kutta (RK4), mass and centre of gravity changing as the motor burns |
| Motors | Measured thrust curves from the built-in motor database |
| Atmosphere | Standard atmosphere adjusted to the launch-site temperature and pressure |
| Wind | Average speed plus random turbulence |
| Recovery | Parachute and streamer descent from their drag coefficient and size |

Drag comes from the geometry, so no wind-tunnel or CFD data is needed.

**Humidity.** OpenRocket has no humidity input. The script passes the *virtual
temperature*: the temperature dry air would need to have the same density as the humid
air. Humid air is slightly less dense, so apogee rises a few feet.

## Why OpenRocket and not another library

| Library | Strength | Why not the main engine |
|---|---|---|
| **OpenRocket** (via orlab) | Drag from the geometry; widely used; the team's `.ork` loads directly; motor database and parts catalogue built in; orlab adds parallel Monte Carlo | Needs Java on the worker |
| [RocketPy](https://github.com/RocketPy-Team/RocketPy) | Pure Python 6-DOF, strong Monte Carlo and weather tools, validated against real high-power flights | Needs a drag curve as input; built mainly for high-power rockets |
| RASAero II | Accurate drag, especially at high speed | Windows program with no scripting interface |
| RocketSim | The team already uses it | No batch or scripting interface found; kept as a cross-check |

## Note on starting OpenRocket headless

OpenRocket 24.12's headless startup does not connect its parts catalogue, so any `.ork`
that uses catalogue parts (as `ederance.ork` does) fails to load with
"No implementation for ComponentPresetDao was bound". `openrocket.py` adds that one
binding at startup.
