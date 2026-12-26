# GymTrack: the news feed on Home

Asked for on 2026-12-24. Home becomes the feed; what Home shows today moves to the Profile tab.
Built, except photos: `views/Feed.jsx`, `views/Post.jsx`, `views/Activity.jsx`, `views/MySpace.jsx`
(the former Home), `lib/feed.ts`, `lib/social.js`, `netlify/social-core.mjs`. Needs the migration
`supabase/migrations/0011_feed.sql` before the code is deployed.

## Screens

**Home, the feed**
1. Header: GymTrack, find people (with the number of requests), messages (unread), activity bell.
2. One slim row for today's session ("Upper 3 · Start", or "Done"). It keeps training one tap away.
3. Posts of the people you follow, your gymbros and your own, newest first, 20 at a time.
4. People you may know, as a row of cards to swipe, after the third post; first when the feed is
   short. Each card says why ("Followed by Mehdi") and can be dismissed for good.
5. End of the feed: "You are up to date", then Find people. No endless scroll of strangers.

**Profile, two parts**
- *Mon espace*, marked "Privé" (only me): week, today's session, food, weight, Spotify, shortcuts: today's Home, as is.
- *Vitrine*, marked "Public", or "Abonnés" on a private account (what others see): lifts, activity, posts, records.

**A post on its own** (`/p/:id`): what a notification or a shared link opens, comments unfolded.

**Activity** (the bell): new followers, requests to answer, reactions, comments. Reactions are
grouped ("Mehdi and 2 others"). Unread ones carry a dot.

## Rules

- The feed shows only posts the reader may open today: audience, private accounts and blocks are
  checked on the server at every read, as `GET /api/social/posts` does.
- Newest first, no ranking by a score.
- Someone with no profile sees their day row, one card to create a profile, and the cards of people.
- Signed out or offline: the day row, and the last feed read if there is one.
- One request per opening of Home (through `/api/batch`), and pull to refresh. No polling: every
  call is billed.
- Notifications: a follower, a request and a comment at once; reactions grouped, one an hour at most.

## Server

- `GET /api/social/feed?before=` : posts of followed people, gymbros and mine, with author cards,
  reaction and comment counts. The tables exist (0010); an index on `posts (created_at)` may help.
- `GET /api/social/activity` and a "seen at" date (`POST /api/social/seen`); reactions are dated since 0011.
- `POST /api/social/hide`: out of my feed, or out of my suggestions.
- `GET /api/social/post?id=`.

## Speed

The database is in Ireland, Netlify runs the function in Ohio (choosing the region needs its Pro
plan). Measured 2026-12-25: two calls in a row from the function take 0.8 s. So:

- A route asks everything it can at once (`Promise.all`); `social-core.test.mjs` counts the waits.
- What was read is kept on the device and shown first (`kept` in `lib/social.js`, `gt_feed:`), then
  brought up to date. Signing out clears both.

## Left to do

- Better suggestions, from who follows whom.
- Photos in a post: storage, resizing on the phone, a report button, deletion with the account.

## To settle

- (Settled 2026-12-24: the two parts are "Mon espace" and "Vitrine", with who sees them on the button.)
- (Settled with the mock-up, 2026-12-24: the app opens on the feed, and nothing is published by itself.)
