# Execution rules, version 1

How a script runs and how a turn resolves, in enough detail that two engines built from this page, given the same starting state, record the same events, states and traces. It doesn't cover how a seed becomes a starting state, which is under [Match setup](../../docs/architecture.md#match-setup), or how a log is written out byte for byte, which is under [Canonical event log](../../docs/architecture.md#canonical-event-log). The [PRD](../../docs/Bot%20Arena%20PRD.md) has the rules and the language, and [architecture.md](../../docs/architecture.md) has the owner's clarifications. This page adds the details they leave open, marked **(new)**.

The schemas in `src` define the format. `fixtures` has whole matches that follow this page on every turn.

## Script format

- Node IDs start at 1 and go up by one in reading order: an `if`, then its first condition, that branch's body, the next condition, and so on, with the `else` body last.
- `count` is `null` for a loop that repeats forever.
- `else` is `null` when there is no `else`, and `[]` for an `else` with nothing in it. Both run the same way, but they are different scripts. **(new)**
- Empty scripts and empty blocks are valid, as the grammar allows. An `if` always has at least one branch.

## Instructions

A bot gets up to 100 instructions a turn. Each of these is one instruction, and one step in the trace:

| Instruction                                 | Trace step                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Running an action, `if` or `loop` statement | Its node                                                                                           |
| Checking a condition                        | The condition's node, the sensor and what it returned. A `scan` also has the cell where it stopped |
| Starting an iteration of a `loop`           | The `loop`'s node again                                                                            |

So the first pass through `loop { move }` takes three instructions: the loop, its iteration and the move. Each later pass takes two. **(new)**

These are free: taking an `else`, leaving a block, finishing a counted loop and reaching the end of the script. **(new)**

- Branches are checked in order, and checking stops at the first match.
- Both scripts read the state from the start of the turn.
- **Action.** The first action reached ends the script's turn, even as the 100th instruction. The next turn continues right after it.
- **Instruction limit.** If the 100th instruction isn't an action, the bot idles with `instruction-limit`. The next turn continues with the instruction that would have been next. This applies even if only the end of the script was left. **(new)**
- **End of the script.** The bot idles with `script-ended`, on this turn and every later one. Those later turns have no trace steps.

## Sensors

- `scan` returns the first of these that applies: `enemy` if a shot now would hit, `wall` if the next cell is a wall or the edge, `energy` if a pickup is within 5 cells ahead with no wall in between, and otherwise `empty`.
- A `scan` step in the trace records the cell where the scan stopped, so that viewers can light the cells it covered without knowing its range or what blocks it. **(new)**

  | Result   | Cell                                                                                  |
  | -------- | ------------------------------------------------------------------------------------- |
  | `enemy`  | The enemy's                                                                           |
  | `energy` | The nearest pickup's                                                                  |
  | `empty`  | The last cell it could see: the fifth, or the last open one before a wall or the edge |
  | `wall`   | The bot's own, because the next cell is blocked                                       |

  The cells to light run from the one after the bot up to this one. A `wall` scan lights no cells. `08-design-system.png` leaves the enemy's own cell unlit.

- `radar` compares the distances to the enemy along `x` and `y` and reports the longer one, relative to the bot's facing. On a tie it reports `ahead` or `behind`. Walls don't matter.

## How a turn resolves

Both bots choose first. A turn then resolves in this order, which is also the order of its events. Within a step, bot A's event comes before bot B's. **(new)**

| Step         | Event                   | What happens                                                                                                                                                                                                                                                |
| ------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Shots     | `shot`                  | A shot travels up to 5 cells from the bot's position at the start of the turn. The event has the last cell it reached: the enemy's, the last open cell before a wall, or the fifth cell. If a wall is directly ahead, that is the bot's own cell. **(new)** |
|              | `hit`                   | The bot that was hit loses 1 health. The event names that bot, not the one that fired.                                                                                                                                                                      |
| 2. Turns     | `turn`                  | The bot rotates 90°.                                                                                                                                                                                                                                        |
| 3. Moves     | `move` or `move-failed` | See below.                                                                                                                                                                                                                                                  |
| 4. Pickups   | `pickup`                | A bot that moved onto a pickup takes it and gains 1 health, up to 3. At full health the pickup is still used up.                                                                                                                                            |
| 5. Idle      | `idle`                  | The bot did nothing. Listed here only to give it a fixed place. **(new)**                                                                                                                                                                                   |
| 6. End check | `match-end`             | Ends the last turn. It repeats the winner and reason from the log's `result`.                                                                                                                                                                               |

A bot destroyed in step 1 does nothing else. It still occupies its cell, and apart from its own shot and the hit it logs nothing that turn, not even `idle`. Its trace still shows what it ran. **(new)**

Shots are unlimited: there is no ammunition. **(new)**

### Failed moves

The first reason that applies is logged:

1. `wall`: the next cell is a wall or outside the grid.
2. `same-cell`: both bots tried to enter that cell.
3. `swap`: each bot tried to enter the other's cell.
4. `occupied`: the other bot is in that cell and stays there, because it did something else, its own move failed or it was destroyed.

### The end

- `destroyed`: a bot is at 0 health. The other bot wins. If both are at 0, `winner` is `null`.
- `turn-limit`: turn 200 ended with both bots alive. The bot with more health wins. On equal health, `winner` is `null`.
- If a bot is destroyed on turn 200, the reason is `destroyed`. **(new)**

## Event log

- Turns are numbered from 1, and `result.turns` is the number of turns played.
- A turn has at most 5 events: each bot's action logs up to 2 (`shot` and `hit`, or `move` and `pickup`), and the last turn adds `match-end`.
- `pickups` lists each pickup followed by its rotated partner. Taken pickups are removed and the rest keep their order. **(new)**
- The log is public, so it never holds script text, node IDs or sensor results. Traces do, and go only to the bot's owner.
- The schema checks the format and that the parts of a log agree. It doesn't replay the match.
