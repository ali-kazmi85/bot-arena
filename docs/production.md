# Production

Status: live

- **URL:** https://bot-arena-lyart.vercel.app
- **Commit status to wait for:** `Vercel`, with the state `success`, on the merge commit

The rest of this guide sets it up from scratch, and helps when something fails. Never put a secret or connection string here.

## What the owner does

You need an account with Vercel. It can create the one with Neon, the database's host, for you. Both have a free plan, and [a full ranking run fits in it](https://github.com/ali-kazmi85/bot-arena/issues/4#issuecomment-7969987550).

### 1. Create the project in Vercel

1. Import the GitHub repository. Leave the root directory as it is. `vercel.json` sets the framework and the commands.
2. **Don't add a database or connection strings on the import page.** They could end up in previews too.
3. Deploy. **This first deployment should fail**, because Vercel treats it as production and there is no database address yet. If it succeeds, system variables are off, and step 3 turns them on.

### 2. Create the database

Do this in Vercel, on the project's **Storage** page:

1. Create a **Neon** database. Choose the region closest to most players. **It can't be changed later** without moving the data to a new database. If you have no preference, use **US East (N. Virginia)**, which is Vercel's default region. The game doesn't use Neon's **Auth** or **Realtime**, so they can be off.
2. Connect it to the project, with these settings:

| Setting | Choose |
|---|---|
| Environments | **Production only**. Untick Preview, which is ticked by default |
| Create Database Branch For Deployment | **Untick both Preview and Production.** With a branch for each production deployment, new accounts and results could end up in a copy that the next deployment doesn't use |
| Sensitive | On |
| Connection name | Empty. It would change the names of the variables |

3. Under **Environment Variables**, check that there is a `DATABASE_URL` and a `DATABASE_URL_UNPOOLED`, with exactly these names. Ignore any others that it added.

A preview runs code that hasn't been reviewed yet, so it must never have the production database's address.

**Or copy the strings by hand**, if you already have a database at Neon. It needs Postgres 17 or later. Under **Connect**, copy the string with connection pooling on, whose host contains `-pooler`, and the one with it off. Add both in step 3.

### 3. Set the variables

In the project's **Environment Variables** settings, tick **Enable access to System Environment Variables**. Without it, the build can't tell that it is for production, so it fails instead of going live without updating the database.

These are the variables that it needs. The Storage page has already added the first two, so only add them if you copied the strings by hand. Only database strings and the client secret in step 6 have to be of the type **Secret**, which nobody can read again after saving. The others can be **Config**.

| Variable | Value | Environments | Type |
|---|---|---|---|
| `DATABASE_URL_UNPOOLED` | The string with pooling **off**. Only the build uses it, to update the database | **Production only** | Secret |
| `DATABASE_URL` | The string with pooling **on**. The API uses it | **Production only** | Secret |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`. Makes Vercel use the pnpm version in `package.json` | All | Config |

### 4. Match the region

If the database isn't in N. Virginia, open **Settings → Functions → Function Regions** and choose the region closest to it.

### 5. Deploy and check

1. Redeploy the failed deployment. The build log should end with `Database migrations: done.`
2. Open `/`, then open `/workshop?bot=hunter&editor=blocks` and refresh it. Both should show the app.
3. Open `/api/health`. `commit` should be the commit you deployed. After a **Redeploy**, that can be an older one than the latest on `main`. If it's `null`, system variables are still off: go back to step 3. `database` should be `ok`. If it's `not-configured`, `DATABASE_URL` is missing. If it's `unreachable`, the function's log in Vercel has the reason, as a code: see the table below.
4. Open `/api/nope`. It should show `{"error":"not-found"}`.
5. Open `/assets/nope.js`. It should be a 404 error, not the app.
6. Open a pull request's preview and look at its build log. It should say `Database migrations: skipped, because this is not a production build.`
7. In a pull request, put the site's address and `Status: live` at the top of this file. From then on, the factory checks the site after every merge.

### 6. Set up signing in with Google

Do this once the site is live. Without it, everything but ranked play works, and the "Sign in" button says that it isn't available. It costs nothing.

**Your site's address** is the one that players use, such as `https://bot-arena-example.vercel.app`. If you want a domain of your own, connect it in Vercel first, because Google and the variables below must both have the final address.

