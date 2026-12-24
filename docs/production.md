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
3. Open `/api/health`. `commit` should be the commit you deployed. After a **Redeploy**, that can be an older one than the latest on `main`. If it's `null`, system variables are still off: go back to step 3. `database` should be `ok`. If it's `not-configured`, `DATABASE_URL` is missing. If it's `unreachable`, the function's log in Vercel has the reason, as a code: see the table below.
4. Open `/api/nope`. It should show `{"error":"not-found"}`.
5. Open `/assets/nope.js`. It should be a 404 error, not the app.
6. Open a pull request's preview and look at its build log. It should say `Database migrations: skipped, because this is not a production build.`
7. Comment the production URL on the T03 issue and remove its `factory:blocked` label. Don't paste a connection string.

### 6. Set up signing in with Google

This is for the T30 issue, once the site is live. Until then, everything but ranked play works, and the "Sign in" button says that it isn't available. It costs nothing.

**Your site's address** is the one that players use, such as `https://bot-arena-example.vercel.app`. If you want a domain of your own, connect it in Vercel first, because Google and the variables below must both have the final address.

**At Google**, open [console.cloud.google.com](https://console.cloud.google.com) and sign in with the Google account that should own this:

1. In the project list at the top, choose **New project**, name it "Bot Arena" and select it.
2. Search for **Google Auth Platform**, open it and choose **Get started**. Enter "Bot Arena" as the app name, choose your email address where it asks for one, and choose **External** as the audience.
3. Under **Audience**, choose **Publish app** and confirm, so that it says **In production**. While it says **Testing**, only people on a list can sign in. Google doesn't have to review the app, because it asks for nothing but an ID.
4. Leave **Data Access** (the scopes) and the logo empty. A logo would need a review.
5. Under **Clients**, choose **Create client**, then **Web application**.
6. Leave **Authorized JavaScript origins** empty. Under **Authorized redirect URIs**, add your site's address followed by `/api/auth/callback/google`, for example `https://bot-arena-example.vercel.app/api/auth/callback/google`. It must be exactly that: `https`, no `www` that players don't use, and no `/` at the end.
7. Choose **Create** and copy the client ID and the client secret. **Google may show the secret only this once.** Don't send it to anyone or paste it in an issue.

**In Vercel**, under **Environment Variables**, add these three. Untick Preview and Development:

| Variable | Value | Environments | Secret |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | The client ID. It ends in `.apps.googleusercontent.com` | **Production only** | No |
| `GOOGLE_CLIENT_SECRET` | The client secret | **Production only** | Yes |
| `SITE_URL` | Your site's address, with `https://` and nothing after the name | **Production only** | No |

Never add `FAKE_SIGN_IN`. It's for development, and a build or a server that has it stops with an error.

**Check it:**

1. Redeploy, because a new variable only reaches new deployments.
2. Open `/api/health`. `signIn` should be `configured`. If it's `not-configured`, none of the three variables is there. If it's `invalid`, one is missing or wrong, and the function's log in Vercel names it.
3. Open the site at the address in `SITE_URL` and select **Sign in**. Google should ask which account to use. If it shows `redirect_uri_mismatch` instead, the address from step 6 isn't exactly right. A correction can take a few minutes to work.
4. Choose an account. You should be back on the page you left, with **Choose a name** at the top.
5. Reload the page, then select **Sign out**.
6. Submit a bot to ranked play. It should be ranked within half a minute. If its progress stops, and only goes on 20 seconds later or more, the function doesn't go on after its response: check that **Fluid Compute** is on under **Settings → Functions**.
7. Comment on the T30 issue that it works and remove its `factory:blocked` label. Don't paste the secret.

If you change the site's address later, change it at Google and in `SITE_URL`. For a new secret, create one at Google, put it in Vercel, redeploy, and then delete the old one. That only interrupts sign-ins that are under way.

## How a deployment works

- Merging to `main` deploys to production. Every other branch gets a preview, which has no database.
- The build command writes the web app and the API to `.vercel/output`. Then, only for production, it applies new database migrations and stores the built-in bots. If one fails, none of them apply, the build fails, and the site stays on the previous version.
- The new site goes live a little after its migrations run, so a migration must also work with the version already running (ADR-005).
- If two production builds overlap, the second waits up to 5 minutes for the first one's migrations. If the first one is cancelled or loses its connection, the database notices and lets the second go on. An older build that finishes last leaves the tables as they are. But if the two have different scripts for a built-in bot, the older one is active again, as a new version, until the next build.
- **Rolling back in Vercel doesn't undo migrations.** The older version runs on the newer database, which is another reason they must be compatible.
- **After an Instant Rollback, merging to `main` no longer changes the live site.** Vercel [stops assigning the production domain](https://vercel.com/docs/instant-rollback#undo-a-rollback) to new deployments. They still build as production, so they still update the database, and it moves further ahead of the version that's live. Fix the problem soon, or hold back pull requests that have migrations. To go back to normal, select **Manage** on the project's production deployment tile, choose the deployment with the fix and confirm. That puts it live, and later merges go live by themselves again.

## If a build fails while installing

The site and the database stay as they are.

| Message | What to do |
|---|---|
| `Cannot find matching keyid` | Vercel's Corepack is too old to check who signed this version of pnpm. In a pull request, put `npm install --global corepack@latest && corepack enable &&` in front of `installCommand` in `vercel.json`, which is [Vercel's fix](https://vercel.com/docs/errors/error-list#corepack-cannot-find-matching-keyid). Don't set `COREPACK_INTEGRITY_KEYS` to `0`, because that turns the check off |

## If a build fails while updating the database

The log says why, without the database's address. If it's a migration's fault, it names the file.

| Message | What to do |
|---|---|
| `DATABASE_URL_UNPOOLED is not set for production` | Do step 3 |
| `DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not` | System variables are off. Tick the box in step 3 and redeploy |
| `The database address must be a postgres:// URL with a host` | Copy the string again, without quotes or a `psql` command around it |
| `ENOTFOUND`, `ECONNREFUSED`, `28P01` or `3D000` | The host, port, password or database name is wrong. Copy the string again |
| `the database stopped answering`, `timeout expired`, `ETIMEDOUT`, `ECONNRESET` or `Connection terminated` | The connection was lost, or the database didn't wake up within 30 seconds. Wait a minute and redeploy. That's safe even if the update went through |
| `55P03` | Another build or a busy table was in the way. Redeploy |
| `… migration(s) would be skipped, so none were applied` | If a new migration is dated before one that already ran, generate it again so that it gets a later date. If an old one was edited, restore it and put the change in a new migration. Either way, use a new pull request |
| `… migration(s) already ran with another date, so none were applied` | The date of an old migration was changed in `apps/api/migrations/meta/_journal.json`. Restore it in a new pull request |
| `… has a transaction statement of its own` | Remove it from the file that is named, such as `commit`, in a new pull request. All new migrations already run in one transaction |
| `57014` | A single step of the migration took more than 4 minutes. Split it or make it faster in a new pull request |
| Anything else | The migration itself has an error. Fix it in a new pull request |

## If the database can't be reached

`/api/health` says `unreachable`, and the function's log has `Database: unreachable (…)` with one of the codes above, or this one.

| Message | What to do |
|---|---|
| `no answer` | It didn't answer within three seconds. It may only have been waking up, so open `/api/health` again. If it stays, check that the database isn't paused in Neon, and copy `DATABASE_URL` again |

## If a ranking fails

The player can retry it. The function's log has one of these.

| Message | What it means |
|---|---|
| `Ranking: trying again (…)` | A query failed. If it's rare, there is nothing to do. `55P03` is a player's row that was locked for more than 3 seconds, and other codes are in the tables above |
| `Ranking: version … failed (…)` | It didn't work after six tries, or a match couldn't be played (`unknown`) |
| `Ranking: stopped (…)` | The database couldn't be reached. The run goes on when its player looks at it again |

## If signing in doesn't work

The player gets a message and can try again. The function's log has `Sign-in: failed (…)` with the reason. It never has an account, an email address or a secret.

| Message | What to do |
|---|---|
| `not configured` | Do step 6, or step 3 if `/api/health` says that the database is `not-configured` |
| `at Google: invalid_client` | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is wrong, or the secret was deleted. Copy them again and redeploy |
| `at Google: redirect_uri_mismatch` | The return address at Google isn't exactly the one in step 6 |
| `at Google: invalid_grant` | An answer from Google was used twice or too late. Nothing to do, unless it's every time |
| `at Google:` and another code | If it's `ECONNREFUSED`, `ENOTFOUND` or has `TIMEOUT` in it, Google couldn't be reached. Any other means that an answer didn't pass a check, so nobody was signed in |
| `here:` and a code | The database couldn't be reached. See above |
| `not under way here` | The player took more than 15 minutes, came back in another browser, opened Google's answer twice, or started at another address than `SITE_URL`. Nothing to do, unless it's every time |
| `started elsewhere` | Another site linked to the sign-in address. It was refused, as it should be |
