import { applyMigrations } from '@bot-arena/api/migrations';

type Env = Record<string, string | undefined>;

/**
 * True only if Vercel says that this is a production build. Without its system variables, and in
 * previews, local builds and custom environments, it is false.
 */
export function isProductionBuild(env: Env): boolean {
  const target = env['VERCEL_TARGET_ENV'] ?? 'production';
  return env['VERCEL'] === '1' && env['VERCEL_ENV'] === 'production' && target === 'production';
}

/**
 * Updates the production database in a production build, and does nothing in any other. Throws if
 * the build has that database's address but nothing says what the build is for.
 */
export async function migrateIfProduction(env: Env, migrate = applyMigrations): Promise<void> {
  if (!isProductionBuild(env)) {
    // Only production has this address, so Vercel's system variables were probably turned off.
    // Going on would put the new site live on a database that wasn't updated.
    if (env['DATABASE_URL_UNPOOLED'] && !env['VERCEL_ENV']) {
      throw new Error(
        'DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not, so this may be a production build that would skip its migrations. On Vercel, enable system environment variables (see docs/production.md). Anywhere else, unset DATABASE_URL_UNPOOLED.',
      );
    }
    console.log('Database migrations: skipped, because this is not a production build.');
    return;
  }
  const url = env['DATABASE_URL_UNPOOLED'];
  if (!url) {
    throw new Error(
      'DATABASE_URL_UNPOOLED is not set for production, so the database can not be updated. See docs/production.md.',
    );
  }
  await migrate(url);
  console.log('Database migrations: done.');
}
