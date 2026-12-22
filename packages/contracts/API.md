# API, version 1

What the web app and the server send each other. The schemas in [`src/api`](src/api) define the format, `endpoints` lists every endpoint with its errors, and `apiExamples` in [`fixtures/api.ts`](fixtures/api.ts) has an example of every response. The [PRD](../../docs/Bot%20Arena%20PRD.md) and [architecture.md](../../docs/architecture.md) have the rules behind it. Details they leave open are marked **(new)**.

## Endpoints

| Endpoint                          | Who can use it    | What it does                                                                       |
| --------------------------------- | ----------------- | ---------------------------------------------------------------------------------- |
| `GET /api/auth/sign-in/google`    | public            | Sends the browser to Google **(new)**                                              |
| `GET /api/auth/callback/google`   | public            | Where Google sends the browser back to. It goes on to the page they left **(new)** |
| `POST /api/auth/sign-out`         | public            | Ends the session, if there is one **(new)**                                        |
| `GET /api/me`                     | signed-in         | The player and their active bot                                                    |
| `PUT /api/me/name`                | signed-in         | Sets the display name **(new)**                                                    |
| `POST /api/versions`              | signed-in         | Submits a script as an AST and starts ranking it                                   |
| `GET /api/versions/:id`           | owner             | The script, and the ranking's progress or results                                  |
| `POST /api/versions/:id/retry`    | owner             | Continues a ranking that failed **(new)**                                          |
| `GET /api/matches?player=`        | public            | A player's ranked matches, newest first                                            |
| `GET /api/matches/:id`            | public            | A match's event log and who played                                                 |
| `GET /api/matches/:id/trace?bot=` | owner-or-built-in | One bot's script and trace                                                         |
| `GET /api/leaderboard`            | public            | One page of the rankings                                                           |

## Who sees what

- Only an owner gets a script, a trace or a bot name. A bot name is private because it is free text. Everyone else sees the player's display name. **(new)**
- The one exception is a built-in bot's trace, which comes with its script and is public. A visitor can get only `builtInTraceSchema`, which has no field for a player and accepts only a built-in bot's name. For anyone else's bot, the answer is `signed-out` or `not-your-bot`. The server must choose by who owns the bot, because no schema can tell whose script it holds.
- Another player's version gives `not-found`, the same as one that doesn't exist.
- No response has an email address or a Google ID, not even the player's own.
- Strings in public responses are listed words or match a short pattern. The only one a person chooses is the display name: 3 to 20 letters (A to Z), digits, `_` or `-`.
- A player can change their display name at any time. Earlier matches then show the new one. **(new)**

## Requests

- A body is JSON, up to 64 KB, and is measured before it's parsed. The largest valid submission is under half of that. **(new)**
- Unknown fields are refused, so a submission can't carry a result, a rating or a seed.
- Measure a script with `measureProgram` first, and answer `script-over-limit` if it's too big. Then check the whole body.
- The PRD's 10 KB limit is on script text, which the server never receives. The editor checks it.
- `returnTo` is a path on this site, up to 200 characters, of letters, digits, `_`, `-`, `/` and a simple query. **(new)**

## Errors

An error is `{ "error": "<code>", … }`, with the status in `apiErrors`. There is no message: the page chooses the words. Never send a Zod message, because it can repeat what was sent and be larger than the request. `invalidRequest` turns a failed check into an error with at most 10 problems. **(new)**

Google's callback never answers with an error, because nobody would be there to read it. It goes to the page the player left, or to the home page if that isn't known, with `?signInError=cancelled` or `?signInError=failed`. **(new)**

## Ranking

- A version is `ranking`, then `ranked` or `failed`. While it's `ranking`, poll `GET /api/versions/:id`.
- A series counts, and its matches become public, when all 10 are finished. A failed run keeps the series it finished, and a retry continues from there. **(new)**
- Only the active version can be retried. A retry doesn't use up one of the day's 10 submissions, and a failed run doesn't stop the player from submitting a new version. **(new)**
- Ratings are sent as whole numbers and changes to one decimal, but the server keeps the fraction. `opponentRating` is from before the series. `ratingAfter` and `rank` are from when the run finished. **(new)**

## Lists

- **Leaderboard:** everyone who has submitted a version, and the built-in bots. Pages have 10 players, or up to 50 with `pageSize`. A page past the end is empty. A rank is a position, so no two players share one. The win rate is a whole percentage, rounded half up. **(new)**
- **Matches:** 20 at a time. For older ones, send the last match's ID as `before`. New matches then don't shift the list. If `before` isn't one of the player's matches, the list is empty. **(new)**
