# GymTrack: machines by brand

Find the exact machine of your gym ("Technogym, Selection 900, Leg Extension"), add it to a
routine, and keep its weights apart from the same exercise on another maker's machine. It comes on
top of the exercises: every machine opens an exercise that is already in the catalogue.

- `frontend/src/lib/machines-data.js`: about 2,190 machines of 26 makers, loaded the first time a screen
  asks. Each has the name on the machine, a kind (the exercises done on it, a drawing), the address
  of its official page and, when that page says so, plates or weight stack.
- `frontend/src/lib/machine-diagrams.js`: our own drawings, one per kind of machine.
- `frontend/src/lib/machines.ts` (tests beside it): search, "which machine", last time on a machine.
- `frontend/src/components/Machines.jsx`, `views/Machines.jsx`: the sheets and the `/machines` screens.

**Where the choice lives.** In `S.exGym`, openGym's "separate numbers per gym" (`lib/gym-split.js`):
the brand there is now a full label, `Technogym · Selection 900 · Leg Extension` (90 characters at
most, the key `-` when no gym is set up). Saved workouts keep it as `entry.brand`. "Last time", the
opening rows and the progression follow it with no code of their own. `S.machineBrands` lists the
brands marked "In my gym".

**Sources and rights.** Only names and page addresses, read from the makers' own sites on
2026-12-31 (Body-Solid: from a shop that sells it). No picture, logo or text is copied: the app links
to the official page for the photo. Makers whose site refuses automated reading (Panatta, Nebula,
Freemotion) are left out; "My machine is not listed" covers them and everything else.
`docs/dev/machines/` keeps the scripts that built the list, in the order collect, collect2, titles,
build, final.
