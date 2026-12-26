# GymTrack: social profiles

Asked for on 2026-12-23: a profile tab, followers, published records, "so people can show off to
each other and push each other", better than Hevy without overloading the screen.

## Rules

- Every account has a username, so a profile (2026-12-25). Signing up asks for one; an account from
  before gets a full screen for it (`HandleGate`) that only signing out leaves. It waits while a
  workout is running and while the server cannot be asked. The profile starts **private**.
- A username is 7 to 20 letters, digits, dots and underscores, a letter or digit first, and unique
  (`frontend/src/lib/handle.js`, used by the app and the server alike). A taken one comes with three
  that are free. Names that look official (gymtrack, admin, support, ceo...) are refused.
- One exception: the founder's, `ceo`, shown as CEO with a gold badge. The server leaves it to the
  account that has it, or, were it given up, to the one support writes to (`SUPPORT_EMAIL`).
- Signing in takes the username, the e-mail address, or the sign-up name of before.
- **Public**: any GymTrack account finds it and follows at once. **Private**: a follow is a request;
  until accepted only the card shows (username, picture, bio, counts).
- Two people who follow each other are gymbros (GYMBROS_SOCIAL.md): they see each other's full
  profile, write to each other, train together live and battle. Following alone gives none of that.
- Nothing is published by itself. The Publish button is on the finish screen and on the profile.
- Body weight, measurements, notes and routines are never sent. `cleanStats` and `cleanPost`
  (`netlify/social-core.mjs`) keep a fixed list of fields and drop the rest.
- Blocking hides each from the other everywhere, ends the follows (so they are gymbros no more), and stops the
  private chat. A report goes to the support account.
- No photos yet (small database). A post's `data` can take one later.

## Where things are

| Part | File |
|---|---|
| Tables | `supabase/migrations/0010_social.sql` (RLS on, no policies: the function's key only) |
| Routes | `netlify/social-core.mjs`, wired in `api-core.mjs`, `/api/social/*` |
| The numbers (pure, tested) | `frontend/src/lib/social-stats.ts` |
| The username field, the screen, the badge | `components/Handle.jsx`, `GET /api/handle` |
| Calls and state | `frontend/src/lib/social.js` |
| Screens | `views/Profile.jsx`, `views/Person.jsx` (`/u/:id`), `views/People.jsx` |
| Parts and sheets | `components/Social.jsx`, `ProfileEdit.jsx`, `PublishSheet.jsx` |

My own profile is computed from the log on the device, so it works signed out and offline. The
server keeps the copy others read; `syncStats` sends it a few seconds after a workout changes, only
when the numbers changed and only for an account with a profile. A copy from weeks ago is aged when
read (`agedStats`), so an old streak does not stay lit.
