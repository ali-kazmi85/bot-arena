import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';
import type { TestSpecification } from 'vitest/node';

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
    // For a hang, not for speed. Tests over thousands of generated cases need seconds, and many
    // times as long on a busy machine. Tests that start other tools set limits of their own.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // The same for `expect.poll`, which would give up after a second. `vi.waitUntil` still does.
    expect: { poll: { timeout: 10_000 } },
  },
});
