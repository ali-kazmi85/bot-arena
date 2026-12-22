// The build command in vercel.json. It writes to `.vercel/output`, or to the folder it is given.
import { resolve } from 'node:path';
import { migrateIfProduction } from './migrate.ts';
import { buildOutput } from './output.ts';

const folder = process.argv[2] ?? resolve(import.meta.dirname, '../../../.vercel/output');

await buildOutput(resolve(folder));
// Last, so that a build that fails never changes the database. An error here fails the build.
await migrateIfProduction(process.env);
