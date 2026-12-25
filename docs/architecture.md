# Bot Arena architecture

Decisions already made, and clarifications of rules the PRD leaves open. Builders and reviewers hold changes to this file. To change an accepted decision, add a new ADR in the same PR and say why. If it alters stored data, a contract or a public URL, the owner decides.

## Layout

| Path | Package | What it holds |
|---|---|---|
| `packages/contracts` | `@bot-arena/contracts` | Schemas and types for the AST, event log, trace, map and API, plus fixtures. Human approval needed for any change |
| `packages/engine` | `@bot-arena/engine` | Pure simulation: AST in, event log and traces out |
| `packages/script` | `@bot-arena/script` | Text parser, formatter, warnings and the built-in bots |
| `packages/match-cli` | `@bot-arena/match-cli` | Command-line match runner, determinism check, benchmark, tournament and the measuring of practice's rivals |
| `apps/web` | `@bot-arena/web` | React app: workshop, viewers, ranked screens. The blocks are in `src/blocks`, loaded only where they're shown, and the 3D arena is in `src/replay/arena3d`. Sound is in `src/replay/sound`. `dev` has pages for developers only, which no build has. Playwright tests live in `apps/web/e2e` |
| `apps/api` | `@bot-arena/api` | Hono API: sign-in, submissions, ranking, leaderboard. A plain Node app on standard Postgres. Its tables are in `src/database/schema.ts`, and their migrations in `migrations` |
| `apps/vercel` | `@bot-arena/vercel` | The only code that knows about Vercel: the production build, the API's function and the migration step |

Dependencies point one way: `contracts` ← `engine` and `script` ← `match-cli`, `web` and `api` ← `vercel`. The engine never imports `script`.

## Running locally

T01 and T24 keep this section accurate. Every port is configurable, so several runs can share a machine.

You need Node 24 (`.nvmrc`) and the pnpm version in `package.json`.

```
pnpm install --frozen-lockfile
pnpm --filter @bot-arena/web exec playwright install chromium   # once, for the end-to-end tests
pnpm dev                                    # web app and API, restarting on changes
pnpm check                                  # lint, formatting, types and unit tests
pnpm format                                 # fix formatting
pnpm test:e2e                               # the whole end-to-end suite
pnpm test:e2e apps/web/e2e/home.spec.ts     # one file
```

None of these needs a database, but without one the tests that use it are skipped, and there is no ranked play. "With a database" below says how to add one.

| Variable | Used for | `pnpm dev` | `pnpm test:e2e` |
|---|---|---|---|
| `WEB_PORT` | Web app. It passes `/api` on to the API | 5173 | 4173 |
| `API_PORT` | API | 8787 | 4174 |
| `API_HOST` | The address `apps/api/src/server.ts` listens on. By default, only this machine can reach it | always 127.0.0.1 | always 127.0.0.1 |
| `DATABASE_URL` | A Postgres on localhost | none | none |

To run two at once, give each its own ports: `WEB_PORT=4273 API_PORT=4274 pnpm test:e2e`. A run stops with an error if a port is taken. An end-to-end run builds the web app and starts both servers itself. Its report is in `apps/web/playwright-report/<WEB_PORT>`.

**Browsers.** `pnpm test:e2e` runs in Chromium only, here and in CI, so that runs stay quick while features are being built. The owner decided this on 2026-12-23, and #36 brings Firefox and WebKit back. The PRD still supports Chrome, Edge, Firefox and Safari, so write standard, portable code, and keep the test code that handles differences between browsers. To run all three:

```
pnpm --filter @bot-arena/web exec playwright install firefox webkit   # once, in addition to Chromium
E2E_BROWSERS=all pnpm test:e2e                                        # add --project=firefox for just one
```

If `E2E_BROWSERS` is unset or empty, only Chromium runs. Any value other than `all` is an error. CI's Docker image has all three browsers, but `.github/workflows/ci.yml` doesn't pass this variable into it. To run all three in CI, make them the default in `apps/web/playwright.config.ts`, which needs no workflow change. For a choice made in the workflow, set `E2E_BROWSERS` on the `pnpm test:e2e` step and add its name to that step's `--env-file` filter.

**Time in tests.** Other runs keep the machine busy, so a test must not fail because something was slow. The rule: **wait for the thing itself, never for a time in which it should have happened.**

- **To hold something up,** let the test hold it: a lock in Postgres, a promise. Release it once the test has seen what it needs. Don't use a sleep that should be long enough. Before a test does something to a page, the page has to show what it's meant for: `show` in `apps/web/e2e/replayPage.ts` returns only then.
- **A time limit is for a hang.** The defaults are in `vitest.config.ts`, also for `expect.poll`, and in `apps/web/playwright.config.ts`. `vi.waitUntil` gives up after a second unless it's told otherwise.
- **To test speed,** measure the work and not the time that passed: the processor's time (`process.cpuUsage()`, `workMeter` in `apps/web/e2e/practice.spec.ts`), or the order of two timers in one process.
- **Postgres's own lists,** such as `pg_stat_activity`, are of the whole server. Ask only about `current_database()`. Reuse a connection in a loop: each one keeps a port of the computer busy for 30 seconds after it closes, and when none is left, every program's connections fail.

### With a database

Any local Postgres from version 17 up will do. For one in Docker, choose a free port. In the factory, the name is `bot-arena-<role>-<issue>`.

```
docker run -d --name bot-arena-dev -e POSTGRES_PASSWORD=local -p 127.0.0.1:55432:5432 postgres:17
export DATABASE_URL=postgres://postgres:local@127.0.0.1:55432/postgres
pnpm db:migrate                             # create or update the tables. Wait a moment for Postgres first
pnpm dev                                    # /api/health now says "database":"ok"
pnpm check                                  # also runs the database tests
pnpm test:e2e                               # the run's API has a database
docker rm -f -v bot-arena-dev               # remove it, with everything in it
```

- **Only localhost.** Tests and local commands refuse any other `DATABASE_URL`: `pnpm check`, `pnpm test:e2e`, `pnpm dev`, `pnpm db:generate`, `pnpm db:migrate`, `pnpm serve:production` and drizzle-kit's own commands. The rule is `localAddress` in `apps/api/src/database/localAddress.ts`, and anything new that uses a database on a developer's machine must go through it. The host has to be `localhost` or `127.0.0.1`, with no options after a `?`, because those can name another host. It can't notice a tunnel from localhost to somewhere else, and drizzle-kit doesn't read our configuration if it's given `--url`, so never use that.
- **Prefer `127.0.0.1` to `localhost`.** `localhost` is tried as `::1` first, where a container like the one above doesn't listen. On macOS, about one in 16,000 of those tries gets the port it's going to, from 49152 up, as its own. It's then connected to itself, and hangs. Tests replace `localhost` themselves.
- **Tests never use the tables in `DATABASE_URL` itself.** They make databases of their own beside it, called `bot_arena_test_…`, and remove them, so several runs can share a server. A run that was stopped can leave some behind. The next test that uses a database removes them.
- **In CI**, a missing `DATABASE_URL` is an error, so these tests can't be skipped there unnoticed.

**Writing a test that needs a database.** In Vitest, use `databaseTest` from `apps/api/test/databaseTest.ts` instead of `it`. Each test gets an empty database with all tables: a copy of one that its file makes with the migrations. That takes about a tenth of a second. For one without tables, use `withDatabase` from `database.ts` beside it.

```ts
databaseTest('stores a player', async ({ database }) => {
  await database.db.insert(players).values({ googleSubject: '1' });
});
```

In Playwright, all tests of a run share one database, which the run's API uses. `query` in `apps/web/e2e/database.ts` runs SQL on it. Start such a test with `test.skip(!hasDatabase)`, and give it players of its own.

**Changing the tables.** Edit `apps/api/src/database/schema.ts` and run `pnpm db:generate`, which needs no database. `pnpm check` fails if the schema and the migrations disagree. For something that Drizzle can't describe, such as a trigger, `pnpm db:generate --custom --name <name>` makes an empty migration to fill in. Never edit a migration that is on `main`, and keep each one compatible with the version that is running (ADR-005).

### Signing in

`pnpm dev` and `pnpm test:e2e` start `apps/api/dev/server.ts`: the API with a **fake Google** in the same server. With a database, "Sign in" leads to its page, where you type any account (the same one is the same player) and choose how it answers: normally, as if the player cancelled, or with one of the forged, expired or broken answers in `apps/api/dev/fakeGoogle.ts`. It speaks real OpenID Connect, and the game treats it like Google.

- **It lets anyone sign in as anyone**, so it's only for this machine. It listens on 127.0.0.1, sends players back only to `WEB_PORT` on this machine, and uses only a local database. It needs `FAKE_SIGN_IN=true`, which the two commands set, and refuses to start with `NODE_ENV=production` or an `API_HOST`.
- **Nothing that is deployed has it.** It's outside `src`, and a test looks for it in the build. No variable can change which provider is asked: that is `https://accounts.google.com`, in the code. If `FAKE_SIGN_IN` has any value, even `false`, then `src/server.ts`, a production or preview build and its function all refuse to start, whatever `NODE_ENV` says.
- **Never use real Google credentials on a developer's machine**, and no test asks Google's servers for anything.
- **Tests.** In Vitest, `signInTest` from `apps/api/test/signInTest.ts` gives a site, a fake Google, a clock and browsers that keep cookies. Security cases belong there. In Playwright, `apps/web/e2e/account.spec.ts` has what a player does.

