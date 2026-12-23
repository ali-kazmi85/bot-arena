// A Vitest reporter for CI. Prints one line naming the tests that came closest to their own time
// limits, which Vitest's own output doesn't show. factory/merge.mjs reads it from the PR's CI log.

export const PREFIX = 'test limits: ';
const SHOWN = 5;

/** @typedef {import('vitest/node').Reporter} Reporter */
/** @typedef {{ test: string, ms: number, limitMs: number }} TestTime */

/** @implements {Reporter} */
export default class TestLimits {
  /** @param {ReadonlyArray<import('vitest/node').TestModule>} modules */
  onTestRunEnd(modules) {
    /** @type {TestTime[]} */
    const times = [];
    for (const module of modules) {
      for (const test of module.children.allTests()) {
        const ms = test.diagnostic()?.duration;
        const limitMs = test.options.timeout;
        // A limit of 0 is none.
        if (ms === undefined || !limitMs) continue;
        times.push({
          test: `${module.relativeModuleId} > ${test.fullName}`,
          ms: Math.round(ms),
          limitMs,
        });
      }
    }
    times.sort((a, b) => b.ms / b.limitMs - a.ms / a.limitMs);
    console.log(PREFIX + JSON.stringify(times.slice(0, SHOWN)));
  }
}
