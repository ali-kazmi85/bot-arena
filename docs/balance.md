# Balance tournament

- **One bot dominates: yes, Guard**, which waits and never moves. Nothing here beats it. Its average share is 67%, just over the 65% limit, and that part depends on which bots play.
- **Draws are too common: yes.** They are 43% of matches between different bots, against a limit of 25%.
- **Recommendation:** break ties by energy taken, so that waiting has a cost. The owner decides. The options are under [Recommendations](#recommendations).

## What counts as a problem

The PRD names two risks, one strategy always winning and too many draws, but gives no limits. These were set and committed before any tournament was played, and haven't moved since. The bots did change while they were being written, which affects one verdict: see [What the results mean](#what-the-results-mean). The only results known at the time were the ones for the three built-in bots in issue #14, where 28% of matches between different bots were draws.

- **Points.** A win is 1 point and a draw is half a point, as in ranked play. A bot's *share* is the points it won out of those it played for.
- **Clearly.** A share is clearly above 50% if it is above by more than the margin of error.
- **One bot dominates** if no other bot's share against it is clearly above 50%, and its average share against the others is at least 65%. So it has no counter, and it also wins a lot.
- **Draws are too common** if more than 25% of the matches between different bots are draws. A bot against itself is counted separately.

## How it was played

```
pnpm match tournament                              # the tables below, in about half a minute
pnpm match tournament --seeds 200 --seed 8f3a2c    # fewer matches, on other seeds
```

- Every bot plays every other on the same 2,000 seeds, from both starting positions, and itself once per seed. The seeds come from the list `000000`, so the command always prints the same tables.
- **Margin of error.** It counts seeds, not matches, because swapping positions adds no information. It is the largest it could be, so it holds for every percentage.
- With the 100 seeds used in issue #14, the command's code gives exactly that issue's counts for the three built-in bots.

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

Charger, Sentry and Hunter are the built-in bots. The others exist only for the tournament, in `packages/match-cli/src/tournament-bots.ts`.

## Results

This is what `pnpm match tournament` prints. A test fails if the bots, seeds, map or engine version change without new tables here. "First won" and "First's share" are about the bot named first.

<!-- tables -->
10 bots, 2000 seeds from list 000000, map arena-1, engine 1.0.0. Fingerprint of all these: 26658751dcce.
200000 matches. The margin of error of each percentage is at most 2.2 points (95% confidence).
- One bot dominates: **yes, Guard**.
- Draws are too common: **yes**, 42.9% between different bots, with a limit of 25%.
- Swapping the starting positions changed 0 of 90000 results.

### Standings

| Bot | Share of points | Won | Lost | Drawn | Clearly beaten by |
| --- | --: | --: | --: | --: | --: |
| Guard | 66.7% | 33.5% | 0.0% | 66.5% | none |
| Ambusher | 61.0% | 36.0% | 14.0% | 50.1% | Sentry, Guard |
| Sniper | 60.2% | 36.9% | 16.6% | 46.5% | Guard, Lookout, Ambusher |
| Lookout | 53.7% | 22.0% | 14.6% | 63.4% | Charger, Patrol |
| Sentry | 53.6% | 26.6% | 19.5% | 53.9% | Sniper, Patrol |
| Patrol | 50.1% | 36.4% | 36.1% | 27.5% | Guard, Sniper, Ambusher |
| Collector | 46.6% | 30.3% | 37.0% | 32.8% | Sentry, Guard, Lookout, Sniper, Ambusher, Patrol |
| Hunter | 46.4% | 27.1% | 34.4% | 38.5% | Sentry, Guard, Lookout, Sniper, Ambusher, Patrol, Collector |
| Flanker | 34.6% | 21.2% | 52.0% | 26.9% | Sentry, Hunter, Guard, Lookout, Sniper, Ambusher, Patrol, Collector |
| Charger | 27.1% | 15.8% | 61.7% | 22.4% | Sentry, Hunter, Guard, Sniper, Ambusher, Patrol, Collector, Flanker |

### How matches ended

| How it ended | Different bots | A bot against itself |
| --- | --: | --: |
| Win: the other bot was destroyed | 57.0% | 0.0% |
| Win: more health after turn 200 | 0.2% | 0.0% |
| Draw: both destroyed on the same turn | 18.4% | 0.0% |
| Draw: turn 200, and no shot ever hit | 24.4% | 100.0% |
| Draw: turn 200, equal health after hits | 0.0% | 0.0% |
| **All draws** | 42.9% | 100.0% |
| **Average turns** | 75 | 200 |

### Every pairing

| Pairing | First won | Second won | Drawn | First’s share | Average turns |
| --- | --: | --: | --: | --: | --: |
| Charger v Sentry | 19.7% | 59.1% | 21.2% | 30.3% | 55 |
| Charger v Hunter | 10.6% | 74.7% | 14.8% | 17.9% | 38 |
| Charger v Guard | 0.0% | 66.0% | 34.0% | 17.0% | 55 |
| Charger v Lookout | 36.9% | 20.7% | 42.5% | 58.1% | 107 |
| Charger v Sniper | 5.3% | 76.6% | 18.1% | 14.3% | 32 |
| Charger v Ambusher | 7.0% | 79.3% | 13.7% | 13.9% | 34 |
| Charger v Patrol | 19.1% | 65.3% | 15.6% | 26.9% | 36 |
| Charger v Collector | 14.6% | 72.0% | 13.5% | 21.3% | 30 |
| Charger v Flanker | 29.4% | 42.0% | 28.6% | 43.7% | 60 |
| Sentry v Hunter | 32.8% | 18.6% | 48.6% | 57.1% | 101 |
| Sentry v Guard | 0.0% | 0.0% | 100.0% | 50.0% | 200 |
| Sentry v Lookout | 1.9% | 0.0% | 98.2% | 50.9% | 198 |
| Sentry v Sniper | 7.7% | 18.9% | 73.5% | 44.4% | 157 |
| Sentry v Ambusher | 15.2% | 2.1% | 82.8% | 56.5% | 171 |
| Sentry v Patrol | 37.3% | 48.4% | 14.3% | 44.4% | 38 |
| Sentry v Collector | 44.1% | 36.6% | 19.3% | 53.8% | 66 |
| Sentry v Flanker | 41.4% | 31.1% | 27.6% | 55.1% | 52 |
| Hunter v Guard | 0.0% | 20.9% | 79.1% | 39.5% | 101 |
| Hunter v Lookout | 22.1% | 60.0% | 17.9% | 31.0% | 54 |
| Hunter v Sniper | 11.7% | 44.9% | 43.4% | 33.4% | 37 |
| Hunter v Ambusher | 14.7% | 21.5% | 63.9% | 46.6% | 49 |
| Hunter v Patrol | 28.9% | 51.6% | 19.4% | 38.6% | 23 |
| Hunter v Collector | 25.1% | 46.5% | 28.4% | 39.3% | 25 |
| Hunter v Flanker | 48.6% | 20.4% | 30.9% | 64.1% | 48 |
| Guard v Lookout | 1.4% | 0.0% | 98.6% | 50.7% | 198 |
| Guard v Sniper | 5.8% | 0.0% | 94.2% | 52.9% | 157 |
| Guard v Ambusher | 21.9% | 0.0% | 78.0% | 61.0% | 171 |
| Guard v Patrol | 83.3% | 0.0% | 16.7% | 91.7% | 38 |
| Guard v Collector | 38.7% | 0.0% | 61.3% | 69.3% | 66 |
| Guard v Flanker | 63.0% | 0.0% | 37.0% | 81.5% | 52 |
| Lookout v Sniper | 18.9% | 4.2% | 76.8% | 57.4% | 145 |
| Lookout v Ambusher | 1.6% | 4.1% | 94.3% | 48.8% | 193 |
| Lookout v Patrol | 2.6% | 22.9% | 74.5% | 39.9% | 37 |
| Lookout v Collector | 31.9% | 13.4% | 54.7% | 59.3% | 132 |
| Lookout v Flanker | 62.3% | 24.3% | 13.4% | 69.0% | 44 |
| Sniper v Ambusher | 3.5% | 59.9% | 36.6% | 21.8% | 93 |
| Sniper v Patrol | 60.2% | 16.1% | 23.7% | 72.0% | 38 |
| Sniper v Collector | 59.1% | 13.4% | 27.4% | 72.8% | 42 |
| Sniper v Flanker | 64.5% | 10.3% | 25.1% | 77.1% | 25 |
| Ambusher v Patrol | 54.4% | 23.9% | 21.8% | 65.3% | 35 |
| Ambusher v Collector | 43.8% | 19.6% | 36.6% | 62.1% | 43 |
| Ambusher v Flanker | 58.7% | 18.3% | 23.1% | 70.2% | 27 |
| Patrol v Collector | 44.9% | 25.6% | 29.5% | 59.6% | 31 |
| Patrol v Flanker | 54.6% | 13.6% | 31.8% | 70.5% | 22 |
| Collector v Flanker | 45.2% | 30.6% | 24.3% | 57.3% | 26 |
<!-- end of tables -->

## What the results mean

Everything above is measured. This section is interpretation.

**One bot dominates: Guard.** It turns to face the enemy's side, fires, and never moves. It didn't lose any of its 36,000 matches against other bots, and its average share is above the 65% limit.

**Guard is unbeaten in every version of the field, but whether it passes 65% depends on which bots are in it.** In four earlier versions it averaged 57%, 64%, 64% and 65% (64.9%), so the verdict would have been "no". In the first of them, Sniper led. The last of those had four near-copies of Ambusher. Dropping them, because they weren't different strategies, took Guard over the limit. The choice of seeds doesn't explain the difference: the final field gives 66.7% to 66.8% on three separate lists of 2,000 seeds (`000000`, `123456` and `c0ffee`). The four averages come from trial runs outside this repository, on 200 to 2,000 seeds, so nothing here can repeat them.

By the table of pairings, Guard averages 77% against the five bots that go looking for the enemy (Charger, Hunter, Patrol, Collector and Flanker), but only 54% against the four others that mostly wait (Sentry, Lookout, Sniper and Ambusher).

The probable reason: a bot that walks into Guard's line is already in its sights. Arriving from the side costs a turn to face Guard, and arriving head-on means both fire together and both are destroyed. Waiting costs nothing, because a match with no hits is a draw.

**Draws are too common.** 43% of matches between different bots are draws, against a limit of 25%. There are two kinds:

- **Nobody attacks** (24% of matches). When a match was drawn at turn 200, no shot had ever hit, with 76 exceptions in 43,952. (The command prints percentages. These counts come from adding up its tallies for the same matches.)
- **Both are destroyed together** (18%).

Waiting is the cause of most of them. From the table of pairings, 24% of matches are draws when both bots go looking for the enemy, 34% when one does, and 83% when neither does.

**The starting position doesn't matter.** Swapping the bots gave the mirrored result every time. It has to: the map, starting positions and energy are the same after a 180° rotation, and the rules treat both bots alike. For the same reason, **any bot against itself is always a draw**. Players who submit a copy of a built-in bot will draw every match against it.

## Experiments with changed rules

These were played in a copy of the code outside this repository, so nothing here can repeat them. Each changes one thing and plays the same ten bots on 1,000 seeds (margin of error 3.1 points). `pnpm match tournament --seeds 1000 --seed aaaaaa` gives the first row. That is the list the seven extra bots were tuned on, but the two energy rules gave the same picture on list `000000`: Guard 63% and draws 37% for the first, 58% and 29% for the second, with the same bots beating Guard.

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

So Guard can be beaten once waiting has a cost. The same kind of search easily found counters to Sniper, which is where the idea for Ambusher came from.

## Recommendations

**Break ties by energy taken, before ranked play starts.** The owner decides. The options:

| Option | Guard's share | Draws | What it means |
| --- | --: | --: | --- |
| Change nothing | 67% | 43% | No work. Guard stays unbeaten among these bots, and waiting stays free. Real players' bots may differ |
| Energy decides equal health after turn 200 | 63% | 37% | Guard gets a counter |
| **Energy also decides when both are destroyed together** (recommended) | 58% | 29% | Guard gets three counters |
| Fewer walls: 8, or none | 70% or 71% | 40% or 38% | About as few draws as the first energy rule, but Guard gets stronger and still has no counter |

- **Why.** The energy rules give players a reason to move and energy a purpose. They are the only changes tried that both cut draws clearly and gave Guard a counter. If both bots took the same amount, it stays a draw.
- **What it doesn't do.** Draws stay above the 25% limit. These bots weren't written for the new rule, so play the tournament again with some that are.
- **What it costs.** It changes the PRD's rules for winning and `packages/contracts/RULES.md`, which both say these matches are draws, so the owner has to merge it. Players would also need to see why a bot won on equal health. After the first ranked match in production, ADR-004 would also require a new engine version and keeping the old one.

**Leave range, health and the turn limit as they are.** The PRD suggests tuning range and health, or the turn limit, but they made almost no difference. More walls made far more draws. Of the changes to energy pickups, only removing them was tried. More pickups or other placements weren't tested.

**Don't add a sensor for the bot's own health yet** (ADR-010). It wasn't tested. Playing without energy hardly changed any result, so today there is little to gain from retreating to heal. Look at it again if an energy rule is accepted.

## Limits

- Ten bots written for this tournament aren't the bots players will submit. More bots that wait would mean more draws, and more bots that attack would mean fewer. The averages say how these ten did, and no more.
- The seven extra bots were chosen and tuned by watching results on other seeds (list `aaaaaa`), then left alone. Bots that were too weak or too much like another were dropped. Some bots, such as Flanker, are still weak.
- No search proves that Guard can't be beaten.
- All pairings share the same seeds. The margin of error covers the choice of seeds, not the choice of bots.
