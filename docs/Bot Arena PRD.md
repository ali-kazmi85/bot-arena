# Bot Arena PRD

Dec 22, 2026 · @Ali Kazmi

## Overview

Bot Arena is a web game in which players script robots, then watch them fight on a grid. Players build scripts from visual blocks or write them as text. Matches are simulated first, then replayed in a three.js arena.

The project is also a test of an automated software factory. It has clear component boundaries, results that agents can verify exactly, and enough edge cases to expose weak work.

### Goals

- A new player can build a working bot from blocks without writing code.
- Players can see why their bot won or lost by stepping through a replay.
- Ranked results are fair, reproducible and calculated only by the server.
- The editors, viewers and server can be built in parallel against fixed contracts, without changing the engine.

### Out of scope

- Live multiplayer or controlling a bot during a match
- Variables, functions or a position sensor in scripts
- Converting text back into blocks
- Custom maps, or more than one map
- Matches with more than two bots
- Mobile layouts

## Players and core journey

The game serves two kinds of player: beginners who prefer blocks, and programmers who prefer text. Both use the same language and compete on the same leaderboard.

1. Open the game and start from a sample bot, with no sign-in needed.
2. Edit the bot in blocks or text.
3. Run a practice match against a built-in opponent, then take on the rivals, one after the other.
4. Watch the replay, step to the turn where things went wrong, and fix the script.
5. Sign in and submit the bot for ranked play.
6. Check the leaderboard and watch ranked replays.

## Game rules

Two bots fight on a 12x12 grid until one is destroyed or 200 turns pass.

### Setup

| Item | Rule |
| --- | --- |
| Map | One published wall layout, symmetric under a 180° rotation |
| Edges | The grid boundary counts as wall |
| Starting positions | Random from the match seed; the second bot’s position and facing are the first’s rotated 180° |
| Starting sight | Neither bot starts in the other’s line of fire |
| Health | 3 points per bot, which is also the maximum |
| Energy pickups | 4 per match, in rotated pairs from the seed; each restores 1 health, counts if health is equal at the end, and does not respawn |
| Shot | 1 damage, range 5 cells straight ahead, blocked by walls, passes over pickups |

### How a turn resolves

Both bots choose an action from the same start-of-turn state. The engine then applies the actions in this order:

1. **Shots.** All shots land at once, using start-of-turn positions. Two bots can destroy each other.
2. **Turns.** Bots that chose to turn rotate 90°.
3. **Moves.** Surviving bots move one cell forward.
4. **Pickups.** A bot entering a pickup cell consumes it, even at full health.
5. **End check.** The engine tests for a win, loss or draw.

### Movement conflicts

- A move into a wall fails, and the bot stays where it is.
- If both bots enter the same cell, both moves fail.
- If the bots try to swap cells, both moves fail.
- A bot can enter a cell the other bot successfully leaves that turn. Otherwise, the move fails.
- A failed move still uses the turn and causes no damage.

### Winning

- A bot at 0 health loses.
- After turn 200, the bot with more health wins.
- On equal health, the bot that took more energy wins. This applies after turn 200, and also if both bots reach 0 on the same turn. Every pickup a bot took in the match counts, even at full health.
- If both took the same amount of energy, the match is a draw.

## Scripting language

A script combines four actions, two free sensors, `if` and `loop`. Its position is kept between turns, so each turn continues where the last one stopped.

### Actions and sensors

| Keyword | Uses a turn | Behavior |
| --- | --- | --- |
| `move` | Yes | Move one cell forward |
| `turn left`, `turn right` | Yes | Rotate 90° |
| `shoot` | Yes | Fire straight ahead |
| `scan` | No | Returns `enemy`, `wall`, `energy` or `empty` |
| `radar` | No | Returns the enemy’s rough direction: `ahead`, `behind`, `left` or `right` |

`scan` checks in this order:

1. `enemy`, if a shot fired now would hit
2. `wall`, if the next cell is a wall
3. `energy`, if a pickup is within 5 cells ahead with no wall in between
4. `empty`, in every other case

