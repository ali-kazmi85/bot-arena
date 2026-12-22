import { expect, it, vi } from 'vitest';
import { isProductionBuild, migrateIfProduction } from '../src/migrate.ts';

const url = 'postgres://owner:s3cret@db-host/arena-db';
const production = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_TARGET_ENV: 'production',
  DATABASE_URL_UNPOOLED: url,
};

it('migrates a production build, over the direct connection', async () => {
  const migrate = vi.fn(() => Promise.resolve());

  await migrateIfProduction({ ...production, DATABASE_URL: 'postgres://pooled/arena' }, migrate);

  expect(migrate.mock.calls).toEqual([[url]]);
});

// Every combination of the variables that decide it. Only two of them are production.
const values = [undefined, '', ' ', '0', '1', 'true', 'production', 'Production', 'production '];
const environments = [...values, 'preview', 'development', 'staging', 'produção'];
const combinations = values.flatMap((VERCEL) =>
  environments.flatMap((VERCEL_ENV) =>
    environments.map((VERCEL_TARGET_ENV) => ({ VERCEL, VERCEL_ENV, VERCEL_TARGET_ENV })),
  ),
);

it('migrates nothing unless Vercel says that the build is for production', async () => {
  const migrate = vi.fn(() => Promise.resolve());
  for (const env of combinations.filter((env) => !isProductionBuild(env))) {
    // Without the direct address, every other build goes on.
    await migrateIfProduction({ ...env, DATABASE_URL: url }, migrate);
    // With it, a build that doesn't say what it's for fails.
    const run = migrateIfProduction({ ...env, DATABASE_URL_UNPOOLED: url }, migrate);
    if (env.VERCEL_ENV) await run;
    else await expect(run).rejects.toThrow(/^DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not/);
  }

  expect(migrate).not.toHaveBeenCalled();
  expect(combinations.filter(isProductionBuild)).toEqual([
    { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_TARGET_ENV: undefined },
    { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_TARGET_ENV: 'production' },
  ]);
});

it.each([undefined, ''])('fails a production build with the address %j', async (address) => {
  const migrate = vi.fn(() => Promise.resolve());

  await expect(
    migrateIfProduction(
      { ...production, DATABASE_URL_UNPOOLED: address, DATABASE_URL: url },
      migrate,
    ),
  ).rejects.toThrow(/^DATABASE_URL_UNPOOLED is not set for production/);
  expect(migrate).not.toHaveBeenCalled();
});
