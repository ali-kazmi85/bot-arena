# Bot Arena factory backlog

Source of truth for the seeded GitHub issues. `node factory/sync-issues.mjs` creates them: one issue per `## Txx · Title` section, in order, with `depends:` turned into `**Depends on:** #n` lines (which `factory/next.sh` reads). `--dry-run` parses without touching GitHub.
Edit a task here **before** it's synced. After syncing, edit the GitHub issue directly.

Milestones follow the PRD's stages: M1 Contracts, M2 Engine and parser, M3A Script editors, M3B Replay viewers, M3C Server, M4 Integration.

Tasks labelled `factory:blocked` from the start need the owner. `docs/factory.md` explains how to finish each kind.

---

## T01 · Scaffold the monorepo, checks and end-to-end harness
milestone: M1 Contracts
depends:
labels: area:infra, factory:p1

Lay the foundation every later PR is tested on. See ADR-001 and the Layout table in `docs/architecture.md`. CI already exists in `.github/workflows/ci.yml` and runs these commands, so it shouldn't need changes.

**Scope**
- pnpm workspace with `apps/web`, `apps/api`, `packages/engine`, `packages/script` and `packages/match-cli`. Leave out `packages/contracts`, which T04 creates.
- `packageManager`, `.nvmrc`, lockfile, strict TypeScript, linting, formatting, Vitest.
- A minimal web page, and `GET /api/health` in the API.
- Playwright in `apps/web/e2e` for Chromium, Firefox and WebKit, with configurable ports.
- Fill in "Running locally" in `docs/architecture.md`.

**Acceptance criteria**
- [ ] `pnpm install --frozen-lockfile`, `pnpm check` and `pnpm test:e2e` pass from a clean clone.
- [ ] `pnpm check` fails on a lint error, a type error or a failing unit test in any package.
- [ ] `pnpm test:e2e <file>` runs only that file, and the page loads in all three browsers.
- [ ] Two end-to-end runs with different ports can run at the same time. A run stops with a clear error if its port is taken.
- [ ] Lint fails if `packages/engine` uses `Date`, `Math.random`, timers, `fetch`, Node built-ins, or imports from another package except contracts.

## T02 · Prepare the Vercel build and database migrations
milestone: M1 Contracts
depends: T01
labels: area:infra

Make the repo deployable before anyone connects it. See ADR-005. No Vercel or Neon account is needed.

**Scope**
- `vercel.json` and a build that serves the web app and the API's Node functions from one project.
- A migration step for production deploys only, which preview builds skip.
- `env.example` with variable names and no values. (Agents can't read files named `.env*`.)
- Write the owner's connection steps in `docs/production.md`, keeping `Status: not connected`.

**Acceptance criteria**
- [ ] The production build runs locally without Vercel credentials. A test serves its output and gets 200 from `/` and `/api/health`.
- [ ] Client-side routes load directly, and unknown `/api` paths return a JSON 404.
- [ ] The migration step runs for production, is skipped for previews, and fails the build if a migration fails.
- [ ] `/api/health` reports the deployed commit and exposes no secrets.
- [ ] `docs/production.md` lists every step and variable the owner needs.

## T03 · Owner: connect Vercel and Neon
milestone: M1 Contracts
depends: T02
labels: area:infra, factory:blocked

**Owner:** follow `docs/production.md` to create the Vercel project and Neon database, then comment the production URL here and remove `factory:blocked`. Don't paste secrets or connection strings.

**Scope**
- Once unblocked, a run records the URL and the commit status to wait for, and sets `Status: live`.

**Acceptance criteria**
- [ ] `docs/production.md` has the URL, the commit status name confirmed from a real commit, and `Status: live`.
- [ ] `/` and `/api/health` return 200 in production.

## T04 · Define the AST, map, event log and trace contracts
milestone: M1 Contracts
depends: T01
labels: area:contracts, factory:p1

PRD "Architecture and contracts", ADR-002 and "Rule clarifications" in `docs/architecture.md`. The owner merges this PR, which is the Stage 1 approval.

**Scope**
- `packages/contracts`: Zod schemas and types for AST v1, map, event log v1 and trace v1, plus the `arena-1` map file.
- Every event type: turn, move, failed move with its reason, shot, hit, pickup, idle with its reason, and match end.
- AST limits: 500 nodes and 10 levels. Node IDs follow reading order.
- Fixtures for every event type and end reason, with matching traces. Include one full match that the viewers can be built against.
- A short document of the execution rules: what counts as an instruction and how a turn resolves.

**Acceptance criteria**
- [ ] Every fixture validates against its schema, and the PRD's two JSON examples validate (with the log's `turns` and `result` made consistent).
- [ ] A test fails if any event type, failure reason or end reason has no fixture.
- [ ] Generated invalid inputs are rejected: missing or extra fields, wrong types, out-of-order IDs, a loop count of 0 or 100, 501 nodes, 11 levels.
- [ ] The PRD's Hunter script has 14 nodes and 2 levels.
- [ ] Tests prove the map matches the listed walls, is symmetric under a 180° rotation, and has every open cell reachable.
- [ ] Neither the event log schema nor its fixtures contain script text, AST node IDs or sensor results.

