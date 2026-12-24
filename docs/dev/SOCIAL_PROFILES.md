# GymTrack: social profiles

Asked for on 2026-12-23: a profile tab, followers, published records, "so people can show off to
each other and push each other", better than Hevy without overloading the screen.

## Rules

- Nobody has a profile until they make one. Without it an account cannot be found, opened, followed
  or commented on. Private or public is asked when it is made, with no default ticked.
- **Public**: any GymTrack account finds it and follows at once. **Private**: a follow is a request;
  until accepted only the card shows (username, picture, bio, counts).
- Gymbros always see each other's full profile. Following gives no access to the chat or to live
  sessions: that stays between gymbros, and asking for it from a profile needs both to follow each
  other, because a gymbro sees the sign-up name.
- Nothing is published by itself. The Publish button is on the finish screen and on the profile.
- Body weight, measurements, notes and routines are never sent. `cleanStats` and `cleanPost`
  (`netlify/social-core.mjs`) keep a fixed list of fields and drop the rest.
- Blocking hides each from the other everywhere, ends the follows and the gymbro link, and stops the
  private chat. A report goes to the support account.
- No photos yet (small database). A post's `data` can take one later.

## Where things are

| Part | File |
|---|---|
| Tables | `supabase/migrations/0010_social.sql` (RLS on, no policies: the function's key only) |
| Routes | `netlify/social-core.mjs`, wired in `api-core.mjs`, `/api/social/*` |
| The numbers (pure, tested) | `frontend/src/lib/social-stats.ts` |
| Calls and state | `frontend/src/lib/social.js` |
| Screens | `views/Profile.jsx`, `views/Person.jsx` (`/u/:id`), `views/People.jsx` |
| Parts and sheets | `components/Social.jsx`, `ProfileEdit.jsx`, `PublishSheet.jsx` |

My own profile is computed from the log on the device, so it works signed out and offline. The
server keeps the copy others read; `syncStats` sends it a few seconds after a workout changes, only
when the numbers changed and only for an account with a profile. A copy from weeks ago is aged when
read (`agedStats`), so an old streak does not stay lit.