`radar` works through walls at any distance. It reports the axis with the greater distance, relative to the bot’s facing. On a tie, it reports `ahead` or `behind`.

### Execution limits

- Each statement, condition check and loop iteration counts as one instruction.
- A bot that uses 100 instructions without choosing an action idles for that turn, then resumes from the same point.
- A script that reaches its end idles for the rest of the match.
- Scripts are limited to 500 AST nodes, 10 levels of nesting and 10 KB of text.

### Grammar

```
program   = { statement } ;
statement = action | if | loop ;
action    = "move" | "shoot" | "turn" ( "left" | "right" ) ;
if        = "if" condition block
            { "else" "if" condition block }
            [ "else" block ] ;
loop      = "loop" [ count ] block ;
condition = "scan" "is" ( "enemy" | "wall" | "energy" | "empty" )
          | "radar" "is" ( "ahead" | "behind" | "left" | "right" ) ;
block     = "{" { statement } "}" ;
count     = integer from 1 to 99 ;
```

Whitespace is ignored except between words. Comments start with `#` and run to the end of the line. A `loop` without a count repeats forever.

### Example: Hunter

```
loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    move
  }
}
```

## Feature requirements

### Visual script designer

- Built with Blockly, using custom blocks for every action, condition, `if` and `loop`.
- Conditions use dropdowns, so invalid sensor values can’t be chosen.
- A read-only panel shows the generated text as the player edits.
- Players can copy a block script into a new text script. The original block script stays unchanged.

### Text editor

- Highlights syntax and reports errors with a line, column and plain-language message.
- Warns about code that can never run, such as statements after an endless `loop`.
- Does not run or submit a script that has errors.

### Practice mode

- Runs entirely in the browser, with no sign-in.
- Includes three built-in opponents with public scripts: Charger, Sentry and Hunter. A new player’s first match is against one that the default sample bot usually beats.
- Has a ladder of three rivals: Patrol, Collector and Prowler. Each has a personality, a hint and a number of wins to reach over ten new starts. Reaching it unlocks the next rival. Progress is saved in the browser, and more rivals can be added later.
- Turns the results of a challenge over one at a time. The player can show them all at once.
- Shows a rival’s script only once that rival is beaten.
- Lets the player enter a seed, pick a random one or replay the last one.
- Keeps scripts in the browser between visits and lets players export them as files.

### Replay viewers

- Both viewers support play, pause, speed, step forward, step back and jump to any turn.
- After “Run match”, the match plays by itself and its result stays hidden until the end, or until the player asks for it. A match whose result is already known shows it, and starts shortly before the first hit.
- Parts without a hit or a pickup play faster, unless the player chooses a steady speed.
- During a replay, the player’s active block or line is highlighted. Opponent code is never shown, except for built-in bots and rivals that the player has beaten.
- **2D viewer:** a plain top-down grid used for debugging and as the reference for the 3D version.
- **3D arena:** built with three.js in a neon, low-poly style using simple shapes, with no imported models.
- The 3D arena opens on a fixed, angled overhead camera. Orbit and follow cameras are optional.
- Shots, hits, scans and radar have distinct visual effects. Scan and radar effects appear only for the player’s own bot, built-in bots and beaten rivals.
- If WebGL is unavailable, the game falls back to the 2D viewer.
- **Sound effects:** in both viewers, a shot, a hit, a pickup, a failed move, a win, and a draw or loss each have a short sound. Sound is off until the player turns it on, and everything that is heard can also be seen. There is no music.

### Ranked play and leaderboard

- Players must sign in to submit. Each player has one active ranked bot.
- Each submission creates a permanent, numbered version of the script.
- The server plays the new version against up to 5 opponents with the closest ratings.
- Each pairing is a series of 10 matches on different seeds. A win scores 1 and a draw scores 0.5.
- Each series updates both players’ Elo ratings once, using the share of points won. Ratings start at 1200 with a K-factor of 32.
- A player’s rating carries over when they submit a new version.
- The results of a new submission are turned over one match at a time, with the new rating and place last. The player can show them all at once. They include the wins, draws and losses.
- The leaderboard shows rank, display name, rating, series played, wins, draws, losses and win rate.
- Players can submit up to 10 versions per day.