## T05 · Define the API contract
milestone: M1 Contracts
depends: T04
labels: area:contracts

PRD "API" and "Ranked play and leaderboard". The owner merges this PR.

**Scope**
- Request, response and error schemas for every endpoint in the PRD's table, with paging where it applies.
- What the PRD's table leaves out but the designs need: sign-in routes, setting a display name, series results and rating changes for a version (`06-ranked-result`), a built-in flag, and each player's latest match (`07-leaderboard`).
- An access rule for each endpoint: public, signed in or owner.

**Acceptance criteria**
- [ ] Every endpoint has a valid example of each response, including errors, and a test validates them all.
- [ ] Every value shown in `05-submit`, `06-ranked-result` and `07-leaderboard` maps to a contract field.
- [ ] No public response schema can hold a script, a trace, an email address or a Google ID.
- [ ] Submitting accepts an AST and no match result, and a body over the size limit has a defined error.

## T06 · Set up a match from a seed
milestone: M2 Engine and parser
depends: T04
labels: area:engine

PRD "Setup" and ADR-003.

**Scope**
- The seeded integer random generator, starting positions, facings and pickups.

**Acceptance criteria**
- [ ] The generator matches its published test vectors.
- [ ] Over 10,000 seeds: the second bot is the first rotated by 180°, neither starts in the other's line of fire, and nothing overlaps or sits on a wall.
- [ ] Over the same seeds, there are 4 pickups in two rotated pairs.
- [ ] The same seed always gives the same setup, and a malformed seed gives a clear error.

## T07 · Run scripts and sensors
milestone: M2 Engine and parser
depends: T04
labels: area:engine

PRD "Scripting language" and "Execution limits".

**Scope**
- An interpreter that runs an AST until it chooses an action, keeping its position between turns.
- `scan` and `radar`, and the trace of nodes run and sensor results.

**Acceptance criteria**
- [ ] A script continues after its last action on the next turn, including inside nested counted loops.
- [ ] `scan` checks in the PRD's order. Case tables cover ranges 1 to 6, walls in between, edges and pickups.
- [ ] `radar` matches a table of every facing and direction, including ties and walls in between.
- [ ] A bot that reaches 100 instructions without an action idles and resumes from the same point. An action as the 100th instruction still happens.
- [ ] A finished script idles for the rest of the match, and an empty endless loop can't hang the engine.
- [ ] The trace lists the exact nodes run and sensor results for each turn.

## T08 · Resolve turns and play full matches
milestone: M2 Engine and parser
depends: T06, T07
labels: area:engine

PRD "How a turn resolves", "Movement conflicts" and "Winning".

**Scope**
- Turn resolution, end checks, the event log and its canonical serializer.
- One entry point: two ASTs, map and seed in; log and two traces out.

**Acceptance criteria**
- [ ] Tests cover every movement conflict: wall, edge, same cell, swap, entering a cell the other bot leaves, and entering one it fails to leave.
- [ ] Tests cover mutual destruction, the turn limit with a winner and with a draw, and a pickup taken at full health.
- [ ] Shots use start-of-turn positions, stop at walls, reach 5 cells and pass over pickups.
- [ ] Over 1,000 generated matches, every log validates and each turn's state follows from the previous state and that turn's events.
- [ ] Over the same matches, a bot that shoots when `scan` returns `enemy` always hits.
- [ ] Over the same matches, swapping the two scripts swaps the winner.

