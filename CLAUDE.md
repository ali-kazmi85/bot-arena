# Bot Arena

A web game where players script robots in blocks or text, then watch them fight on a grid. Matches are simulated first, then replayed in 2D or three.js.

## Software factory

This repo is built by an autonomous **software factory**: Claude Code runs `/next-task`, which takes one GitHub issue from the backlog to a merged PR. The coordinator delegates implementation to a fresh `builder` subagent per task, and verification to the `qa` and `reviewer` subagents. `/loop /next-task` keeps it going. Read `docs/factory.md` for how it works.

### Source of truth

| What | Where |
|---|---|
| Product requirements | `docs/Bot Arena PRD.md` |
| Visual design | `docs/design/*.png`. **Look at the PNG** for any UI work. Colors, type and rules are in `08-design-system.png`. Original: `docs/Bot Arena.pdf` |
| Architecture, decisions and rule clarifications | `docs/architecture.md`. Don't contradict an accepted ADR |
| Production URL and status | `docs/production.md` |
| Backlog | GitHub issues labelled `factory`. Seed text lives in `factory/backlog.md` |

### Commands

T01 creates these. Keep them working, because CI and the factory depend on them.

```
pnpm install --frozen-lockfile
pnpm check           # lint, typecheck and unit tests: must pass before any commit
pnpm test:e2e        # Playwright end-to-end suite; accepts file arguments
```

- **Never use a hosted database or a real Google credential.** Pass `DATABASE_URL` explicitly, and only with a `localhost` host. Never run the `vercel` or `neonctl` CLI.
- Start your own Postgres container, named `bot-arena-<role>-<issue>`, on a free port. Remove only that container when you finish.

### Engineering rules

1. Every acceptance criterion in an issue needs a test that fails without its code.
2. Validate input at every boundary, with size limits.
3. Prefer proven libraries over custom primitives, but don't add a dependency for something under ~30 lines.
4. Keep files small and cohesive. No dead code, no commented-out code, no TODOs without an issue number.
5. **The engine is pure.** `packages/engine` never uses the network, clock, storage, `Math.random` or floating-point math, and knows nothing about blocks or text.
6. **Contracts need a human.** Any change under `packages/contracts/` waits for the owner to merge it. If a task seems to need one, say so rather than working around the contract.
7. **Viewers contain no game rules.** They read the event log and trace, and never recompute an outcome.
8. **Scripts are private.** Scripts and traces go only to their owner. Player input is never executed as JavaScript.
9. **Match the design.** Use the shared design tokens, never ad-hoc hex values. Bots differ by shape as well as color.

### Git and PR conventions

- Branch: `t/<issue#>-<short-slug>`. One issue per branch and per PR.
- Commits: Conventional Commits (`feat(engine): resolve swap conflicts (#14)`).
- PR body: `Closes #<n>`, what changed, how it was verified, and screenshots for UI changes.
- `main` is always deployable. Never force-push it, never skip hooks or CI, never commit `.env*` files or secrets.

### When stuck

If a task needs a human decision, a secret or an account action, or is blocked by an earlier task: label the issue `factory:blocked`, comment exactly what's needed, and move on. Don't guess on product decisions with no safe default; check the architecture decisions first.
