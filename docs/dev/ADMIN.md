# GymTrack: the owner's admin panel

`/admin` (that is `/#/admin`), for one account: the one whose e-mail is `SUPPORT_EMAIL` in Netlify.
Built: the measures, the overview with its score, the accounts and the Coach's cost (step 1, SQL
0014); actions on an account, support, referrals, switches, announcements and the log (step 2, SQL
0015); subscriptions, with the sale closed (step 3, SQL 0016).

## Who gets in

- The server decides (`netlify/admin-core.mjs`). To anyone else every `/api/admin/*` route answers
  404, the same as a route that does not exist. `me` tells the owner's app so with `owner: true`.
  It is not `admin`, which is openGym's own dashboard and needs openGym's server.
- The password is asked again. It is checked by signing in, and the session that opens is ended at
  once. Five tries per 15 minutes. A right one gives a signed `gt_admin` cookie (HttpOnly, two
  hours), worth nothing without the session it was given to.
- Entries and refused passwords go into `admin_log`.

## What is measured

| What | Where | Since |
|---|---|---|
| Seconds on screen, openings, per person and day | `app_use` | the day 0014 is live |
| Who has the app open, or a workout running | `app_presence` | same |
| Coach requests, tokens and dollars, per person and day | `coach_use` | same |
| Workouts per day | counted from the synced data, never copied | always |
| Who invited whom | `gymbro_invites` | always |

`lib/use-time.ts` sends `POST /api/seen` when the app opens, every 5 minutes on screen, when a
workout starts or ends, and when it is left. The database never adds more seconds than really went
by since the last one. The Coach's tokens are read from Claude's answer as it streams through
(`countUsage` in `coach-proxy.mjs`); prices are in `admin-core.mjs`, to be kept in step with
platform.claude.com.

One question to the Coach can be several requests to Claude: the panel counts requests.

The panel gets numbers only. Messages, weight, meals, sets and questions to the Coach are not read.
The one exception is what people send to support.

## The score, out of 100

| Part | Points | All of them when |
|---|---|---|
| Did a first workout | 25 | 90 % of the accounts |
| Trained in the last 7 days | 30 | 70 % |
| More than 30 days old and here in the last 7 | 25 | 70 % |
| Brought someone who made an account | 20 | 40 % |

A part nobody can be counted in yet is left out, and the rest is scaled to 100.
A person's score: workouts in 30 days (50, all at 12), days they came out of the last 14 (30), people
brought (20, all at 2). Never trained; at risk when not seen for more than 10 days; loyal from 65.

## What it does

Every action is a `POST /api/admin/...`, finds the account by its id, and writes a line in
`admin_log`. On the owner's own account only the Coach's limit can be changed.

| Action | What happens |
|---|---|
| Write | a message in the person's support conversation (made if there is none) |
| Limit the Coach | `admin_users.coach_day`, requests a day; 0 cuts it |
| New password | a one-time code: 24 h, 5 tries, only its hash kept (`reset_codes`). The person types it on the sign-in page with a new password; their other devices are signed out |
| Suspend | Supabase's ban: signed out at the next request, cannot sign in, nothing deleted |
| Delete | for good, the name typed back |
| Support | answer (in the person's messages) and close, close, open again |
| Announce | a notification to all who take them, or to one state of accounts |

The switches (`app_settings`, one row) are read by the server at most every 30 seconds:

- sign-ups, for everyone, an invitation in hand or not;
- invitations by members, the owner keeps theirs;
- the Coach, for everyone;
- maintenance: members get 503 on everything but signing in and out, and the app shows a closed screen
  with the owner's note. A workout in progress goes on, on the device, and syncs later;
- the Coach's budget a month, in dollars. `coach_gate` is asked before every request: off, the
  person's own limit, or the month's budget.

If the settings cannot be read (0015 not run, database down), everything stays open.

## Subscriptions

`netlify/pro-core.mjs`, SQL 0016, page "Abonnements". While the sale is closed everything is free and
members see nothing of it. If the settings or someone's access cannot be read, nothing is locked.

What can be reserved (`pro_settings.feats`), each one switched on or off in the panel:

| Key | What a member without access loses once the sale is open |
|---|---|
| `coach` | Coach requests past the free ones of the month. The server refuses them (402, `gt-pro`) |
| `nutrition` | meals estimated by the Coach. Refused by the server too |
| `stats` | the performance report, structural balance, and Effort in Stats. Closed in the app only: these are sums made on the device from the person's own data |
| `ads` | nothing yet, there are no ads |

Workouts, history, records, gymbros and messages are never reserved.

Access comes from a gift (for life or until a day), a payment by hand (noted, it adds to what is
left), an invitation that carries it (`gymbro_invites.gift`, used once), or a card. The owner has
everything.

The sale opens only with a price a month, Stripe's live keys, and the owner's yes to the image licence
and the billing status. The owner is told once, by a notification, when 100 people come a day on
average over 7 days (`people_a_day`, looked at once a day by the regular tick).

Cards, through Stripe and with no SDK:

- `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in Netlify. With test keys only the owner can pay, on
  `/#/pro`, and the sale cannot open.
- The webhook is `POST /api/stripe/webhook`. In Stripe, send it `customer.subscription.created`,
  `customer.subscription.updated`, `customer.subscription.deleted` and `checkout.session.completed`.
- Stripe's page takes the card. The signed webhook says something changed, and the server then asks
  Stripe what the subscription is now, so a late or repeated event does no harm.
- The price is written in each subscription: a new price is for new members only.
- The trial is given once per account. A refused card keeps access 3 days past the end.
- Deleting an account ends its subscription first, and is refused if Stripe cannot be reached.
  Suspending stops the renewal.
- Closing the sale does not stop the cards already paying; those members keep the page to stop.

A suspended person can still read their live chat for as long as the access token in their page lasts,
one hour at most.

The panel's words are French and stay out of the locale packs: one person reads them.