## T09 · Parse text scripts with clear errors
milestone: M2 Engine and parser
depends: T04
labels: area:script

PRD "Grammar" and "Text editor".

**Scope**
- Parser in `packages/script`: text in; AST, errors, warnings and a source position for each node out.
- Suggestions for near misses, as in `03-text-editor` ("Did you mean “move”?").
- The 10 KB text limit, plus the AST limits.

**Acceptance criteria**
- [ ] The text in `03-text-editor` reports exactly the design's error (line 7, column 5) and warning (line 18, column 1), with the same wording.
- [ ] A table of at least 30 broken scripts gives the right line, column and a plain-language message.
- [ ] Generated input never crashes or hangs the parser: random text, CRLF, tabs, non-ASCII, unclosed braces and deep nesting.
- [ ] Code that can never run gives a warning, including after nested endless loops.
- [ ] Text over 10 KB, 501 nodes and 11 levels each give a specific limit error.

## T10 · Format an AST as text
milestone: M2 Engine and parser
depends: T09
labels: area:script

**Scope**
- Formatter in `packages/script` using the PRD's Hunter layout. It also returns the line for each AST node, which the replay panel needs.

**Acceptance criteria**
- [ ] Over 1,000 generated ASTs, formatting and then parsing returns the same AST, including IDs.
- [ ] Formatting the same AST twice gives identical text.
- [ ] Hunter's AST formats to exactly the 16 lines in `02-block-editor`.
- [ ] Every action and condition maps to the line it appears on.

## T11 · Add the built-in bots and match runner
milestone: M2 Engine and parser
depends: T08, T10
labels: area:engine

PRD "Practice mode" and Stage 2.

**Scope**
- Charger, Sentry and Hunter as text and AST. Hunter is the PRD's script. Charger and Sentry follow the descriptions in `01-home`.
- `packages/match-cli`: run a match from two script files and a seed, check determinism, and benchmark.

**Acceptance criteria**
- [ ] The runner prints the result and can write the log and traces. Bad files or seeds give a clear error and a non-zero exit code.
- [ ] 1,000 matches on random seeds each give a byte-identical log when rerun in a separate process.
- [ ] Each built-in bot parses without errors or warnings, and each wins at least one match against another over 100 seeds.
- [ ] The benchmark reports the median and 95th-percentile time for 200-turn matches, including scripts that use every instruction. The 95th percentile is under 50 ms, and the PR records the machine used.

## T12 · Run a balance tournament
milestone: M2 Engine and parser
depends: T11
labels: area:engine

PRD "Risks": one strategy always winning, and too many draws.

**Scope**
- A tournament command, at least 8 varied bots, and a report in `docs/balance.md`.
- Don't change any rules. Changing range, health, pickups or the map is the owner's decision.

**Acceptance criteria**
- [ ] The command plays every pairing over at least 200 seeds and gives the same results each time.
- [ ] The report shows win rates by pairing, the draw rate, average match length and how matches ended.
- [ ] It says plainly whether one bot dominates or draws are too common, and recommends any rule changes with evidence.
- [ ] Each recommended rule change is reported as a follow-up for the owner.

## T13 · Build the app shell and home page
milestone: M3A Script editors
depends: T01
labels: area:web

Designs `01-home` and `08-design-system`.

**Scope**
- Design tokens, self-hosted fonts, header navigation, routes, buttons, focus style and a not-found page.
- The home page with its three starting bots. Draw the arena picture as a static illustration.
- Leave "Sign in" out of the header until T25 adds it.

**Acceptance criteria**
- [ ] The home page matches `01-home` in layout, type, color and copy at 1350 px wide, and nothing overlaps at 1024 px.
- [ ] A player can choose a bot and either button by keyboard, with the cyan focus ring visible.
- [ ] Both buttons open the workshop with the chosen bot and editor type.
- [ ] Only the main button has the cut corner, and no text is smaller than 15 px.
- [ ] No page requests a font or script from another site.

## T14 · Keep scripts in the browser
milestone: M3A Script editors
depends: T11, T13
labels: area:web

