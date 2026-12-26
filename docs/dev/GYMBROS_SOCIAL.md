# Gymbros: chat, planned sessions, sessions built together, battle

Spec agreed with the owner on 2026-12-18. Built in three steps, one Netlify build each,
tested at the gym before the next.

## Who is a gymbro (changed on 2026-12-24)

Two people who follow each other, both follows accepted and nobody blocked. There is no request
or list of its own any more: `gymbro_ids(uid)` (0013_mutual_gymbros.sql) reads it from `follows`.

- It opens messages, live sessions, battles and gymbros-only posts, on the server and in the app
  (`rel === 'ok' && back`, `isGymbro` in `lib/social.js`).
- One stops following: the conversation stays readable, nobody writes in it (`not-gymbros`), and
  its live channel is closed to both.
- An invite link (Settings, Refer a friend) makes both follow each other when the account is made.
- The links from before are in `gymbros`, kept: 0013 turns each accepted one into two follows, and
  its triggers do the same for those the version online until the deploy still makes or removes.
- A gymbro with no username yet shows under their sign-up name, to their gymbros only.

## Step 1: chat and session proposals

- Conversations: private (two gymbros) and groups (any gymbros, a name).
- Messages: text, emoji reactions (💪 🔥 👍 😂 ❤️), a shared performance card (a record or a
  finished workout), and a session proposal card.
- Session proposal: date, time, a session (one of mine, or a shared draft from step 2).
  The other side can accept, decline or propose another time (which the first side accepts or
  counters). Once accepted:
  - it lands in both plans on that day;
  - both get a push reminder one hour before, with the session's exercises.
- Push on every new message, unless the app is open on that conversation.
- Delivery: Supabase Realtime (postgres changes on `chat_messages`, RLS: members only). The
  browser gets its Supabase access token from `GET /api/realtime/token` (the Netlify function
  keeps the refresh token in its cookie) and speaks the Realtime websocket protocol directly, no
  supabase-js. Writes go through the Netlify function (`/api/chat/*`), so membership is checked
  server-side with the service role.

## Step 2: session built together (two people)

- A shared draft: both add, remove and reorder exercises before the day; each sees the other's
  changes. Starting it gives both the same exercise list.
- Each keeps their own weights and reps (their own progression), and sees the other's sets live
  (the existing live session). Each set is saved to its author's account.
- Battle mode, ticked when the draft is created:
  - winner rule chosen at creation: by heaviest load per exercise (1 point per exercise), by
    total volume (weight × reps over all sets), or both (points, then volume breaks a tie);
  - raw loads, no bodyweight scaling;
  - the result screen at the end shows who won, points per exercise, total volume, sets.

## Step 3: history of the duo

- Every session done together: both performances side by side, exercise by exercise.
- Duo stats: sessions together, weeks in a row, total volume, total sets, battles won by each.
- Per-exercise comparison: both progress curves on one chart.
- Records each broke during sessions together.

## Limits for now

- Sessions together and battle: two people. Groups are for talking and proposing.
- No photos in the chat.
