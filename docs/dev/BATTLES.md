# GymTrack: battles in posts, profiles and Stats

Two gymbros plan a session in the chat (`kind: 'proposal'`, `chat-core.mjs`), each does it on their own
phone, and both results end up in that message (`data.results[uid]`). `battleOf` (`lib/battle.js`) says
who won. This feature names both people in a published workout and counts the battles.

## The rule: nobody is shown without their yes

- The author publishes with `with` (who) and `pid` (the plan). The server checks that both said yes to
  that plan; anything else is `not-together`. Scores sent by the phone are ignored.
- Until the other person accepts, only the two of them know: `ask` on the post, `k: 'tag'` in their
  activity. Everyone else reads an ordinary post.
- On yes, both results and the head-to-head so far are copied into `posts.duo`, so an old post keeps
  its score. Without one of the two results: `unfinished`.
- Either of them can take the name out. Blocking and deleting an account do it too (trigger
  `posts_untag`, migration `0017_battles.sql`). The post stays.
- The author's choice of who reads the post still decides. It also stands on the tagged person's
  profile and in their followers' feeds, only for people who may read its author.

## Routes (`netlify/social-core.mjs`)

| Route | What |
| --- | --- |
| `POST /api/social/post` | `with`, `pid`, `names` (the author's own exercises) |
| `POST /api/social/tag` | `{ id, yes }`: accept, refuse or take out |
| `GET /api/social/together` | my sessions done together, newest first, `sent` once published |

## Screens

`components/Battle.jsx` holds the score card, the exercise rows and Stats → Battles. It is used by
`PublishSheet.jsx`, `PostCard` (`Social.jsx`) and `Stats.jsx`. Counting is in `lib/battles.ts`.
The winner can be a draw; with the rule `both`, equal points are settled by volume and the card says so.
