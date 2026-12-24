# The Bot Arena software factory

Claude Code builds Bot Arena one backlog task at a time. The main session is a thin coordinator. A fresh `builder` subagent implements each task, and independent `qa` and `reviewer` subagents verify it, so the quality of task 50 matches task 1. Each run of `/next-task` takes one GitHub issue to a merged PR. `/loop /next-task` repeats that until the backlog is empty or everything left is blocked.

## Pieces

| Piece | File | Role |
|---|---|---|
| Constitution | `CLAUDE.md` | Stack, rules and conventions every run loads |
| Specs | `docs/Bot Arena PRD.md`, `docs/architecture.md`, `docs/design/*.png` | What to build, how it looks, and decisions already made |
| Backlog | GitHub issues labelled `factory` (seeded from `factory/backlog.md` by `factory/sync-issues.mjs`) | Tasks with acceptance criteria and a `**Depends on:**` line |
| Picker | `factory/next.sh`, `factory/pick.jq` | Deterministic choice: files approved proposals first (`preflight`), then resumes an in-progress issue, then the ready issue with the highest effective priority |
| Coordinator | `.claude/skills/next-task/SKILL.md` | pick → builder → QA + review → PR → CI → merge → production check → reflect. Writes no code |
| Builder | `.claude/agents/builder.md` | Fresh per task. Criteria first, then code and tests that are shown to fail without the code |
| Reviewer | `.claude/agents/reviewer.md` | Independent diff review in its own worktree, pinned to a SHA |
| QA | `.claude/agents/qa.md` | Drives the real app in its own worktree; runs only the affected end-to-end tests |
| CI | `.github/workflows/` | `pnpm check` and the full end-to-end suite on the branch merged with `main`: the gate before merging |
| Proposals tracker | The pinned issue labelled `factory:proposals` | Improvements runs propose after friction, waiting for you |
| Run commands | `factory/start.mjs`, `factory/merge.mjs`, `factory/finish.mjs` | The start, merge and finish of a run (see **Merging**). Each refuses, saying why, if something isn't as it should be or can't be read |
| Helpers | `scripts/gh-read.mjs`, `scripts/owner-comments.mjs`, `scripts/run-lock.mjs` | Read-only GitHub reads; the owner's comments on an issue; one coordinator per checkout |

## How much checking a change gets

- **Must-fix findings** hold up a PR: a broken acceptance criterion, a realistic failure, a security problem or a rule violation. A rare edge case outside the criteria is a follow-up instead, whether QA or the reviewer finds it.
- **A normal fix** gets a delta QA (15 minutes and 20 repeats of any one check by default) and a review, then a full QA. A delta QA lists what it didn't reach, and the full QA picks that up.
- **A small fix to test tooling only** (at most 100 changed lines, no failed criterion) gets the affected tests and a quick review of its diff, with no QA of its own. If an earlier normal fix still needs its full QA, that runs before the PR ships.
- **Exception:** in the engine, script privacy and contracts, a rare edge case is still a must-fix, and every fix gets the full round with no delta limit.

CI runs the full suite before every merge. The exact rules are in step 3 of `/next-task`, `reviewer.md` and `qa.md`.

## Merging

`node factory/merge.mjs <pr> --issue <n>` is the approved way for the factory to merge. It runs from an up-to-date `main`, so that `main`'s rules decide and not the PR's, and refuses unless:

- the PR is open, in this repo, aimed at `main` and closes the task;
- CI passed on its exact head commit, which is also the one that gets merged;
- it changes nothing in `factory/owner-only.mjs`, the one list of what waits for you: the factory, the scripts its commands use, and the contracts;
- `pnpm check` in its CI run took at most 1.5 times the median of the last 5 passed runs on `main`, and no test used more than 60% of its time limit. `factory/slow-check.mjs` says how these were chosen. Now and then this refuses a good PR, because CI machines vary (#4's took 1.62 times). A rerun settles a slow result, or a line in the PR's description: `Slow CI accepted for <head commit>: <reason>`.

Then `node factory/finish.mjs <merge commit> --session <pid>` waits for `main`'s CI on that commit. It gives the run lock back only if CI passed. Otherwise the run first files a `factory:p1` issue, and the loop ends.

**The plain command is blocked:** `.claude/settings.json` denies `gh pr merge` in Claude Code, so that the script is the normal route. That guards against a slip, not against an agent set on merging. It doesn't cover:

- the same merge by another tool or form: `gh api`, a GitHub connector, a script (`merge.mjs` itself runs `gh pr merge`), or `gh` called by its full path;
- anything outside Claude Code in this repo, such as your own terminal;
- a PR that changes how CI measures: the script believes what the PR's CI run reports.

`main` has no branch protection on GitHub, so nothing there stops such a merge either.

**You merge as before**, on GitHub. The script and the block don't apply there.

## Decisions and follow-ups

Every PR lists all its decisions (defaults the run chose) and follow-ups. Some are also recorded elsewhere:

- **Decisions, when you merge the PR:** nowhere else. You read them in the PR.
- **Decisions, when the PR merges on its own:** one `## Decisions shipped` comment on the task's own issue, listing the choices a player or you would notice, and the label `factory:decisions` on that issue. If there are only internal details, there is no comment and no label. A resumed run updates the comment instead of adding another. The run report names these decisions too.
- **Follow-ups:** a `factory:triage` issue each, but only for those we'd realistically do, plus every security problem and anything in the engine, script privacy or contracts.

## Running it

```bash
claude                      # auto mode (or acceptEdits), so a loop isn't stalled by prompts
> /next-task                # one task, then stop
> /loop /next-task          # keep going until the loop ends itself
```

## Labels

- `factory`: part of the backlog. `factory:in-progress`: claimed by a run (a dead run's issue is resumed next time).
- `factory:blocked`: needs you; the latest comment says what. Fix it, then remove the label.
- `factory:decisions`: shipped with decisions for you to look at (see **Decisions and follow-ups**). To list them all, filter on the label with closed issues included. Remove it once you've read them, if you like; nothing depends on it, and the picker ignores it.
- `factory:triage`: a follow-up issue a run filed (see **Decisions and follow-ups**). Remove the label (optionally adding a priority) to queue it, or close it.
- `factory:needs-human-merge`: the PR changes something in `factory/owner-only.mjs` (the factory itself or the contracts). CI and review passed; you review and merge, including the decisions it lists. Merging a contracts PR is the human approval the PRD requires.
- `factory:p1` / `p2` / `p3`: priority (unlabelled is p2). A prerequisite inherits the priority of the work depending on it.
- `area:<name>`: the product area; `area:factory` and `area:infra` mark factory and CI changes.

## Steering

- **Change upcoming work:** edit the issue. Its acceptance criteria are the contract.
- **Add work:** an issue labelled `factory`, with `**Depends on:** #a, #b` (or `none`) as its first line, and acceptance criteria.
- **Reorder:** priority labels. Use `Depends on` only for real dependencies.
- **Change a decision:** edit the architecture decisions on `main`. Every run reads them.
- **Pause:** stop the loop, or add `factory:blocked` to the next issue.

## When a merged change takes effect

- **The skill** (`.claude/skills/next-task/SKILL.md`): from the next run. Step 0 pulls `main`, then rereads the skill if it changed or if the run can't tell, and follows the new version from there. The items of step 0 before that point, `factory/start.mjs` included, still come from the copy the run started with, so a change to them can take one run more.
- **The agent definitions** (`.claude/agents/`): from the next subagent launched after a run pulls the change. Claude Code watches that folder and picks up edits within a few seconds, [with no restart](https://code.claude.com/docs/en/sub-agents). It uses the definitions on the checked-out branch, so a resumed task has its branch's older ones until `main` is merged into it, and a task that edits them uses its own edits before you merge.

## Reflection

A run that hit friction (an extra round, a QA failure, a CI retry, a block, an incident) proposes up to 3 improvements with evidence to the pinned tracker. Tick to approve, add `→ p<n>` to reprioritize, strike the title to reject. The next run files approved rows as issues. A PR that changes anything in `factory/owner-only.mjs` waits for a human merge: the factory never changes its own rules without you seeing it.

## Owner tasks and sign-offs

Some backlog issues start with `factory:blocked` because only you can do them:

- **Account setup** (Vercel and Neon, Google sign-in): do what the issue lists, comment the non-secret details it asks for, then remove `factory:blocked`. A run finishes the rest.
- **Visual sign-offs** (block designer, 3D arena): look at the screenshots and the running app. Close the issue to approve. To ask for changes, file a `factory` issue for them and add it to the sign-off issue's `Depends on` line. The final acceptance task can't start until both are closed.

## Safety

- Agents never deploy, never read `.env*` files, and never use hosted data stores locally. They use throwaway local Postgres containers and a fake identity provider.
- The repo is public, so anyone can comment on an issue. Agents read comments only with `scripts/owner-comments.mjs`, which prints those by the owner's account and just counts the rest. Everything the factory posts, such as a builder's `## Proposed acceptance criteria`, appears as the owner, so it counts too.
- After each merge, the coordinator checks production read-only. A broken production stops the loop with a `factory:blocked` issue.
- Only one coordinator session runs per checkout (`scripts/run-lock.mjs`).

## Human checkpoints

The factory blocks and moves on when a task needs: an account, billing or secret action; a product decision with no safe default; or a change to an accepted architecture decision it can't justify. Approving proposals and merging factory PRs need you too, but don't stop the loop.