The editors, practice mode and viewers need only `pnpm --filter @bot-arena/web dev`.

## Match runner

Run it from the repository's root. `pnpm match --help` lists every option.

```
pnpm match play mine.txt other.txt --seed 8f3a2c              # play one match and print the result
pnpm match play mine.txt other.txt --seed 8f3a2c --log log.json --trace-a mine.json
pnpm match check                                              # play 1,000 matches twice and compare the logs
pnpm match benchmark                                          # time 200-turn matches
pnpm match tournament                                         # play 13 bots against each other, in about a minute
pnpm match rivals                                             # measure practice's rivals, in about 15 seconds
```

- **Files.** A log is written as its canonical bytes, so the file's SHA-256 is the match's hash. A trace is private to its bot's owner, so each has a file of its own and is never printed. A file that exists is replaced only with `--force`, and a script never is.
- **Errors.** A command that fails prints one line and exits with 1. A script with no commands is refused here, although the rules allow it.
- **Check.** Matches between the built-in bots, on random seeds, each played in two processes. It prints the seed that repeats the same check. `pnpm check` runs it too.
- **Benchmark.** Times `playMatch` on 200-turn matches between the built-in bots, and between scripts that use all 100 instructions every turn. It fails if a 95th percentile is 50 ms or more. That depends on how busy the machine is, so `pnpm check` only tests that the fastest of 20 runs is under 50 ms.
- **Tournament.** Plays every pairing on the same 2,000 seeds from both positions, and prints the tables in `docs/balance.md`. The seeds aren't random, so it always prints the same. `pnpm check` only plays a small part of it. If a bot, the map or the engine version changes, `pnpm check` fails until the new tables are in `docs/balance.md`. A rule change that keeps the engine version is noticed only if it changes one of the three pairings that `pnpm check` plays, so run the command again after any rule change.
- **Rivals.** Plays example bots (`rival-examples.ts`) against practice's rivals, and prints the rivals' tables in `docs/balance.md`. The seeds aren't random here either. If a rival, a target, an example, the map or the engine version changes, `pnpm check` fails until the new tables are there. The rivals' scripts are in `packages/script/src/rivals.ts`, once for the web app, the tournament and this command.

The built-in bots are in `packages/script/src/bots.ts`, as text. `builtInPrograms` has their ASTs, read from that text.

## Production build

`pnpm build:production` runs the build command in `vercel.json`. It needs no Vercel account, and it never touches a database unless Vercel's own variables say the build is for production. Leave `DATABASE_URL_UNPOOLED` unset: a build that has it but not `VERCEL_ENV` fails, because it could be a production build that would skip its migrations. `WEB_PORT=4173 pnpm serve:production` then serves the result on this machine.

The build writes `.vercel/output` in Vercel's [Build Output API](https://vercel.com/docs/build-output-api) format, instead of leaving Vercel to compile an `api` folder. That way the files and routing rules that get deployed are the ones the tests check. Requests are matched in this order:

1. `/api` and everything under it goes to the API, which answers an unknown path with a JSON 404.
2. A file in the build is served as it is.
3. A missing file under `/assets/` is a 404.
4. Any other path gets `index.html`, and the app shows the page or its own "Page not found".

`serve:production` follows Vercel's documentation, but it isn't Vercel. Only a real deployment proves the routing, the function and the system variables there. `docs/production.md` lists those checks.

To run the API on another host, start `apps/api/src/server.ts`. In a container, such as on Coolify, set `API_HOST=0.0.0.0`, or nothing outside the container can reach it. Set `COMMIT_SHA` if `/api/health` should report a commit. If its database isn't on localhost, set `ALLOW_REMOTE_DATABASE=true` as well, or it refuses to start. For signing in, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `SITE_URL` as in `docs/production.md`. `updateDatabase` in `apps/api/src/database/migrations.ts` updates any Postgres. Behind a proxy, it also needs to know its visitors' addresses: see the limits for each visitor below.

## Database

`apps/api/src/database/schema.ts` describes every table and column. In short:

| Table | A row is |
|---|---|
| `players` | A person or a built-in bot, with their current rating |
| `sessions` | A signed-in browser. It has a hash of the cookie's token, never the token |
| `versions` | A submitted script. At most one per player is active |
| `ranking_runs` | The ranking of one version: who is working on it and, at the end, its result |
| `series` | Ten matches of a run against one opponent, with what they did to the rating |
| `matches` | What is needed to play a match again (ADR-006) and, once played, its result |

- **What Postgres itself enforces.** One active version per player, unique names whatever their case, unique version numbers, one series per opponent in a run, never against oneself, and different seeds in a series. A version can't be changed, except for whether it's active, or removed. A played match and a finished series can't be changed or removed either. Nor can a run that ended as `ranked`, or a match's seed and sides, even before it's played. That needs triggers, which are in `0001_final_rows.sql` and `0003_ranked_runs.sql` in `apps/api/migrations`. That a series is finished only with its ten played matches, and gets no more, is up to the code, which stores all of that in one transaction.
- **Names.** Only A to Z, digits, `_` and `-` can be stored, so upper and lower case is a question about 26 letters, and the answer doesn't depend on the database's language. An accented letter, or one from another alphabet, is refused.
- **Built-in bots** are rows in `players` and `versions`, without a Google ID, so nobody can sign in as them. `updateDatabase` in `migrations.ts` stores them right after the migrations: in a production build, with `pnpm db:migrate` and for `pnpm test:e2e`. Their scripts come from `packages/script`, the only copy, and it can run any number of times. If a release changes a script, the bot gets a new version and keeps its rating and its old versions. If an older build updates the database last, its scripts are the active ones until the next build. A new built-in bot also needs a migration, because the names are part of a rule.
- **Updating it** is `applyMigrations` in `migrations.ts`. All new migrations run in one transaction, so one with a `commit` or the like of its own is refused, and so is one that ran before and has another date now. It records them as Drizzle does, so Drizzle's tools can read them. Its time limits, and the reasons for them, are in `LIMITS` there. In short: 30 seconds to connect, because a sleeping database has to wake up, 5 minutes to wait for another run, and 4 minutes for one statement. If a run disappears, Postgres ends its session after 30 idle seconds, so the next one gets its turn.
- **Indexes for reading.** `series_finished_by_player` and `series_finished_by_opponent` have a player's finished series in time order, for their matches and the leaderboard. With 5,000 players and 500,000 matches, any page takes 2 to 13 ms, and up to 32 ms with a bot on it that has 40,000 matches. The leaderboard's order has no index, since sorting 5,000 players takes 1 ms.
- **Connections.** `openDatabase` in `client.ts` has at most five for each running copy of the API, opens them when they're needed and closes them after five idle seconds.
- **`/api/health`** asks the database, for at most three seconds. `database` is `ok`, `unreachable` (with status 503) or `not-configured` (with status 200, since practice works without one). The reason is only in the log, as a code such as `ECONNREFUSED`. `signIn` is `configured`, `not-configured` if none of its variables is set, or `invalid` if one is missing or wrong, which the log names.

## Signing in and the API

`createApp` in `apps/api/src/app.ts` puts everything together. What a new endpoint gets, and what it has to do:

- **Refused without doing anything:** a request that could change data and comes from another site. `refuseCrossSite` in `http.ts` is for the whole API, by `Sec-Fetch-Site` or else `Origin`. It lets every GET through, so **a GET must never change a player's data**. Sign-in's own two change something, and have checks of their own. Reading a version that is still being ranked can continue its run, which the player had already asked for by submitting.
- **`Cache-Control: no-store`** on every answer that doesn't set its own.
- **For signed-in players:** put the `signedIn` that `addSignIn` returns before the handler. `c.get('playerId')` is then the player. Read a body with `limitBody` and `readBody`, and a query with `queryOf` and `check`.
- **Errors:** an exception becomes `internal`, and the log gets the route and a code. Never log an error itself, because a failed query's message has the values in it.
- **Transactions:** use `transaction` from `openDatabase`. Drizzle's own is left out of the type of `db`, because after a query that took too long it gives a busy connection back to the pool. If any query in it fails or takes too long, nothing is stored, even if the code catches the error. If the API goes silent in the middle, Postgres undoes it after 10 seconds, so its locks don't stay.
- **A write can fail and still happen.** We give up on a query after 10 seconds, but the database may still finish it. So after a write or a `commit` that timed out, or whose connection broke, nobody knows whether it was stored. Whatever tries again has to check first, or be safe to do twice, such as the rating updates.

