# Athens versions

## Athens 1.0

The app as it was on December 3, 2026, before the overnight improvements.

- Commit: `1831ffd` ("3D print tab: tap a part to see it in 3D, choose which parts to print")
- Saved as the branch `athens-1.0-branch`, which never changes.

To go back to Athens 1.0, put `main` back to that commit; the Athens 2.0 commits stay in the history and can be brought back the same way.

## Athens 2.0

Everything after Athens 1.0. Made for beginners, laid out for a computer first and still working on a phone.

- **Home page.** A friendly start page:
  - the two ways in ("Design one for me", "Build my own")
  - what the rocket has to do
  - five steps from idea to launch, each linking straight to its page or tab
  - words beginners meet, with plain explanations
  - tips and how the score works
  - the team's project notes folded away
- **Same navigation everywhere.** Home · Conditions · Design.
- **Conditions page.** Fills in elevation, wind, humidity and temperature from the Open-Meteo forecast for the launch town, day and hour, or for this device's location. It warns about wind over 20 mph and about gusts.
- **Design page.**
  - Links like `design.html#print` open that tab, and `#team` opens the team rocket.
  - Tabs: Build, Fly, Auto design, Wood, 3D print, Guide, Data. All seven fit on a phone.
  - **3D print tab.** "Tools for building" added next to the rocket parts:
    - fin-line marking ring (fin lines and the rail-button line)
    - line-and-square guide (draws fin lines and holds each fin square)
    - fin alignment guide
    - tube cutting guides for every tube size
    - CG balance stand, with where this rocket should balance
  - On a computer, the 3D print tab shows the parts down the left and the chosen part on the right, with the 3D view and the drawing side by side.
  - **Wood tab.** On a computer, each drawing sits beside its numbers.
  - **Auto design: three tube orders.** BT-80 on top over a BT-70 at the motor, BT-70 on top over a BT-80 at the motor (with a 3D-printed BT-70 nose cone), and BT-80 on top with a BT-70 waist and a BT-80 at the motor. The eggs and altimeter always ride in the top tube. Each design shows a side view and a top-to-bottom list of what goes in each tube.
  - **Real-world imperfections.** Simulations fly each rocket many times with motor, delay, drag, parachute, weight, wind-forecast, gust, thermal, rail-tilt and fin-alignment scatter (`sim/dispersion.py`). The Fly tab shows the range real flights would land in; Auto design aims each design so the average imperfect flight hits the target and ranks by average score.
  - **Launch rod angle.** Every Fly-tab simulation tries each rod angle from vertical to 15° into the wind and recommends the one that lands closest to the pad without costing more than 30 ft of apogee (`sim/rodangle.py`). The prediction, real-world range and nose-weight suggestions are for that angle; a table shows the others, and the Launch rod angle field sets your own. The build guide's launch-day checklist says how to set the rod.
  - **Wind flight (Fly tab).** An animation of the simulated flight from the launch rod to the ground. A side view to scale and a close-up of the air streaming past the rocket show the nose turning into the wind (weathercocking), the climb at a slant, and the parachute drifting back downwind. Pick a wind speed (0, 5, 10, 15, 20 mph and your launch conditions) and a rod angle (vertical, 5°, 10°, 15° and the suggested one) to compare apogee and where it lands; the other angles' paths can be shown faintly. A slider moves through the flight. The worker flies these paths with every simulation (`sim/windpaths.py`). Simulations run about twice as fast because NAR's tested impulse is now built into the motor's thrust curve instead of a per-step Python callback, and the rod sweep and the wind flights run on four threads.
  - **New look: Athens, the city.** One clean white look on every page, with a sun/moon switch at the top right of the header for Athens at night (deep Aegean blue with marble-coloured text); the choice is remembered on that device. The light look: white marble, Aegean blue for anything you press, terracotta for the target and Simulate, olive for good results and ochre for warnings. Headings are set in an inscription-style serif (Marcellus), the header carries a small temple mark, the six steps are numbered in Roman numerals and a Greek key runs along the blue contest band. Buttons are rounded, cards have a soft shadow. A few small motions (`athens.js`), all off when the system asks for reduced motion: the header stays at the top and slims down as you scroll, big buttons lean toward the mouse and spring back, sections on the home page rise in as you scroll to them, parts tiles lift under the mouse, and a round button takes you back to the top once you scroll down a little.
  - **Auto design settings.** Rail length, slowest speed off the rail, lowest stability, glue and paint weight, fin stock (balsa or plywood), motor size, single-use motors only, store parachute sizes, and gusts. The Conditions page has an optional gusts field, filled in from the forecast.
  - **Guide tab (new).**
    - a shopping list with this rocket's sizes
    - build steps with this rocket's measurements (tube lengths, fin slot positions, ring positions, rail button positions, nose weight, CG)
    - a launch-day checklist and safety notes
    - tick-offs saved per rocket, and a print-friendly layout
  - **Data tab (new).**
    - **Team launch log.** Flights shared from any computer (Firestore collection `flights`) show up in everyone's log, marked "team"; earlier flights can be shared with one click. Needs the latest `firestore.rules` published.
    - **Launch log.** Each real flight is kept with the prediction at the time, the contest score, the parachute, the nose weight and whether the eggs survived. Download and import as CSV (the team log's columns plus extras), or load the team's 2025 flights.
    - **What your launches say.** Real ÷ predicted height and time, a corrected prediction for the design on screen, and a chart of real against predicted apogee. With flights at different weights it learns the height each gram costs.
    - **Between flights: what to change.** From the last flight's height and time: how many grams of nose weight to add or take out, and what parachute size gives 38.5 s (nearest standard size, or the exact size with a spill hole), with quick fixes at the field. One button puts the change on the design; another simulates it.
    - **Field card.** A printable grid from the last simulation: for each nose weight (10 g steps round the target) the liftoff weight and apogee, and the flight time with each parachute size. The best combination and the 37–40 s cells are highlighted; it corrects itself with logged flights; clicking a time puts that combination on the design.
  - **More materials** for the builder:
    - tubes: Kraft phenolic, Blue Tube, carbon fiber
    - woods: lite plywood, spruce, pine
    - foams: foam board, Styrofoam, Depron
    - plastics: polycarbonate, acrylic, nylon, TPU, ASA
    - other: epoxy
    - fabrics: light ripstop, 1 mil film, Mylar, silk
  - The status bar explains liftoff, stability, rules and apogee when you hover over them.
  - Plainer message when the simulation worker is off.