PRD "Practice mode" and the workshop header in `02-block-editor`.

**Scope**
- Local storage for block and text scripts: create from a built-in bot, open, rename, delete, export.
- The workshop frame: header, script list, and slots for the editor and side panel.

**Acceptance criteria**
- [ ] Scripts survive a reload and a new visit, and creating one never overwrites another.
- [ ] Export downloads the script as a text file that parses back to the same AST.
- [ ] Damaged or older stored data never breaks the page or erases other scripts, and the player sees what happened.
- [ ] If storage is full or unavailable, the player is told that changes aren't being saved.
- [ ] Deleting a script needs a second step or can be undone.

## T15 · Create the Blockly blocks and AST conversion
milestone: M3A Script editors
depends: T11
labels: area:editor

PRD "Visual script designer".

**Scope**
- Custom blocks for every action, condition, `if` with `else if` and `else`, and `loop` with an optional count.
- Workspace to AST, and AST to workspace for built-in and saved bots only. Converting a player's text into blocks is out of scope.

**Acceptance criteria**
- [ ] Charger, Sentry and Hunter built from blocks give the same ASTs as their text versions.
- [ ] Over 1,000 generated ASTs, converting to blocks and back returns the same AST.
- [ ] Sensor values and turn directions are dropdowns, and a loop count accepts only 1 to 99 or forever.
- [ ] Every arrangement the workspace allows gives a valid AST or a clear message, including an empty condition, loose blocks and scripts over a limit.

## T16 · Build the block editor screen
milestone: M3A Script editors
depends: T14, T15
labels: area:editor

Design `02-block-editor`.

**Scope**
- Palette, themed workspace, live read-only text, limit counter, undo and zoom, saving, and "Copy to a text script".
- Leave the practice panel to T31 and the submit link to T32.

**Acceptance criteria**
- [ ] The screen matches `02-block-editor`, and Hunter shows "14 of 500 nodes, 2 of 10 levels deep".
- [ ] The text panel updates with every edit and can't be typed in.
- [ ] A player can build a working bot by dragging from the palette, and undo it step by step.
- [ ] Copying creates a separate text script and leaves the block script unchanged.
- [ ] Block problems appear in plain words next to the workspace.
- [ ] Screenshots of the empty, Hunter and error states are in `docs/screenshots/` for the sign-off in T18.

## T17 · Build the text editor screen
milestone: M3A Script editors
depends: T10, T14
labels: area:editor

Design `03-text-editor`.

**Scope**
- CodeMirror with highlighting, error and warning marks, the problems panel, one-click fixes, the language reference, the limit counter and saving.
- Leave the practice panel to T31.

**Acceptance criteria**
- [ ] The sample in `03-text-editor` shows the same highlighting, line marks, messages and counts as the design.
- [ ] Selecting a problem moves the cursor to its line and column.
- [ ] "Change to move" fixes the text in one step, and undo restores it.
- [ ] The editor exposes whether the script can run: errors prevent it, warnings don't.
- [ ] Typing stays responsive in a 10 KB script, and keyboard users can leave the editor.

## T18 · Owner: sign off the block designer
milestone: M3A Script editors
depends: T16
labels: area:editor, factory:blocked

**Owner:** try the block editor and compare it with `docs/design/02-block-editor.png`. Close this issue to approve it. To ask for changes, file `factory` issues for them and add them to the `Depends on` line above.

**Acceptance criteria**
- [ ] The owner has approved the block designer and closed this issue.

## T19 · Build the replay player and 2D viewer
milestone: M3B Replay viewers
depends: T04, T13
labels: area:viewer

PRD "Replay viewers" and the controls in `04-replay`. Build against the T04 fixtures.

**Scope**
- One playback model, shared by both viewers: play, pause, speed, step, jump to a turn and key moments.
- The 2D grid, with every effect from `08-design-system`, and the "Show sensors" switch.

**Acceptance criteria**
- [ ] For every fixture and turn, the paused 2D viewer shows the logged position, facing, health and pickups.
- [ ] Jumping to a turn shows the same state as playing to it, forwards and backwards.
- [ ] Space, left, right, Home and End work as the design says, and don't fire while the player is typing.
- [ ] Shots, hits, failed moves, pickups, scans and radar each look different without relying on color.
- [ ] Sensor effects appear only for bots whose trace was provided.
- [ ] An invalid or unsupported log shows a clear message instead of a broken replay.

