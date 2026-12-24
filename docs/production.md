# Production

Status: not connected

T03 fills this in once the owner has connected Vercel and Neon: the URL, the commit status to wait for, and `Status: live`. Never put a secret or connection string here.

## What the owner does

You need an account with Vercel and one with Neon. Both have a free plan, and [a full ranking run fits in it](https://github.com/ali-kazmi85/bot-arena/issues/4#issuecomment-7969987550).

### 1. Create the database in Neon

1. Choose the region closest to most players. **It can't be changed later** without moving the data to a new project. If you have no preference, use **AWS US East (N. Virginia)**, which is next to Vercel's default region.
2. Create a project in that region. Any Postgres version from 17 up is fine.
3. Copy two connection strings from **Connect**: one with connection pooling on, whose host contains `-pooler`, and one with it off.

### 2. Create the project in Vercel

1. Import the GitHub repository. Leave the root directory as it is. `vercel.json` sets the framework and the commands.
2. **Don't add the connection strings on the import page.** They could end up in previews too.
3. Deploy. **This first deployment should fail**, because Vercel treats it as production and there is no database address yet. If it succeeds, system variables are off, and step 3 turns them on.

### 3. Set the variables

In the project's **Environment Variables** settings, tick **Enable access to System Environment Variables**. Without it, the build can't tell that it is for production, so it fails instead of going live without updating the database.

Then add these:

| Variable | Value | Environments | Secret |
|---|---|---|---|
| `DATABASE_URL_UNPOOLED` | The string with pooling **off**. Only the build uses it, to update the database | **Production only** | Yes |
| `DATABASE_URL` | The string with pooling **on**. The API uses it | **Production only** | Yes |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`. Makes Vercel use the pnpm version in `package.json` | All | No |

A preview runs code that hasn't been reviewed yet, so it must never have the production database's address. If you use the Neon integration from Vercel's Marketplace instead of copying the strings, it sets both database variables itself, but **untick Preview** when you connect it, because it's ticked by default.

### 4. Match the region

If the database isn't in N. Virginia, open **Settings → Functions → Function Regions** and choose the region closest to it.

### 5. Deploy and check

1. Redeploy the failed deployment. The build log should end with `Database migrations: done.`
2. Open `/`, then open `/workshop?bot=hunter&editor=blocks` and refresh it. Both should show the app.
3. Open `/api/health`. `commit` should be the latest commit on `main`. If it's `null`, system variables are still off: go back to step 3. `database` should be `ok`. If it's `not-configured`, `DATABASE_URL` is missing. If it's `unreachable`, the function's log in Vercel has the reason, as a code: see the table below.
4. Open `/api/nope`. It should show `{"error":"not-found"}`.
5. Open `/assets/nope.js`. It should be a 404 error, not the app.
6. Open a pull request's preview and look at its build log. It should say `Database migrations: skipped, because this is not a production build.`
7. Comment the production URL on the T03 issue and remove its `factory:blocked` label. Don't paste a connection string.

Google sign-in has its own variables. T25 adds them here.

## How a deployment works

- Merging to `main` deploys to production. Every other branch gets a preview, which has no database.
- The build command writes the web app and the API to `.vercel/output`. Then, only for production, it applies new database migrations. If one fails, none of them apply, the build fails, and the site stays on the previous version.
- The new site goes live a little after its migrations run, so a migration must also work with the version already running (ADR-005).
- If two production builds overlap, the second waits up to 5 minutes for the first one's migrations. An older build that finishes last leaves a newer database as it is.
- **Rolling back in Vercel doesn't undo migrations.** The older version runs on the newer database, which is another reason they must be compatible.
- **After an Instant Rollback, merging to `main` no longer changes the live site.** Vercel [stops assigning the production domain](https://vercel.com/docs/instant-rollback#undo-a-rollback) to new deployments. They still build as production, so they still update the database, and it moves further ahead of the version that's live. Fix the problem soon, or hold back pull requests that have migrations. To go back to normal, select **Manage** on the project's production deployment tile, choose the deployment with the fix and confirm. That puts it live, and later merges go live by themselves again.

## If a build fails while updating the database

The log says why, without the database's address.

| Message | What to do |
|---|---|
| `DATABASE_URL_UNPOOLED is not set for production` | Do step 3 |
| `DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not` | System variables are off. Tick the box in step 3 and redeploy |
| `The database address must be a postgres:// URL with a host` | Copy the string again, without quotes or a `psql` command around it |
| `ENOTFOUND`, `ECONNREFUSED`, `28P01` or `3D000` | The host, port, password or database name is wrong. Copy the string again |
| `55P03` | Another build or a busy table was in the way. Redeploy |
| `… migration(s) would be skipped, so none were applied` | If a new migration is dated before one that already ran, generate it again so that it gets a later date. If an old one was edited, restore it and put the change in a new migration. Either way, use a new pull request |
| Anything else | The migration itself has an error. Fix it in a new pull request |