**How signing in works.** `openid-client` does the protocol: the authorization code flow with PKCE, `state` and `nonce`, and the checks of the token's issuer, audience, expiry and signature. We ask only for the scope `openid`, so Google sends an ID and neither an email address nor a name. Google's access token is dropped at once.

- **On the way to Google**, the state, nonce, PKCE verifier and `returnTo` are in a signed cookie of their own for each try, so two tabs don't disturb each other. It works for 15 minutes, and only in that browser, which is told to drop it as soon as it comes back. The server keeps no list of used ones, so it wouldn't notice a copied cookie. What stops a second use is that Google accepts each code only once. At most four are kept. There is no table for this, so visitors can't fill the database.
- **`returnTo`** is the contract's path, except that `/api` is refused too, because it isn't a page. It's checked again on the way back.
- **A session** lasts 30 days from signing in, however much it's used. Players come back now and then, and signing in again is two clicks. A fixed end needs no write for every request, and a stolen cookie stops working by itself. Every sign-in gets a new token and ends the session that the browser had. Expired rows are deleted whenever someone signs in.
- **Cookies** are `HttpOnly`, `SameSite=Lax` and for the whole site. `Strict` would leave them out when the browser comes back from Google. With HTTPS they're also `Secure` and called `__Host-…`, so a neighbouring domain can't plant one. `SITE_URL` must be HTTPS unless it's localhost.
- **`bot-arena-signed-in`** is the one cookie that the page can read. It only says that there is a session, so a visitor asks the API for nothing but what is public, the leaderboard and ranked matches, and practice works without a request. Its value is a random number for each sign-in, which has nothing to do with the session's token. So every open tab notices when someone else signs in to the same browser, and at once takes away what it shows of the player before (`apps/web/src/account/store.ts`). Whatever is sent, shown or stored for a player is checked against the cookie before and after with `hold()`, because an answer can come after the change. A tab that hasn't noticed yet can't rename the next player, sign them out, or use their session for the player before.
- **Too many requests** lead back to the game with `signInError=failed`, for the two addresses that a browser opens as a page. Nobody would read an error body there.

**Limits for each visitor.** `apps/api/src/visitors.ts` goes before every endpoint but `/api/health`, which stays open for checks and costs next to nothing. One visitor can have **60 requests under way** and send **2,400 in a minute**. More get `rate-limited`, with a `Retry-After` of 2 seconds or until the minute is over.