## Architecture and contracts

The AST and event log are fixed before parallel work begins. The engine is a standalone TypeScript module that runs unchanged in the browser and on the server.

*Diagram: Every part meets at two contracts: the AST and the event log (System architecture)*

+ Block editor · Blockly
+ Text editor · Parser
+ AST · Shared script
+ Game engine · Pure module
+ Event log · State per turn
+ 2D viewer · Debug view
+ 3D arena · three.js
+ Practice (browser) · Runs locally on any seed
+ Ranked (server) · Picks seeds, stores results
+ Block editor → AST
+ AST → Game engine
+ Game engine → Event log
+ Event log → 2D viewer
+ Practice (browser) → Game engine
+ Ranked (server) → Game engine

### Boundaries

- Both editors output the same AST. The engine never sees blocks or text.
- The engine has no access to the network, clock, storage or unseeded randomness.
- Viewers only read the event log and contain no game rules.
- Contract changes require human approval and a new format version.

### AST

```json
{
  "astVersion": 1,
  "body": [
    {
      "id": 1,
      "type": "loop",
      "count": null,
      "body": [
        {
          "id": 2,
          "type": "if",
          "branches": [
            {
              "condition": { "id": 3, "sensor": "scan", "value": "enemy" },
              "body": [{ "id": 4, "type": "shoot" }]
            }
          ],
          "else": [{ "id": 5, "type": "turn", "direction": "right" }]
        }
      ]
    }
  ]
}
```

Node IDs are assigned in reading order, so equivalent block and text scripts produce identical ASTs. Comments, layout and block positions are stored outside the AST.

### Event log

```json
{
  "logVersion": 1,
  "engineVersion": "1.0.0",
  "mapId": "arena-1",
  "seed": "8f3a2c",
  "initialState": {
    "bots": [
      { "id": "A", "x": 2, "y": 3, "facing": "east", "health": 3 },
      { "id": "B", "x": 9, "y": 8, "facing": "west", "health": 3 }
    ],
    "pickups": [
      { "x": 4, "y": 1 }, { "x": 7, "y": 10 },
      { "x": 1, "y": 8 }, { "x": 10, "y": 3 }
    ]
  },
  "turns": [
    {
      "turn": 1,
      "events": [
        { "type": "turn", "bot": "A", "facing": "south" },
        { "type": "move", "bot": "B", "x": 8, "y": 8 }
      ],
      "state": {
        "bots": [
          { "id": "A", "x": 2, "y": 3, "facing": "south", "health": 3 },
          { "id": "B", "x": 8, "y": 8, "facing": "west", "health": 3 }
        ],
        "pickups": [
          { "x": 4, "y": 1 }, { "x": 7, "y": 10 },
          { "x": 1, "y": 8 }, { "x": 10, "y": 3 }
        ]
      }
    }
  ],
  "result": { "winner": "A", "reason": "destroyed", "turns": 47 }
}
```

This example shows only the first turn. It is in the first format. Matches played since energy breaks ties have `logVersion` 2, whose `reason` also says when energy decided the match. Storing the full state each turn lets viewers jump to any point directly. Stage 1 defines the full list of event types, including shots, hits, failed moves, pickups and idle turns.

The engine also produces a separate trace for each bot, listing the AST nodes run and sensor results per turn. The server returns a trace only to that bot’s owner.

### API

| Method and path | Purpose | Access |
| --- | --- | --- |
| `GET /api/me` | Current player and active bot | Signed in |
| `POST /api/versions` | Submit a script as an AST | Signed in |
| `GET /api/versions/{id}` | Script and ranking status | Owner |
| `GET /api/matches?player={id}` | Match history | Public |
| `GET /api/matches/{id}` | Event log | Public |
| `GET /api/matches/{id}/trace` | Trace for the player’s own bot | Owner |
| `GET /api/leaderboard` | Paged rankings | Public |

## Non-functional requirements

### Determinism

