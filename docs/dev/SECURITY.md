# GymTrack: security

What protects the hosted GymTrack (Netlify + Supabase), where it lives, and what has to be set by
hand. The audit of 2026-12-24 is the reason for most of it.

## Who can reach what

- **The page** holds no secret. The session is an HttpOnly, Secure, SameSite=Strict cookie limited to
  `/api`. The only token a script can read is the short-lived one for the live chat.
- **`/api/*`** (`netlify/api-core.mjs`) is the only way to the data. It uses Supabase's secret key and
  decides, route by route, who may see what.
- **Supabase directly**: a visitor gets nothing. A signed-in member may read the conversations they are
  in (needed by the live chat) and nothing else, and can write nothing.

## In the code

| Risk | Answer | Where |
|---|---|---|
| Guessing passwords | on one account: 10 tries in 30 minutes and 40 a day from one address, 30 an hour and 100 a day from anywhere, whichever of its names is typed; 30 in 15 minutes from one address over all accounts | `security-core.mjs` LOGIN_*, `api-core.mjs` loginTry |
| Opening accounts in bulk (sign-ups need no code) | 15 an hour per address, counted in Postgres; the panel's switch closes sign-ups at once, its monthly budget caps the Coach | `security-core.mjs` REGISTER_IP, `admin-core.mjs` settings |
| Guessing invite codes | attempts counted in Postgres, 429 + Retry-After | `security-core.mjs` REGISTER_IP, `rate_hit` in `0012_security.sql` |
| Reaching the owner's panel | one account, password asked again, signed two-hour pass, 404 to anyone else ([ADMIN.md](ADMIN.md)) | `admin-core.mjs`, `0014_admin.sql` |
| Getting paid access without paying | the price and the state of a subscription are the server's and Stripe's, never the page's; Stripe's messages are signed and less than 5 minutes old ([ADMIN.md](ADMIN.md)) | `pro-core.mjs`, `0016_pro.sql` |
| Flooding the site | 300 calls a minute per address, stopped by Netlify | `functions/api.mjs` rateLimit |
| Another site acting for a member | Origin checked, JSON only | `refuseCrossSite` |
| Listing usernames, or passing for the founder or support | `/api/handle` counted per address, official names refused | LIMITS, `lib/handle.js` |
| Pointing push at a private network | only the browsers' real push services | `push-core.mjs` PUSH_HOSTS |
| Running up the Claude bill | allowed models, size of a question, 120 a day per account | `coach-proxy.mjs`, LIMITS |
| Weak or leaked passwords | 12 characters, common ones refused, Have I Been Pwned (5 characters of the hash) | `passwordProblem` |
| Taking an account through "forgotten password" | the code goes to the account's own mailbox, once, for an hour; 6 tries an hour and 20 a day per account; the same answer whether or not there is an account; the code alone signs nobody in, and every other device is signed out | `api-core.mjs` /api/login/forgot |
| One invite used twice | taken before the account is made, never reopened | `duo-core.mjs` claimInvite |
| A blocked person still reaching you | every write in a private chat, and its live channel | `chat-core.mjs` shut, `chat_live_ok` |
| Speaking as someone else live | the sender is worked out, never read from the message | `frontend/src/lib/chat.js` onBroadcast |
| Injected scripts, framing | Content-Security-Policy and the other headers | `netlify.toml`, `harden` |

`COACH_MODELS` (Netlify, optional): the Claude models members may use, comma-separated. The first
one answers when another is asked for. Unset: Claude Haiku 5.5 only.

A new route that writes, sends something to someone, or costs money gets a line in LIMITS. A new
table gets row level security and grants for `service_role` only.

## To set by hand

- Supabase, Authentication: new sign-ups off (accounts are made by the server, with an invite); Site
  URL and redirect URLs on the live address; minimum password length 12; secure password change on.
- Supabase, Realtime settings: "Allow public access" off, once every phone has the version that
  joins private channels (the release with `0012_security.sql`).
- Supabase, Authentication, Attack Protection: CAPTCHA on (Cloudflare Turnstile, free). A password can
  also be tried at Supabase itself, past our counts, by whoever has the publishable key (any member
  does): Supabase alone stops that at 150 tries in 5 minutes per address. The CAPTCHA closes it, and
  the app shows none: the server signs in with its own key, which Supabase lets through. Only once
  the version that does so is live, or nobody can sign in.
- Two-step sign-in on Supabase, Netlify, GitHub and Anthropic; a monthly limit in the Claude Console.
- Backups: Supabase's free plan keeps none.

## Forgotten password, by e-mail

`POST /api/login/forgot` has Supabase send its digits (8, or as many as its settings say), `/code`
takes them and leaves a signed cookie good for ten minutes, `/password` sets the new password. What
Supabase needs, once, in its dashboard (Authentication, Emails):

- SMTP settings: a mailbox that is GymTrack's own (Gmail: host `smtp.gmail.com`, port 465, the full
  address as user name, an app password). Without it Supabase writes only to its own project's team.
- Template "Reset password": the subject `{{ .Token }} : ton code GymTraack` and the body of
  `supabase/templates/reset-password.html`. The stock template has a link and no code.

The owner's account opens the panel (ADMIN.md), so whoever has the owner's mailbox has the panel:
two-step sign-in on it.

## Known limits

A member can always read their own data, and what others chose to show them. An account whose phone
or mailbox is taken over is taken over here too. Counting attempts by name means a stranger can make
someone wait before signing in again (sessions already open are not affected).