## T20 · Explain each turn beside the replay
milestone: M3B Replay viewers
depends: T10, T19
labels: area:viewer

The right-hand panel in `04-replay`.

**Scope**
- Result heading, health bars, a plain-language account of the turn, and the player's script with its active lines.
- "Edit line N", which opens the script at that line. Block scripts highlight and open the matching block.

**Acceptance criteria**
- [ ] Every event type and reason in the contract has a plain-language sentence, checked by a test that fails if one is added without it.
- [ ] The action taken is yellow, and each sensor line shows the value it returned in blue.
- [ ] Idle turns explain why: the script ended or it hit the instruction limit.
- [ ] An opponent's script never appears, except for a built-in bot's.
- [ ] "Edit line N" opens the right script at the right line or block. If the script has changed since the match, the player is told.

## T21 · Render the 3D arena
milestone: M3B Replay viewers
depends: T19
labels: area:viewer

PRD "3D arena" and the arena in `04-replay`.

**Scope**
- A three.js scene of simple shapes: floor, walls, bots, pickups and labels, with the fixed overhead camera.
- The "3D arena / 2D grid" switch, and the fallback when WebGL is unavailable.

**Acceptance criteria**
- [ ] For every fixture and turn, the paused scene's positions, facings and health match the log, read from the scene rather than from pixels.
- [ ] Switching viewers keeps the current turn, speed and play state.
- [ ] Without WebGL, or if the graphics context is lost, the 2D viewer takes over with a short explanation.
- [ ] Both bots stay identifiable behind walls and in adjacent cells from the default camera.
- [ ] Opening and closing 20 replays releases all graphics resources, listeners and frame loops.

## T22 · Animate the 3D arena
milestone: M3B Replay viewers
depends: T21
labels: area:viewer

The effects in `08-design-system`.

**Scope**
- Movement, turning, shots, hits, scans, radar, failed moves and pickups, with neon styling inside the arena only.
- Reduced-motion behavior.

**Acceptance criteria**
- [ ] Each effect matches its shape in `08-design-system` and plays for the right bot on the right turn.
- [ ] Pausing or jumping during an effect leaves exactly the logged state.
- [ ] With reduced motion on, bots jump between cells, hits show a still burst, and nothing shakes or flashes.
- [ ] Effects stay readable at the fastest speed.
- [ ] Screenshots of each effect and a full scene are in `docs/screenshots/` for the sign-off in T29.

## T23 · Add orbit and follow cameras
milestone: M3B Replay viewers
depends: T21
labels: area:viewer, factory:p3

Optional in the PRD, and not in the designs. Follow `08-design-system` for the controls.

**Scope**
- A camera choice of overhead, orbit or follow. Every replay opens on overhead.

**Acceptance criteria**
- [ ] Orbit keeps the arena in view and can't go below the floor. Follow tracks the player's bot.
- [ ] One action returns to the overhead camera.
- [ ] The cameras can be chosen by keyboard and don't clash with the playback keys.
- [ ] With reduced motion on, the follow camera cuts instead of gliding.

## T24 · Create the database and test harness
milestone: M3C Server
depends: T05
labels: area:api

ADR-005 to ADR-007.

**Scope**
- Drizzle schema and migrations for players, sessions, versions, ranking runs, series and matches.
- Integration tests against local Postgres, isolated so that runs can overlap.
- Update "Running locally" in `docs/architecture.md`.

**Acceptance criteria**
- [ ] Migrations apply to an empty database, and applying them again changes nothing.
- [ ] The database itself enforces one active version per player, unique display names regardless of case, unique version numbers per player and one result per match.
- [ ] A stored version's script can't be changed.
- [ ] Test and local commands refuse a `DATABASE_URL` that isn't on localhost.
- [ ] `/api/health` reports when the database is unreachable, without leaking connection details.

## T25 · Sign in with Google
milestone: M3C Server
depends: T13, T24
labels: area:api

PRD "Ranked play" and ADR-008. No real credentials are needed.

