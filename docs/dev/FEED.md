# GymTrack: the news feed on Home (next project)

Asked for on 2026-12-24. Home becomes the feed; what Home shows today moves to the Profile tab.
Nothing here is built yet. The open points at the end are the owner's to settle.

## Screens

**Home, the feed**
1. Header: GymTrack, find people (with the number of requests), messages (unread), activity bell.
2. One slim row for today's session ("Upper 3 · Start", or "Done"). It keeps training one tap away.
3. Posts of the people you follow, your gymbros and your own, newest first, 20 at a time.
4. People you may know, as a row of cards to swipe, after the third post; first when the feed is
   short. Each card says why ("Followed by Mehdi") and can be dismissed for good.
5. End of the feed: "You are up to date", then Find people. No endless scroll of strangers.

**Profile, two parts**
- *My day* (only me): week, today's session, food, weight, Spotify, shortcuts: today's Home, as is.
- *Showcase* (what others see): lifts, activity, posts, records.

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
- `GET /api/social/activity` and a "seen at" date. `post_reactions` has no date today, so this needs
  a migration.
- `GET /api/social/post?id=`.

## Order of work

1. Post page, activity bell, notifications that open the right post.
2. Feed and its empty states, people cards.
3. Home moves into the profile; tour, shortcuts, default screen and tests follow.
4. Photos in a post: storage, resizing on the phone, a report button, deletion with the account.

## To settle

- Names of the two parts of the profile.
- Whether the app opens on the feed, or on *My day* for those who prefer it.
- Whether a finished workout is still published by hand only (today's rule) once the feed exists.
