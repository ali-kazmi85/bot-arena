# Balance tournament

Energy breaks ties since engine 1.1.0, by the owner's decision (#90): on equal health, the bot that took more energy wins, after turn 200 and also when both bots are destroyed on the same turn. This is the tournament under that rule, with three bots written for it.

- **One bot dominates: no.** Guard, which waits and never moves, has fallen from first to eighth place, and six bots clearly beat it. The new leader is Hoarder, which fetches energy first and then waits like Guard. Its share of 67% is above the 65% limit, but Dodger clearly beats it, as the only one of the 13 bots. Magpie also fetches energy and guards, and is at the limit too, with 65%. Only Hoarder and Dodger clearly beat it.
- **Draws are at the limit: 25%**, down from 43%. The verdict goes either way, depending on the seeds. All six lists of seeds give between 24.7% and 25.2%. For two of them the command says “yes”, too common, and for four “no”: see [What the results mean](#what-the-results-mean).
- **Part of that is the new bots.** With the ten bots from before, draws are 29%, still above the limit.

## What counts as a problem

The PRD names two risks, one strategy always winning and too many draws, but gives no limits. These were set and committed before any tournament was played, and haven't moved since. The bots did change while they were being written, which affects the verdicts: see [What the results mean](#what-the-results-mean). The only results known at the time were the ones for the three built-in bots in issue #14, where 28% of matches between different bots were draws. That was before energy broke ties.

- **Points.** A win is 1 point and a draw is half a point, as in ranked play. A bot's *share* is the points it won out of those it played for.
- **Clearly.** A share is clearly above 50% if it is above by more than the margin of error.
- **One bot dominates** if no other bot's share against it is clearly above 50%, and its average share against the others is at least 65%. So it has no counter, and it also wins a lot.
- **Draws are too common** if more than 25% of the matches between different bots are draws. A bot against itself is counted separately.

## How it was played

```
pnpm match tournament                              # the tables below, in about a minute
pnpm match tournament --seeds 200 --seed 8f3a2c    # fewer matches, on other seeds
```

- Every bot plays every other on the same 2,000 seeds, from both starting positions, and itself once per seed. The seeds come from the list `000000`, so the command always prints the same tables.
- **Margin of error.** It counts seeds, not matches, because swapping positions adds no information. It is the largest it could be, so it holds for every percentage.
- With the 100 seeds used in issue #14 and the engine of that time, 1.0.0, the command's code gives exactly that issue's counts for the three built-in bots.

| Bot | Strategy |
| --- | --- |
| Charger | Closes the distance and shoots on sight. |
| Sentry | Holds its ground and turns to cover every side. |
| Hunter | Uses radar to track the enemy down. |
| Guard | A better Sentry: keeps facing the enemy’s side by radar, and never moves. |
| Lookout | Uses cover: goes to a corner, then watches the only two open sides in turn. |
| Sniper | Waits six turns facing the enemy, then takes one step to a new spot. |
| Ambusher | Made to beat Sniper: waits as long, but turns aside after each step to break its timing. |
| Patrol | Follows walls on its right, and looks around after each step. |
| Collector | Looks for energy on every side and fetches it, then closes in a little. |
| Flanker | Walks past the enemy, turns in when level with it, and waits there to fire. |
| Hoarder | Made for energy as the tie-break: looks for energy on every side at first, then guards. |
| Magpie | Made for the same: guards, but looks for energy every few turns and takes a step. |
| Dodger | Made to beat Hoarder: never stops looking for energy, and turns away from the enemy. |

Charger, Sentry and Hunter are the built-in bots. Patrol and Collector are also rivals in practice, in `packages/script/src/rivals.ts`: see [The rivals in practice](#the-rivals-in-practice). The others exist only for the tournament, in `packages/match-cli/src/tournament-bots.ts`.

## Results

This is what `pnpm match tournament` prints. A test fails if the bots, seeds, map or engine version change without new tables here. "First won" and "First's share" are about the bot named first.

<!-- tables -->
13 bots, 2000 seeds from list 000000, map arena-1, engine 1.1.0. Fingerprint of all these: 6704bd5b2b8b.
338000 matches. The margin of error of each percentage is at most 2.2 points (95% confidence).
- One bot dominates: **no**.
- Draws are too common: **yes**, 25.0% between different bots, with a limit of 25%.
- Swapping the starting positions changed 0 of 156000 results.

### Standings

| Bot | Share of points | Won | Lost | Drawn | Clearly beaten by |
| --- | --: | --: | --: | --: | --: |
| Hoarder | 66.9% | 54.0% | 20.2% | 25.8% | Dodger |
| Magpie | 65.2% | 52.5% | 22.2% | 25.4% | Hoarder, Dodger |
| Collector | 55.9% | 49.8% | 38.0% | 12.1% | Sniper, Patrol, Hoarder, Magpie |
| Sniper | 54.2% | 39.0% | 30.5% | 30.5% | Lookout, Ambusher, Hoarder, Magpie |
| Dodger | 53.6% | 48.8% | 41.5% | 9.8% | Charger, Sniper, Patrol, Collector, Flanker |
| Ambusher | 51.0% | 34.9% | 32.9% | 32.2% | Hunter, Guard, Lookout, Hoarder, Magpie, Dodger |
| Patrol | 49.2% | 42.5% | 44.0% | 13.5% | Guard, Sniper, Ambusher, Hoarder, Magpie |
| Guard | 48.9% | 26.8% | 28.9% | 44.3% | Lookout, Sniper, Collector, Hoarder, Magpie, Dodger |
| Lookout | 48.7% | 28.9% | 31.6% | 39.6% | Charger, Patrol, Collector, Hoarder, Magpie, Dodger |
| Hunter | 47.2% | 34.7% | 40.4% | 24.9% | Lookout, Sniper, Patrol, Collector, Hoarder, Magpie |
| Sentry | 40.8% | 21.2% | 39.5% | 39.3% | Lookout, Sniper, Patrol, Collector, Hoarder, Magpie, Dodger |
| Flanker | 38.3% | 30.7% | 54.2% | 15.1% | Hunter, Guard, Lookout, Sniper, Ambusher, Patrol, Collector, Hoarder, Magpie |
| Charger | 30.1% | 23.7% | 63.6% | 12.7% | Sentry, Hunter, Guard, Sniper, Ambusher, Patrol, Collector, Flanker, Hoarder, Magpie |

### How matches ended

| How it ended | Different bots | A bot against itself |
| --- | --: | --: |
| Win: the other bot was destroyed | 52.1% | 0.0% |
| Win: more health after turn 200 | 0.3% | 0.0% |
| Win: more energy, equal health after turn 200 | 15.4% | 0.0% |
| Win: more energy, both destroyed on the same turn | 7.3% | 0.0% |
| Draw: both destroyed on the same turn | 8.1% | 0.0% |
| Draw: turn 200, and no shot ever hit | 16.9% | 100.0% |
| Draw: turn 200, equal health after hits | 0.0% | 0.0% |
| **All draws** | 25.0% | 100.0% |
| **Average turns** | 92 | 200 |

### Every pairing

| Pairing | First won | Second won | Drawn | First’s share | Average turns |
| --- | --: | --: | --: | --: | --: |
| Charger v Sentry | 26.5% | 59.1% | 14.4% | 33.7% | 55 |
| Charger v Hunter | 11.1% | 76.0% | 12.8% | 17.5% | 38 |
| Charger v Guard | 10.3% | 66.0% | 23.7% | 22.1% | 55 |
| Charger v Lookout | 48.0% | 28.3% | 23.7% | 59.9% | 107 |
| Charger v Sniper | 10.4% | 77.9% | 11.7% | 16.3% | 32 |
| Charger v Ambusher | 11.3% | 79.8% | 8.9% | 15.7% | 34 |
| Charger v Patrol | 21.8% | 67.6% | 10.7% | 27.1% | 36 |
| Charger v Collector | 15.7% | 77.2% | 7.2% | 19.3% | 30 |
| Charger v Flanker | 33.0% | 45.9% | 21.1% | 43.6% | 60 |
| Charger v Hoarder | 17.4% | 73.8% | 8.8% | 21.8% | 46 |
| Charger v Magpie | 9.2% | 83.1% | 7.8% | 13.0% | 39 |
| Charger v Dodger | 69.9% | 27.9% | 2.1% | 71.0% | 54 |
| Sentry v Hunter | 32.8% | 28.9% | 38.4% | 52.0% | 101 |
| Sentry v Guard | 0.0% | 0.0% | 100.0% | 50.0% | 200 |
| Sentry v Lookout | 1.9% | 27.8% | 70.4% | 37.0% | 198 |
| Sentry v Sniper | 7.7% | 30.1% | 62.2% | 38.8% | 157 |
| Sentry v Ambusher | 15.2% | 12.3% | 72.5% | 51.4% | 171 |
| Sentry v Patrol | 37.3% | 54.0% | 8.7% | 41.6% | 38 |
| Sentry v Collector | 44.1% | 49.7% | 6.2% | 47.2% | 66 |
| Sentry v Flanker | 41.4% | 38.5% | 20.1% | 51.4% | 52 |
| Sentry v Hoarder | 2.1% | 61.8% | 36.1% | 20.2% | 195 |
| Sentry v Magpie | 9.4% | 57.7% | 32.9% | 25.9% | 184 |
| Sentry v Dodger | 3.2% | 87.2% | 9.6% | 8.0% | 193 |
| Hunter v Guard | 18.6% | 20.9% | 60.5% | 48.9% | 101 |
| Hunter v Lookout | 24.6% | 62.0% | 13.4% | 31.3% | 54 |
| Hunter v Sniper | 21.3% | 46.9% | 31.8% | 37.2% | 37 |
| Hunter v Ambusher | 29.2% | 23.9% | 47.0% | 52.7% | 49 |
| Hunter v Patrol | 32.6% | 54.0% | 13.4% | 39.3% | 23 |
| Hunter v Collector | 28.8% | 57.8% | 13.5% | 35.5% | 25 |
| Hunter v Flanker | 52.8% | 25.3% | 21.9% | 63.8% | 48 |
| Hunter v Hoarder | 30.0% | 57.3% | 12.8% | 36.4% | 44 |
| Hunter v Magpie | 22.4% | 46.0% | 31.6% | 38.2% | 47 |
| Hunter v Dodger | 51.6% | 47.3% | 1.1% | 52.1% | 46 |
| Guard v Lookout | 1.4% | 27.8% | 70.8% | 36.8% | 198 |
| Guard v Sniper | 5.8% | 17.8% | 76.4% | 44.0% | 157 |
| Guard v Ambusher | 21.9% | 8.8% | 69.3% | 56.6% | 171 |
| Guard v Patrol | 83.3% | 6.0% | 10.7% | 88.6% | 38 |
| Guard v Collector | 38.7% | 46.0% | 15.3% | 46.3% | 66 |
| Guard v Flanker | 63.0% | 11.6% | 25.4% | 75.7% | 52 |
| Guard v Hoarder | 3.5% | 60.5% | 36.0% | 21.6% | 195 |
| Guard v Magpie | 11.2% | 54.6% | 34.2% | 28.3% | 184 |
| Guard v Dodger | 5.7% | 85.0% | 9.4% | 10.3% | 191 |
| Lookout v Sniper | 36.8% | 16.3% | 47.0% | 60.2% | 145 |
| Lookout v Ambusher | 24.9% | 12.9% | 62.3% | 56.0% | 193 |
| Lookout v Patrol | 15.3% | 47.5% | 37.1% | 33.9% | 37 |
| Lookout v Collector | 36.5% | 44.0% | 19.5% | 46.3% | 132 |
| Lookout v Flanker | 65.3% | 27.1% | 7.5% | 69.1% | 44 |
| Lookout v Hoarder | 6.4% | 46.3% | 47.4% | 30.1% | 189 |
| Lookout v Magpie | 12.6% | 47.0% | 40.5% | 32.8% | 192 |
| Lookout v Dodger | 3.3% | 61.7% | 35.0% | 20.8% | 196 |
| Sniper v Ambusher | 6.5% | 60.8% | 32.8% | 22.9% | 93 |
| Sniper v Patrol | 61.6% | 22.6% | 15.8% | 69.5% | 38 |
| Sniper v Collector | 59.4% | 31.6% | 9.1% | 63.9% | 42 |
| Sniper v Flanker | 65.3% | 18.0% | 16.6% | 73.7% | 25 |
| Sniper v Hoarder | 11.9% | 54.6% | 33.5% | 28.6% | 141 |
| Sniper v Magpie | 19.1% | 52.9% | 28.1% | 33.1% | 107 |
| Sniper v Dodger | 55.0% | 43.5% | 1.6% | 55.8% | 139 |
| Ambusher v Patrol | 55.3% | 30.9% | 13.8% | 62.2% | 35 |
| Ambusher v Collector | 44.0% | 46.6% | 9.3% | 48.7% | 43 |
| Ambusher v Flanker | 59.1% | 25.5% | 15.4% | 66.8% | 27 |
| Ambusher v Hoarder | 6.8% | 62.6% | 30.6% | 22.1% | 163 |
| Ambusher v Magpie | 15.8% | 61.9% | 22.4% | 26.9% | 124 |
| Ambusher v Dodger | 39.8% | 58.2% | 2.0% | 40.8% | 159 |
| Patrol v Collector | 47.7% | 40.3% | 12.0% | 53.7% | 31 |
| Patrol v Flanker | 59.1% | 20.4% | 20.4% | 69.4% | 22 |
| Patrol v Hoarder | 21.1% | 72.4% | 6.5% | 24.4% | 39 |
| Patrol v Magpie | 18.6% | 70.4% | 11.0% | 24.1% | 37 |
| Patrol v Dodger | 80.5% | 17.6% | 1.9% | 81.5% | 60 |
| Collector v Flanker | 55.4% | 33.4% | 11.3% | 61.0% | 26 |
| Collector v Hoarder | 33.8% | 47.1% | 19.1% | 43.3% | 62 |
| Collector v Magpie | 36.6% | 43.3% | 20.1% | 46.6% | 50 |
| Collector v Dodger | 79.2% | 17.7% | 3.1% | 80.7% | 64 |
| Flanker v Hoarder | 23.9% | 69.0% | 7.0% | 27.5% | 30 |
| Flanker v Magpie | 18.4% | 69.3% | 12.3% | 24.5% | 31 |
| Flanker v Dodger | 80.9% | 17.6% | 1.6% | 81.7% | 36 |
| Hoarder v Magpie | 31.1% | 26.3% | 42.7% | 52.4% | 183 |
| Hoarder v Dodger | 11.7% | 59.7% | 28.6% | 26.0% | 185 |
| Magpie v Dodger | 17.1% | 61.9% | 21.0% | 27.6% | 184 |
<!-- end of tables -->

## The rivals in practice

Practice has a ladder of three rivals (#133). A challenge is ten matches, each from a new random start, and the player has to win a number of them to unlock the next rival. Draws don't count as wins. The rivals, their order and their targets were chosen from these measurements, under the energy rule. They aren't on the ranked ladder.

```
pnpm match rivals                                  # the tables below, in about 15 seconds
pnpm match rivals --challenges 100 --seed 8f3a2c   # fewer, on other starts
```

Each bot played 500 challenges against each rival, so 5,000 matches. The last column is how many of the 500 challenges it passed: its chance of reaching the target in one try. Its margin of error is at most 4.4 points (95% confidence), and that of the other percentages 1.4 points. Three of the bots are the starters, and seven are made from them the way a player could.

| Bot | What was changed |
| --- | --- |
| Charger, Sentry, Hunter | Nothing: these are the starters. |
| Waiting Hunter | One thing: Hunter's last `move` is `shoot`. |
| Watchful Sentry | One thing: it stays put and shoots while the enemy is ahead. |
| Waiting Charger | One thing: it shoots instead of moving while the enemy is ahead. |
| Turning Charger | Waiting Charger with one more thing: it turns left when the enemy is on its left. |
| Sidestepping Hunter | Waiting Hunter with one more thing: it takes a step before it turns left. |
| Hungry Hunter | One thing: it walks to energy that it sees. |
| Stepper | A new plan: it aims at the enemy's side for five turns, then takes one step. |

<!-- rivals -->
3 rivals, 10 bots, 500 challenges each from list 000000, map arena-1, engine 1.1.0. Fingerprint of all these: 4e79ab321d0f.

### Patrol: win 7 of 10

| Bot | Won | Drawn | Lost | Average turns | Reached turn 200 | Reaches the target in one try |
| --- | --: | --: | --: | --: | --: | --: |
| Charger | 22.9% | 10.9% | 66.2% | 36 | 0.0% | **0.2%** |
| Sentry | 36.9% | 8.1% | 55.0% | 38 | 0.0% | **3.2%** |
| Hunter | 31.9% | 13.7% | 54.4% | 23 | 0.0% | **2.2%** |
| Waiting Hunter | 91.6% | 5.5% | 2.9% | 37 | 0.0% | **99.2%** |
| Watchful Sentry | 82.4% | 7.0% | 10.6% | 38 | 0.0% | **92.6%** |
| Waiting Charger | 56.5% | 2.4% | 41.1% | 47 | 0.0% | **30.6%** |
| Turning Charger | 88.9% | 7.7% | 3.4% | 37 | 0.0% | **98.6%** |
| Sidestepping Hunter | 75.5% | 15.5% | 9.0% | 55 | 12.1% | **78.4%** |
| Hungry Hunter | 37.2% | 10.8% | 52.0% | 24 | 0.0% | **4.6%** |
| Stepper | 61.5% | 14.3% | 24.2% | 32 | 0.0% | **40.2%** |

### Collector: win 6 of 10

| Bot | Won | Drawn | Lost | Average turns | Reached turn 200 | Reaches the target in one try |
| --- | --: | --: | --: | --: | --: | --: |
| Charger | 16.3% | 7.2% | 76.5% | 29 | 0.0% | **0.4%** |
| Sentry | 42.7% | 5.9% | 51.4% | 66 | 11.5% | **21.8%** |
| Hunter | 28.3% | 13.8% | 57.9% | 25 | 0.0% | **4.2%** |
| Waiting Hunter | 38.2% | 16.7% | 45.1% | 68 | 13.1% | **14.0%** |
| Watchful Sentry | 27.6% | 11.8% | 60.7% | 67 | 11.5% | **4.2%** |
| Waiting Charger | 27.3% | 10.7% | 61.9% | 64 | 11.1% | **2.6%** |
| Turning Charger | 39.9% | 15.1% | 44.9% | 70 | 14.0% | **16.4%** |
| Sidestepping Hunter | 67.0% | 3.5% | 29.5% | 52 | 0.0% | **78.4%** |
| Hungry Hunter | 32.2% | 15.3% | 52.5% | 26 | 0.0% | **5.6%** |
| Stepper | 63.3% | 11.6% | 25.1% | 40 | 0.0% | **72.4%** |

### Prowler: win 6 of 10

| Bot | Won | Drawn | Lost | Average turns | Reached turn 200 | Reaches the target in one try |
| --- | --: | --: | --: | --: | --: | --: |
| Charger | 12.0% | 17.6% | 70.4% | 24 | 0.5% | **0.0%** |
| Sentry | 18.5% | 18.0% | 63.5% | 52 | 12.1% | **0.2%** |
| Hunter | 27.1% | 26.9% | 46.0% | 23 | 0.3% | **3.4%** |
| Waiting Hunter | 22.7% | 41.0% | 36.3% | 59 | 16.3% | **1.4%** |
| Watchful Sentry | 25.9% | 18.3% | 55.8% | 52 | 12.1% | **2.2%** |
| Waiting Charger | 29.0% | 15.8% | 55.2% | 51 | 11.9% | **5.2%** |
| Turning Charger | 26.3% | 37.6% | 36.0% | 57 | 15.0% | **2.0%** |
| Sidestepping Hunter | 21.9% | 26.2% | 51.9% | 95 | 37.4% | **1.6%** |
| Hungry Hunter | 28.6% | 27.8% | 43.7% | 23 | 0.2% | **4.8%** |
| Stepper | 57.5% | 21.8% | 20.7% | 30 | 0.0% | **58.8%** |
<!-- end of rivals -->

**What this says.**

- **An unedited starter doesn't climb.** Against Patrol, the best of the three passes 3% of its challenges.
- **One edit beats Patrol**, and one more beats Collector: see [What the hints lead to](#what-the-hints-lead-to).
- **Each rival needs more than the one before.** What beats Patrol passes at most 16% against Collector and 5% against Prowler. What beats Collector by its hint passes 2% against Prowler. Stepper does what Prowler's hint says, and passes 59%, the best here.
- **A lucky try is possible.** Every challenge has new starts, so a player can try again until one goes well. For an unedited starter that takes about 30 tries against Patrol. Collector is the easiest to surprise: Sentry passes 22% of the time, but has to have been changed to get past Patrol first.
- **Matches are lively.** They last 23 to 68 turns on average. Nothing reaches turn 200 against Patrol, and at most 16% do against the others, with bots that mostly wait.

### What the hints lead to

Each hint names one change (#139). These are the chances of reaching the target in one try with the ways of doing it that players are most likely to choose, from 300 challenges each (list `000000`). There are others. On another list (`8f3a2c`), no number is more than 5 points away. `packages/match-cli/test/rivals.test.ts` plays most of them again, on fewer starts.

**Patrol: “When radar says it’s ahead, shoot instead of walking or turning. Let it come to you.”** It's meant for Hunter and Sentry.

| Starter | Change | Chance |
| --- | --- | --: |
| Hunter | The last `move` is `shoot`, or both are, or a new `else if` before `radar is left` says it | 99% |
| Hunter | The new `else if` is the first one | 95% |
| Hunter | An `if` of its own, and the last `move` is gone | 99% |
| Sentry | A new `else if`, at the start or the end, or an `if` and `else` inside the last `else` | 92% |
| Charger | `move` is `shoot` where radar says ahead | 28% |
| Charger | The same, and `turn left` when radar says left | 99% |
| Hunter | Not what it says: only the first `move` is `shoot`, the one after a wall | 0% |
| Hunter | Not what it says: an `if` of its own, and the bot still walks | 9% to 10% |
| Sentry | Not what it says: an `if` of its own, and the bot still turns | 0% to 12% |
| Charger | Not what it says: an `if` of its own, and the bot still walks | 0% |

An `if` of its own is an easy mistake, since the bot does shoot when radar says ahead. So an open rival's card has a sentence about `else if` for a script that has such an `if` and an `else` that walks or turns, and for one like Sentry, which never walks. Among all of Charger's possible changes of one command, one condition or one branch, none passes more than about a third of the time. So for a script like it, which asks radar only what is ahead, the page adds a sentence about turning left. It stays if the script turns left only just before turning right, inside the `else`, which passes 0% to 2%.

**Collector: “When radar says it’s on your left, take one step first and then turn left.”** The first hint needed a loop inside the script. This was found by playing every change of one command, condition or branch to the bots that beat Patrol.

| Bot that beats Patrol | Chance before | After |
| --- | --: | --: |
| Waiting Hunter | 15% | 82% |
| Hunter with `shoot` for both moves | 24% | 79% |
| Hunter with the new `else if` first | 8% | 66% |
| Turning Charger | 18% | 77% |
| Watchful Sentry, with a new `else if` | 4% | 65% |

- **As an `if` of its own**, it's 84% to 86% for Waiting Hunter and 76% to 78% for Turning Charger, but 28% to 33% for Watchful Sentry, which then turns right again. The sentence about `else if` is there for that one too. It isn't there for the other two: a second `else if` for the left would never run, and Waiting Hunter would fall back to about 15%. It isn't there for an unedited Sentry either, which falls from 25% to 6% without Patrol's change.
- **With the step after the turn**, which the hint rules out, it's 48% for Waiting Hunter and 34% for Watchful Sentry.
- **With a step before turning right too**, it's 49% to 77%.

The target and the rival are the same as before, so nobody's progress changes. An unedited starter still passes 22% at most.

**What else was tried.** The other bots of the tournament were candidates too. These figures are from 2,000 matches each, on the first seeds of the same list.

- **Guard, Lookout, Hoarder and Magpie** wait. Waiting Hunter, the bot that has just learned to beat Patrol, reaches turn 200 in 100%, 98%, 96% and 84% of its matches against them. That is dull to watch, so none of them is a rival.
- **Sniper and Ambusher** have the same problem, in 64% and 77% of those matches.
- **Flanker and Dodger** are too easy. An unedited Hunter wins 53% and 52% of its matches against them, and an unedited Charger 70% against Dodger.
- **Patrol and Collector** keep moving, and both come from the tournament, unchanged.
- **Prowler** was written for the ladder, after some variants of the same idea. It isn't in the tournament above.

**Why the last two targets are 6.** A search looked for the strongest bot. It made one to three random changes to a script at a time and kept the best few of about 2,000, by their wins on 300 seeds. The winner then played 1,500 others, which the figures here are from. The search isn't in the repository, so they can't be reproduced. The best ones won 59% to 65% of their matches against Collector, and 57% to 62% against an earlier variant of Prowler. Against Prowler itself there was no such search, and Stepper's 57.5% is the best that has been measured with this command. With a target of 7, even bots like these would fail about half of their tries, or more.

## Before and after

All on the same 2,000 seeds (list `000000`). The command prints only the last row, because it plays with the current engine and all 13 bots. The others come from the same code, played with engine 1.0.0, which is still in the repository, or with only the first ten bots.

| Rule | Bots | Guard's share | Draws | Guard clearly beaten by | Leader |
| --- | --- | --: | --: | --- | --- |
| Before: equal health is a draw | The first ten | 66.7% | 42.9% | none | Guard, 66.7% |
| **Now: energy breaks ties** | The first ten | 58.6% | 29.2% | Lookout, Sniper, Collector | Sniper, 59.3% |
| Before: equal health is a draw | All 13 | 63.4% | 47.7% | none | Guard, 63.4% |
| **Now: energy breaks ties** | All 13 | 48.9% | 25.0% | Lookout, Sniper, Collector, Hoarder, Magpie, Dodger | Hoarder, 66.9% |

The second row is what the experiment for #90 had predicted: 58% and 29%, with the same three bots beating Guard.

## What the results mean

Everything above is measured. This section is interpretation.

**Waiting has a cost now.** Guard lost none of its matches under the old rule. Now it loses 29% of them, most to bots that took one pickup and then waited just as well. Its fall is the rule's doing and not that of the new bots alone: under the old rule, nothing beats it among all 13 either.

**The best plan here is to fetch energy first, and then to wait.** Hoarder looks for energy for about 30 turns and then plays exactly like Guard. That beats every bot that only waits, and it is also good against those that attack, because it waits for them.

**Two bots with that plan lead.** Magpie, which fetches energy between turns of guarding, has 64% to 65% on every list, about the limit. Only Hoarder and Dodger clearly beat it, and on one list only Dodger. So the plan is strong in more than one form.

**Whether Hoarder dominates depends on one bot.** Without Dodger, no bot would beat Hoarder, and the verdict would be “yes”. Dodger was written for that purpose, and it does it by collecting for longer than Hoarder. It pays for that against bots that come for it: Charger, Sniper, Patrol, Collector and Flanker clearly beat it. So there is a circle now. Collecting for long beats collecting briefly, collecting briefly beats attacking, and attacking beats collecting for long. Under the old rule there was none, because nothing beat Guard. In trials outside this repository, on 300 to 400 seeds, Hoarder's plan with a longer search also beat Hoarder, but lost more to the others.

**Draws are at the limit, on either side of it.** These are all the lists that were played with the 13 bots, each with 2,000 seeds. Any of them can be played again with `--seed`.

| List of seeds | Draws | Too common | Hoarder's share | Magpie's share |
| --- | --: | --- | --: | --: |
| `000000`, the tables above | 25.0% | yes | 66.9% | 65.2% |
| `111111` | 24.9% | no | 66.6% | 64.4% |
| `123456` | 24.7% | no | 66.6% | 64.5% |
| `8f3a2c` | 25.2% | yes | 67.0% | 64.5% |
| `aaaaaa`, which the bots were tuned on | 24.7% | no | 66.8% | 65.4% |
| `c0ffee` | 24.8% | no | 66.7% | 65.2% |

They differ by less than the margin of error, so this can't say that draws are below 25%. How many there are depends more on the bots: 29% among the first ten, and 25% among all 13. Two kinds are left:

- **Nobody attacks, and both took the same** (17% of matches), usually no energy at all. Two bots that both wait still draw every time: Sentry against Guard is 100%.
- **Both are destroyed together with equal energy** (8%).

**The starting position doesn't matter.** Swapping the bots gave the mirrored result every time. It has to: the map, starting positions and energy are the same after a 180° rotation, and the rules treat both bots alike. For the same reason, **any bot against itself is always a draw**, since both take the same energy. Players who submit a copy of a built-in bot will draw every match against it.

## Recommendations

- **Keep the rule, and leave everything else as it is.** Every bot here has a counter now, and there are far fewer draws. Nothing else was tuned for this report.
- **Watch what players submit.** The two bots that fetch energy and then guard are far ahead of the rest here, and only one bot was written to beat them. If most players fetch energy once and then wait, matches between them will be draws or be decided by one pickup. Then more pickups, or pickups in other places, would be worth testing. Neither has been.
- **The built-in bots weren't changed.** Hoarder has 78% of the points against Charger, 80% against Sentry and 64% against Hunter. A player who learns that energy counts beats all three, which may be right for practice opponents, but none of them shows a new player that energy matters.
- **Don't add a sensor for the bot's own health yet** (ADR-010). It wasn't tested. More health after turn 200 decides only 0.3% of matches, so there is still little to gain from retreating to heal.

## Limits

- 13 bots written for this tournament aren't the bots players will submit. More bots that wait would mean more draws, and more bots that attack would mean fewer. The averages say how these did, and no more.
- The ten bots that aren't built in were chosen and tuned by watching results on other seeds (list `aaaaaa`), then left alone. For the three newest, about 20 versions were tried. Some bots, such as Flanker, are still weak.
- Nobody searched for the best bot under the new rule. A stronger one than Hoarder, without a counter, may exist.
- All pairings share the same seeds. The margin of error covers the choice of seeds, not the choice of bots.

## Earlier: why the rule was changed

The first report, for issue #14, played the first ten bots with engine 1.0.0, where equal health was a draw. Guard dominated, with 66.7% and no counter, and 42.9% of matches were draws. These experiments followed. They were played in a copy of the code outside this repository, so nothing here can repeat them. Each changes one thing and plays the ten bots on 1,000 seeds (list `aaaaaa`, margin of error 3.1 points).

| Change | Guard's share | Draws | Guard clearly beaten by |
| --- | --: | --: | --- |
| None | 67% | 43% | none |
| 100 turns instead of 200 | 66% | 44% | none |
| 400 or 1,000 turns | 67% | 43% | none |
| 1, 2 or 5 health instead of 3 | 67% | 42% to 43% | none |
| Range 3, 4, 7 or 11 instead of 5 | 66% to 67% | 42% to 44% | none |
| No energy | 67% | 43% | none |
| No walls | 71% | 38% | none |
| 8 walls instead of 14 | 70% | 40% | none |
| 28 walls | 59% | 65% | none |
| **Equal health after turn 200: the bot that took more energy wins** | 63% | 37% | Lookout |
| **The same, and also when both are destroyed together** | 58% | 29% | Lookout, Sniper, Collector |

**Looking for a bot that beats Guard.** A search changed scripts at random and kept the ones that did best against Guard.

- With today's rules, seven searches tried about 19,000 scripts, starting from Hunter, Charger, Flanker, Patrol, Guard and two discarded bots. The best share was 50%, which a script that does nothing also gets.
- With the first energy rule, two much shorter searches of about 1,300 scripts each found bots with shares of 76% and 82% on 1,000 new seeds.

So Guard could be beaten once waiting had a cost. The owner chose the last row of the table.
