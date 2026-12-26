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
| Guessing passwords or invite codes | attempts counted in Postgres, 429 + Retry-After | `security-core.mjs` LIMITS, `rate_hit` in `0012_security.sql` |
| Flooding the site | 300 calls a minute per address, stopped by Netlify | `functions/api.mjs` rateLimit |
| Another site acting for a member | Origin checked, JSON only | `refuseCrossSite` |
| Listing usernames, or passing for the founder or support | `/api/handle` counted per address, official names refused | LIMITS, `lib/handle.js` |
| Pointing push at a private network | only the browsers' real push services | `push-core.mjs` PUSH_HOSTS |
| Running up the Claude bill | allowed models, size of a question, 120 a day per account | `coach-proxy.mjs`, LIMITS |
| Weak or leaked passwords | 12 characters, common ones refused, Have I Been Pwned (5 characters of the hash) | `passwordProblem` |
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
- Two-step sign-in on Supabase, Netlify, GitHub and Anthropic; a monthly limit in the Claude Console.
- Backups: Supabase's free plan keeps none.

## Known limits

A member can always read their own data, and what others chose to show them. An account whose phone
or mailbox is taken over is taken over here too. Counting attempts by name means a stranger can make
someone wait before signing in again (sessions already open are not affected).