**At Google**, open [console.cloud.google.com](https://console.cloud.google.com) and sign in with the Google account that should own this:

1. In the project list at the top, choose **New project**, name it "Bot Arena" and select it.
2. Search for **Google Auth Platform**, open it and choose **Get started**. Enter "Bot Arena" as the app name, choose your email address where it asks for one, and choose **External** as the audience.
3. Under **Audience**, choose **Publish app** and confirm, so that it says **In production**. While it says **Testing**, only people on a list can sign in. Google doesn't have to review the app, because it asks for nothing but an ID.
4. Leave **Data Access** (the scopes) empty, and the logo too. The logo is optional, and Google would have to review it.
5. Under **Clients**, choose **Create client**, then **Web application**.
6. Leave **Authorized JavaScript origins** empty. Under **Authorized redirect URIs**, add your site's address followed by `/api/auth/callback/google`, for example `https://bot-arena-example.vercel.app/api/auth/callback/google`. It must be exactly that: `https`, no `www` that players don't use, and no `/` at the end.
7. Choose **Create** and copy the client ID and the client secret. **Google may show the secret only this once.** Don't send it to anyone or paste it in an issue.

**In Vercel**, under **Environment Variables**, add these three. Untick Preview and Development:

| Variable | Value | Environments | Type |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | The client ID. It ends in `.apps.googleusercontent.com` | **Production only** | Config |
| `GOOGLE_CLIENT_SECRET` | The client secret | **Production only** | Secret |
| `SITE_URL` | Your site's address, with `https://` and nothing after the name | **Production only** | Config |

Never add `FAKE_SIGN_IN`. It's for development, and a build or a server that has it stops with an error.

**Check it:**

1. Redeploy, because a new variable only reaches new deployments.
2. Open `/api/health`. `signIn` should be `configured`. If it's `not-configured`, none of the three variables is there. If it's `invalid`, one is missing or wrong, and the function's log in Vercel names it.
3. Open the site at the address in `SITE_URL` and select **Sign in**. Google should ask which account to use. If it shows `redirect_uri_mismatch` instead, the address from step 6 isn't exactly right. A correction can take a few minutes to work.
4. Choose an account. You should be back on the page you left, with **Choose a name** at the top.
5. Reload the page, then select **Sign out**.
6. Submit a bot to ranked play. It should be ranked within half a minute. If its progress stops, and only goes on 20 seconds later or more, the function doesn't go on after its response: check that **Fluid Compute** is on under **Settings → Functions**.

If you change the site's address later, change it at Google and in `SITE_URL`. For a new secret, create one at Google, put it in Vercel, redeploy, and then delete the old one. That only interrupts sign-ins that are under way.

## How a deployment works

- Merging to `main` deploys to production. Every other branch gets a preview, which has no database.
- The build command writes the web app and the API to `.vercel/output`. Then, only for production, it applies new database migrations and stores the built-in bots. If one fails, none of them apply, the build fails, and the site stays on the previous version.
- The new site goes live a little after its migrations run, so a migration must also work with the version already running (ADR-005).
- If two production builds overlap, the second waits up to 5 minutes for the first one's migrations. If the first one is cancelled or loses its connection, the database notices and lets the second go on. An older build that finishes last leaves the tables as they are. But if the two have different scripts for a built-in bot, the older one is active again, as a new version, until the next build.
- **Rolling back in Vercel doesn't undo migrations.** The older version runs on the newer database, which is another reason they must be compatible.
- **Don't roll back to a version from before engine 1.1.0 (#90)** once a ranked match was played with that engine. The older version answers 500 for the replay and the traces of every such match, however it ended, and for a list of matches that includes one won by energy. Fix the problem in a new version instead.
- **After an Instant Rollback, merging to `main` no longer changes the live site.** Vercel [stops assigning the production domain](https://vercel.com/docs/instant-rollback#undo-a-rollback) to new deployments. They still build as production, so they still update the database, and it moves further ahead of the version that's live. Fix the problem soon, or hold back pull requests that have migrations. To go back to normal, select **Manage** on the project's production deployment tile, choose the deployment with the fix and confirm. That puts it live, and later merges go live by themselves again.

## If a build fails while installing

The site and the database stay as they are.

| Message | What to do |
|---|---|
| `Cannot find matching keyid` | Vercel's Corepack is too old to check who signed this version of pnpm. In a pull request, put `npm install --global corepack@latest && corepack enable &&` in front of `installCommand` in `vercel.json`, which is [Vercel's fix](https://vercel.com/docs/errors/error-list#corepack-cannot-find-matching-keyid). Don't set `COREPACK_INTEGRITY_KEYS` to `0`, because that turns the check off |

## If a build fails while updating the database

The log says why, without the database's address. If it's a migration's fault, it names the file. To "copy the string again" when the Storage page added it, remove only the project's connection there and connect it again as in step 2. **Don't delete the database**, because that would lose its data. Then redeploy, because new values only reach new deployments.

| Message | What to do |
|---|---|
| `DATABASE_URL_UNPOOLED is not set for production` | Do step 2 |
| `DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not` | System variables are off. Tick the box in step 3 and redeploy |
| `The database address must be a postgres:// URL with a host` | Copy the string again, without quotes or a `psql` command around it |
| `ENOTFOUND`, `ECONNREFUSED`, `28P01` or `3D000` | The host, port, password or database name is wrong. Copy the string again |
| `the database stopped answering`, `timeout expired`, `ETIMEDOUT`, `ECONNRESET` or `Connection terminated` | The connection was lost, or the database didn't wake up within 30 seconds. Wait a minute and redeploy. That's safe even if the update went through |
| `the database stopped answering` again, with the same migration | One part of it may have several slow statements, which took more than 4.5 minutes together. Redeploying doesn't help. Put `--> statement-breakpoint` between them in a new pull request |
| `57P01`, `57P03` or `53300` | The database restarted or closed the connection, is still starting up, or has too many connections. Wait a minute and redeploy, which is just as safe |
| `DEPTH_ZERO_SELF_SIGNED_CERT`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, or another code with `CERT` in it | The server that answered couldn't prove that it's the database, so it didn't get the password. Neon's certificates pass this check, so copy the string again. Don't turn the check off with `sslmode=no-verify` |
| `55P03` | Another build or a busy table was in the way. Redeploy |
| `… migration(s) would be skipped, so none were applied` | Look at the migrations that it names. A new one is dated before one that already ran: generate it again, so that it gets a later date. An old one was edited: restore it, and put the change in a new migration. The date of an old one was changed in `apps/api/migrations/meta/_journal.json`: restore the date, and don't generate it again. Each time, use a new pull request |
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
| `not configured` | Do step 6, or step 2 if `/api/health` says that the database is `not-configured` |
| `at Google: invalid_client` | `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is wrong, or the secret was deleted. Copy them again and redeploy |
| `at Google: redirect_uri_mismatch` | The return address at Google isn't exactly the one in step 6 |
| `at Google: invalid_grant` | An answer from Google was used twice or too late. Nothing to do, unless it's every time |
| `at Google:` and other words in small letters, such as `invalid_request` | Google's own reason for refusing. If it's every time, search for it in [Google's list](https://developers.google.com/identity/protocols/oauth2/web-server#authorization-errors), and check the client in step 6 |
| `at Google:` and `ECONNREFUSED`, `ECONNRESET`, `ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`, `EHOSTUNREACH`, `EPIPE`, `ETIMEDOUT`, `OAUTH_TIMEOUT`, `OAUTH_ABORT`, or a code that starts with `UND_ERR_`, such as `UND_ERR_SOCKET` | Google couldn't be reached, didn't answer within five seconds, or the connection broke. It says nothing about the player or the settings. Wait a few minutes. If it stays, look at [Google's status page](https://status.cloud.google.com) |
| `at Google:` and `OAUTH_RESPONSE_IS_NOT_JSON`, `OAUTH_RESPONSE_IS_NOT_CONFORM`, `OAUTH_PARSE_ERROR` or `OAUTH_WWW_AUTHENTICATE_CHALLENGE` | Something answered, but not as Google's sign-in does, such as with an error page. It's a problem at Google or on the way there, so do the same as for the codes above. `OAUTH_WWW_AUTHENTICATE_CHALLENGE` can also be a client that Google refused. If it's every time, check `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as for `invalid_client` |
| `at Google:` and a code with `CERT` or `SSL` in it | The server that answered couldn't prove that it's Google, so it got nothing. If it stays, open an issue |
| `at Google: OAUTH_AUTHORIZATION_RESPONSE_ERROR` | Google sent the player back with an error instead of an account. Nothing to do, unless it's every time: then check the client and the audience in step 6 |
| `at Google:` and `OAUTH_INVALID_RESPONSE`, `OAUTH_JWT_CLAIM_COMPARISON_FAILED`, `OAUTH_JWT_TIMESTAMP_CHECK_FAILED`, `OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED` or `OAUTH_KEY_SELECTION_FAILED` | An answer didn't pass a check, so nobody was signed in: it was changed, forged, too old, or for another sign-in. Nothing to do for a single one. If it's every time, open an issue |
| `at Google:` and `OAUTH_UNSUPPORTED_OPERATION`, `OAUTH_MISSING_SERVER_METADATA`, `OAUTH_INVALID_SERVER_METADATA`, `OAUTH_HTTP_REQUEST_FORBIDDEN`, `OAUTH_REQUEST_PROTOCOL_FORBIDDEN`, `OAUTH_INVALID_REQUEST`, `OAUTH_RESPONSE_BODY_ERROR`, `OAUTH_JWT_USERINFO_EXPECTED`, `OAUTH_DECRYPTION_FAILED`, `ERR_INVALID_ARG_TYPE` or `ERR_INVALID_ARG_VALUE` | Google works in a way that this version of the game doesn't know, or the game has a mistake. Trying again doesn't help. Open an issue |
| `at Google: unknown`, or any other code | Something failed that has no code of its own. If it's every time, open an issue |
| `here: unknown` | Nearly always the database: it accepted the connection and then didn't answer within ten seconds, or gave no connection within five. Open `/api/health`. If `database` is `unreachable`, see above. If it's `ok`, it has recovered |
| `here:` and another code | The database refused or couldn't be reached. The codes are in the tables above. Any other one with five characters is [Postgres's own](https://www.postgresql.org/docs/17/errcodes-appendix.html) |
| `unexpected answer` | Someone opened the address that Google leads back to with something that Google never sends. Nothing to do, unless it's every time |
| `not under way here` | The player took more than 15 minutes, came back in another browser, opened Google's answer twice, or started at another address than `SITE_URL`. Nothing to do, unless it's every time |
| `started elsewhere` | Another site linked to the sign-in address. It was refused, as it should be |

Two more lines start with `Sign-in:`.

| Message | What to do |
|---|---|
| `could not remove old sessions (…)` | The player is signed in all the same. Sessions that are over were left in the database, and the next sign-in removes them. The codes are the same as after `here:` |
| `GOOGLE_CLIENT_ID is not set`, or another variable that `is not set` or `doesn't look right` | Nobody can sign in. Do step 6 for the variable that it names |
