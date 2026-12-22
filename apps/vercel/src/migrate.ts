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

/** Updates the production database in a production build, and does nothing in any other. */
export async function migrateIfProduction(env: Env, migrate = applyMigrations): Promise<void> {
  if (!isProductionBuild(env)) {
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
