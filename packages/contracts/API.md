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
- The one exception is a built-in bot's trace, which comes with its script and is public. A visitor can get only `builtInTraceSchema`, which has no field for a player and accepts only a built-in bot's name. For anyone else's bot, the answer is `signed-out` or `not-your-bot`. The server must choose by who owns the bot, because no schema can tell whose script it holds. **(new)**
- Another player's version gives `not-found`, the same as one that doesn't exist. A retry checks this before `not-retryable`. **(new)**
- Responses that aren't public send `Cache-Control: no-store`. So does every trace, even a built-in bot's, because the same address can also hold a private one. **(new)**
- No response has an email address or a Google ID, not even the player's own. An ID is a random UUID that the server makes, unrelated to the Google ID. **(new)**
- Strings in public responses are listed words or match a short pattern. The only one a person chooses is the display name. **(new)**

## Names

- A display name is 3 to 20 letters, digits, `_` or `-`. The letters are A to Z only, and it needs at least one, so that a name can't be a bare number like a Google ID. **(new)**
- It is only ever what the player typed. The server never fills it in from Google's data. **(new)**
- A player needs one before they submit. Without it, the answer is `name-required`. **(new)**
- They can change it at any time, and earlier matches then show the new one. **(new)**
- Every submission needs a bot name: 1 to 40 characters on one line, at least one of them visible. **(new)**

## Requests

- A body is JSON, up to 64 KB, and is measured before it's parsed. The largest valid submission is under half of that. **(new)**
- Unknown fields are refused, so a submission can't carry a result, a rating or a seed. Google's callback is the exception, because Google adds fields: there they are ignored. **(new)**
- Measure a script with `measureProgram` first, and answer `script-over-limit` if it's too big. Then check the whole body. **(new)**
- The PRD's 10 KB limit is on script text, which the server never receives. The editor checks it. **(new)**

## Signing in

- `returnTo` is a path on this site, up to 200 characters, of letters, digits, `_`, `-`, `/` and a simple query. Any other gets `invalid-request`. **(new)**
- Both sign-in addresses are page loads, so nobody would be there to read an error. Every other failure, at the start or on the way back, goes to `returnTo` with `?signInError=cancelled` or `?signInError=failed`, or to the home page if `returnTo` isn't known. The page shows the message and a way to retry. **(new)**
- `returnTo` can already have a `signInError` from an earlier try. The server removes it before every redirect, so a successful sign-in never shows an old failure. **(new)**

## Errors

- An error is `{ "error": "<code>", … }`, with the status in `apiErrors`. There is no message: the page chooses the words. **(new)**
- Never send a Zod message, because it can repeat what was sent and be larger than the request. `invalidRequest` turns a failed check into an error with at most 10 problems. **(new)**
- Any endpoint but the two that redirect can answer `rate-limited`, with a `Retry-After` header. The server tasks set the limits. Watching a match and reading a trace each rerun it, so they need one most. **(new)**

## Ranking

- A version is `ranking`, then `ranked` or `failed`. While it's `ranking`, poll `GET /api/versions/:id`. **(new)**
- A series counts, and its matches become public, when all 10 are finished. A failed run keeps the series it finished, and a retry continues from there. **(new)**
- `matchesPlayed` never exceeds `matchesTotal`, and covers at least the finished series. An opponent has one series in a run, and a match is in one series. The schema refuses anything else. **(new)**
- A match in a series has `byEnergy` if its winner won because it took more energy, on equal health. A match in a player's list says the same with its `reason`. **(new)**
- Only the active version can be retried. A retry doesn't use up one of the day's 10 submissions, and a failed run doesn't stop the player from submitting a new version. **(new)**
- Ratings are sent as whole numbers and changes to one decimal, but the server keeps the fraction. `opponentRating` is from before the series. `ratingAfter` and `rank` are from when the run finished. **(new)**

## Lists

- **Leaderboard:** everyone who has submitted a version, and the built-in bots. Pages have 10 players, or up to 50 with `pageSize`. A page past the end is empty. A rank is a position, so no two players share one. The win rate is a whole percentage, rounded half up. Its entries and total come from one snapshot of the database, so they agree. **(new)**
- **Wins, draws and losses:** an entry has them as `record`, if the request has the header `Bot-Arena-Include: record` (`RECORD_HEADER`). They count the matches of all series in `seriesPlayed`, and the win rate is worked out from them. The schema refuses anything else. Without the header, the answer is the same as before there was a `record`, because a page that was opened back then refuses a field it doesn't know. A server from back then ignores the header, though it would refuse a new query field, so a page must do without `record`. **(new)**
- **Matches:** 20 at a time. For older ones, send the last match's ID as `before`. New matches then don't shift the list. If `before` isn't one of the player's matches, the list is empty. **(new)**