- **What normal use needs**, as `apps/web/e2e/limits.spec.ts` measures it. A player who opens ten replays (40 requests), ten pages of the leaderboard (11) and “Find your place” at its longest (11), all in the minute in which three of their tabs follow a ranking (60 each), sends 242. A page has two under way at once. So some ten such players can share an address, or 40 tabs that follow a ranking, as in a school or an office.
- **Why no more:** 60 is a fraction of the 300 matches and 200 pages of the leaderboard that can wait, so one visitor never fills those lines. A few addresses together still can.
- **Not more for signed-in players.** Finding out who is signed in takes the database, which is what a flood shouldn't reach. Submitting has a limit for each player as well.
- **A visitor is an address**, or a whole /64 of IPv6, because a home or a phone gets that many. Someone with a larger network counts as several visitors. Requests without a usable address count as one visitor together, so leaving it out is no way around the limits.
- **Which address counts:** the other end of the connection, and no header, because anyone can write one. Only `apps/vercel/src/visitorAddress.ts` uses `X-Forwarded-For`. Vercel [overwrites it and doesn't pass on what a client sent](https://vercel.com/docs/headers/request-headers#x-forwarded-for). Behind another proxy, all visitors would share the proxy's address and so its limits. An entry for such a host has to give `createApp` an `addressOf`, and only with a header that the proxy always sets itself.
- **A brake and not an exact limit.** Each copy of the API counts for itself, in memory, and starts again when it does. Addresses are never stored or logged. They're forgotten every minute, or sooner if there are 100,000 of them.
- **A place is free again** when the request was dealt with, also if that failed. Someone who drops a request while it waits for a page of the leaderboard leaves that line at once. Vercel only tells a function about that [if it's turned on](https://vercel.com/docs/functions/functions-api-reference#cancel-requests). It isn't, because Vercel could then also stop a function in the middle of a write. There, such a request keeps its place until it's done.
- **`pnpm dev` and the end-to-end tests** have no such limits, since all their requests come from one address. Only `apps/api/dev/server.ts` turns them off, and it refuses to run in production. No variable can.
- **In the browser,** `Loader`, `VersionWatch` and the account's store wait as long as they were asked to and then go on by themselves. A player whose `/api/me` is refused stays signed in, or sees that their account comes in a moment, and never “Sign in”.

**Submitting a version.** `apps/api/src/versions` has `POST /api/versions` and `GET /api/versions/:id`.

- **The first problem is the answer**, in this order: `cross-site`, `rate-limited` for the visitor, `signed-out`, `rate-limited` for the player, `body-too-large`, `invalid-json`, `script-over-limit`, `invalid-request`, `name-required`, `ranking-in-progress`, `daily-limit`. Only a version that was stored counts towards the day.
- **What is stored:** the version, which becomes the active one, and its row in `ranking_runs` with the status `ranking` and no series, in one transaction. A player has no version without a run. Ranking starts from there, below.
- **One at a time.** The transaction locks the player's row, so a player's submissions wait for each other on all copies of the API. While a version is being ranked, another gets `ranking-in-progress` with its ID. So a second click, or a new try after an answer that got lost, leads to the version that is there. Once it was ranked, the same script again is a new version.
- **A day** is a UTC day on the database's clock, because the clocks of several copies can disagree at midnight. What counts is the moment after the lock, which is also the version's `created_at`, so the numbers and the times have the same order.
- **Signed in at the start is enough.** A session that ends while a submission is under way doesn't stop it.
- **30 tries a minute** for each player, refused ones included, and then `rate-limited`. The largest bodies take a few milliseconds each to refuse, so this keeps one player from using up a processor. Each copy of the API counts in memory for itself, so it's a brake and not an exact limit. It doesn't stop someone with many accounts.
- **Reading:** another player's version and one that doesn't exist are the same query and the same answer. An ID that isn't a UUID as the server makes them gets `invalid-request`, for any signed-in player. A visitor gets `signed-out`.

### Ranking a version

The code is in `apps/api/src/ranking`, and `index.ts` has the order of things. After a submission is stored, the API answers and a **worker** goes on in the same process:

1. **It takes the run**, by writing a random ID and the time in `ranking_runs`.
2. **It chooses the opponents and seeds**, and stores them all in one transaction. They're the five closest ratings among players with an active version, or as many as there are, and never the player. Someone whose own first version is still being ranked, or failed, counts like anyone.
3. **For each series**, it plays the ten matches without the database, and then stores their results and both new ratings in one transaction. The last series also ends the run, with the player's rating and rank.

- **What is fixed in step 2:** the opponents and their order, the version each one plays with, even if they submit another, the seeds, and the sides. The player is bot A in matches 1, 3, 5, 7 and 9, and bot B in the others. `rating_before` is from that moment too.
- **What is read at each series:** both players' ratings, with their rows locked, in the transaction that changes them. So `opponent_rating` is what it was just before the series, and two runs with a shared opponent can't lose an update. A run that is stopped and continued has the same results, since the matches are the same, and the same ratings, unless other runs changed one of them in between. Then each series counts from the ratings at that moment, as it also would have without a stop.
- **Elo** (`elo.ts`): `change = 32 × (points / 10 − 1 / (1 + 10^((opponent − player) / 400)))`. The player gets it and the opponent loses it. Nothing is rounded except to be shown, so all ratings add up to 1200 for each player, apart from the rounding of doubles.
- **Rank** is a place among everyone who has submitted a version, and the built-in bots: by exact rating and, between equals, by who joined first. `order.ts` has this order once, for the rank and for the leaderboard.
- **Seeds** come from the system's secure random numbers. No answer has them before the series is finished.

**When a worker stops.** Nothing that it did has to be undone: what counts is stored, and a series that wasn't is played again, with the same result.

- **A process shows that its runs are alive** every five seconds, with one query for all of them that waits for nothing else. So a worker that is only slow, or waits for a lock, keeps its run. After 20 seconds without that, the process is gone, stands still or can't reach the database, and another worker can take the run.
- **Who takes it.** There is no scheduled job. The player reading the version, which the page does all the time while it's being ranked, or submitting again, starts a worker if the run looks abandoned. A worker that is done also looks for runs of anyone that were left behind, for up to a minute and one at a time in each process. So a run ends even if its player never comes back, once someone else submits.
- **However often someone asks**, it doesn't slow down ranking. While a run is alive, reading its version, a refused submission and a refused retry do nothing for it. For an abandoned one, a process starts one worker at a time, and picking up runs waits behind the steps of those under way.
- **Two workers.** The database lets only one take a run. If the old one was only asleep, it notices when it stores its next series that the run isn't its own, and stops. A series that is finished is never counted again, whoever tries.
- **After a lost answer**, such as of a `commit`, the same step runs again. It first locks the rows, so it waits for the other try to end, and then sees what that stored. If the answer to picking up just any abandoned run is lost, that run may wait another 20 seconds.
- **Locks** are always taken in this order: players by their ID, then the run. Anything new that locks both has to do the same.

**When it fails.**

- **A step that needs the database is tried six times**, over about eight seconds and however long each try waits. A try waits up to 3 seconds for a lock, and Postgres ends any of its queries after 8. If it still doesn't work, the run fails. If not even that can be stored, the run stays as it is and is picked up later.
- **A match that can't be played**, because the engine refuses a script, fails the run at once, since it would only happen again.
- **Picked up five times without finishing a series**, a run fails when someone wants to take it once more. Otherwise one that ends its process each time would never end. Being slow doesn't count, since such a run is never taken over. Losing the database for that long does, because nobody can tell it from a crash.
- **`POST /api/versions/:id/retry`** sets a failed run of the active version back to `ranking`. It goes on with the opponents, seeds and finished series that it has. It shares the limit of 30 tries a minute with submitting. Of two at the same moment, one gets `not-retryable`.
- **The log** has the version's ID and a code, never a script or a name.

**Sharing the process.** Matches of all runs in a process take turns, and requests are answered between any two. Ranking uses at most two of the five connections for its steps and one, for a moment, to show that it's alive. It holds none while a match is played.

**On Vercel**, `apps/vercel/src/function.ts` hands the worker to `waitUntil`, which keeps the function running after the response. The function can take 300 seconds with that, the most that every plan allows, and a run needs a few. At the limit Vercel ends it, wherever it is, which is the same as any other stop. On a Node server, the worker just goes on.

### Matches, traces and the leaderboard

The code is in `apps/api/src/matches` and `apps/api/src/leaderboard.ts`.

- **A series that isn't finished doesn't exist** for these endpoints. Its matches get the same query and the same answer as an ID that was made up, also for the player who is being ranked. `finished.ts` has that rule for all of them.
- **A match is played again** (ADR-006) by `play` in `apps/api/src/play.ts`, which ranking uses too. It finds engines and maps by their version and ID (ADR-004). A run plays with the engine of the process that works on it, whatever it was planned with. A series is played and stored as a whole, so its ten matches always have the same version, but a run that a release interrupts can have series of both. The log's hash and the result have to be what was stored. If not, or if this build doesn't have the engine or the map, or if the engine refuses a script, the answer is `replay-mismatch`, and never another replay. The log then has the match's ID and which of these it was, and no name, script or trace.
- **A trace** is refused for the first of these: a wrong address, no such match, `signed-out`, `not-your-bot`. Only then is anything private read, by a query that names the owner. A built-in bot's trace is found out before anyone's session is looked at. Whoever owned the bot in that match gets the version that played it, also after submitting another.
- **What is kept in memory:** logs, and never a script or a trace. Each copy of the API keeps those used last, up to 20 million characters (20 MB, some 300 of the longest logs). The key has everything that is stored of the match, so a row that was changed isn't answered from memory. Only a changed script wouldn't be noticed until the log is played again. The database refuses to change either. Players' names aren't kept, because they can change. Requests that come while a match is being played again share it, and each gets only what it was allowed before it asked.
- **Under load,** one match at a time is played for all requests of a process, taking turns with ranking, and other requests are answered in between. The slowest match takes about 5 ms. Up to 300 different matches can wait, and the next one gets `rate-limited` with a `Retry-After` of 5 seconds. Everyone shares that line, and one visitor can take 60 places in it.
- **Matches of a player** are in the order of their series and then of their position. All ten of a series have the same `playedAt`.
- **The leaderboard** has everyone who has submitted a version, however its ranking is going or went, and the built-in bots. A series and its ten matches count for both of its players. Two pages are read at a time, so they leave database connections for everyone else. Up to 200 requests can wait for that, which takes about a second, and the next one gets `rate-limited` with a `Retry-After` of 5 seconds.
- **Between two pages** ratings can change. Each page is right for its own moment, so a player who passes another between two requests can be on both pages or on neither.
- **Without a database** there are no matches, and the leaderboard is empty.

## Decisions

### ADR-001: TypeScript monorepo. *Accepted*
pnpm workspaces, Node 24, TypeScript in strict mode. React with Vite for the web app, plain CSS modules with CSS variables for the design tokens. Vitest for unit and integration tests, Playwright for end-to-end tests. Blockly for blocks, CodeMirror 6 for the text editor and three.js, used directly, for the arena. Fonts are self-hosted.

### ADR-002: Contracts are Zod schemas that a person approves. *Accepted*
Zod schemas in `packages/contracts` are the source for both types and runtime validation. A PR that touches that folder always waits for the owner to merge it. That merge is the human approval the PRD requires. A breaking change also needs a new `astVersion` or `logVersion`.

### ADR-003: The engine is pure and uses integers only. *Accepted*
No clock, network, storage, `Math.random`, floating-point math or reliance on object key order. The random generator is a named, documented integer algorithm with published test vectors. One canonical JSON serializer produces the log, so "byte-identical" has a precise meaning. A lint rule blocks forbidden globals and imports.

### ADR-004: Released engine versions are frozen. *Accepted*
From the first production ranked match, any change to engine output needs a new `engineVersion`. The old version's source stays in the repo and is found through a registry keyed by version, so old matches can always be rerun.

The registry is `releases` in `packages/engine/src/match.ts`. Versions share the code that is the same in both, and each entry says what differs. `apps/api/test/recorded` has the results and hashes of 1,300 matches that 1.0.0 played with its own code, so a change to the shared code that would alter an old match fails `pnpm check`.

| `engineVersion` | `logVersion` | What changed |
|---|---|---|
| `1.0.0` | 1 | The first release |
| `1.1.0` | 2 | On equal health, the bot that took more energy wins (#90) |

### ADR-005: Vercel and Neon. *Accepted by the owner*
One Vercel project serves the web app and the API as Node functions, with Neon Postgres through Drizzle. Merging to `main` deploys to production. Migrations must be backward compatible with the version already running.

### ADR-006: Matches are stored as inputs plus a hash. *Accepted*
A match stores its engine version, map, seed, both script versions, result and the SHA-256 of its canonical event log. Logs and traces are recomputed when requested and checked against the hash. A mismatch is an error, never a silently different replay. *Why:* a full log can reach roughly 100 KB, so a 50-match submission could add about 5 MB. *Trade-off:* each view costs one simulation, which has a 50 ms budget.

### ADR-007: Ranking runs in the request's function. *Accepted*
A submission commits the locked version first. Only then are seeds generated and stored, and the run continues after the response. There is no separate queue. A run is resumable: its opponents, seeds and state are rows in the database, a stale run can be picked up again, and each series updates ratings exactly once in a transaction.

### ADR-008: Public ranked play with Google sign-in. *Accepted by the owner*
Anyone can sign in with Google and submit. Use a maintained authentication library, not a hand-written OAuth flow. Store Google's subject ID, the display name and the session, and don't store email addresses. Sessions use secure, HTTP-only cookies. Tests use a local fake identity provider that can't be enabled in production.

### ADR-009: Built-in bots are house players. *Accepted by the owner*
Charger, Sentry and Hunter start on the ladder at 1200, marked as built-in. They're chosen as opponents and their ratings change like any player's. Their scripts are public. Nobody can sign in as them or take their names.

### ADR-010: Two sensors only. *Accepted by the owner*
Scripts can't read the bot's own health. Revisit after the balance tournament (T12). Adding it would need `astVersion` 2.

### ADR-011: Visual sign-off before launch. *Accepted by the owner*
Block designer and 3D arena work merges after QA and review. The owner signs off each through its own issue before the final acceptance task.

## Rule clarifications

These fill gaps in the PRD. T04 turns them into schemas and fixtures, and the owner approves them by merging it. `packages/contracts/RULES.md` has the full execution rules, including details these points leave open. T05 does the same for the API, in `packages/contracts/API.md`.

- **Coordinates.** `x` grows east and `y` grows south, both from 0 to 11. A 180° rotation maps `(x, y)` to `(11 - x, 11 - y)`.
- **Map `arena-1`.** Read from the design (`01-home.png`). Walls: (6,1), (8,2), (9,2), (6,3), (4,4), (1,5), (4,5), (7,6), (10,6), (7,7), (5,8), (2,9), (3,9), (5,10). The layout is symmetric, and every open cell can be reached.
- **Setup.** Bots and pickups never start on a wall or on each other.
- **Node count.** Each action, `if`, `loop` and condition is one node. Hunter has 14, as in the design.
- **Nesting.** A top-level `if` or `loop` is level 1. An `else if` stays at its `if`'s level. Hunter has 2 levels.
- **Instruction limit.** An action chosen as the 100th instruction still happens. A bot idles only if its 100th instruction isn't an action.
- **Destroyed bots.** A bot destroyed by a shot doesn't turn or move. It blocks its cell for the rest of that turn.
- **Energy as the tie-break.** Decided by the owner on 2026-12-23 (#90). On equal health, after turn 200 or with both bots destroyed on the same turn, the bot that took more pickups in the whole match wins. A pickup at full health counts, and so does one on turn 200. Equal energy is a draw. The result's `reason` is then `turn-limit-energy` or `destroyed-energy`, so viewers read why a bot won and never count pickups. Matches from before keep their result.
- **Seeds.** Six lowercase hexadecimal digits, as in `8f3a2c`.
- **Sample data in designs.** The replay in `04-replay.png` is an illustration. The real engine doesn't have to reproduce that match from its seed.

## Match setup

How a seed becomes a match's starting state, in enough detail to build it again. Changing any step, even the order of the draws, changes the match a seed gives, so ADR-004 applies to all of it. The code is `setup.ts` and `random.ts` in `packages/engine/src`.

**Generator.** [PCG32](https://www.pcg-random.org) (XSH-RR, 64-bit state, 32-bit output). `state` is an unsigned 64-bit integer, and all its arithmetic wraps at 2^64.

1. `increment = 2 × 54 + 1 = 109`. 54 is the stream, the same for every match.
2. `advance(s) = s × 6364136223846793005 + increment`.
3. Start with `state = advance(increment + seed)`, reading the seed as a hexadecimal number.
4. For each number, take `bits`, the low 32 bits of `((state >> 18) XOR state) >> 27`, and `rotation = state >> 59`. The result is `bits` rotated right by `rotation`, as an unsigned 32-bit integer. Then set `state = advance(state)`.

The [published test vectors](https://raw.githubusercontent.com/imneme/pcg-c/master/test-high/expected/check-pcg32.out) use state 42 and stream 54, so they are also the numbers for seed `00002a`.

**Picking from a list of `n`.** Take the next number. If it is less than `2^32 mod n`, discard it and take another, so that every item is equally likely. Then pick the item at index `number mod n`, counting from 0. After 100 discarded numbers in a row, setup fails with an error.

**Steps.**

1. List the open cells row by row: `y` from 0 to 11 and, within a row, `x` from 0 to 11. Leave out walls and any cell whose 180° rotation is a wall. `arena-1` has 130 open cells.
2. Pick bot A's cell from the list. Bot B gets its rotation. Remove both from the list, keeping the order of the rest.
3. Pick bot A's facing from north, east, south, west. Bot B faces the opposite way.
4. Pick a pickup's cell from the list. Its partner gets the rotation. Remove both.
5. Do step 4 again for the second pair.

`pickups` lists each picked cell followed by its partner. Both bots start with 3 health.

No step checks the line of fire. The grid has an even number of rows and columns, so a cell never shares a row or column with its rotation, and neither bot can start in front of the other.

**Example.** Seed `00002a` gives these numbers, with nothing discarded:

| Number | Picks | Result |
|---|---|---|
| `a15c02b7` | index 53 of 130 | A at (10, 4), B at (1, 7) |
| `7b47f409` | index 1 of 4 | A faces east, B faces west |
| `ba1d3330` | index 48 of 128 | Pickups at (5, 4) and (6, 7) |
| `83d2f293` | index 7 of 126 | Pickups at (7, 0) and (4, 11) |

## Canonical event log

How a log is written out byte for byte. Stored matches keep the SHA-256 of these bytes (ADR-006), so ADR-004 applies to the format too. The code is `serializeLog` in `packages/engine/src/serialize.ts`, and it's the only way to write a log for storing, hashing or comparing.

- JSON with no spaces, line breaks or trailing newline.
- Each object's keys are in alphabetical order, whatever order they were added in. Arrays keep their order.
- Logs hold only whole numbers, `null` and short ASCII strings, so the UTF-8 bytes are the text itself. For such data this is the same as [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785).

`playMatch` in `packages/engine` takes `{ map, seed, scripts: { A, B } }` and returns `{ log, traces: { A, B } }`. It checks its input against the contracts and throws if something doesn't fit. `ENGINE_VERSION` is `1.1.0`, and a second argument plays as an older version (ADR-004). The pinned matches in `packages/engine/test/pinned` fail if any output changes.

## Defaults for screens and states the PRD and designs leave open

Each is reversible. Change one by editing this list.

- **Home page for a player who has scripts.** Both buttons always start a new bot, so the text above them leads to the scripts first. `hasScripts` in `apps/web/src/scripts/presence.ts` only looks at the names of the storage keys, so the home page doesn't download the code for scripts.
- **Workshop links.** `/workshop?bot=hunter&editor=blocks` opens a built-in bot. `bot` is `charger`, `sentry` or `hunter`, and `editor` is `blocks` or `text`. Any other bot leads back to the home page, and any other editor type offers both. The link opens the player's untouched copy of that bot, or makes one if there is none, and never an edited or renamed copy. A refresh or Back keeps showing the script it opened, edits included. `/workshop` lists the player's scripts, and `/workshop?script=<id>` opens one, only in the browser that has it. The ID is random and says nothing about the script.
- **Scripts in the browser.** Each script has its own `localStorage` key, `bot-arena:script:<id>`, with a format number (`apps/web/src/scripts/record.ts`). Data that can't be read is never changed. The player sees it listed and can export or delete it. If two tabs change one script, both versions are kept, the later one as a new script.
- **Script names.** 1 to 40 characters, as in the API. A new script whose name is taken by one of the same type gets a number, as in "Hunter 2", and renaming to a taken name is refused. Upper and lower case count as the same.
- **Unfinished block scripts.** While there are problems to fix, a stored block script has its last finished program and beside it a `draft`: every group of joined blocks, with its position, in the AST's words but without IDs and with `null` for a missing condition (`apps/web/src/scripts/draft.ts`). A draft has its own version number and limits: 2,000 nodes, 100 levels and 150,000 characters. Blockly's own format isn't stored, so a new Blockly version can't make a script unreadable. A script with a draft is written as format 2 and any other as format 1, which older releases still read. If a draft can't be read, the last finished program opens with a message, and the draft is kept until the player's next change.
- **Exported scripts.** A `.txt` file named after the script. A text script is exported exactly as written, errors included. A block script leaves out its indentation if it would be over 10 KB with it. If it's still too big, the file is complete and the player is told that it can't be used as a text script.
- **Watching other players.** The first bot is the yellow triangle and the second is the pink block, labelled by name instead of "You". No script panel or sensor effects appear, except for built-in bots.
- **The replay player.** `Replay` in `apps/web/src/replay` checks a log and shows it. `Playback` in `playback.ts` is the one model of where a replay is, shared by the controls and every viewer, and `viewer.ts` says what a viewer gets. Turn 0 is the start, and turn N shows what happened in it and the state after it. Where it opens, and whether it plays by itself, is under “Hiding the result”.
- **The 3D arena and the 2D grid.** Both draw the same `pictureOf(turnView, phase)` from `picture.ts`: where the bots, their health, the energy, the effects and the sensors are at one moment. It depends on nothing that came before, so a pause or a jump always leaves the logged state, and the viewers can't disagree. A replay opens in 3D. If the arena takes longer than 0.3 seconds to load, the 2D grid is there until it comes. The view that the player chose last is used for the next replay, until a reload. A problem with 3D isn't a choice, so the next replay tries it again.
- **What the 3D arena shows.** Every camera is orthographic. The overhead one is over the south-east corner, with the design's angle: a cell is 80 wide and 50 high. It never moves, and no camera shakes. There are no lights: the color of a face depends only on whether it faces up, the left of the screen or the right of it, and is a design token. The yellow bot is a standing triangle instead of the design's pyramid, which looks the same from every side, and both bots have an arrow on top. Each bot has its health over it. Names are HTML over the canvas (`labels.ts`). It's drawn only when something changes, with at most 2 pixels per CSS pixel.
- **The cameras of the 3D arena.** Overhead, orbit and follow (`cameraModel.ts`). Every arena opens on overhead, also after going to 2D and back or losing the graphics, and orbit always starts from the overhead angle. The camera is only about how a replay is seen: it can't change the turn, the phase or what is shown of a script.
  - **Orbit** turns all the way around. Its tilt goes from the overhead camera's own, since from lower down walls hide too much of the bots, up to 75 degrees. There is no zoom, so the whole arena is always in view, the wheel always scrolls the page, and turning never changes the size of the arena. A finger that starts up or down scrolls the page, and one that starts sideways turns the camera. It doesn't use three.js's `OrbitControls`, which would take all touches and the context menu from the page, and needs more code around it than the few lines here.
  - **Follow** shows a part of the overhead picture, 1.6 times as big, around the viewer's own bot, or around the first one if they have none. The five cells that a shot reaches fit on every side. The camera takes a whole turn for the bot's move, so it glides evenly and is never more than a third of a cell off. Where it is depends only on the turn and its progress, so a pause, a step or a jump puts it on the bot at once. With reduced motion it cuts from turn to turn. The other bot's name is hidden while that bot is outside the picture.
  - **From any angle**, health is just as far over its bot on the screen, and makes way sideways if the other bot is right behind, so it never covers an arrow. Energy rises on the side away from the other bot. Only orbit does either, so the overhead picture is what it was before there were other cameras.
  - **Changing the camera** is always a cut. Shift with the arrow keys turns the orbit camera, and Escape goes back to overhead. Neither clashes with playback or is a letter, which people who use speech input could press by accident. In windows narrower than 1280 pixels the switch has a row of its own. In wider ones it's in the empty corner of the overhead picture, and the other cameras leave it a row.
- **Effects in the 3D arena.** Walls don't hide them, except that a scanned cell behind a wall shows only a faint outline. Bots cover sensors and a hit's rays (`layers.ts` has the order): sensors and the rays of a hit are under the bots, shots and failed moves over them, and arrows and health on top. Shots, hits, failed moves and taken energy have a dark edge, so they stand out from any color. A shot is above the walls, with light on the floor below it that shows its cells. Two shots in one turn are side by side.
- **Without 3D graphics.** If WebGL is missing or fails, if the browser takes it away, or if the 3D arena can't be downloaded, the 2D grid takes over with one sentence, and the turn, speed and play state stay. “3D arena” can always be chosen again, which starts from scratch. Every arena gives its WebGL context back when it closes, because browsers only allow a few.
- **Playing a replay.** A turn takes 0.8 seconds at 1x. The speeds are 0.5x, 1x, 2x and 4x. `viewer.ts` has the timing within a turn: shots and sensors in the first 30%, then the hit, then moves until 70%. Energy is taken halfway through the move, as the bot enters the cell. A bot that is hit and takes energy in one turn loses health first and then gets it back. At 2x and 4x, shots, hits and sensors are there for the whole turn. Otherwise a bot that shoots on every turn would flash three times a second or more. With reduced motion, each turn is shown as it ends. Pausing finishes the turn on the screen, and every step or jump pauses. Play at the end starts from the beginning. In a hidden tab it waits. After a mouse click on a button, Space plays or pauses. On a button reached by keyboard, Space presses that button, except on the view that is already chosen, where it plays or pauses. The speed list works the same way. If it or its label was clicked or tapped, the list has its own keys only while it's open. Reached with Tab, it keeps them.
- **Why a bot won on equal health.** Every place reads it from the result's `reason`, or from `byEnergy` in a ranking's series. The heading of a replay ends with “with more energy” or “with less energy”, and so do the lists and the names of the marks. The account of the last turn says it in a sentence, and the key moment of the end does too. Below a ranking and a test of ten starts, one line says how many matches energy decided. A draw is explained with equal energy only if the log has `logVersion` 2. In an older match, energy didn't count, so nothing mentions it. The practice panel has the rules for winning.
- **Hiding the result.** A match that was just run (“Run match”, “Same start”, “New start”) plays by itself, under a heading that only names the bots. Until its last turn has been played, or the player presses “Show result”, the page has nothing of what is to come: not the result, the length or a later marker, also not in names for screen readers. Nothing of a turn is told until its shots have landed, since a missing sentence would hint at a hit, and a pickup is told when the bot gets there. Markers appear as they happen, and stay when the player goes back. The timeline is as long as the longest possible match, since one that fills in proportion would give away the length. Dragging past the real end goes to the end, and so shows the result. With reduced motion, the match waits for Play. Everywhere else the result is known, so it's shown: from the list of matches, the letters of a test, the squares of a challenge that are turned over, ranked results and any address that is opened or shared. Such a match opens paused, three whole turns before the turn of its first hit, or at the start if there is no hit or not that much before it, and “Watch from the beginning” plays all of it. That a result is hidden is in the browser's history entry (`replayLink.ts`), not in the address or the match. So a reload, Back and Forward keep it hidden, and after a reload the match waits at the start for Play. Once shown, it stays shown.
- **Quiet parts.** `pace.ts` reads from the log how fast each turn plays. A stretch without a hit or a pickup plays at 8x, whatever speed is chosen, from one turn after the last event until three turns before the next. After the last event, the rest plays at 16x, and the page says that no more hits or energy come. The first three turns and stretches shorter than three turns play at the chosen speed. The fast parts have no sound effects and don't draw sensors, which would flicker, but a pause shows all of the turn. “Steady speed” turns this off. The browser remembers the choice (`bot-arena:steady-speed`), and with reduced motion it's on until the player changes it.
- **Sound effects.** Six short sounds, in `apps/web/src/replay/sound`: a shot, a hit, a pickup, a failed move, a win, and one for a draw or a loss.
  - **When.** `cues.ts` decides it, from the log and the same phases that both viewers draw, so whatever is heard can be seen at that moment. It never gets a trace, so there is nothing to hear of scans, radar or scripts, whoever watches. Effects of the same kind in one turn, such as two shots, always show together and are one sound. Different ones that show together sound together. The end comes last, once the last turn has been played to its end: `hasEnded` in `playback.ts`. A pause, a step or a jump to the last turn has no sound. In a match between others, any winner has the win's sound. With reduced motion a turn shows at once, so its sounds come together at its start. If a page is too slow to draw every frame, each sound comes with the frame that shows its event.
  - **When it stops.** A pause, a step, a jump, a hidden tab, turning sound off and leaving the replay end every sound within 15 ms. The sound of the end rings out, at most a second after the replay stopped, unless the player does something.
  - **At most four at once,** and a new one over that is left out (`mixer.ts`). The fourth place is only for the end. Each sound's peak is at most a quarter of what the browser can play, so all four together are never cut off. In real matches at 4x, nothing has to be left out.
  - **How they're made.** `recipes.ts` lists the tones and noises of each sound, and `synth.ts` works out the samples from that, once, before anything plays. Sound files could take the place of these two and change nothing else. With `pnpm dev`, <http://127.0.0.1:5173/dev/sounds.html> plays three versions of each, and version A is the game's. To change one, copy its recipe from `apps/web/dev/versions.ts` to `recipes.ts`. No build has that page, and a test looks for it.
  - **Off for a new player.** The choice and the volume, 70% at first, are in `localStorage` under `bot-arena:sound`. If they can't be stored, they last until a reload. While sound is off, its code isn't downloaded and there is no audio context.
  - **If nothing can be heard.** Browsers allow sound only after a click or a key, so the context is made when the player turns sound on or presses Play. If it hasn't started after a second, the button says “Sound off” and a sentence says why. Pressing the button or Play tries again. The same goes for a browser without Web Audio, and for sounds that couldn't be downloaded. Turning sound on at volume 0 goes back to 70%.
- **Key moments.** Every hit, every pickup and the end. A hit has the shape and color of the bot that fired, a pickup is a gem, and the end is a cross if a bot was destroyed or a flag at the turn limit.
- **Replays that can't be shown.** A log that fails the contract's check gets a message, which says to reload if the format or the map is unknown. If only a trace is wrong, the match is shown without that bot's sensors, with a message. A trace fits if it's for that bot, has as many turns as the log, and each scan runs straight ahead of the bot's logged place. Without any trace there is no “Show sensors” switch, and nothing says that something is missing.
- **Scripts beside a replay.** `mayReveal` in `apps/web/src/replay/cast.ts` is the one rule: a script or trace is shown only for the viewer's own bot and for bots that the caller marks as built-in. `openReplay` drops any other without a word. The caller is trusted to mark the right bots, so for a ranked match the server has to say which are built-in, and must never send another player's trace. As a second check, a marked bot's trace is dropped, also without a word, unless the game's own script fits it step for step through the whole match, and fits the log. Only a trace that is the same as the built-in bot's would have been passes that, which a private script can leave in a match where it happens to act the same. A built-in bot's script always comes from the game itself, never from the caller. If there are two to see, a button changes between them, and the viewer's own is shown first.
- **What a match remembers of its script.** `{ id, content }`: the script's ID in this browser, and its content as it ran, without a draft (`matchScript.ts`). The name is in `cast`. A script is shown only with a trace that fits it.
- **What a turn did.** The sentences are in `account.ts`, in the order of the log, so a hit comes before the move after it. In the script, the action is yellow, and each condition that was checked has what it returned at the end of its line, in blue. If a line ran many times in a turn, each different answer is there once. On an idle turn nothing is yellow, and neither is an action that the bot was destroyed before it took. That a bot was destroyed is told at the end of the account, after both bots' shots. The box scrolls to where the script stopped. The room for the sentences is the same on every turn, so nothing moves while it plays. Screen readers get the account after a step, a jump or a pause, and at the end, but not on every turn while it plays.
- **“Edit line N”.** In a practice replay, it opens the player's script as it is now, at the line where it stopped on that turn, or without a line if nothing ran. The line is in the router's state and not in the address, so a link opened in a new tab opens only the script. If the script has changed, a message says so and quotes the line as it was. The cursor then goes to the same line number, or to the last line, and in blocks the block now at the same place in the script is selected, if there is one. If the script is no longer in this browser, a sentence takes the button's place. A built-in bot's script has no button, since there is no copy to edit.
- **Practice matches.** The player is always bot A, on `arena-1`, against a built-in bot or a rival that isn't locked. No other script of the player's can be an opponent. `castOf` in `apps/web/src/practice/match.ts` is the one place that marks the sides. The match runs in the page itself, without a worker: with the largest script it takes about 30 ms from the click to the replay's log, and about 90 ms on a computer four times slower. Nothing is sent to the server.
- **Practice replays.** `/replays/practice/<id>` shows one, only in the browser that has it. The ID is random. Each match has its own `localStorage` key, `bot-arena:practice:<id>`, with a format number, the seed, the opponent, the bot's name, its script as it ran, the engine version and a checksum (`apps/web/src/practice/store.ts`). As in ADR-006, the match is played again to show it. The checksum covers the log, both traces, the map and the opponent's whole script. The log alone wouldn't do: it has no walls, and a changed bot often plays the same match, though the replay would show a script that never ran. It's played with the engine version it was played with first, so a new version doesn't end it. If the checksum isn't the same any more, because the map, the language or that built-in bot has changed, the player is told and can run the match again. A match against a bot that the game no longer has says that. A bot that only has a new name is shown with it. The checksum is a short one (FNV-1a), since it only has to notice a change.
- **How many practice matches are kept.** The last 10. Scripts go first: when storage is full, the oldest matches are removed to make room, for a script as well as for a new match, and a match never removes a script. A match that can't be stored is shown all the same, with a message that a reload loses it. Deleting a script leaves its copy in the matches and tests it was run in, until they're removed, and the dialog says so if there are any. The last 10 challenges are kept in the same way. When storage is full, a new challenge removes the oldest tests of ten starts, then older challenges, and never a match that the player ran or a script. Only the note that a rival was beaten may remove such a match, if nothing else is left. A script removes tests first, then matches, and challenges last.
- **Seeds.** Six digits or letters from a to f. Capitals and spaces around it are accepted, and anything else is explained when the player presses “Run match”. “Same start” and “New start” play a match at once, against the opponent that is chosen. “Same start” has the seed of the match that the player came from, or else of this script's last one, or of the last one with any script. It isn't there before the first match. “New start” has a random seed. The panel says what a seed decides: where the bots and the energy start, and never the walls. It starts with what this script last ran with. For a new script, that's the last opponent and a random seed. A player who never ran a match gets Charger, which the default starter beats in three of four matches, in about 38 turns (`firstOpponent.ts`). If their script is Charger itself, it's Sentry, since two Chargers always draw at turn 200. The design has Sentry for everyone. The last opponent isn't used if it's a rival that is locked again, because the progress was cleared.
- **The rivals.** `/workshop/rivals?script=<id>` has the ladder: three rivals in order, each with a hint and a target (`packages/script/src/rivals.ts`), measured in `docs/balance.md`. A hint names one change and says when it applies. For some scripts the hint alone isn't enough, so an open rival's card has one more sentence (`extraHint` in `apps/web/src/pages/rivals/words.ts`): to use “else if”, for one that would walk or turn right after it, such as Sentry, or to turn left as well, for one that asks radar only what is ahead, such as Charger. When in doubt it says nothing, because the wrong advice makes a good bot worse. “Rivals” below “Run match” leads there, and so does “Next” over a practice replay, once its result is known. A challenge is ten matches from new random starts, so nobody can tune a bot to them. Reaching the target opens the next rival. Trying again is always possible, and the targets are so high that an unedited starter rarely gets lucky. A rival that isn't locked is also an opponent in the practice panel, to try a change on one start, but only a challenge counts. More rivals can be added at the end. One that is added before others locks those that weren't beaten yet.
- **What a rival's progress is.** `bot-arena:rivals` has the IDs of those that are beaten, for the browser and not for a script. An ID that this release doesn't know is kept. What can't be read counts as nothing beaten. If storage is full, tests, older challenges and then matches make room for it. What still can't be stored lasts until a reload, and the page says so. It's only the player's own fun, so nothing stops them from changing it.
- **Turning over a challenge.** The ten matches are played first and stored under `bot-arena:challenge:<id>`, like a test but with how many squares have been turned over. Then a square turns over every half second, whatever is under it. Until the last one, nothing on the page tells more than the squares that are turned over: not the count, a name for screen readers, the ladder, the button of the next rival, or a square that already leads to its match. The rival is marked as beaten only then. If the squares that are turned over already reach the target, the page says so at once, and the others stay a secret. “Show all” ends it. It waits in a hidden tab. After a reload, Back or a match that was watched, it goes on from the same square. Leaving while the matches are still being played drops the challenge. Nobody can start another one until all squares are turned over, also not from another tab.
- **How a challenge ends.** A win, a miss by one or two, a clearer miss and no win at all each have their own words (`apps/web/src/pages/rivals/words.ts`). Beside the squares, a miss has “Improve this bot”, which opens the script that played, and the last rival has “Submit to ranked play”. They're where “Show all” was, so they ignore the second click of a double click. A screen reader hears three sentences: at the start, after five squares, and the result, also after “Show all”. A challenge that was over when the page opened isn't announced.
- **A rival's script.** The page shows it, and what its sensors saw, once the rival is beaten: `mayReveal` in `cast.ts` decides that for rivals too, and `openReplay` drops it before. No rival can be opened in the workshop. The scripts are in the public repository and in the files that the browser gets, so this is a surprise and not a secret.
- **Back from a replay.** “Edit line N” brings the opponent and the seed along, in the router's state. Going back to a replay shows the turn it was left at, and a reload opens it as if for the first time (see “Hiding the result”).
- **Testing ten starts.** “Test 10 starts” plays the script against the chosen opponent from ten seeds, one match at a time, so the page responds in between (`startTest.ts`). The script and the opponent are those at the press, and leaving the page stops it. A script's next test plays the same ten starts, so a change can be compared, and the panel also says how the version before did. “10 new starts” draws others. A test by another engine version isn't compared with, since its rules may differ. A test is one record under `bot-arena:starts:<id>`: the script once, and for each start the seed, the checksum and how it ended. The last 10 tests are kept, apart from the matches that the player ran themselves. A test never removes one of those, and tests are the first to go when a match, a challenge or a script needs room. The same test again keeps its record. `/replays/practice/<test id>-<1 to 10>` shows one of its matches like any other, with all ten results above it. Those matches aren't on the Replays page.
- **Undo after a match.** Both editors go on with the same steps to undo when a script is opened again, also after a replay. The steps are kept in memory for each script (`histories` in `TextEditor.tsx` and `BlockEditor.tsx`), so a reload loses them. They're used only if the script still says the same as when it was left. If it was changed elsewhere, undo starts from there.
- **Without a connection.** Once an editor or a replay has loaded, it fetches the code, fonts and pictures for the other in the background, so a player can go on editing, running and watching, in 3D too. Only the type of editor in use is fetched. There is no service worker, so a reload needs a connection.
- **Replays page.** Has every practice match that this browser keeps, then the signed-in player's ranked matches, each with the newest first. How a practice match ended isn't stored, so the page plays them again, one after the other, once the list is there. A stored match that can't be read is only counted, and never removed. Ranked matches come 20 at a time: “Older” leads to `/replays?before=<match id>`, which has only those.
- **Leaderboard pages.** Ten places each, at `/leaderboard?page=2`, so a reload, Back and a shared link work. Past the end, a sentence leads to the last page, and an address that can't be a page says so without asking the server. While another page loads, the last one stays, marked as busy. Built-in bots have “built-in bot” after their name.
- **Finding one's place.** A signed-in player with an active version who isn't on the page has “Find your place”. The API has no address for that. So the page starts where the player was when their version was ranked, and looks outward from there, 50 places at a time and at most ten times (`findPlace.ts`). If others have passed them by more than that, it says that they weren't found. If the place is on the page that is open, because the ladder has changed since, that page is loaded again. If it changes once more in the meantime, the player is told. After `rate-limited`, the button waits as long as the server asked for, and says so.
- **“Improve your bot”** on the leaderboard opens the script that is named like the active version, or the only one there is. With several, it leads to the list, and without any in this browser, to the active version's results, which can bring the script back. For someone without a script or a version it says “Choose a bot”.
- **Watching a ranked match.** `/replays/ranked/<match id>` is public. Everything about the players there, titles included, is made from their display names. The page asks for a trace only if `mayReveal` allows showing it, so for a match between others it asks for none (`rankedReplay.ts`). The player's own script is the one that the server sends with their trace, which is the version that played, whatever has changed since. “Edit line N” opens the script in this browser that is still the same, or makes a block script of the version, and never changes another one. “Practice this start” does the same, and fills in the match's seed. The opponent is the same built-in bot, or else the one that practice would start with, since the opponent's script is private, and the page says so. In practice the player is always bot A. The map and the starts are the same turned around, so a player who was bot B has the same start from the other side. Neither button is there for a match between other players. If the sign-in changes while a replay is open, the match stays, and the script, the sensors and any answer still on its way are dropped.
- **A ranked match without its trace** can still be watched. A message says what is missing and offers to try again, which asks only for that. After signing out, the message is the same for everyone, so it doesn't tell the next person at the computer whose match it was.
- **Loading lists and matches.** `Loader` in `apps/web/src/ranked/loader.ts` has one request open at a time. If the player pages on in the meantime, it asks only for the last page they wanted once the answer is there, so paging quickly can't become a storm, and an old answer never replaces a newer page. After `rate-limited` it waits as long as the server asked for and goes on by itself. After anything else, it waits for “Try again”, which says how often it has tried, since the answer can be the same. A link to the list that is already open loads it again.
- **Ranked opponents.** The five closest ratings, excluding the player. Ties go to the player who joined first. The closest one is played first, and ratings update one series at a time. The figures in `06-ranked-result.png` follow from doing that in the order of its rows.
- **The way to ranked play.** “Submit to ranked play” is below “Run match” in both editors, and only while the script can run. It leads to `/workshop/submit?script=<id>`, where the script stays as it was at that moment, also through a reload, signing in and changes in another tab, from a copy in the tab's `sessionStorage`. If the saved one is different by then, the screen says so and offers it. Opened directly, the address says what has to be fixed first.
- **Signing in on the way to submitting.** Google leads back to the same screen, and the player presses the button there. Nothing is submitted by coming back, by a reload or by any link, because nothing remembers that it was meant. So the button says “Sign in with Google to submit” instead of the design's “and submit”. The design has the display name on the same card before signing in. It's there after signing in, and only for a player without one, because the server can only then say whether a name is free. Work that couldn't be saved is only in its tab, so signing in opens another one, which says to go back.
- **Submitting once.** Before it sends anything, the page asks for the player's active version (`apps/web/src/ranked/submission.ts`). If that's the same script and name and is still being ranked, or if an earlier try got no answer, the player is led to it. If it's done, they are told, and a second button below submits it again. The button that was pressed only ever says the same again, so a second click or a held key can't go on without the player. Each press of the button is for the sign-in that was on the screen. The page compares its cookie once more right before it sends the script, and sends nothing if it's another one, even of the same player. **What stays open:** if someone else signs in during the few milliseconds after that, while the browser is already sending the request, the script is stored for them. Only the server could refuse that, and the request would have to name the player, which is a change of the contract. If the sign-in changed while the script was on its way, the player is told that it may have been submitted or not.
- **One press, one step.** No button on these screens turns into one that submits, or makes way for one, under the same click. The submit button can still be just where the editor's was. So it ignores the second click of a double click, as the browser counts it, and a held Enter. Every other click counts, wherever and whenever it is.
- **A version's address.** `/ranked/<version id>` has its progress and then its results, on any device where the player is signed in. Only its player sees anything there. No address, page title or browser storage has a bot's name or script from it. The page asks again a second after the last answer, ten seconds in a hidden tab, and less and less often without an answer (`versionWatch.ts`, `pauses.ts`). If the server says how long to wait, nothing on the page shortens that, up to a minute. After eight seconds without a change, it says that this takes longer than usual. Screen readers hear when the matches start and when they're done, also if that was before the page asked for the first time. Results opened later, from a link or with a reload, aren't announced as news. The count is on the progress bar. While the matches are being played, that's all there is, and how those that are done ended isn't told.
- **Turning over ranked results.** The results of a submission that has just finished are turned over one match at a time, an opponent after the other: 110 ms for each, 600 ms before each opponent and 1.2 seconds before the rating, so about ten seconds for fifty. The points of a series come with its last match, and the rating, the changes to it, the place, the note about energy and the link to the leaderboard after that last pause. Nothing on the page moves then: the texts above the table have the room of the longest ones from the start (`Roomy` in `Results.tsx`), and the notes that come at the end are below it. The page scrolls along with the opponents and then back to the rating, until the player scrolls by themselves. From then on it's left alone for the rest of that reveal (`useGuidedScroll.ts`), and so is the rivals page. The page takes each step of that scrolling itself, because the browser's smooth scrolling swallows part of what the player does meanwhile. A screen reader hears a sentence at the start, one after half of the opponents, and the result. “Show all” ends it, and it waits in a hidden tab. `bot-arena:unseen` has the versions that the player has still to see in this browser, and how many of their matches they've seen (`apps/web/src/ranked/unseen.ts`). A version gets there when it's submitted, even if the player has left the submit screen before the answer, or seen while it's ranked, and goes once everything is turned over. So a reload goes on where it was, and any other results are there at once, also those from another device or if the browser stores nothing. A ranking that stopped shows its finished series at once, since they count already, and after a retry only the rest is turned over. For a player who asked for less motion, there is no waiting, here and for the rivals.
- **Results that aren't turned over yet, elsewhere.** The player's own list on the Replays page says “Not turned over yet” for those matches, and leads to the version's results instead of the replay. The API's list doesn't say which version a match was of. So if `bot-arena:unseen` has any versions, the page asks for those too, after the list (`apps/web/src/ranked/faceDown.ts`). If the server can't answer that, the list isn't shown, with “Try again”. The list loads again when a version is added while it's open, such as by a late answer to a submission. The submit screen says “Turn over its results” instead of “See how it did”. Nothing stays hidden: “Show all” on the version's page is one step away, and only the last five versions are remembered. For someone else in the same browser, the server doesn't have the version, so it hides nothing. Another browser has no note of it either and shows everything. The leaderboard is public and has the new rating at once, and a match's own address can be opened by anyone.
- **What the results say.** The sentences are in `apps/web/src/ranked/words.ts`. They give wins, draws and losses, counted from the matches that are listed below. The design only has the wins. With fewer than five opponents, it says why there were fewer matches. If the changes don't add up to the new rating, because other players' runs changed it too, it says so. “Improve this bot” opens the script that was submitted. In a browser that doesn't have it, it makes a block script of the version. “See the leaderboard” leads to the page with the player's place, or to the first one from an older version. Every mark is a link to its match, with the opponent and the result in its name for screen readers.
- **Win rate.** Matches won divided by matches played. Draws count as played.
- **Daily limit.** Ten accepted submissions per UTC day. A second submission is refused while one is still being ranked.
- **Display names.** 3 to 20 letters (A to Z), digits, underscores or hyphens, with at least one letter. Unique without regard to case. A new player isn't asked for one until they submit. Until then, the header has “Choose a name”, and nothing else changes.
- **The header.** “Sign in” for visitors. With a name, it's the yellow triangle and the name, as in the design, which opens “Change display name” and “Sign out”. In windows narrower than 800 pixels the header has more than one row. If the server can't say who is signed in, the header says so and offers to try again, and the rest of the game goes on.
- **Coming back from Google** leads to the same screen. A bot link opens a new copy of the bot each time, so its return address names the script that was open. If this tab has work that couldn't be saved, signing in opens in a new tab. The reason for a failure is taken out of the address, so a reload doesn't repeat it.
- **Text scripts.** 10 KB is 10,240 bytes of UTF-8. Lines and columns count from 1, and a column is one UTF-16 code unit, as in CodeMirror. Something missing is reported just after the last word before it. The first 20 errors are listed.
- **The text editor.** The parser's `words`, errors and warnings decide every color and mark. A script keeps the line breaks it was opened with, and new lines get the same kind as its first one. Tab moves on to the next control, as on any page, so Enter and “}” do the indenting, and the Language panel says so. Errors are listed before warnings. Text over 10 KB is still saved, and it's colored up to the limit.
- **Whether a script can run.** `programToRun` in `apps/web/src/scripts/content.ts` gives the program of either kind of script, or `null` while there is something to fix. Both editors pass on every change at once, so it's always about what is on the screen. An empty script has no errors, but nothing to run either, so the workshop asks for a first command or block instead.
- **Blocks as text.** Laid out like the PRD's Hunter script, with two spaces for each level. A very large block script can need more than 10 KB. It still runs, and its text and line numbers are still shown in full, but it can't be copied to a text script. The player is told its size and the limit.
- **Which blocks are the script.** The blocks joined in one stack, from the top, as in the design. There is no start block. With several stacks, the biggest is taken as the script and the others are reported as loose. A script with loose blocks, or an `if` without a condition, can't run until that is fixed, so a bot never does something the player didn't mean.
- **`else if` and `else` in blocks.** The `if` block has buttons for them: “+ else if” and “+ else” at the bottom, and “−” beside each part. Blocks inside a removed part stay in the workspace, loose, and move to a free place beside the script. Undo puts everything back in one step.
- **The block editor's text.** “As text” shows the script as it is now, with “…” for a missing condition. Loose blocks aren't in it. A script with problems can't be copied to a text script, since its text wouldn't parse. Exporting it gives the last finished version, and the player is told.
- **Deleting blocks.** Only deleting everything at once, from the workspace's menu, asks first. Undo brings blocks back either way.
- **Loop count in blocks.** A dropdown says “forever” or “times”, and a new loop is “forever”. A count that isn't a whole number from 1 to 99 shows as wrong while it's typed. If the player leaves it like that, the count from before the edit comes back.
- **Text into blocks.** Players can't convert text to blocks. Built-in bots can still open as blocks, because the app ships them as ASTs.
