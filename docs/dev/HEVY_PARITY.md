# GymTrack: what Hevy has and we do not (2026-12-24)

The owner wants the same feature set. Checked against the code, not the README. Features only: no
Hevy text, picture or layout is copied.

## Already here
Empty workout, routines, workout clock with pause, saved workouts edited after the fact, back-dated
workouts, warm-up / drop / failure sets, supersets and circuits with auto-scroll, last time per
routine or any routine (`lastFrom`), rest timer per exercise, warm-up and plate calculators, RPE/RIR,
live records, folders, rotation, save a workout as a routine, own exercises and copies, notes,
muscle map and sets per muscle, strength levels, measurements, progress photos with before/after,
calendar, week streak, month story and year review, Strong and Hevy import, CSV export, session
builder, AI Coach, chat, live sessions together, battle and duo history.

## Partly here
- Records per exercise: best weight, estimated 1RM and a reps table; no best set volume, best
  session volume, or link from a record to its workout.
- Programmes: types and starter plans, no library with filters (level, goal, equipment).
- Program generator: the Coach and the session builder, no guided questionnaire with progression.
- Sharing: routine and workout yes, whole folder no.
- Strava, webhooks, API tokens, calendar feed: written for openGym's own server (`api/`), not
  available on ours (`netlify/`).
- Progress photos stay on the device: our server has no media routes.

## Missing
1. Feed: gymbros' finished workouts, likes, comments, workout copy, per-workout privacy.
2. Profiles: bio, counts, public/private, follow requests, block and report.
3. Comparison on any period and rankings between friends (battle covers one session only).
4. Discover, gyms and gym rankings: only useful with many users, needs moderation first.
5. Coach space for human coaches (roadmap).

## Needs the native app
Apple Watch, Wear OS, widgets, Live Activity, lock-screen controls, Apple Health, Bluetooth heart
rate on iPhone.