**Scope**
- Sign-in, sign-out, sessions, `GET /api/me`, setting a display name, and the header's signed-in state.
- A local fake identity provider for tests.

**Acceptance criteria**
- [ ] A new player can sign in, choose a display name, reload, stay signed in, and sign out.
- [ ] After sign-in, players return to where they started. A return address on another site is refused.
- [ ] Forged, expired and replayed sign-in responses are rejected, and so are cross-site requests that change data.
- [ ] Cancelling at Google, or a failure there, shows a clear message and a way to retry.
- [ ] Invalid, taken and built-in display names are rejected with a reason.
- [ ] No email address is stored or logged. A production build refuses to start with the fake provider enabled.

## T26 · Accept ranked submissions
milestone: M3C Server
depends: T25
labels: area:api

PRD "Ranked play" and "Security and fairness".

**Scope**
- `POST /api/versions` and `GET /api/versions/{id}`: validation, numbering, locking, activation and the daily limit.

**Acceptance criteria**
- [ ] A valid AST creates the next numbered version and makes it the active bot.
- [ ] Generated invalid, oversized and deeply nested bodies are rejected with a clear error and store nothing.
- [ ] Any match result, rating or seed sent by the client is refused.
- [ ] The eleventh submission in a UTC day is refused, even when requests arrive at the same moment.
- [ ] Another player, or a signed-out visitor, can't read a version or learn whether it exists.

## T27 · Rank a submitted version
milestone: M3C Server
depends: T11, T26
labels: area:api

PRD "Ranked play", ADR-006, ADR-007 and ADR-009.

**Scope**
- Built-in house players, choosing opponents, seeds, series, Elo updates and a resumable ranking run.

**Acceptance criteria**
- [ ] Starting at 1200, the results in `06-ranked-result` give +5.5, +5.6, −2.3, +8.0 and +2.7, ending at 1220 after rounding.
- [ ] A version plays the five closest-rated players, or fewer if fewer exist, and never itself. The first real player plays the three built-in bots.
- [ ] Seeds are created only after the version is locked, and each series uses 10 different ones.
- [ ] Stopping a run at any point and resuming it gives the same final ratings, and no series counts twice.
- [ ] Two players ranked at the same moment against a shared opponent lose no rating update.
- [ ] A version keeps the player's earlier rating, and a run that fails is shown as failed and can be retried.

## T28 · Serve matches, traces and the leaderboard
milestone: M3C Server
depends: T27
labels: area:api

PRD "API" and ADR-006.

**Scope**
- Match history, event logs, traces and the paged leaderboard.

**Acceptance criteria**
- [ ] A match's log is recomputed from its stored inputs and matches its stored hash. A mismatch gives an error and is logged.
- [ ] A trace is returned only to that bot's owner, and only for their own bot. Built-in bots' traces are public.
- [ ] A test calls every endpoint as a visitor, the owner and another player, and checks the result against the contract's access rules.
- [ ] Rank, rating, series played and win rate match a hand-calculated example, with a stable order for ties.
- [ ] Bad IDs and page values give clear errors, and page size has a limit.

## T29 · Owner: sign off the 3D arena
milestone: M3B Replay viewers
depends: T22, T31
labels: area:viewer, factory:blocked

**Owner:** watch a few practice matches in 3D and compare them with `docs/design/04-replay.png` and `08-design-system.png`. Check that you can always tell what happened. Close this issue to approve it. To ask for changes, file `factory` issues for them and add them to the `Depends on` line above.

**Acceptance criteria**
- [ ] The owner has approved the look and readability of the 3D arena and closed this issue.

## T30 · Owner: set up Google sign-in for production
milestone: M3C Server
depends: T03, T25
labels: area:api, factory:blocked

**Owner:** create a Google OAuth client for the production URL and add its values to Vercel, following `docs/production.md`. Then comment here that it's done and remove `factory:blocked`. Don't paste the client secret.

**Scope**
- T25 adds the exact steps and variable names to `docs/production.md`. Once unblocked, a run checks production.

**Acceptance criteria**
- [ ] `/api/health` in production reports that sign-in is configured, without showing any values.
- [ ] Starting sign-in in production redirects to Google with the right return address.
- [ ] The owner has confirmed in a comment that a real sign-in works.