- The same engine version, map, seed and ASTs always produce a byte-identical event log, in the browser and on the server.
- The server stores all of these inputs, so any ranked match can be rerun.
- Older engine versions stay available for rerunning past matches.

### Security and fairness

- The engine interprets the AST directly. Player input is never executed as JavaScript.
- The server validates every AST and its limits, whichever editor produced it.
- The server accepts scripts, never match results.
- Ranked seeds are generated only after a version is locked.
- Scripts and traces are visible only to their owner.

### Performance targets

| Measure | Target |
| --- | --- |
| Simulating one 200-turn match | Under 50 ms on a typical laptop |
| 3D arena frame rate | 60 fps on a laptop with integrated graphics |
| Ranking a new version | Under 30 seconds with no queue |

### Accessibility and support

- Bots differ by shape as well as color.
- Playback controls work from the keyboard.
- Reduced-motion settings disable camera shake and flashes.
- Supports current desktop versions of Chrome, Edge, Firefox and Safari.

## Build stages and acceptance criteria

The build has four stages. Stages 1 and 2 run in order, the three Stage 3 tracks run in parallel, and Stage 4 joins them.

### Stage 1: Contracts

Delivers schemas for the AST, event log and trace, plus the API definition, map file and sample fixtures.

- [ ] Every fixture validates against its schema.
- [ ] Every event type has an example.
- [ ] A person has reviewed and approved the contracts.

### Stage 2: Engine and parser

Delivers the engine, text parser, text formatter, built-in bots and a command-line match runner.

- [ ] 1,000 matches on random seeds each produce identical logs when rerun.
- [ ] Tests cover every movement conflict, mutual destruction, the instruction limit and the turn limit.
- [ ] A bot that shoots when `scan` returns `enemy` always hits.
- [ ] Swapping the two scripts between starting positions swaps the winner on the same seed.
- [ ] Formatting an AST as text and parsing it again returns the same AST.

### Stage 3A: Script editors

Delivers the visual designer and text editor.

- [ ] Charger, Sentry and Hunter built from blocks produce the same ASTs as their text versions.
- [ ] Every block combination the designer allows produces a valid AST or a clear limit error.
- [ ] Syntax errors point to the correct line and column.

### Stage 3B: Replay viewers

Delivers the 2D viewer and the three.js arena, built against fixture logs.

- [ ] When paused, both viewers match the logged position, facing and health on every turn.
- [ ] Jumping to a turn shows the same state as playing to it.
- [ ] A person has approved the look and readability of the 3D arena.

### Stage 3C: Server

Delivers sign-in, submissions, ranked series, storage and the leaderboard.

- [ ] Invalid or oversized ASTs are rejected with a clear error.
- [ ] Players can’t read another player’s script or trace.
- [ ] Rerunning a stored match reproduces its event log.
- [ ] Ratings match a hand-calculated example.

### Stage 4: Integration

Delivers the complete player journey.

- [ ] A player can build a bot from blocks, practice, submit it, and watch a ranked match in 3D.
- [ ] A practice match and a server match with the same inputs produce identical logs.
- [ ] Stages 3 and 4 required no engine changes, apart from documented bug fixes.
- [ ] All performance targets are met.

## Risks and open questions

### Risks

| Risk | Response |
| --- | --- |
| One strategy always wins | Run a tournament of varied bots after Stage 2, then tune range, health and pickups |
| Too many draws | Track the draw rate in the same tournament and adjust the map or turn limit |
| Parallel tracks drift apart | Test every track against the Stage 1 fixtures in CI |
| The 3D arena looks good but hides information | Keep the overhead camera as default and compare against the 2D viewer |
| Agents approve weak visuals | Require human review of the 3D arena and block designer |

### Open questions

- [x] Which sign-in method should ranked play use? **Google.**
- [x] Where will the site and database be hosted? **Vercel, with Neon Postgres.**
- [x] Will ranked play be public or limited to an internal group at launch? **Public.**
- [x] Should scripts be able to read the bot’s own health? This would allow retreat strategies, but adds a third sensor. **No. Revisit after the balance tournament.**
