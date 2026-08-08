# Wings of Fury — Modern

A modern reinterpretation of Brøderbund's 1987 Apple II carrier-strike game,
rebuilt from scratch for the browser.

Nothing from the original is reused. The sprites, sounds and code of *Wings of
Fury* remain the property of their rights holders; what carries over here is the
**design** — the Hellcat, the carrier, the ordnance choice, the trap-to-rearm
loop, and the 21-sortie career across seven ranks. Everything you see and hear
is generated at runtime.

## Running it

The quickest way is the prebuilt single file — open `dist/wings-of-fury.html`
straight off disk, no server needed.

To run from source, ES modules will not load over `file://`, so serve the folder:

```sh
cd wings-of-fury
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static server works (`npx serve`, `npx http-server`, GitHub Pages). There is
no package manager and no dependencies.

Rebuild the single-file version after changing anything under `src/` or `css/`:

```sh
node tools/bundle.mjs
```

It flattens the modules and the stylesheet into one classic script, which is
also what makes the file work without a server. The build fails loudly if two
modules ever declare the same top-level name.

## Controls

| Input | Action |
|---|---|
| `W` / `S` or `↑` / `↓` | Pitch nose up / down |
| `D` / `A` or `→` / `←` | Throttle up / down |
| `Space` | Machine guns |
| `Enter` / `Shift` | Release selected ordnance |
| `G` | Landing gear and arrestor hook |
| `Esc` / `P` | Pause · `R` restart sortie · `M` mute |

Gamepads are picked up automatically. On touch devices a thumbstick and two
buttons appear.

## The sortie

1. **Launch.** You start on the catapult. Run the throttle up past 50%, then
   hit fire for the cat shot.
2. **Strike.** Destroy every installation on the island and sink every ship.
   The tactical strip along the bottom shows what is left.
3. **Recover.** Objectives alone do not end the mission — you have to get the
   aircraft back on the deck. Line up from astern, gear down, under 520 knots,
   wings level, settling gently. Catch a wire and you refuel, rearm and get
   patched up; miss and you go around.

Three aircraft per sortie. Lose them all, or lose the *Valiant*, and the sortie
is failed.

## Ordnance

You always carry six .50 calibre guns. At the carrier you pick one thing to hang
underneath:

| Load | Count | Good against |
|---|---|---|
| 100 lb bombs | 30 | Barracks, huts, soft targets. Level pass, low. |
| 5" HVAR rockets | 15 | Bunkers, flak pits, armour. Fires along the nose. |
| Mk-13 torpedoes | 3 | Ships, and only ships. |

A torpedo dropped too high, too fast or too steep will broach and be wasted.
Your own bomb blast will damage you if you press the attack too low.

## What is different from the original

**A real flight model.** Lift comes from airspeed and angle of attack against a
thin-airfoil lift curve with a genuine post-stall collapse; drag is split into
parasite and induced terms; air thins with altitude, which costs both power and
lift and gives the aircraft an honest service ceiling. The aircraft is trimmed
for one g, so — as with the real thing — power controls altitude and attitude
controls speed. You can loop it, stall it and spin it in.

**Localised damage.** Hits degrade the engine, the controls and the fuel system
separately, and the HUD shows which. A holed engine loses power and streams
smoke; damaged controls go sluggish.

**Everything is procedural.** Terrain is seeded value noise, so a given sortie
always builds the same island — and bombs dig real craters into it. Aircraft,
ships and installations are drawn as vector shapes, so it stays sharp at any
resolution. All audio is synthesised with the Web Audio API: the engine is a
pair of detuned saws driven by RPM, explosions are enveloped noise.

**Modern presentation.** Time of day and weather per sortie, parallax cloud
layers, a glideslope indicator for the approach, an objective tracker, a
scoring multiplier for chained kills, and progress saved to `localStorage`.

## Layout

```
index.html
css/style.css
src/
  main.js                 bootstrap, frame loop, menu wiring
  core/
    math.js               vectors, angles, seeded PRNG, value noise
    input.js              keyboard + gamepad + touch, one action map
    audio.js              Web Audio synthesis, no sound files
    fx.js                 camera, particles, floating text
  world/
    backdrop.js           sky, weather, sea, horizon
    carrier.js            USS Valiant: catapult, wires, AA battery
    island.js             terrain, craters, installations, infantry
    ships.js              destroyers through carriers, with turrets
  entities/
    plane.js              flight model, player aircraft, enemy AI
    ordnance.js           bullets, bombs, rockets, torpedoes, flak
    destructible.js       shared damage/destruction base
  game/
    game.js               world build, simulation, damage, state machine
    missions.js           the 21-sortie campaign
  ui/
    hud.js                canvas instruments, tactical strip, approach aid
    screens.js            title, briefing, rearm, debrief
tools/bundle.mjs          flattens everything into dist/wings-of-fury.html
```

## Credits

*Wings of Fury* (1987) was written by Steve Waldo and published by Brøderbund.
This is an independent reinterpretation, not affiliated with or endorsed by the
original authors or publisher.
