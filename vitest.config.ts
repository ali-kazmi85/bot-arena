import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';
import type { TestSpecification } from 'vitest/node';
import TestLimits from './factory/test-limits.mjs';

/**
 * Starts the slowest file first. Vitest starts big files first when it has no earlier times to go
 * by, as in CI, so this small one would begin near the end and keep everything waiting.
 */
class SlowestFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const isSlowest = ({ moduleId }: TestSpecification) =>
      moduleId.endsWith('/tests/check.test.ts');
    const sorted = await super.sort(files);
    return [...sorted.filter(isSlowest), ...sorted.filter((file) => !isSlowest(file))];
  }
}

export default defineConfig({
  test: {
    include: ['{apps,packages}/*/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
    sequence: { sequencer: SlowestFirst },
    // For a hang, not for speed. Tests over thousands of generated cases need seconds, and up to
    // four times as long on a busy CI runner. Tests that start other tools set limits of their own.
    testTimeout: 20_000,
    // What Vitest uses there anyway, and the line that factory/merge.mjs reads.
    ...(process.env['GITHUB_ACTIONS'] === 'true' && {
      reporters: ['default', 'github-actions', new TestLimits()],
    }),
  },
});