## T31 · Run practice matches in the browser
milestone: M4 Integration
depends: T16, T17, T20
labels: area:web

PRD "Practice mode" and the practice panel in `02-block-editor` and `03-text-editor`.

**Scope**
- Opponent, seed, "Random", "Last" and "Run match", in both editors, leading to the replay.

**Acceptance criteria**
- [ ] A signed-out player can edit a bot, run a match, watch it, use "Edit line N", and run it again on the same seed.
- [ ] Practice mode makes no API requests, and works offline once loaded.
- [ ] A script with errors can't run, and the panel says why. An invalid seed is explained.
- [ ] The same bots and seed give byte-identical logs in Chromium, Firefox, WebKit and the Node match runner, over at least 100 seeds.
- [ ] Reloading a practice replay shows it again.

## T32 · Build the submit and results screens
milestone: M4 Integration
depends: T27, T31
labels: area:web

Designs `05-submit` and `06-ranked-result`.

**Scope**
- "Submit to ranked play" from both editors, sign-in on the way, ranking progress, and the results page.

**Acceptance criteria**
- [ ] Both screens match their designs, with "Google" as the provider.
- [ ] A signed-out player can submit, sign in, and come back with the same script intact.
- [ ] Ranking progress is shown, survives a reload, and ends in the results or a clear failure with a retry.
- [ ] The daily limit, a run already in progress, a session that expired and a network failure each have their own message.
- [ ] Results with fewer than five opponents, and with a rating loss, read correctly.

## T33 · Build the leaderboard and Replays pages
milestone: M4 Integration
depends: T20, T28, T32
labels: area:web

Design `07-leaderboard`. The Replays page has no design, so follow the defaults in `docs/architecture.md` and `08-design-system`.

**Scope**
- Leaderboard, Replays page, and watching any ranked match, including from the results page.

**Acceptance criteria**
- [ ] The leaderboard matches `07-leaderboard`, highlights the signed-in player, pages correctly and marks built-in bots.
- [ ] "Watch latest" and each match on the results page open the right replay.
- [ ] In a match between other players, bots are labelled by name, and no script or sensor effect appears.
- [ ] A player watching their own ranked match sees their script as it was when submitted.
- [ ] Loading, empty, error and missing-match states each have a clear message.

## T34 · Check accessibility and browser support
milestone: M4 Integration
depends: T23, T33
labels: area:web

PRD "Accessibility and support".

**Scope**
- An automated and manual pass over every screen. Fix what it finds.

**Acceptance criteria**
- [ ] Automated accessibility checks find no serious problems on any screen.
- [ ] The full journey from home to replay works by keyboard in the text editor, and playback works by keyboard in both viewers.
- [ ] A screen reader is told the result, the current turn and script errors.
- [ ] The main flows pass in Chromium, Firefox and WebKit.
- [ ] Narrow screens show a short "made for desktop" note instead of a broken layout.

## T35 · Meet the performance targets
milestone: M4 Integration
depends: T22, T33
labels: area:infra

PRD "Performance targets".

**Scope**
- Repeatable measurements for all three targets, with fixes if one is missed. Record the results and the machine used in `docs/performance.md`.

**Acceptance criteria**
- [ ] A 200-turn match simulates in under 50 ms in the browser and in Node.
- [ ] The 3D arena's busiest replay holds 60 fps on a laptop with integrated graphics. The report names the hardware, and software rendering doesn't count.
- [ ] Ranking a version against 5 opponents takes under 30 seconds with no queue.
- [ ] Three.js and Blockly load only on the screens that use them.

## T36 · Prove the complete player journey
milestone: M4 Integration
depends: T03, T12, T18, T29, T30, T34, T35
labels: area:web

PRD Stage 4. When this passes, the first version is done.

**Scope**
- One end-to-end suite for the PRD's core journey and a checklist of every acceptance criterion in the PRD.

**Acceptance criteria**
- [ ] A test builds a bot from blocks, practices, signs in, submits, and watches a ranked match in 3D.
- [ ] A practice match and a server match with the same inputs give byte-identical logs.
- [ ] `docs/acceptance.md` links every PRD acceptance criterion to the test or sign-off that proves it, and lists any gaps.
- [ ] It lists every engine change made after Stage 2, each a documented bug fix.
