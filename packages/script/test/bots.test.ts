import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { builtInNameSchema, measureProgram } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { builtInBots, builtInPrograms, formatProgram, parseScript } from '../src/index.ts';

it('has the bots the API names, each with an ID made from its name', () => {
  expect(builtInBots.map(({ name }) => name)).toEqual(builtInNameSchema.options);
  expect(builtInBots.map(({ id }) => id)).toEqual(
    builtInNameSchema.options.map((name) => name.toLowerCase()),
  );
});

describe.each(builtInBots)('$name', ({ id, text }) => {
  it('parses without errors or warnings', () => {
    expect(parseScript(text)).toMatchObject({ errors: [], warnings: [] });
  });

  it('has the same script as text and as an AST', () => {
    expect(parseScript(text).program).toEqual(builtInPrograms[id]);
    expect(formatProgram(builtInPrograms[id]).text).toBe(text);
  });

  it('is short enough for a beginner to read', () => {
    expect(measureProgram(builtInPrograms[id]).nodes).toBeLessThanOrEqual(14);
    expect(measureProgram(builtInPrograms[id]).levels).toBe(2);
  });
});

it('has exactly the PRD’s script for Hunter', () => {
  const prd = readFileSync(resolve(import.meta.dirname, '../../../docs/Bot Arena PRD.md'), 'utf8');
  const example = /### Example: Hunter\s+```\n(.*?)\n```/s.exec(prd)?.[1];
  expect(builtInBots.find(({ id }) => id === 'hunter')?.text).toBe(example);
});
